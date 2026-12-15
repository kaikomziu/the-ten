/* THE TEN — 掲示板の保存先（Ver.3.10、Ver.3.11 でスレッド対応）
 *
 * みんなで書き込む場所なのでオンライン専用。ローカルの置き場は検証用。
 *
 * 置き場
 *   board                          … 「最初の会話」の書き込み（Ver.3.10 までの書き込みそのまま）
 *   boardThreads/{id}              … 立てたスレッド（題名・書き込み数・最後に書かれた時刻）
 *   boardThreads/{id}/posts/{pid}  … そのスレッドの書き込み
 *
 * 書き込み数は、書き込みを作る・消すのと同じまとめ書き（batch）の中でだけ動かす。
 * 規則もそれを確かめる（数だけを勝手に減らして、話し中のスレッドを消せるように
 * することはできない）。どの読み取りも並べ替えは1つの項目だけなので、
 * 複合インデックスを作る必要は無い。
 *
 * 新しい書き込みやスレッドは onSnapshot で受け取り、画面を離れたら止める。
 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var PAGE = 50;
  var FIRST = 'first';

  function newId() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }
  function newest(a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }

  /* ---------------- 検証用：このブラウザだけ ---------------- */

  var KEY = 'theten:board', TKEY = 'theten:boardThreads';
  var postWatchers = [], threadWatchers = [];
  function rd(k) { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { return {}; } }
  function wr(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // 「最初の会話」は board に、ほかは boardThreads の中の posts に
  function postsOf(tid) {
    if (tid === FIRST) return rd(KEY);
    var t = rd(TKEY)[tid]; return (t && t._posts) || {};
  }
  function savePosts(tid, posts) {
    if (tid === FIRST) return wr(KEY, posts);
    var all = rd(TKEY); if (all[tid]) { all[tid]._posts = posts; wr(TKEY, all); }
  }
  function threadList() {
    var all = rd(TKEY);
    return Object.keys(all).map(function (k) { var t = Object.assign({}, all[k]); delete t._posts; return t; });
  }
  function latestPosts(tid) {
    var ps = postsOf(tid);
    return Object.keys(ps).map(function (k) { return ps[k]; }).sort(newest).slice(0, PAGE);
  }
  function notifyPosts(tid) { postWatchers.forEach(function (w) { if (w.tid === tid) w.fn(latestPosts(tid)); }); }
  function notifyThreads() { var l = threadList(); threadWatchers.forEach(function (fn) { fn(l); }); }

  var LocalStore = {
    shared: false,
    watchThreads: function (fn) {
      threadWatchers.push(fn); fn(threadList());
      return function () { threadWatchers = threadWatchers.filter(function (w) { return w !== fn; }); };
    },
    async firstStats() {
      var ps = postsOf(FIRST), keys = Object.keys(ps);
      var last = keys.reduce(function (m, k) { return Math.max(m, ps[k].createdAt || 0); }, 0);
      return { postCount: keys.length, lastPostAt: last || null };
    },
    watchPosts: function (tid, fn) {
      var w = { tid: tid, fn: fn }; postWatchers.push(w); fn(latestPosts(tid));
      return function () { postWatchers = postWatchers.filter(function (x) { return x !== w; }); };
    },
    async post(tid, p) {
      var ps = postsOf(tid); ps[p.id] = p; savePosts(tid, ps);
      if (tid !== FIRST) {
        var all = rd(TKEY); all[tid].postCount += 1; all[tid].lastPostAt = p.createdAt; wr(TKEY, all);
        notifyThreads();
      }
      notifyPosts(tid);
    },
    async remove(tid, pid) {
      var ps = postsOf(tid); if (!ps[pid]) return; delete ps[pid]; savePosts(tid, ps);
      if (tid !== FIRST) {
        var all = rd(TKEY); all[tid].postCount = Math.max(0, all[tid].postCount - 1); wr(TKEY, all);
        notifyThreads();
      }
      notifyPosts(tid);
    },
    async createThread(t, first) {
      var all = rd(TKEY); var rec = Object.assign({}, t); rec._posts = {}; rec._posts[first.id] = first;
      all[t.id] = rec; wr(TKEY, all); notifyThreads();
    },
    async removeThread(tid) { var all = rd(TKEY); delete all[tid]; wr(TKEY, all); notifyThreads(); }
  };

  /* ---------------- 本番：Firestore ---------------- */

  function firestoreStore() {
    var db = TT.Online.db;
    var board = db.collection('board');
    var threads = db.collection('boardThreads');
    var inc = function (n) { return firebase.firestore.FieldValue.increment(n); };
    var postsCol = function (tid) { return tid === FIRST ? board : threads.doc(tid).collection('posts'); };
    return {
      shared: true,
      watchThreads: function (fn, onError) {
        return threads.orderBy('lastPostAt', 'desc').limit(PAGE).onSnapshot(function (snap) {
          fn(snap.docs.map(function (d) { return d.data(); }));
        }, function (e) { if (onError) onError(e); });
      },
      /** 「最初の会話」の数と最終書き込み。数は count() の集計なら全件を読まずに済む */
      async firstStats() {
        var n = null;
        try { if (typeof board.count === 'function') n = (await board.count().get()).data().count; } catch (e) {}
        var last = await board.orderBy('createdAt', 'desc').limit(1).get();
        return { postCount: n, lastPostAt: last.empty ? null : last.docs[0].data().createdAt };
      },
      watchPosts: function (tid, fn, onError) {
        return postsCol(tid).orderBy('createdAt', 'desc').limit(PAGE).onSnapshot(function (snap) {
          fn(snap.docs.map(function (d) { return d.data(); }));
        }, function (e) { if (onError) onError(e); });
      },
      async post(tid, p) {
        if (tid === FIRST) return board.doc(p.id).set(p);
        var batch = db.batch();
        batch.set(postsCol(tid).doc(p.id), p);
        batch.update(threads.doc(tid), { lastPostAt: p.createdAt, postCount: inc(1), lastChangedPostId: p.id });
        await batch.commit();
      },
      async remove(tid, pid) {
        if (tid === FIRST) return board.doc(pid).delete();
        var batch = db.batch();
        batch.delete(postsCol(tid).doc(pid));
        batch.update(threads.doc(tid), { postCount: inc(-1), lastChangedPostId: pid });
        await batch.commit();
      },
      /** スレッドは最初の書き込みと一緒に立てる（規則もそれを求める） */
      async createThread(t, first) {
        var batch = db.batch();
        batch.set(threads.doc(t.id), Object.assign({}, t, { lastChangedPostId: first.id }));
        batch.set(postsCol(t.id).doc(first.id), first);
        await batch.commit();
      },
      async removeThread(tid) { await threads.doc(tid).delete(); }
    };
  }

  var cached = null;

  TT.BoardStore = {
    newId: newId,
    PAGE: PAGE,
    get: function () {
      if (TT.BoardStore._testLocal) return LocalStore;
      if (TT.Online && TT.Online.ready && TT.Online.db) {
        if (!cached) cached = firestoreStore();
        return cached;
      }
      return null;
    },
    _testLocal: false
  };

})(typeof window !== 'undefined' ? window : globalThis);
