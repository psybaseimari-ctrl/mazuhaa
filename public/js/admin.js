/* 更新アプリ（社内用）。大きな文字・少ない項目・削除より「停止」 */
(function () {
  'use strict';
  var B = window.Bukken;
  var esc = B.esc;
  var MAX_PHOTOS = 6;

  /* ---- 本番用：Cloudflare の API とやりとりする ---- */
  function httpApi(base) {
    base = base || '';
    function call(method, path, body) {
      var opt = { method: method, credentials: 'include', headers: {} };
      if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
      return fetch(base + path, opt).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) { var e = new Error(d.error || '通信に失敗しました'); e.status = r.status; throw e; }
          return d;
        });
      });
    }
    return {
      base: base,
      me: function () { return call('GET', '/api/admin/me').then(function () { return true; }, function () { return false; }); },
      login: function (pw) { return call('POST', '/api/login', { password: pw }); },
      logout: function () { return call('POST', '/api/logout'); },
      list: function () { return call('GET', '/api/admin/properties').then(function (d) { return d.items; }); },
      create: function (p) { return call('POST', '/api/admin/properties', p); },
      update: function (id, p) { return call('PUT', '/api/admin/properties/' + id, p); },
      setPublished: function (id, on) { return call('POST', '/api/admin/properties/' + id + '/status', { published: on }); },
      remove: function (id) { return call('DELETE', '/api/admin/properties/' + id); },
      uploadPhoto: function (blob) {
        var fd = new FormData();
        fd.append('file', blob, 'photo.jpg');
        return fetch(base + '/api/admin/photos', { method: 'POST', body: fd, credentials: 'include' })
          .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || '写真を送れませんでした'); return d.key; }); });
      }
    };
  }

  /* ---- 写真をスマホ向けに小さくしてから送る ---- */
  function resizeImage(file, max, quality) {
    max = max || 1400; quality = quality || 0.8;
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s);
        c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('写真を読み込めませんでした')); }, 'image/jpeg', quality);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('この写真は読み込めませんでした')); };
      img.src = url;
    });
  }

  function emptyDraft() {
    return {
      id: null, area: '', land_type: '', price_man: '', land_area: '',
      has_building: 0, building_year: null, building_structure: '', building_layout: '', building_area: '',
      comment: '', photos: [], published: 1
    };
  }

  function mount(root, api) {
    var state = { view: 'loading', items: [], draft: null, busy: '' };

    function toast(msg) {
      var t = document.createElement('div');
      t.className = 'kn-toast';
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(function () { t.classList.add('is-out'); }, 2600);
      setTimeout(function () { t.remove(); }, 3200);
    }

    function ask(msg, okLabel) {
      return new Promise(function (resolve) {
        var m = document.createElement('div');
        m.className = 'kn-modal';
        m.innerHTML = '<div class="kn-dialog" role="dialog"><p>' + esc(msg).replace(/\n/g, '<br>') + '</p>' +
          '<div class="kn-row"><button type="button" class="kn-btn kn-ghost" data-r="0">やめる</button>' +
          '<button type="button" class="kn-btn kn-danger" data-r="1">' + esc(okLabel) + '</button></div></div>';
        m.addEventListener('click', function (e) {
          var b = e.target.closest('[data-r]');
          if (!b) return;
          m.remove();
          resolve(b.getAttribute('data-r') === '1');
        });
        document.body.appendChild(m);
      });
    }

    function setBusy(msg) {
      state.busy = msg;
      var o = root.querySelector('.kn-busy');
      if (msg) {
        if (!o) { o = document.createElement('div'); o.className = 'kn-busy'; root.appendChild(o); }
        o.textContent = msg;
      } else if (o) o.remove();
    }

    function load() {
      return api.list().then(function (items) { state.items = items; state.view = 'list'; render(); })
        .catch(function (e) {
          if (e.status === 401) { state.view = 'login'; render(); }
          else { toast(e.message); }
        });
    }

    /* ---------- 画面: ログイン ---------- */
    function viewLogin() {
      return '<section class="kn-login">' +
        '<h1>物件の更新</h1>' +
        '<p>パスワードを入れて「入る」を押してください。</p>' +
        '<form id="kn-login-form">' +
          '<label class="kn-label" for="kn-pw">パスワード</label>' +
          '<input id="kn-pw" class="kn-input" type="password" autocomplete="current-password" required>' +
          '<button class="kn-btn kn-primary kn-wide" type="submit">入る</button>' +
        '</form></section>';
    }

    /* ---------- 画面: 一覧 ---------- */
    function viewList() {
      var pub = state.items.filter(function (p) { return p.published; }).length;
      var cards = state.items.map(function (p) {
        var img = p.photos && p.photos[0] ? '<img src="' + esc(B.photoUrl(p.photos[0], api.base)) + '" alt="">' : '<span>写真なし</span>';
        return '<li class="kn-item' + (p.published ? '' : ' is-off') + '">' +
          '<div class="kn-item-img">' + img + '</div>' +
          '<div class="kn-item-main">' +
            '<span class="kn-badge ' + (p.published ? 'on' : 'off') + '">' + (p.published ? '公開中' : '停止中') + '</span>' +
            '<div class="kn-item-title">' + esc(p.area) + '　' + esc(p.land_type) + '</div>' +
            '<div class="kn-item-sub">' + esc(B.formatPrice(p.price_man)) + '・' + esc(B.buildingShort(p)) + '</div>' +
          '</div>' +
          '<div class="kn-item-btns">' +
            '<button type="button" class="kn-btn kn-ghost" data-act="edit" data-id="' + p.id + '">直す</button>' +
            (p.published
              ? '<button type="button" class="kn-btn kn-stop" data-act="off" data-id="' + p.id + '">公開を止める</button>'
              : '<button type="button" class="kn-btn kn-go" data-act="on" data-id="' + p.id + '">公開する</button>') +
          '</div></li>';
      }).join('');
      return '<header class="kn-head"><h1>物件の更新</h1>' +
          (api.logout ? '<button type="button" class="kn-link" data-act="logout">終わる（ログアウト）</button>' : '') + '</header>' +
        '<button type="button" class="kn-btn kn-primary kn-wide kn-new" data-act="new">＋ 新しい物件を登録する</button>' +
        '<p class="kn-count">登録 ' + state.items.length + '件（公開中 ' + pub + '件）</p>' +
        (state.items.length ? '<ul class="kn-list">' + cards + '</ul>' : '<p class="kn-empty">まだ物件がありません。上の緑のボタンから登録できます。</p>');
    }

    /* ---------- 画面: 入力 ---------- */
    function chips(name, options, current) {
      return '<div class="kn-chips" role="radiogroup">' + options.map(function (o) {
        var v = Array.isArray(o) ? o[0] : o, label = Array.isArray(o) ? o[1] : o;
        var on = String(current) === String(v);
        return '<button type="button" role="radio" aria-checked="' + on + '" class="kn-chip' + (on ? ' is-on' : '') + '" data-chip="' + name + '" data-v="' + esc(v) + '">' + esc(label) + '</button>';
      }).join('') + '</div>';
    }

    function step(n, label, hint, body) {
      return '<fieldset class="kn-step"><legend><span class="kn-num">' + n + '</span>' + label + '</legend>' +
        (hint ? '<p class="kn-hint">' + hint + '</p>' : '') + body + '</fieldset>';
    }

    function viewForm() {
      var d = state.draft;
      var photos = d.photos.map(function (k, i) {
        return '<div class="kn-ph"><img src="' + esc(B.photoUrl(k, api.base)) + '" alt="">' +
          (i === 0 ? '<span class="kn-ph-top">一覧に出る写真</span>' : '<button type="button" class="kn-ph-btn" data-act="ph-first" data-i="' + i + '">これを一番に</button>') +
          '<button type="button" class="kn-ph-x" data-act="ph-del" data-i="' + i + '" aria-label="この写真を外す">×</button></div>';
      }).join('');
      var w = d.building_year ? B.splitWareki(d.building_year) : { era: '昭和', n: '' };
      var n = 1;

      var html = '<header class="kn-head"><h1>' + (d.id ? '物件を直す' : '新しい物件') + '</h1></header>' +
        '<form id="kn-form" novalidate>' +
        step(n++, '写真', '2枚あれば十分です。6枚まで入れられます。',
          '<div class="kn-photos">' + photos + '</div>' +
          (d.photos.length < MAX_PHOTOS
            ? '<label class="kn-btn kn-ghost kn-wide kn-file">写真を選ぶ（あと' + (MAX_PHOTOS - d.photos.length) + '枚）<input type="file" accept="image/*" multiple id="kn-file"></label>'
            : '<p class="kn-hint">6枚入りました。</p>')) +
        step(n++, '場所', '地名まで入れてください。番地は入れません。',
          '<input class="kn-input" id="f-area" value="' + esc(d.area) + '" placeholder="例：〇〇市 △△町">') +
        step(n++, '土地の種類', '', chips('land_type', B.LAND_TYPES, d.land_type)) +
        step(n++, '価格', '空にすると「お問い合わせください」と出ます。',
          '<div class="kn-unit"><input class="kn-input" id="f-price" inputmode="numeric" value="' + esc(d.price_man) + '" placeholder="例：850"><span>万円</span></div>' +
          '<p class="kn-preview" id="p-price">' + esc(d.price_man !== '' ? B.formatPrice(d.price_man) : '') + '</p>') +
        step(n++, '土地の広さ（分かれば）', '',
          '<div class="kn-unit"><input class="kn-input" id="f-land-area" inputmode="decimal" value="' + esc(d.land_area) + '" placeholder="例：330"><span>㎡</span></div>' +
          '<p class="kn-preview" id="p-land-area">' + (d.land_area ? '約' + B.tsubo(d.land_area) + '坪' : '') + '</p>') +
        step(n++, '建物', '', chips('has_building', [[0, '建物なし'], [1, '建物あり']], d.has_building ? 1 : 0) +
          (d.has_building ? '<div class="kn-sub">' +
            '<label class="kn-label">建てた年（分かれば）</label>' +
            '<div class="kn-unit kn-year"><select class="kn-input" id="f-era">' + B.ERAS.map(function (e) {
              return '<option' + (w.era === e.name ? ' selected' : '') + '>' + e.name + '</option>';
            }).join('') + '</select><input class="kn-input" id="f-year" inputmode="numeric" value="' + esc(w.n) + '" placeholder="例：58"><span>年</span></div>' +
            '<p class="kn-preview" id="p-year">' + (d.building_year ? d.building_year + '年・' + B.buildingAge(d.building_year) : '') + '</p>' +
            '<label class="kn-label">構造</label>' + chips('building_structure', B.STRUCTURES, d.building_structure) +
            '<label class="kn-label" for="f-layout">間取り（分かれば）</label>' +
            '<input class="kn-input" id="f-layout" value="' + esc(d.building_layout) + '" placeholder="例：4LDK">' +
            '<label class="kn-label" for="f-barea">建物の広さ（分かれば）</label>' +
            '<div class="kn-unit"><input class="kn-input" id="f-barea" inputmode="decimal" value="' + esc(d.building_area) + '" placeholder="例：100"><span>㎡</span></div>' +
          '</div>' : '')) +
        step(n++, 'ひとこと（なくても可）', '',
          '<textarea class="kn-input" id="f-comment" rows="3" placeholder="例：日当たり良好。駅まで車で5分。">' + esc(d.comment) + '</textarea>') +
        step(n++, 'ホームページに', '', chips('published', [[1, 'すぐ出す'], [0, 'まだ出さない']], d.published ? 1 : 0)) +
        '<div class="kn-actions">' +
          '<button type="submit" class="kn-btn kn-primary kn-wide">保存する</button>' +
          '<button type="button" class="kn-btn kn-ghost kn-wide" data-act="cancel">やめて一覧に戻る</button>' +
        '</div>' +
        (d.id ? '<button type="button" class="kn-link kn-del" data-act="delete">この物件を削除する</button>' : '') +
        '</form>';
      return html;
    }

    function render() {
      var html = state.view === 'login' ? viewLogin()
        : state.view === 'list' ? viewList()
        : state.view === 'form' ? viewForm()
        : '<p class="kn-empty">読み込み中…</p>';
      root.innerHTML = '<div class="kn-wrap">' + html + '</div>';
      if (state.busy) setBusy(state.busy);
    }

    function readYear() {
      var era = root.querySelector('#f-era'), y = root.querySelector('#f-year');
      if (!era || !y) return;
      var n = parseInt(toHalf(y.value), 10);
      state.draft.building_year = n > 0 ? B.fromWareki(era.value, n) : null;
      var p = root.querySelector('#p-year');
      if (p) p.textContent = state.draft.building_year ? state.draft.building_year + '年・' + B.buildingAge(state.draft.building_year) : '';
    }

    function toHalf(s) {
      return String(s || '').replace(/[０-９．]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[,，\s]/g, '');
    }

    /* ---------- 操作 ---------- */
    root.addEventListener('input', function (e) {
      if (state.view !== 'form') return;
      var d = state.draft, t = e.target;
      if (t.id === 'f-area') d.area = t.value;
      else if (t.id === 'f-price') {
        d.price_man = toHalf(t.value);
        root.querySelector('#p-price').textContent = /^\d+$/.test(d.price_man) ? B.formatPrice(d.price_man) : '';
      } else if (t.id === 'f-land-area') {
        d.land_area = toHalf(t.value);
        root.querySelector('#p-land-area').textContent = Number(d.land_area) > 0 ? '約' + B.tsubo(d.land_area) + '坪' : '';
      } else if (t.id === 'f-year' || t.id === 'f-era') readYear();
      else if (t.id === 'f-layout') d.building_layout = t.value;
      else if (t.id === 'f-barea') d.building_area = toHalf(t.value);
      else if (t.id === 'f-comment') d.comment = t.value;
    });

    root.addEventListener('change', function (e) {
      if (e.target.id === 'f-era') readYear();
      if (e.target.id !== 'kn-file') return;
      var files = Array.prototype.slice.call(e.target.files || []);
      var room = MAX_PHOTOS - state.draft.photos.length;
      if (files.length > room) toast('6枚までなので、最初の' + room + '枚だけ入れます');
      files = files.slice(0, room);
      if (!files.length) return;
      setBusy('写真を入れています…');
      files.reduce(function (pr, f) {
        return pr.then(function () {
          return resizeImage(f).then(api.uploadPhoto).then(function (key) { state.draft.photos.push(key); });
        });
      }, Promise.resolve()).catch(function (err) { toast(err.message); })
        .then(function () { setBusy(''); render(); });
    });

    root.addEventListener('submit', function (e) {
      e.preventDefault();
      if (e.target.id === 'kn-login-form') {
        var pw = root.querySelector('#kn-pw').value;
        setBusy('確認しています…');
        api.login(pw).then(function () { setBusy(''); return load(); })
          .catch(function (err) { setBusy(''); toast(err.message || 'パスワードが違います'); });
        return;
      }
      if (e.target.id !== 'kn-form') return;
      var d = state.draft;
      if (!d.area.trim()) return toast('「場所」を入れてください');
      if (!d.land_type) return toast('「土地の種類」を選んでください');
      if (d.price_man !== '' && !/^\d+$/.test(d.price_man)) return toast('価格は数字だけで入れてください');
      if (d.published && !d.photos.length) return toast('ホームページに出すときは写真を1枚以上入れてください');
      var body = {
        area: d.area.trim(), land_type: d.land_type,
        price_man: d.price_man === '' ? null : Number(d.price_man),
        land_area: Number(d.land_area) > 0 ? Number(d.land_area) : null,
        has_building: d.has_building ? 1 : 0,
        building_year: d.has_building ? d.building_year : null,
        building_structure: d.has_building ? d.building_structure : '',
        building_layout: d.has_building ? d.building_layout.trim() : '',
        building_area: d.has_building && Number(d.building_area) > 0 ? Number(d.building_area) : null,
        comment: d.comment.trim(), photos: d.photos, published: d.published ? 1 : 0
      };
      setBusy('保存しています…');
      (d.id ? api.update(d.id, body) : api.create(body)).then(function () {
        setBusy('');
        toast(body.published ? '保存しました。ホームページに出ています。' : '保存しました（まだホームページには出ていません）');
        state.draft = null;
        return load().then(function () { window.scrollTo(0, 0); });
      }).catch(function (err) { setBusy(''); toast(err.message); });
    });

    root.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-chip]');
      if (chip && state.draft) {
        var name = chip.getAttribute('data-chip'), v = chip.getAttribute('data-v');
        state.draft[name] = (name === 'has_building' || name === 'published') ? Number(v) : v;
        var y = window.scrollY;
        render();
        window.scrollTo(0, y);
        return;
      }
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act');
      var id = Number(b.getAttribute('data-id'));
      var item = state.items.filter(function (p) { return p.id === id; })[0];

      if (act === 'new') { state.draft = emptyDraft(); state.view = 'form'; render(); window.scrollTo(0, 0); }
      else if (act === 'edit' && item) {
        state.draft = Object.assign(emptyDraft(), JSON.parse(JSON.stringify(item)));
        ['price_man', 'land_area', 'building_area'].forEach(function (k) { if (state.draft[k] == null) state.draft[k] = ''; });
        ['building_structure', 'building_layout', 'comment'].forEach(function (k) { if (state.draft[k] == null) state.draft[k] = ''; });
        state.view = 'form'; render(); window.scrollTo(0, 0);
      }
      else if (act === 'cancel') { state.draft = null; state.view = 'list'; render(); window.scrollTo(0, 0); }
      else if (act === 'off' || act === 'on') {
        setBusy(act === 'off' ? '公開を止めています…' : '公開しています…');
        api.setPublished(id, act === 'on').then(function () {
          setBusy('');
          toast(act === 'off' ? 'ホームページから外しました（データは残っています）' : 'ホームページに出しました');
          return load();
        }).catch(function (err) { setBusy(''); toast(err.message); });
      }
      else if (act === 'ph-del') { state.draft.photos.splice(Number(b.getAttribute('data-i')), 1); render(); }
      else if (act === 'ph-first') {
        var i = Number(b.getAttribute('data-i'));
        var k = state.draft.photos.splice(i, 1)[0];
        state.draft.photos.unshift(k); render();
      }
      else if (act === 'delete') {
        ask('この物件を削除しますか？\n元に戻せません。\n\nしばらく出したくないだけなら「公開を止める」を使ってください。', '削除する').then(function (ok) {
          if (!ok) return;
          setBusy('削除しています…');
          api.remove(state.draft.id).then(function () {
            setBusy(''); toast('削除しました'); state.draft = null; return load();
          }).catch(function (err) { setBusy(''); toast(err.message); });
        });
      }
      else if (act === 'logout') {
        api.logout().then(function () { state.view = 'login'; render(); });
      }
    });

    render();
    api.me().then(function (ok) {
      if (ok) load(); else { state.view = 'login'; render(); }
    });
  }

  window.AdminApp = { mount: mount, httpApi: httpApi, resizeImage: resizeImage };
})();
