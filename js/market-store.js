/* THE TEN — カード売買の保存先（Ver.3.5）
 *
 * 売買はほかのプレイヤーがいて初めて成り立つので、オンライン専用にしている。
 * オフラインで出品を許すと、誰にも買われない場所へカードを預けるだけになる。
 *
 * Firestore では、出品の書き換えと「自分の持ち物」の書き換えを
 * 1つのトランザクションにまとめる。途中で落ちても「カードは引かれたのに
 * 出品されていない」「代金は払ったのにカードが来ない」が起きない。
 *
 * 持ち物は update で書く（merge では書かない）。merge は入れ子の項目を
 * 消せないので、0 にしたつもりの枚数が残ることがある。update なら
 * cards / cardsByRarity をまるごと置き換える。
 *
 * ローカルの置き場は検証用。画面の流れを1台で確かめるためだけに使う。
 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var KEY = 'theten:market';
  var MARKET_FIELDS = ['diamonds', 'cards', 'cardsByRarity'];

  function newId() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }

  function pick(data) {
    var out = {};
    MARKET_FIELDS.forEach(function (k) { out[k] = data[k]; });
    return out;
  }

  function byNewest(a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }

  /* ---------------- 検証用：このブラウザだけ ---------------- */

  var LocalStore = {
    shared: false,
    async open() {
      return values().filter(function (l) { return l.status === 'open'; }).sort(byNewest);
    },
    async mine(uid) {
      return values().filter(function (l) { return l.sellerUid === uid; }).sort(byNewest);
    },
    async create(listing) { var all = read(); all[listing.id] = listing; write(all); },
    /** fn(listing) → { data, listing }。ローカルは競合しないので読んで書くだけ。 */
    async mutate(id, fn) {
      var all = read();
      if (!all[id]) throw new Error('その出品は見つかりませんでした');
      var res = fn(all[id]);
      all[id] = res.listing;
      write(all);
      return res;
    }
  };
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; }
  }
  function write(all) { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {} }
  function values() { var all = read(); return Object.keys(all).map(function (k) { return all[k]; }); }

  /* ---------------- 本番：Firestore ---------------- */

  function firestoreStore() {
    var db = TT.Online.db;
    var col = db.collection('market');
    var userRef = function () { return db.collection('users').doc(TT.Online.uid); };
    return {
      shared: true,
      async open() {
        var snap = await col.where('status', '==', 'open').limit(100).get();
        return snap.docs.map(function (d) { return d.data(); }).sort(byNewest);
      },
      async mine(uid) {
        var snap = await col.where('sellerUid', '==', uid).limit(100).get();
        return snap.docs.map(function (d) { return d.data(); }).sort(byNewest);
      },
      /** 出品と、カードを預けたあとの自分の持ち物を同時に書く */
      async create(listing, dataAfter) {
        var batch = db.batch();
        batch.set(col.doc(listing.id), listing);
        batch.update(userRef(), pick(dataAfter));
        await batch.commit();
      },
      /**
       * 買う・取り下げる・代金を受け取る。どれも「出品を読んで、決まりに
       * 照らして、出品と自分の持ち物を書く」の形なので1つにまとめてある。
       * fn は純粋な関数（TT.Market の各処理）なので、やり直されても安全。
       */
      async mutate(id, fn) {
        var ref = col.doc(id);
        return await db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          if (!snap.exists) throw new Error('その出品は見つかりませんでした');
          var res = fn(snap.data());
          tx.set(ref, res.listing);
          tx.update(userRef(), pick(res.data));
          return res;
        });
      }
    };
  }

  var cached = null;

  TT.MarketStore = {
    newId: newId,
    /** オンラインでなければ null。売買はオンライン専用。 */
    get: function () {
      if (TT.MarketStore._testLocal) return LocalStore;
      if (TT.Online && TT.Online.ready && TT.Online.db) {
        if (!cached) cached = firestoreStore();
        return cached;
      }
      return null;
    },
    _testLocal: false
  };

})(typeof window !== 'undefined' ? window : globalThis);
