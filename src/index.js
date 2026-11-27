/*
  Cloudflare Worker：物件データの保存と配信
  - 物件の文字データ … D1（binding: DB）
  - 写真 …………………… KV（binding: PHOTOS）※カード登録なしで使える
  - HTML・CSS・JS ……… public フォルダ（binding: ASSETS）

  秘密の値（wrangler secret put で設定）
  - ADMIN_PASSWORD  更新アプリのパスワード
  - SESSION_SECRET  ログイン状態の署名用（長いランダムな文字列）
  任意の値（wrangler.jsonc の vars）
  - ALLOWED_ORIGIN  サイトを別サーバーに置く場合、そのURL（例 https://example.co.jp）
*/

const SESSION_DAYS = 30;
const PHOTO_KEY_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const MAX_PHOTOS = 6;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/* 最初の1回だけ、データの表を自動で作る */
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS properties ( id INTEGER PRIMARY KEY AUTOINCREMENT, area TEXT NOT NULL, land_type TEXT NOT NULL, price_man INTEGER, land_area REAL, has_building INTEGER NOT NULL DEFAULT 0, building_year INTEGER, building_structure TEXT, building_layout TEXT, building_area REAL, comment TEXT, photos TEXT NOT NULL DEFAULT '[]', published INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')) )",
  "CREATE INDEX IF NOT EXISTS idx_properties_pub ON properties (published, created_at)"
];
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql))).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path.startsWith('/api/')) await ensureSchema(env);
      if (method === 'OPTIONS' && path.startsWith('/api/')) return withCors(env, request, new Response(null, { status: 204 }));

      // ---- 公開用（だれでも見られる） ----
      if (path === '/api/properties' && method === 'GET') return withCors(env, request, await listPublic(env));
      let m = path.match(/^\/api\/properties\/(\d+)$/);
      if (m && method === 'GET') return withCors(env, request, await getPublic(env, Number(m[1])));
      if (path.startsWith('/photos/') && method === 'GET') return servePhoto(request, env, ctx, decodeURIComponent(path.slice(8)));

      // ---- ログイン ----
      if (path === '/api/login' && method === 'POST') return withCors(env, request, await login(request, env));
      if (path === '/api/logout' && method === 'POST') return withCors(env, request, logout(request));

      // ---- 更新用（ログインした人だけ） ----
      if (path.startsWith('/api/admin/')) {
        if (!(await isAuthed(request, env))) return withCors(env, request, json({ error: 'ログインしてください' }, 401));
        return withCors(env, request, await admin(request, env, path.slice('/api/admin'.length), method));
      }
      if (path.startsWith('/api/')) return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return withCors(env, request, json({ error: 'サーバーでエラーが起きました。もう一度お試しください。' }, 500));
    }

    return env.ASSETS.fetch(request);
  }
};

/* ---------------- 公開用 ---------------- */

async function listPublic(env) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM properties WHERE published = 1 ORDER BY created_at DESC, id DESC'
  ).all();
  return json({ items: results.map(toItem) }, 200, { 'cache-control': 'no-cache' });
}

async function getPublic(env, id) {
  const row = await env.DB.prepare('SELECT * FROM properties WHERE id = ? AND published = 1').bind(id).first();
  if (!row) return json({ error: '見つかりません' }, 404);
  return json({ item: toItem(row) }, 200, { 'cache-control': 'no-cache' });
}

