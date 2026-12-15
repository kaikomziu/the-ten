/* THE TEN — ボスバトルの保存先（Ver.7.2）
 *
 * ボスは全員で1体を削るので、オンライン専用。ローカルの置き場は検証用。
 *
 *   bossBattles/{イベント}              … 残り体力（hp）
 *   bossBattles/{イベント}/damage/{uid} … その人が与えたダメージ
 *
 * 勝った1回ぶん（体力 −1／自分のダメージ +1）は、ひとつのトランザクションで書く。
 * 2つのタブで同時に勝っても、体力が二重に減ったり、減らないまま
 * ダメージだけ増えたりしない。
 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var PAGE = 100;

  /* ---------------- 検証用：このブラウザだけ ---------------- */

  var KEY = 'theten:boss';
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }

  var LocalStore = {
    shared: false,
    async get(evId) {
      var all = read();
      return (all[evId] && all[evId].state) || null;
    },
    async listDamage(evId) {
      var all = read();
      var rows = (all[evId] && all[evId].damage) || {};
      return Object.keys(rows).map(function (k) { return rows[k]; });
    },
    async myRow(evId, uid) {
      var all = read();
      return ((all[evId] || {}).damage || {})[uid] || null;
    },
    async recordWin(evId, ev, who) {
      var all = read();
      var slot = all[evId] || (all[evId] = { state: { hp: ev.hpMax, dealt: 0, hpMax: ev.hpMax }, damage: {} });
      var mine = slot.damage[who.uid] || { uid: who.uid, damage: 0, streak: 0, bestStreak: 0 };
      var res = TT.Boss.applyWin(ev, slot.state, mine);
      if (!res.amount) {
        return { hp: TT.Boss.hpOf(ev, slot.state), amount: 0, myDamage: mine.damage || 0,
                 streak: mine.streak || 0, bestStreak: mine.bestStreak || 0 };
      }
      slot.state = { hp: res.hp, dealt: res.dealt, hpMax: ev.hpMax };
      mine.name = who.name; mine.title = who.title || null;
      mine.damage = res.damage; mine.streak = res.streak; mine.bestStreak = res.bestStreak;
      mine.updatedAt = Date.now();
      slot.damage[who.uid] = mine;
      write(all);
      return { hp: res.hp, amount: res.amount, myDamage: res.damage,
               streak: res.streak, bestStreak: res.bestStreak };
    },
    async recordLoss(evId, who) {
      var all = read();
      var slot = all[evId];
      if (!slot || !slot.damage[who.uid]) return null;   // まだ一度も削っていなければ何もしない
      var mine = slot.damage[who.uid];
      var res = TT.Boss.applyLoss(mine);
      mine.streak = res.streak;
      write(all);
      return res;
    },
    async claimReward(evId, ev, uid, now) {
      var all = read();
      var slot = all[evId] || {};
      var mine = (slot.damage || {})[uid];
      if (TT.Boss.rewardState(ev, mine, now, slot.state) !== 'ready') return { diamonds: 0, titleId: null };
      var got = TT.Boss.rewardFor(ev, mine, now, slot.state);
      mine.rewardClaimed = true;
      write(all);
      return got;
    }
  };

  /* ---------------- 本番：Firestore ---------------- */

  function firestoreStore() {
    var db = TT.Online.db;
    var col = db.collection('bossBattles');
    return {
      shared: true,
      async get(evId) {
        var snap = await col.doc(evId).get();
        return snap.exists ? snap.data() : null;
      },
      async listDamage(evId) {
        var snap = await col.doc(evId).collection('damage')
          .orderBy('damage', 'desc').limit(PAGE).get();
        return snap.docs.map(function (d) { var v = d.data(); v.uid = d.id; return v; });
      },
      /**
       * 勝った1回ぶんを書く。体力と自分のダメージを同じトランザクションで動かす。
       * 引数は書き換えないので、トランザクションがやり直されても安全。
       */
      async myRow(evId, uid) {
        var snap = await col.doc(evId).collection('damage').doc(uid).get();
        return snap.exists ? snap.data() : null;
      },
      async recordWin(evId, ev, who) {
        var ref = col.doc(evId);
        var mineRef = ref.collection('damage').doc(who.uid);
        return await db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          var mineSnap = await tx.get(mineRef);
          var state = snap.exists ? snap.data() : null;
          var mine = mineSnap.exists ? mineSnap.data() : null;
          var res = TT.Boss.applyWin(ev, state, mine);
          if (!res.amount) {
            return { hp: TT.Boss.hpOf(ev, state), amount: 0, myDamage: (mine && mine.damage) || 0,
                     streak: (mine && mine.streak) || 0, bestStreak: (mine && mine.bestStreak) || 0 };
          }
          // dealt（与えた合計）が本体。hp は今の最大値から見た残りで、表示用に添えるだけ。
          tx.set(ref, { dealt: res.dealt, hp: res.hp, hpMax: ev.hpMax }, { merge: true });
          tx.set(mineRef, {
            uid: who.uid, name: who.name, title: who.title || null,
            damage: res.damage, streak: res.streak, bestStreak: res.bestStreak,
            updatedAt: TT.Online.now()
          }, { merge: true });
          return { hp: res.hp, amount: res.amount, myDamage: res.damage,
                   streak: res.streak, bestStreak: res.bestStreak };
        });
      },
      /**
       * 終わったあとの報酬を受け取る（Ver.7.6）。
       * 「受け取った」印は自分の行に立てる。トランザクションで見てから立てるので、
       * 2つのタブで同時に開いても二重には受け取れない。
       */
      async claimReward(evId, ev, uid, now) {
        var evRef = col.doc(evId);
        var mineRef = evRef.collection('damage').doc(uid);
        return await db.runTransaction(async function (tx) {
          // 読み取りは書き込みより先に済ませる（Firestore の決まり）
          var mineSnap = await tx.get(mineRef);
          var evSnap = await tx.get(evRef);
          var mine = mineSnap.exists ? mineSnap.data() : null;
          var state = evSnap.exists ? evSnap.data() : null;
          if (TT.Boss.rewardState(ev, mine, now, state) !== 'ready') return { diamonds: 0, titleId: null };
          var got = TT.Boss.rewardFor(ev, mine, now, state);
          tx.set(mineRef, { rewardClaimed: true }, { merge: true });
          return got;
        });
      },

      /** 負け・引き分け。連勝だけを 0 に戻す（体力もダメージも動かさない） */
      async recordLoss(evId, who) {
        var mineRef = col.doc(evId).collection('damage').doc(who.uid);
        var snap = await mineRef.get();
        if (!snap.exists) return null;                 // まだ一度も削っていなければ書かない
        if (!(snap.data().streak || 0)) return null;   // すでに 0 なら書かない（無駄な書き込みを避ける）
        await mineRef.set({ streak: 0 }, { merge: true });
        return { streak: 0 };
      }
    };
  }

  var cached = null;

  TT.BossStore = {
    PAGE: PAGE,
    get: function () {
      if (TT.BossStore._testLocal) return LocalStore;
      if (TT.Online && TT.Online.ready && TT.Online.db) {
        if (!cached) cached = firestoreStore();
        return cached;
      }
      return null;
    },
    _testLocal: false
  };

})(typeof window !== 'undefined' ? window : globalThis);
