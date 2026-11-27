/*
  ホームページ側：物件を自動で表示する
  使い方（HTMLの好きな場所に）:
    一覧  <div id="bukken-list"></div>          （data-limit="6" で件数を絞れる）
    詳細  <div id="bukken-detail"></div>        （bukken.html?id=番号 で開く）
  そのあとに:
    <script src="js/bukken-common.js"></script>
    <script src="js/bukken.js"></script>
  サイトをレンタルサーバーに置く場合は、上の2行より前に
    <script>window.BUKKEN_API_BASE = 'https://（CloudflareのURL）';</script>
*/
(function () {
  'use strict';
  var B = window.Bukken;
  var esc = B.esc;

  function card(p, href, base) {
    var img = p.photos && p.photos[0]
      ? '<img src="' + esc(B.photoUrl(p.photos[0], base)) + '" alt="" loading="lazy">'
      : '<div class="bk-noimg">写真準備中</div>';
    return '<a class="bk-card" href="' + esc(href) + '" data-id="' + esc(p.id) + '">' +
      '<div class="bk-thumb">' + img + (B.isNew(p) ? '<span class="bk-new">新着</span>' : '') + '</div>' +
      '<div class="bk-body">' +
        '<div class="bk-type">' + esc(p.land_type) + '<span>' + esc(B.buildingShort(p)) + '</span></div>' +
        '<div class="bk-area">' + esc(p.area) + '</div>' +
        '<div class="bk-price">' + esc(B.formatPrice(p.price_man)) + '</div>' +
        (p.land_area ? '<div class="bk-size">土地 ' + esc(B.formatArea(p.land_area)) + '</div>' : '') +
      '</div></a>';
  }

  function renderList(el, items, opts) {
    opts = opts || {};
    var linkFor = opts.linkFor || function (p) { return 'bukken.html?id=' + p.id; };
    if (!items.length) {
      el.innerHTML = '<p class="bk-empty">ただいま掲載中の物件はありません。お気軽にお問い合わせください。</p>';
      return;
    }
    el.innerHTML = '<div class="bk-grid">' + items.map(function (p) { return card(p, linkFor(p), opts.base); }).join('') + '</div>';
  }

  function renderDetail(el, p, opts) {
    opts = opts || {};
    var base = opts.base;
    var photos = p.photos || [];
    var rows = [
      ['所在地', p.area],
      ['土地の種類', p.land_type],
      ['価格', B.formatPrice(p.price_man)]
    ];
    if (p.land_area) rows.push(['土地の広さ', B.formatArea(p.land_area)]);
    rows.push(['建物', p.has_building ? 'あり' : 'なし（土地のみ）']);
    rows = rows.concat(B.buildingLines(p));

    var gallery = photos.length
      ? '<div class="bk-main"><img id="bk-main-img" src="' + esc(B.photoUrl(photos[0], base)) + '" alt=""></div>' +
        (photos.length > 1 ? '<div class="bk-thumbs">' + photos.map(function (k, i) {
          return '<button type="button" class="bk-th' + (i === 0 ? ' is-on' : '') + '" data-src="' + esc(B.photoUrl(k, base)) + '" aria-label="写真' + (i + 1) + '"><img src="' + esc(B.photoUrl(k, base)) + '" alt=""></button>';
        }).join('') + '</div>' : '')
      : '<div class="bk-main bk-noimg">写真準備中</div>';

    el.innerHTML =
      '<article class="bk-detail">' +
        (opts.backHtml || '') +
        '<h1 class="bk-title">' + esc(B.title(p)) + '</h1>' +
        '<p class="bk-bigprice">' + esc(B.formatPrice(p.price_man)) + '</p>' +
        '<div class="bk-gallery">' + gallery + '</div>' +
        (p.comment ? '<p class="bk-comment">' + esc(p.comment).replace(/\n/g, '<br>') + '</p>' : '') +
        '<table class="bk-table"><tbody>' + rows.map(function (r) {
          return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<p class="bk-updated">掲載日 ' + esc(B.formatDate(p.created_at)) + '</p>' +
      '</article>';

    el.addEventListener('click', function (e) {
      var b = e.target.closest('.bk-th');
      if (!b) return;
      el.querySelector('#bk-main-img').src = b.getAttribute('data-src');
      el.querySelectorAll('.bk-th').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    });
  }

  function auto() {
    var base = window.BUKKEN_API_BASE || '';
    var list = document.getElementById('bukken-list');
    var detail = document.getElementById('bukken-detail');

    if (list) {
      list.innerHTML = '<p class="bk-empty">読み込み中…</p>';
      fetch(base + '/api/properties').then(function (r) { return r.json(); }).then(function (d) {
        var items = d.items || [];
        var limit = Number(list.getAttribute('data-limit')) || 0;
        if (limit) items = items.slice(0, limit);
        renderList(list, items, { base: base });
      }).catch(function () {
        list.innerHTML = '<p class="bk-empty">物件情報を読み込めませんでした。時間をおいてもう一度お試しください。</p>';
      });
    }

    if (detail) {
      var id = new URLSearchParams(location.search).get('id');
      if (!id) { detail.innerHTML = '<p class="bk-empty">物件が見つかりません。</p>'; return; }
      fetch(base + '/api/properties/' + encodeURIComponent(id)).then(function (r) {
        if (!r.ok) throw new Error('not found');
        return r.json();
      }).then(function (d) {
        document.title = B.title(d.item) + '｜' + document.title;
        renderDetail(detail, d.item, { base: base });
      }).catch(function () {
        detail.innerHTML = '<p class="bk-empty">この物件は掲載を終了したか、見つかりませんでした。</p>';
      });
    }
  }

  window.BukkenView = { renderList: renderList, renderDetail: renderDetail };
  if (!window.BUKKEN_NO_AUTO) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
    else auto();
  }
})();