async function servePhoto(request, env, ctx, key) {
  if (!PHOTO_KEY_RE.test(key)) return new Response('not found', { status: 404 });
  // 一度出した写真はCloudflareの近くのサーバーに覚えさせ、KVの読み出し回数を節約する
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const hit = cache && (await cache.match(request));
  if (hit) return hit;
  const { value, metadata } = await env.PHOTOS.getWithMetadata(key, { type: 'arrayBuffer' });
  if (!value) return new Response('not found', { status: 404 });
  const res = new Response(value, {
    headers: {
      'content-type': (metadata && metadata.contentType) || 'image/jpeg',
      'cache-control': 'public, max-age=31536000, immutable'
    }
  });
  if (cache && ctx) ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

async function deletePhotos(env, keys) {
  await Promise.all(keys.map((k) => env.PHOTOS.delete(k)));
}

/* ---------------- 更新用 ---------------- */

async function admin(request, env, sub, method) {
  if (sub === '/me' && method === 'GET') return json({ ok: true });

  if (sub === '/properties' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM properties ORDER BY published DESC, updated_at DESC').all();
    return json({ items: results.map(toItem) });
  }

  if (sub === '/properties' && method === 'POST') {
    const p = clean(await request.json());
    if (p.error) return json({ error: p.error }, 400);
    const r = await env.DB.prepare(
      `INSERT INTO properties (area, land_type, price_man, land_area, has_building, building_year,
        building_structure, building_layout, building_area, comment, photos, published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(...values(p)).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  if (sub === '/photos' && method === 'POST') {
    const fd = await request.formData();
    const file = fd.get('file');
    if (!file || typeof file === 'string') return json({ error: '写真が届きませんでした' }, 400);
    const type = file.type || 'image/jpeg';
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
    if (!ext) return json({ error: 'この形式の写真は使えません' }, 400);
    if (file.size > MAX_PHOTO_BYTES) return json({ error: '写真が大きすぎます' }, 400);
    const key = `${crypto.randomUUID()}.${ext}`;
    await env.PHOTOS.put(key, await file.arrayBuffer(), { metadata: { contentType: type } });
    return json({ ok: true, key });
  }

  let m = sub.match(/^\/properties\/(\d+)(\/status)?$/);
  if (m) {
    const id = Number(m[1]);
    const old = await env.DB.prepare('SELECT * FROM properties WHERE id = ?').bind(id).first();
    if (!old) return json({ error: 'その物件は見つかりません' }, 404);

    if (m[2] && method === 'POST') {
      const { published } = await request.json();
      await env.DB.prepare("UPDATE properties SET published = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(published ? 1 : 0, id).run();
      return json({ ok: true });
    }

    if (!m[2] && method === 'PUT') {
      const p = clean(await request.json());
      if (p.error) return json({ error: p.error }, 400);
      await env.DB.prepare(
        `UPDATE properties SET area = ?, land_type = ?, price_man = ?, land_area = ?, has_building = ?,
          building_year = ?, building_structure = ?, building_layout = ?, building_area = ?, comment = ?,
          photos = ?, published = ?, updated_at = datetime('now') WHERE id = ?`
      ).bind(...values(p), id).run();
      // 外した写真は保存場所からも消す
      const removed = parsePhotos(old.photos).filter((k) => !p.photos.includes(k));
      if (removed.length) await deletePhotos(env, removed);
      return json({ ok: true });
    }

    if (!m[2] && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM properties WHERE id = ?').bind(id).run();
      const keys = parsePhotos(old.photos);
      if (keys.length) await deletePhotos(env, keys);
      return json({ ok: true });
    }
  }

  return json({ error: 'not found' }, 404);
}

/* ---------------- 入力チェック ---------------- */

function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function numOrNull(v) { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; }

function clean(b) {
  if (!b || typeof b !== 'object') return { error: '入力が読み取れませんでした' };
  const p = {
    area: str(b.area, 100),
    land_type: str(b.land_type, 20),
    price_man: numOrNull(b.price_man),
    land_area: numOrNull(b.land_area),
    has_building: b.has_building ? 1 : 0,
    building_year: null, building_structure: '', building_layout: '', building_area: null,
    comment: str(b.comment, 1000),
    photos: Array.isArray(b.photos) ? b.photos.filter((k) => typeof k === 'string' && PHOTO_KEY_RE.test(k)).slice(0, MAX_PHOTOS) : [],
    published: b.published ? 1 : 0
  };
  if (p.price_man != null) p.price_man = Math.round(p.price_man);
  if (p.has_building) {
    const y = numOrNull(b.building_year);
    p.building_year = y && y >= 1868 && y <= 2100 ? Math.round(y) : null;
    p.building_structure = str(b.building_structure, 30);
    p.building_layout = str(b.building_layout, 30);
    p.building_area = numOrNull(b.building_area);
  }
  if (!p.area) return { error: '「場所」を入れてください' };
  if (!p.land_type) return { error: '「土地の種類」を選んでください' };
  return p;
}

function values(p) {
  return [p.area, p.land_type, p.price_man, p.land_area, p.has_building, p.building_year,
    p.building_structure, p.building_layout, p.building_area, p.comment, JSON.stringify(p.photos), p.published];
}

function parsePhotos(s) { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function toItem(r) { return { ...r, photos: parsePhotos(r.photos) }; }

/* ---------------- ログイン（署名付きクッキー） ---------------- */

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function secretOf(env) {
  if (!env.ADMIN_PASSWORD) throw new Error('ADMIN_PASSWORD is not set');
  return env.SESSION_SECRET || env.ADMIN_PASSWORD;
}

async function login(request, env) {
  if (!env.ADMIN_PASSWORD) return json({ error: 'パスワードがまだ設定されていません（Cloudflareで ADMIN_PASSWORD を設定してください）' }, 503);
  const { password } = await request.json().catch(() => ({}));
  const secret = secretOf(env);
  // 長さの違いなどで差が出ないよう、両方を署名してから比べる
  const a = await hmac(secret, 'pw:' + String(password || ''));
  const b = await hmac(secret, 'pw:' + env.ADMIN_PASSWORD);
  if (a !== b) {
    await new Promise((r) => setTimeout(r, 800)); // 総当たり対策で少し待たせる
    return json({ error: 'パスワードが違います' }, 401);
  }
  const exp = Date.now() + SESSION_DAYS * 86400000;
  const token = exp + '.' + (await hmac(secret, 'session:' + exp));
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, token, SESSION_DAYS * 86400) });
}

function logout(request) {
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
}

function cookie(request, value, maxAge) {
  // 別ドメインのサイトから呼ぶ場合は SameSite=None が必要
  const cross = request.headers.get('origin') && new URL(request.url).origin !== request.headers.get('origin');
  return `bk_session=${value}; Path=/; HttpOnly; Secure; SameSite=${cross ? 'None' : 'Strict'}; Max-Age=${maxAge}`;
}

async function isAuthed(request, env) {
  const c = request.headers.get('cookie') || '';
  const m = c.match(/(?:^|;\s*)bk_session=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sig === (await hmac(secretOf(env), 'session:' + exp));
}

/* ---------------- 共通 ---------------- */

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', ...extra }
  });
}

function withCors(env, request, res) {
  const origin = request.headers.get('origin');
  const allowed = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    const h = new Headers(res.headers);
    h.set('access-control-allow-origin', origin);
    h.set('access-control-allow-credentials', 'true');
    h.set('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
    h.set('access-control-allow-headers', 'content-type');
    h.set('vary', 'origin');
    return new Response(res.body, { status: res.status, headers: h });
  }
  return res;
}
