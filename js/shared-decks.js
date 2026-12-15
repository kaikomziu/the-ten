/* THE TEN — みんなのデッキ（Ver.3.7）
 *
 * 決まりごとだけを置く。通信も DOM も触らず、引数を書き換えない
 * （Firestore のトランザクションは同じ処理をやり直しうるため）。
 *
 * 決めたこと
 *   ・公開できるのは規則を満たす完成したデッキだけ。こうしておくと、
 *     コピーする側は「規則違反のデッキを掴む」心配をしなくてよい。
 *   ・コピーは持っていないカードがあっても行える。持っていなければ使えないが、
 *     レシピとして手元に置けるほうが役に立つ。足りない分はコピー前に見せる。
 *   ・いいねは1人1回。もう一度押すと取り消す。自分の投稿にはできない。
 *     「押した回数」をそのまま数えると、連打で数字に意味がなくなる。
 *   ・誰がいいねしたかは投稿そのものに持たせる（likedBy）。こうすると
 *     「自分が押したか」を投稿1件の読み取りだけで判定できる。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var TITLE_MAX = 24;
  var DESC_MAX = 200;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function validatePost(o) {
    var errors = [];
    var title = String(o.title || '').trim();
    var desc = String(o.description || '').trim();
    if (!title) errors.push('タイトルを入れてください');
    if (title.length > TITLE_MAX) errors.push('タイトルは ' + TITLE_MAX + ' 文字までです');
    if (desc.length > DESC_MAX) errors.push('説明は ' + DESC_MAX + ' 文字までです');
    // 持ち物は見ない（公開するのは組み方）。規則だけを確かめる。
    var v = TT.validateDeck(o.cards || []);
    if (!v.ok) errors.push('公開できるのは完成したデッキだけです（' + v.errors[0] + '）');
    return { ok: errors.length === 0, errors: errors };
  }

  function makePost(o, now) {
    var v = validatePost(o);
    if (!v.ok) throw new Error(v.errors[0]);
    return {
      id: o.id,
      authorUid: o.authorUid,
      authorName: o.authorName,
      // 二つ名は投稿した時点のものを写しておく。一覧を出すたびに
      // 投稿者全員の持ち物を読みに行かずに済む。
      authorTitle: o.authorTitle ? { id: o.authorTitle.id, text: o.authorTitle.text } : null,
      title: String(o.title).trim(),
      description: String(o.description || '').trim(),
      cards: o.cards.slice(),
      createdAt: now,
      likedBy: [],
      likeCount: 0
    };
  }

  /** コピーする前に、足りないカードを数える。コピー自体は止めない。 */
  function copyPlan(cards, owned) {
    owned = owned || {};
    var need = {};
    cards.forEach(function (id) { need[id] = (need[id] || 0) + 1; });
    var missing = [];
    Object.keys(need).forEach(function (id) {
      var have = owned[id] || 0;
      if (need[id] > have) {
        missing.push({ cardId: id, name: TT.CARDS[id] ? TT.CARDS[id].name : id, need: need[id], have: have });
      }
    });
    missing.sort(function (a, b) { return TT.CARDS[a.cardId].value - TT.CARDS[b.cardId].value; });
    return { ok: missing.length === 0, missing: missing };
  }

  /** いいねを付ける／外す。数は必ず「押している人の数」と一致させる。 */
  function toggleLike(post, uid) {
    if (!uid) throw new Error('いいねにはオンライン接続が必要です');
    if (post.authorUid === uid) throw new Error('自分の投稿にはいいねできません');
    var p = clone(post);
    var list = Array.isArray(p.likedBy) ? p.likedBy : [];
    var i = list.indexOf(uid);
    if (i >= 0) list.splice(i, 1); else list.push(uid);
    p.likedBy = list;
    p.likeCount = list.length;
    return p;
  }

  function likedBy(post, uid) {
    return !!uid && Array.isArray(post.likedBy) && post.likedBy.indexOf(uid) >= 0;
  }

  /** 'new' 新着順 / 'likes' いいね順（同数なら新しい順） */
  function sort(posts, mode) {
    var out = posts.slice();
    out.sort(function (a, b) {
      if (mode === 'likes' && (b.likeCount || 0) !== (a.likeCount || 0)) {
        return (b.likeCount || 0) - (a.likeCount || 0);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return out;
  }

  TT.SharedDecks = {
    TITLE_MAX: TITLE_MAX,
    DESC_MAX: DESC_MAX,
    validatePost: validatePost,
    makePost: makePost,
    copyPlan: copyPlan,
    toggleLike: toggleLike,
    likedBy: likedBy,
    sort: sort
  };

})(typeof window !== 'undefined' ? window : globalThis);
