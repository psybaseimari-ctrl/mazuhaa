/* 物件データの表示用の共通関数（ホームページと更新アプリの両方で使う） */
(function (g) {
  'use strict';

  var ERAS = [
    { name: '令和', start: 2019 },
    { name: '平成', start: 1989 },
    { name: '昭和', start: 1926 }
  ];

  // 選べる「土地の種類」。ここを書き換えれば選択肢が変わる
  var LAND_TYPES = ['宅地', '田', '畑', '山林', '雑種地', 'その他'];
  var STRUCTURES = ['木造', '軽量鉄骨', '鉄骨', '鉄筋コンクリート', 'その他'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toWareki(y) {
    y = Number(y);
    for (var i = 0; i < ERAS.length; i++) {
      if (y >= ERAS[i].start) {
        var n = y - ERAS[i].start + 1;
        return ERAS[i].name + (n === 1 ? '元' : n) + '年';
      }
    }
    return y + '年';
  }

  function fromWareki(era, n) {
    for (var i = 0; i < ERAS.length; i++) {
      if (ERAS[i].name === era) return ERAS[i].start + Number(n) - 1;
    }
    return null;
  }

  function splitWareki(y) {
    y = Number(y);
    for (var i = 0; i < ERAS.length; i++) {
      if (y >= ERAS[i].start) return { era: ERAS[i].name, n: y - ERAS[i].start + 1 };
    }
    return { era: '昭和', n: '' };
  }

  function formatPrice(man) {
    if (man === null || man === undefined || man === '') return 'お問い合わせください';
    man = Number(man);
    var oku = Math.floor(man / 10000);
    var rest = man % 10000;
    var s = '';
    if (oku) s += oku + '億';
    if (rest) s += rest.toLocaleString('ja-JP') + '万';
    if (!s) s = '0万';
    return s + '円';
  }

  function tsubo(m2) { return Math.round(Number(m2) * 0.3025 * 10) / 10; }

  function formatArea(m2) {
    if (!m2) return '';
    return Number(m2).toLocaleString('ja-JP') + '㎡（約' + tsubo(m2).toLocaleString('ja-JP') + '坪）';
  }

  function buildingAge(y) {
    var a = new Date().getFullYear() - Number(y);
    return a <= 0 ? '新築' : '築' + a + '年';
  }

  function buildingLines(p) {
    if (!p.has_building) return [];
    var rows = [];
    if (p.building_year) rows.push(['建てた年', buildingAge(p.building_year) + '（' + p.building_year + '年・' + toWareki(p.building_year) + '）']);
    if (p.building_structure) rows.push(['構造', p.building_structure]);
    if (p.building_layout) rows.push(['間取り', p.building_layout]);
    if (p.building_area) rows.push(['建物の広さ', formatArea(p.building_area)]);
    return rows;
  }

  function buildingShort(p) {
    if (!p.has_building) return '土地のみ';
    var parts = ['建物あり'];
    if (p.building_year) parts.push(buildingAge(p.building_year));
    if (p.building_layout) parts.push(p.building_layout);
    return parts.join('・');
  }

  function title(p) {
    return p.area + 'の' + p.land_type + (p.has_building ? '（建物付き）' : '');
  }

  function parseDate(s) {
    if (!s) return null;
    var t = Date.parse(String(s).replace(' ', 'T') + (/[zZ+]/.test(s) ? '' : 'Z'));
    return isNaN(t) ? null : new Date(t);
  }

  function isNew(p, days) {
    var d = parseDate(p.created_at);
    if (!d) return false;
    return (Date.now() - d.getTime()) < (days || 14) * 86400000;
  }

  function formatDate(s) {
    var d = parseDate(s);
    if (!d) return '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function photoUrl(key, base) {
    if (/^(data:|blob:|https?:)/.test(key)) return key;
    return (base || '') + '/photos/' + encodeURIComponent(key);
  }

  g.Bukken = {
    LAND_TYPES: LAND_TYPES, STRUCTURES: STRUCTURES, ERAS: ERAS,
    esc: esc, toWareki: toWareki, fromWareki: fromWareki, splitWareki: splitWareki,
    formatPrice: formatPrice, tsubo: tsubo, formatArea: formatArea,
    buildingAge: buildingAge, buildingLines: buildingLines, buildingShort: buildingShort,
    title: title, isNew: isNew, formatDate: formatDate, photoUrl: photoUrl
  };
})(window);
