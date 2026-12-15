/* THE TEN — 大会の保存先（Ver.3.2）
 *
 * オンラインに繋がっていれば Firestore の `tournaments` を共有の置き場にする。
 * 繋がっていないときはこのブラウザの localStorage に置く。後者は他の人と
 * 共有されないので、画面と流れを確かめるための「お試し」に相当する。
 * どちらなのかは画面に出して、黙って別物を掴ませないようにしている。
 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var KEY = 'theten:tournaments';

  function uid16() {
    return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------------- このブラウザだけの置き場 ---------------- */

  /* 保存するときは TT.Tournament.toStored、読むときは fromStored を必ず通す。
     このブラウザの置き場でも同じ形で保存する。以前はここだけ「配列の中の配列」を
     そのまま保存できてしまい、Firestore でしか起きない不具合を見逃していた。 */
  var LocalStore = {
    shared: false,
    async list() {
      var all = read();
      return Object.keys(all).map(function (k) { return TT.Tournament.fromStored(all[k]); })
        .sort(function (a, b) { return b.createdAt - a.createdAt; });
    },
    async get(id) { return TT.Tournament.fromStored(read()[id] || null); },
    async put(t) { var all = read(); all[t.id] = TT.Tournament.toStored(t); write(all); return t; },
    /** 読んで、書き換えて、戻す。ローカルでは競合しないので素直に上書きする。 */
    async update(id, fn) {
      var all = read();
      if (!all[id]) throw new Error('その大会はありません');
      var next = fn(TT.Tournament.fromStored(all[id]));
      all[id] = TT.Tournament.toStored(next);
      write(all);
      return next;
    },
    async remove(id) { var all = read(); delete all[id]; write(all); },

    /* 賞品のダイヤ（Ver.4.3）。ローカルは1台なので、持ち物の保存は呼び出し側が行う */
    async createWithEscrow(t) { return this.put(t); },
    async settle(id, fn) {
      var res = null;
      await this.update(id, function (t) { res = fn(t); return res.t; });
      return res;
    }
  };

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); }
    catch (e) { return {}; }
  }
  function write(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
  }

  /* ---------------- みんなで使う置き場 ---------------- */

  function firestoreStore() {
    var db = TT.Online.db;
    var col = db.collection('tournaments');
    return {
      shared: true,
      async list() {
        // 終わった大会が延々と積み上がらないよう、新しい順に頭だけ見る
        var snap = await col.orderBy('createdAt', 'desc').limit(50).get();
        return snap.docs.map(function (d) { return TT.Tournament.fromStored(d.data()); });
      },
      async get(id) {
        var snap = await col.doc(id).get();
        return snap.exists ? TT.Tournament.fromStored(snap.data()) : null;
      },
      async put(t) { await col.doc(t.id).set(TT.Tournament.toStored(t)); return t; },
      /**
       * 参加登録も勝敗報告も、同じ大会を2人が同時に書き換えうる。
       * 読んでから書くまでの間に他の人の書き込みが挟まると消えてしまうので、
       * トランザクションで読み書きをひとまとめにする。
       */
      async update(id, fn) {
        var ref = col.doc(id);
        return await db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          if (!snap.exists) throw new Error('その大会はありません');
          var next = fn(TT.Tournament.fromStored(snap.data()));
          tx.set(ref, TT.Tournament.toStored(next));
          return next;
        });
      },
      async remove(id) { await col.doc(id).delete(); },

      /**
       * 大会を開き、賞品のダイヤを主催者から預かる（Ver.4.3）。大会の作成と
       * 主催者のダイヤの減算を1回のまとめ書きで行うので、「ダイヤだけ減って大会が無い」
       * 「大会はあるのにダイヤを払っていない」のどちらも起きない。
       */
      async createWithEscrow(t, diamondsAfter) {
        var batch = db.batch();
        batch.set(col.doc(t.id), TT.Tournament.toStored(t));
        if (TT.Tournament.prizeDiamondsOf(t) > 0) {
          batch.update(db.collection('users').doc(TT.Online.uid), { diamonds: diamondsAfter });
        }
        await batch.commit();
        return t;
      },

      /**
       * 預かったダイヤを渡す（優勝者の受け取り・主催者への払い戻し）。
       * 大会を読み直して判定し、「済んだ」印と自分のダイヤを同じトランザクションで書く。
       * 2つのタブで同時に開いても、同じダイヤを二度受け取ることはない。
       * fn は純粋な関数（TT.Tournament.claimPrize / refundPrize）なので、やり直されても安全。
       */
      async settle(id, fn) {
        var ref = col.doc(id), userRef = db.collection('users').doc(TT.Online.uid);
        return await db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          if (!snap.exists) return { amount: 0 };
          var res = fn(TT.Tournament.fromStored(snap.data()));
          if (res.amount > 0) {
            tx.set(ref, TT.Tournament.toStored(res.t));
            tx.update(userRef, { diamonds: (TT.Profile.data.diamonds || 0) + res.amount });
          }
          return res;
        });
      }
    };
  }

  var current = null;

  TT.TournamentStore = {
    newId: uid16,
    /** オンラインの状態はあとから変わりうるので、使うたびに選び直す */
    get: function () {
      if (TT.Online && TT.Online.ready && TT.Online.db) {
        if (!current || !current.shared) current = firestoreStore();
      } else {
        current = LocalStore;
      }
      return current;
    },
    isShared: function () { return TT.TournamentStore.get().shared; }
  };

})(typeof window !== 'undefined' ? window : globalThis);
