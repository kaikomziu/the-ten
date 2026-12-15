/* THE TEN — 管理者の一覧（Ver.3.6）
 *
 * 保存されている持ち物をそのまま見せると読みにくく、しかも古いプレイヤーの
 * データには後の版で足した項目（二つ名、タワー、ランク戦のレートなど）が無い。
 * ここで「欠けていても落ちない形」に整えてから画面に渡す。
 *
 * 通信も DOM も触らない純粋な関数なので、欠けたデータで検証できる。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }


  /** 持ち物の生データを、一覧に出す形に整える */
  function summarize(uid, v) {
    v = v || {};
    var cards = v.cards && typeof v.cards === 'object' ? v.cards : {};
    var total = 0, kinds = 0;
    Object.keys(cards).forEach(function (id) {
      var n = num(cards[id]);
      if (n > 0) { total += n; kinds += 1; }   // 売って 0 になったもの（Ver.3.5）は数えない
    });
    var ranked = num(v.rankedMatches);
    // ランク戦のレートは rankedRating。ランク戦をしていない人には意味のある値が無い。
    var rate = typeof v.rankedRating === 'number' ? v.rankedRating
      : typeof v.rating === 'number' ? v.rating : null;
    return {
      uid: uid,
      name: v.name || '（名前なし）',
      title: TT.Titles.equippedFrom(v),
      wins: num(v.wins), losses: num(v.losses), draws: num(v.draws),
      cardsTotal: total, cardsKinds: kinds,
      diamonds: num(v.diamonds),
      rating: ranked > 0 ? rate : null,
      rankedMatches: ranked,
      towerCleared: num(v.towerCleared),
      lastSeenAt: num(v.lastSeenAt)
    };
  }

  /** 名前かIDの一部で絞り込む。大文字小文字は区別しない。 */
  function filter(rows, word) {
    word = String(word || '').trim().toLowerCase();
    if (!word) return rows;
    return rows.filter(function (r) {
      return r.name.toLowerCase().indexOf(word) >= 0 || r.uid.toLowerCase().indexOf(word) >= 0;
    });
  }

  /** フレンドの組から、その人の相手だけを取り出す */
  function friendsOf(uid, links) {
    var out = [];
    (links || []).forEach(function (l) {
      var members = Array.isArray(l.members) ? l.members : [];
      if (members.indexOf(uid) < 0) return;
      var other = members.filter(function (u) { return u !== uid; })[0];
      if (!other) return;
      out.push({ uid: other, name: (l.names || {})[other] || '（名前なし）' });
    });
    return out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  }

  TT.Admin = { summarize: summarize, filter: filter, friendsOf: friendsOf };

})(typeof window !== 'undefined' ? window : globalThis);
