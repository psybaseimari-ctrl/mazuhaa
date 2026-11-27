# 不動産サイト＋物件更新アプリ（試作）

HTMLで作ったホームページに「物件の枠」を作っておき、その中身を更新アプリ（`/admin/`）から入れる仕組みです。
物件のデータ（D1）と写真（KV）は Cloudflare に保存されます。PHP は使いません。カードの登録なしで動きます。

## できること
- 写真（1〜6枚）・場所（地名まで）・土地の種類・価格・土地の広さ・建物の情報・ひとことを登録
- 「公開を止める」「公開する」をボタン1つで切り替え（停止してもデータは残る）
- 保存すると、ホームページにすぐ反映
- 登録から14日以内の物件には「新着」の印が付く
- スマホで撮った大きな写真は、送る前に自動で小さくする

## フォルダの中身
```
public/              ← ホームページ（ここは自由に作り替えてよい）
  index.html         トップページ（物件一覧の枠 <div id="bukken-list"> がある）
  bukken.html        物件の詳細ページ（bukken.html?id=番号）
  admin/index.html   更新アプリ
  css/ js/           見た目とプログラム
src/index.js         Cloudflare で動くプログラム（保存・読み出し・ログイン）
schema.sql           データの表の作り方
wrangler.jsonc       Cloudflare の設定
```

## 今あるHTMLに物件一覧を入れるには
好きな場所に次を入れるだけです。
```html
<link rel="stylesheet" href="css/bukken.css">
<div id="bukken-list" data-limit="6"></div>
<script src="js/bukken-common.js"></script>
<script src="js/bukken.js"></script>
```

## 公開までの手順（最初の1回だけ）
データ（D1）と写真（KV）の置き場所、データの表は、初回の公開時に自動で作られます。

**GitHub から公開する場合（おすすめ）**
1. Cloudflare の「Workers & Pages」→「作成」→「リポジトリをインポート」でこのリポジトリを選ぶ（名前は `wrangler.jsonc` の `name` と同じ `mazuhaa`）
2. 公開された Worker の「設定 → 変数とシークレット」で、種類「シークレット」として次の2つを追加
   - `ADMIN_PASSWORD` … 更新アプリのパスワード
   - `SESSION_SECRET` … 40文字くらいの、でたらめな英数字
3. 以後は GitHub に push するたびに自動で公開されます

**パソコンから公開する場合**
Node.js を入れて、このフォルダで `npm install` → `npx wrangler login` → `npx wrangler secret put ADMIN_PASSWORD` → `npx wrangler secret put SESSION_SECRET` → `npm run deploy`

`https://mazuhaa.〇〇.workers.dev` がホームページ、末尾に `/admin/` を付けたものが更新アプリです。

## 独自ドメインにする
Cloudflare の管理画面で、この Worker の「設定 → ドメインとルート」から独自ドメインを追加します。
メールはレンタルサーバーのまま使えます（ドメインの MX レコードをレンタルサーバー向けにしておく）。

## ホームページのHTMLをレンタルサーバーに置く場合
1. `public` の中身（`admin` フォルダは除く）をレンタルサーバーにアップロード
2. `index.html` と `bukken.html` の `window.BUKKEN_API_BASE` の行の `//` を消し、Cloudflare の URL を入れる
3. `wrangler.jsonc` の `ALLOWED_ORIGIN` にホームページの URL（例 `https://example.co.jp`）を入れて `npm run deploy`

更新アプリは Cloudflare 側（`https://〇〇.workers.dev/admin/`）を使います。

## よくある変更
- 土地の種類や構造の選択肢 … `public/js/bukken-common.js` の `LAND_TYPES` `STRUCTURES`
- 「新着」の日数 … `public/js/bukken-common.js` の `isNew`（初期は14日）
- 写真の上限 … `public/js/admin.js` と `src/index.js` の `MAX_PHOTOS`
- パスワードを変える … Cloudflare の「設定 → 変数とシークレット」で `ADMIN_PASSWORD` を書き換える

## 費用の目安
小さな会社のサイトなら、Cloudflare の無料の範囲（Workers・D1・KV）で収まります。写真は1枚200KB前後に縮めて保存するので、無料枠（1GB）で数千枚入ります。KV の無料枠は書き込みが1日1,000回までですが、物件の登録には十分です。
