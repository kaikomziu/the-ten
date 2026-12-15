/* THE TEN — みんなのデッキの保存先（Ver.3.7）
 *
 * 見せ合うための機能なのでオンライン専用。ローカルの置き場は検証用で、
 * 画面の流れを1台で確かめるためだけに使う。
 *
 * いいねはトランザクションで付け外しする。2人が同時に押したとき、
 * 読んでから書くまでの間に相手の分が挟まると片方が消えてしまうため。
 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var KEY = 'theten:sharedDecks';
  var PAGE = 50;

  function newId() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------------- 検証用：このブラウザだけ ---------------- */

  function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function write(all) { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {} }
  function values() { var a = read(); return Object.keys(a).map(function (k) { return a[k]; }); }

  var LocalStore = {
    shared: false,
    async list(mode, uid) {
      var rows = values();
      if (mode === 'mine') rows = rows.filter(function (p) { return p.authorUid === uid; });
      return TT.SharedDecks.sort(rows, mode === 'likes' ? 'likes' : 'new').slice(0, PAGE);
    },
    async publish(post) { var a = read(); a[post.id] = post; write(a); },
    async remove(id) { var a = read(); delete a[id]; write(a); },
    async toggleLike(id, uid) {
      var a = read();
      if (!a[id]) throw new Error('その投稿は見つかりませんでした');
      a[id] = TT.SharedDecks.toggleLike(a[id], uid);
      write(a);
      return a[id];
    }
  };

  /* ---------------- 本番：Firestore ---------------- */

  function firestoreStore() {
    var col = TT.Online.db.collection('sharedDecks');
    return {
      shared: true,
      /* 並べ替えはどれも1つの項目だけで行う。複合インデックスの追加が要らない。
         「自分の投稿」は絞り込みだけサーバーに任せ、並べ替えは手元で行う。 */
      async list(mode, uid) {
        var q;
        if (mode === 'mine') q = col.where('authorUid', '==', uid).limit(PAGE);
        else if (mode === 'likes') q = col.orderBy('likeCount', 'desc').limit(PAGE);
        else q = col.orderBy('createdAt', 'desc').limit(PAGE);
        var snap = await q.get();
        var rows = snap.docs.map(function (d) { return d.data(); });
        return TT.SharedDecks.sort(rows, mode === 'likes' ? 'likes' : 'new');
      },
      async publish(post) { await col.doc(post.id).set(post); },
      async remove(id) { await col.doc(id).delete(); },
      async toggleLike(id, uid) {
        var ref = col.doc(id);
        return await TT.Online.db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          if (!snap.exists) throw new Error('その投稿は見つかりませんでした');
          var next = TT.SharedDecks.toggleLike(snap.data(), uid);
          // いいねの2項目だけを書く。規則もこの2項目以外の書き換えを禁じている。
          tx.update(ref, { likedBy: next.likedBy, likeCount: next.likeCount });
          return next;
        });
      }
    };
  }

  var cached = null;

  TT.SharedDeckStore = {
    newId: newId,
    /** オンラインでなければ null */
    get: function () {
      if (TT.SharedDeckStore._testLocal) return LocalStore;
      if (TT.Online && TT.Online.ready && TT.Online.db) {
        if (!cached) cached = firestoreStore();
        return cached;
      }
      return null;
    },
    _testLocal: false
  };

})(typeof window !== 'undefined' ? window : globalThis);
