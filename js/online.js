/* THE TEN — オンライン層（仕様書 5章・12章）
 *
 * Firebase compat SDK を前提にしている。firebase-config.js に設定を入れると有効になる。
 * 設定が空のままならアプリはローカルモードのまま動く。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var QUEUE_STALE_MS = 5 * 60 * 1000;
  var GRACE_MS = 5000;        // 仕様書 12.4「制限時間 + 5秒」
  var CHOICE_GRACE_MS = 2500; // 書き込みの伝搬ぶんの猶予

  var Online = {
    enabled: false,
    ready: false,
    uid: null,
    db: null,
    auth: null,
    clockOffset: 0,
    _queueRef: null,
    _unsubs: [],

    configured: function () {
      var c = global.FIREBASE_CONFIG;
      return !!(c && c.apiKey && c.projectId && String(c.apiKey).indexOf('ここに') < 0);
    },

    async init() {
      if (!this.configured()) return { ok: false, error: 'Firebase の設定がありません' };
      if (typeof firebase === 'undefined') return { ok: false, error: 'Firebase SDK を読み込めませんでした' };
      try {
        if (!firebase.apps.length) firebase.initializeApp(global.FIREBASE_CONFIG);
        this.auth = firebase.auth();
        this.db = firebase.firestore();
        // 保存されたログインを先に待ち、無いときだけ匿名で入る（Ver.3.8）。
        // 毎回 signInAnonymously() を呼ぶと、復元コードを結びつけたアカウントが
        // 読み込み直すたびに空のアカウントへ入れ替わってしまう。詳しくは restore-code.js。
        var user = await TT.RestoreCode.resolveUser(this.auth);
        this.uid = user.uid;
        await this.syncClock();
        this.enabled = true;
        this.ready = true;
        return { ok: true, uid: this.uid };
      } catch (e) {
        return { ok: false, error: e.message || String(e) };
      }
    },

    /** サーバー時刻との差を測る。パックのクールダウン判定に使う（仕様書 4章） */
    async syncClock() {
      var ref = this.db.collection('users').doc(this.uid);
      var t0 = Date.now();
      await ref.set({ _clock: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      var snap = await ref.get();
      var ts = snap.get('_clock');
      if (ts && ts.toMillis) this.clockOffset = ts.toMillis() - (t0 + (Date.now() - t0) / 2);
    },

    now() { return Date.now() + this.clockOffset; },

    /* ---------------- プロフィールの保存先 ---------------- */

    backend() {
      var self = this;
      return {
        id: 'firestore',
        async load() {
          var snap = await self.db.collection('users').doc(self.uid).get();
          if (!snap.exists) return null;
          var d = snap.data();
          delete d._clock;
          // 起動時の時刻合わせ（syncClock）が _clock だけの文書を先に作るので、
          // それしか無いときは「保存データなし（＝初回）」として返す（Ver.8.1 修正）
          if (Object.keys(d).length === 0) return null;
          if (d.lastPackOpenedAt && d.lastPackOpenedAt.toMillis) d.lastPackOpenedAt = d.lastPackOpenedAt.toMillis();
          if (d.missions && d.missions.dailyResetAt && d.missions.dailyResetAt.toMillis) {
            d.missions.dailyResetAt = d.missions.dailyResetAt.toMillis();
          }
          return d;
        },
        async save(data) {
          // Firestore が受け付けない形を、送る前に具体的な場所つきで弾く。
          // そのまま投げると「Nested arrays are not supported」としか出ず、
          // どのフィールドが悪いのか分からない。
          var bad = findUnsupported(data);
          if (bad) throw new Error('保存できない形式です: ' + bad);
          await self.db.collection('users').doc(self.uid).set(data, { merge: true });
        },
        async now() { return self.now(); }
      };
    },

    /* ---------------- マッチング（仕様書 5章） ---------------- */

    /**
     * mode: 'free' | 'ranked' | 'friend'
     * ランクは ±200 から始めて10秒ごとに ±100 ずつ広げる。
     */
    async findMatch(opts) {
      var self = this;
      var mode = opts.mode;
      var onStatus = opts.onStatus || function () {};
      // あいことばはそのままだとドキュメントIDに使えない文字を含みうる
      var safeWord = mode === 'friend' ? encodeURIComponent(String(opts.word).trim()).slice(0, 180) : null;
      var queuePath = mode === 'friend'
        ? ['friendRooms', safeWord, 'entries']
        : ['matchQueue', mode, 'entries'];
      var col = this.db.collection(queuePath[0]).doc(queuePath[1]).collection(queuePath[2]);
      var myRef = col.doc(this.uid);

      /* 探索ごとに自分だけの「取り消し札」を持つ（Ver.3.12 不具合修正）。
       *
       * 以前は取り消しの印（_cancelled）を全部の探索で共有していて、新しい探索が
       * それを false に戻していた。「やめる」の直後（1.8秒の待ちの間）にもう一度
       * 探し始めると、止めたはずの古い探索が生き返った。しかも待ち行列の行のIDは
       * 自分のIDで共通なので、新しい探索が組まれると古い探索もそれを見て、
       * 同じ対戦を2回始めていた（どちらの結果も記録される＝2重判定）。 */
      if (this._search) this._search.cancel();       // 前の探索が残っていれば止める
      var search = { cancelled: false, wake: null };
      search.cancel = function () {
        if (search.cancelled) return;
        search.cancelled = true;
        if (search.wake) search.wake();              // 待ちの途中でもすぐ起こす
      };
      this._search = search;
      this._queueRef = myRef;

      var myTitle = TT.Profile.equippedTitle();
      await myRef.set({
        uid: this.uid,
        name: opts.name,
        // 相手に見せる二つ名（Ver.4.0）。文言ごと写す（大会の賞品・運営の贈り物は文言を自分で持つ）
        title: myTitle ? { id: myTitle.id, text: myTitle.text } : null,
        rating: opts.rating,
        // フレンドマッチの制限時間（Ver.8.9）。先に待っていた人の設定を使う
        selectMs: opts.selectMs || null,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        createdAtMs: this.now(),
        matchId: null
      });
      if (search.cancelled) {
        // 「やめる」が書き込みと行き違った。書いた行を片づける
        if (this._search === search) {
          this._search = null; this._queueRef = null;
          try { await myRef.delete(); } catch (e) {}
        }
        return null;
      }

      // タブを閉じたりリロードしたりしても待ち行列に居座らないようにする。
      // 残ったエントリは相手から見ると「繋がらない相手」になる（掃除は5分後）。
      var bail = function () { myRef.delete().catch(function () {}); };
      global.addEventListener('pagehide', bail);

      // 相手に組まれた場合に備えて自分のエントリを監視する
      var matched = null;
      var unsub = myRef.onSnapshot(function (s) {
        if (search.cancelled) return;                // 止めた探索は、組まれても受け取らない
        var d = s.data();
        if (d && d.matchId) {
          matched = { matchId: d.matchId, seat: d.seat, opponent: d.opponent, selectMs: d.selectMs || null };
          if (search.wake) search.wake();            // 組まれたら待たずに進む
        }
      });

      var started = Date.now(), tries = 0;
      try {
        while (!matched && !search.cancelled) {
          var elapsed = Date.now() - started;
          var window = mode === 'ranked' ? 200 + Math.floor(elapsed / 10000) * 100 : null;
          onStatus({ elapsed: elapsed, window: window, tries: tries++ });

          var found = await this.tryPair(col, myRef, opts, window);
          if (found) { matched = found; break; }
          await new Promise(function (resolve) {
            search.wake = resolve;
            setTimeout(resolve, 1800);
          });
          search.wake = null;
        }
      } finally {
        unsub();
        global.removeEventListener('pagehide', bail);
        // 行を消すのは、自分がまだ「いまの探索」のときだけ。新しい探索に替わっていたら、
        // 同じIDの行はもう新しい探索のものなので、消すと新しい探索が組まれなくなる。
        if (this._search === search) {
          this._search = null; this._queueRef = null;
          try { await myRef.delete(); } catch (e) {}
        }
      }
      if (search.cancelled) return null;
      return matched;
    },

    async tryPair(col, myRef, opts, window) {
      var self = this;
      var q = col.orderBy('createdAtMs').limit(12);
      var snap = await q.get();
      var now = this.now();
      var cands = [];
      snap.forEach(function (doc) {
        var d = doc.data();
        if (!d || d.uid === self.uid || d.matchId) return;
        if (d.createdAtMs && now - d.createdAtMs > QUEUE_STALE_MS) {
          doc.ref.delete().catch(function () {});   // 空ルームの掃除（5分）
          return;
        }
        if (window != null && Math.abs((d.rating || 1500) - opts.rating) > window) return;
        cands.push({ ref: doc.ref, data: d });
      });
      if (!cands.length) return null;

      var target = cands[0];
      var matchRef = this.db.collection('matches').doc();
      var mySeat = this.uid < target.data.uid ? 'p1' : 'p2';
      var foeSeat = TT.other(mySeat);
      // 制限時間は、先に待っていた人（target）の設定。無ければ自分の設定（Ver.8.9）
      var selectMs = opts.mode === 'friend' ? (target.data.selectMs || opts.selectMs || null) : null;

      try {
        await this.db.runTransaction(async function (tx) {
          var mine = await tx.get(myRef);
          var theirs = await tx.get(target.ref);
          if (!mine.exists || !theirs.exists) throw new Error('retry');
          if (mine.get('matchId') || theirs.get('matchId')) throw new Error('retry');

          var players = {}, names = {}, ratings = {};
          players[mySeat] = self.uid;            players[foeSeat] = target.data.uid;
          names[mySeat] = opts.name;             names[foeSeat] = target.data.name;
          ratings[mySeat] = opts.rating;         ratings[foeSeat] = target.data.rating || 1500;

          tx.set(matchRef, {
            mode: opts.mode,
            players: players, names: names, ratings: ratings,
            state: 'selecting', round: 1,
            points: { p1: 0, p2: 0 },
            selectMs: selectMs,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          var mineTitle = (mine.data() || {}).title || null;
          tx.update(myRef, { matchId: matchRef.id, seat: mySeat, selectMs: selectMs, opponent: { uid: target.data.uid, name: target.data.name, rating: target.data.rating || 1500, title: target.data.title || null } });
          tx.update(target.ref, { matchId: matchRef.id, seat: foeSeat, selectMs: selectMs, opponent: { uid: self.uid, name: opts.name, rating: opts.rating, title: mineTitle } });
        });
      } catch (e) {
        return null;   // 競合したので次のループで取り直す
      }
      return {
        matchId: matchRef.id, seat: mySeat, selectMs: selectMs,
        opponent: { uid: target.data.uid, name: target.data.name, rating: target.data.rating || 1500, title: target.data.title || null }
      };
    },

    /* ---------------- ランキング ---------------- */

    /**
     * レート上位を取る。
     *
     * rankedRating はランクマッチを1回以上やった人だけが持つフィールドで、
     * orderBy はそのフィールドを持たない文書を除外する。つまり
     * 「未参加者を外す」と「レート降順に並べる」を単一フィールドの
     * 自動インデックスだけで両立できる（複合インデックスの追加が要らない）。
     */
    async fetchRanking(limit) {
      // シーズンごとの欄（Ver.8.7）。そのシーズンに遊んだ人だけが持つので、ほかの人は自然に外れる
      var season = TT.Profile.data.season || TT.Season.idOf(Date.now());
      var key = TT.Season.field(season);
      var snap = await this.db.collection('users')
        .orderBy(key, 'desc').limit(limit || 100).get();
      var rows = [];
      snap.forEach(function (doc) {
        var v = doc.data();
        if (!v || typeof v[key] !== 'number' || !v.name) return;
        var same = v.season === season;   // 勝敗はこのシーズンのもの（まだ切り替わっていない人は通算）
        rows.push({
          uid: doc.id, name: v.name, rating: v[key],
          // 二つ名（Ver.3.11）。持ち物はもう読んでいるので、追加の読み取りは要らない
          title: TT.Titles.equippedFrom(v),
          wins: same ? (v.seasonWins || 0) : (v.wins || 0),
          losses: same ? (v.seasonLosses || 0) : (v.losses || 0),
          draws: same ? (v.seasonDraws || 0) : (v.draws || 0),
          ranked: v.rankedMatches || 1
        });
      });
      return rows;
    },

    /**
     * 上位に載らなかった場合の自分の順位。
     * count() の集計クエリが使えれば全件を読まずに済む。使えなければ諦める。
     */
    async myRank(rating) {
      try {
        var key = TT.Season.field(TT.Profile.data.season || TT.Season.idOf(Date.now()));
        var q = this.db.collection('users').where(key, '>', rating);
        if (typeof q.count !== 'function') return null;
        var agg = await q.count().get();
        return agg.data().count + 1;
      } catch (e) { return null; }
    },

    /** 指定のシーズンの欄で、rating より上の人数（Ver.8.10 順位のバッジ用）。数えられなければ null */
    async countAbove(key, rating) {
      try {
        var q = this.db.collection('users').where(key, '>', rating);
        if (typeof q.count !== 'function') return null;
        var agg = await q.count().get();
        return agg.data().count;
      } catch (e) { return null; }
    },

    /* ================================================================ *
     * フレンド（Ver.2.1）
     *
     * 相手のプロフィール文書は本人しか書けないので、「相互フレンド」を
     * 片方の書き込みで成立させるために、2人ぶんを1件の独立した文書
     * friendLinks/{pairId} で表す。pairId は2つの uid を並べ替えて繋いだもので、
     * どちらから登録しても同じIDになるため、二重登録が起こらない。
     * ================================================================ */

    /** 紛らわしい文字（0/O/1/I）を除いた31文字 */
    codeAlphabet: '23456789ABCDEFGHJKMNPQRSTUVWXYZ',

    randomCode(len) {
      var a = this.codeAlphabet, out = '';
      var buf = new Uint8Array(len);
      if (global.crypto && global.crypto.getRandomValues) global.crypto.getRandomValues(buf);
      else for (var j = 0; j < len; j++) buf[j] = Math.floor(Math.random() * 256);
      for (var i = 0; i < len; i++) out += a[buf[i] % a.length];
      return out;
    },

    formatCode(code) {
      return code ? code.slice(0, 4) + '-' + code.slice(4) : '';
    },

    /**
     * 入力されたコードを整える。小文字・全角・ハイフン・空白を許す。
     * 使う文字集合は 0/1/I/L/O を除いてあるので、見間違えて入れられた
     * それらは意図した文字に寄せる。
     */
    normalizeCode(input) {
      if (!input) return '';
      var fixes = { '0': 'O', 'O': 'O', '1': 'I', 'I': 'I', 'L': 'I' };
      var s = String(input)
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) {
          return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
        })
        .toUpperCase();
      var out = '';
      for (var i = 0; i < s.length; i++) {
        var c = s[i];
        if (this.codeAlphabet.indexOf(c) >= 0) out += c;
        else if (fixes[c]) out += '';   // 除外文字は入りえないので捨てる
      }
      return out;
    },

    /** 自分のフレンドコードを用意する。無ければ空いているものを取る。 */
    async ensureFriendCode() {
      var d = TT.Profile.data;
      if (d.friendCode) return d.friendCode;
      for (var attempt = 0; attempt < 8; attempt++) {
        var code = this.randomCode(8);
        var ref = this.db.collection('friendCodes').doc(code);
        var self = this;
        var taken = await this.db.runTransaction(async function (tx) {
          var snap = await tx.get(ref);
          if (snap.exists) return true;
          tx.set(ref, { uid: self.uid, name: d.name, createdAt: self.now() });
          return false;
        });
        if (!taken) {
          d.friendCode = code;
          await TT.Profile.commit();
          return code;
        }
      }
      throw new Error('フレンドコードを発行できませんでした');
    },

    pairId(a, b) { return [a, b].sort().join('__'); },

    /** コードからフレンドを追加する。承認は挟まず、その場で相互になる。 */
    async addFriendByCode(input) {
      var code = this.normalizeCode(input);
      if (code.length !== 8) throw new Error('フレンドコードは8文字です');
      if (code === TT.Profile.data.friendCode) throw new Error('自分のコードです');

      var snap = await this.db.collection('friendCodes').doc(code).get();
      if (!snap.exists) throw new Error('そのコードのプレイヤーが見つかりません');
      var target = snap.data();
      if (target.uid === this.uid) throw new Error('自分のコードです');

      var pid = this.pairId(this.uid, target.uid);
      var ref = this.db.collection('friendLinks').doc(pid);
      var me = this.uid, myName = TT.Profile.data.name, now = this.now();
      var already = await this.db.runTransaction(async function (tx) {
        var cur = await tx.get(ref);
        if (cur.exists) return true;
        var names = {};
        names[me] = myName;
        names[target.uid] = target.name || 'プレイヤー';
        tx.set(ref, { members: [me, target.uid].sort(), names: names, createdAt: now });
        return false;
      });
      return { name: target.name || 'プレイヤー', already: already, pairId: pid };
    },

    async removeFriend(pairId) {
      await this.db.collection('friendLinks').doc(pairId).delete();
    },

    /**
     * フレンド一覧。link 文書を引いてから、相手のプロフィールを読んで
     * 名前・レート・最終ログインを添える。
     */
    /**
     * 関係の文書だけを引く。フレンド数ぶんのプロフィール読み取りが要らないので、
     * 起動直後の未読バッジのように「人数と新着だけ知りたい」場面で使う。
     */
    async listFriendLinks() {
      var snap = await this.db.collection('friendLinks')
        .where('members', 'array-contains', this.uid).get();
      var self = this;
      var links = [];
      snap.forEach(function (doc) {
        var v = doc.data();
        var members = v.members || [];
        links.push({
          pairId: doc.id, members: members, names: v.names || {},
          uid: members.filter(function (u) { return u !== self.uid; })[0] || null,
          lastMessageAt: v.lastMessageAt || 0,
          lastMessageFrom: v.lastMessageFrom || null
        });
      });
      return links;
    },

    async listFriends() {
      var links = await this.listFriendLinks();
      var self = this;
      var out = await Promise.all(links.map(async function (l) {
        var foe = l.uid;
        var row = {
          pairId: l.pairId, uid: foe,
          name: l.names[foe] || 'プレイヤー',
          rating: null, lastSeenAt: 0,
          lastMessageAt: l.lastMessageAt, lastMessageFrom: l.lastMessageFrom
        };
        if (!foe) return row;
        try {
          var u = await self.db.collection('users').doc(foe).get();
          if (u.exists) {
            var v = u.data();
            if (v.name) row.name = v.name;
            if (typeof v.rating === 'number') row.rating = v.rating;
            row.lastSeenAt = v.lastSeenAt || 0;
          }
        } catch (e) {}
        return row;
      }));

      // 未読のある相手を先に、その次は最後にオンラインだった順
      out.sort(function (a, b) {
        var ua = TT.Profile.chatUnread(a) ? 1 : 0, ub = TT.Profile.chatUnread(b) ? 1 : 0;
        if (ua !== ub) return ub - ua;
        return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
      });

      // ミッションの進捗に使う
      if (TT.Profile.data.friendCount !== out.length) {
        TT.Profile.data.friendCount = out.length;
        TT.Profile.commit().catch(function () {});
      }
      return out;
    },

    /* ---------------- 在席（Ver.2.1） ---------------- */

    ONLINE_WINDOW_MS: 3 * 60 * 1000,

    async touchPresence() {
      var now = this.now();
      try {
        await this.db.collection('users').doc(this.uid)
          .set({ lastSeenAt: now }, { merge: true });
      } catch (e) {}
      /* 人数を数えるための置き場（Ver.3.4）。名前を持たせないので誰が読んでもよい。
         名前は管理者だけが読める presenceNames に分けて置く。分けておかないと、
         人数を出すために名前まで全員に配ることになる。 */
      try {
        await this.db.collection('presence').doc(this.uid).set({ lastSeenAt: now });
        await this.db.collection('presenceNames').doc(this.uid).set({
          name: TT.Profile.data.name, lastSeenAt: now
        });
      } catch (e) {}
    },

    /** いまプレイしている人数。数え方は友達の在席表示と同じ3分の窓。 */
    async countOnline() {
      var q = this.db.collection('presence')
        .where('lastSeenAt', '>=', this.now() - this.ONLINE_WINDOW_MS);
      // 集計クエリが使える SDK なら文書を読まずに数える。無ければ読んで数える。
      if (typeof q.count === 'function') {
        try { var agg = await q.count().get(); return agg.data().count; } catch (e) {}
      }
      var snap = await q.get();
      return snap.size;
    },

    /** 管理者か。画面の出し分け用。本当の関所は firestore.rules の側にある。 */
    isAdmin() {
      var list = global.ADMIN_UIDS || [];
      return !!this.uid && list.indexOf(this.uid) >= 0;
    },

    /**
     * いまログインしているフレンド（Ver.7.0）。
     * 全員ぶんの名前は管理者しか読めない（presenceNames）が、フレンドの名前と
     * 最終ログインは friendLinks と users からもともと読めるので、
     * 新しい置き場も規則の変更も要らない。
     */
    async listOnlineFriends() {
      var friends = await this.listFriends();
      var self = this;
      return friends.filter(function (f) {
        return self.presenceLabel(f.lastSeenAt).online;
      });
    },

    /** いまプレイしている人の名前（管理者のみ。rules で守られている） */
    async listOnlineNames() {
      var snap = await this.db.collection('presenceNames')
        .where('lastSeenAt', '>=', this.now() - this.ONLINE_WINDOW_MS)
        .orderBy('lastSeenAt', 'desc').limit(200).get();
      return snap.docs.map(function (d) {
        var v = d.data();
        return { uid: d.id, name: v.name || '（名前なし）', lastSeenAt: v.lastSeenAt || 0 };
      });
    },

    /* ---------------- 大会の「準備完了」の知らせ（Ver.4.0） ----------------
     * 置き場は pings/{受け取る人}/items。運営のメッセージ（inbox）は管理者しか
     * 書けないので、それとは別にした。書けるのは「自分の名前で送る」ものだけ。
     * 受け取った側は、送り主が本当にいまの対戦相手かを確かめてから見せる（app.js）。 */

    /** その人がいまオンラインか（在席の記録が3分以内） */
    async isOnlineNow(uid) {
      try {
        var snap = await this.db.collection('presence').doc(uid).get();
        var at = snap.exists ? snap.data().lastSeenAt : 0;
        return !!at && this.now() - at < this.ONLINE_WINDOW_MS;
      } catch (e) { return false; }
    },

    async sendPing(toUid, data) {
      await this.db.collection('pings').doc(toUid).collection('items').add(Object.assign({
        fromUid: this.uid, createdAt: this.now()
      }, data));
    },

    watchPings(onItems) {
      if (!this.ready) return function () {};
      return this.db.collection('pings').doc(this.uid).collection('items')
        .onSnapshot(function (snap) {
          onItems(snap.docs.map(function (d) { var v = d.data(); v.id = d.id; return v; }));
        }, function () {});
    },

    async deletePing(id) {
      try { await this.db.collection('pings').doc(this.uid).collection('items').doc(id).delete(); } catch (e) {}
    },

    /* ---------------- 管理者からのメッセージ（Ver.3.5） ----------------
     * 置き場は inbox/{受け取る人}/items。フレンドのチャット（links/.../messages）とは
     * 別の場所にしてある。同じ名前の置き場を使うと、規則もデータも混ざる。
     * 書けるのは管理者だけ、読めて既読にできるのは本人だけ（firestore.rules）。 */

    async sendAdminMessage(toUid, body) {
      toUid = String(toUid || '').trim();
      body = String(body || '').trim();
      if (!toUid) throw new Error('送り先のプレイヤーIDを入れてください');
      if (!body) throw new Error('本文を入れてください');
      if (body.length > 300) throw new Error('本文は300文字までです');
      await this.db.collection('inbox').doc(toUid).collection('items').add({
        body: body,
        fromName: TT.Profile.data.name,
        createdAt: this.now(),
        readAt: null
      });
    },

    /**
     * 二つ名を贈る（Ver.3.9）。メッセージと同じ受け箱に、二つ名を添えて入れる。
     * 相手の持ち物は書き換えられない（各自が自分の持ち物だけを書く）ので、
     * 受け取った側の端末が、届いたものを自分の持ち物に加える。
     * 相手が長く来ていなくても、次に来たときに届く。
     */
    async giftTitle(toUid, text, message) {
      toUid = String(toUid || '').trim();
      if (!toUid) throw new Error('送り先のプレイヤーIDを入れてください');
      var gift = TT.Titles.makeGift(text, '運営からの贈り物');
      if (!gift) throw new Error('二つ名を入れてください');
      if (String(text).trim().length > TT.Titles.MAX_LENGTH) {
        throw new Error('二つ名は ' + TT.Titles.MAX_LENGTH + ' 文字までです');
      }
      var body = String(message || '').trim() || '二つ名「' + gift.text + '」をプレゼントします！';
      if (body.length > 300) throw new Error('メッセージは300文字までです');
      await this.db.collection('inbox').doc(toUid).collection('items').add({
        body: body,
        fromName: TT.Profile.data.name,
        createdAt: this.now(),
        readAt: null,
        title: { id: gift.id, text: gift.text, note: gift.note }
      });
      return gift;
    },

    /** 未読のメッセージを見張る。届いたら古い順に onMessage を呼ぶ。 */
    watchInbox(onMessage) {
      if (!this.ready) return function () {};
      return this.db.collection('inbox').doc(this.uid).collection('items')
        .where('readAt', '==', null)
        .onSnapshot(function (snap) {
          var items = snap.docs.map(function (d) {
            var v = d.data(); v.id = d.id; return v;
          }).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
          onMessage(items);
        }, function () {});
    },

    async markInboxRead(id) {
      await this.db.collection('inbox').doc(this.uid).collection('items').doc(id)
        .update({ readAt: this.now() });
    },

    /* ---------------- 復元コード（Ver.3.8） ----------------
     * 仕組みは restore-code.js を参照。ここは Firebase への橋渡しだけ。 */

    /** 復元コードを結びつけ済みか（＝匿名ではなくなっているか） */
    isLinked() {
      // Ver.8.1 から Google・GitHub でも匿名でなくなるので、「匿名でない」では判断しない。
      // 復元コード（メール/パスワード）が結びついているかを見る。
      var u = this.auth && this.auth.currentUser;
      return !!(u && TT.OAuth.linkedKinds(u).code);
    },

    /* ---------------- Google・GitHub（Ver.8.1） ----------------
     * 決まりごとは oauth.js。ここは Firebase への橋渡しだけ。 */

    linkedKinds() { return TT.OAuth.linkedKinds(this.auth && this.auth.currentUser); },

    _provider(kind) {
      if (kind === 'google') {
        var g = new firebase.auth.GoogleAuthProvider();
        g.setCustomParameters({ prompt: 'select_account' });   // 毎回アカウントを選ばせる
        return g;
      }
      if (kind === 'github') return new firebase.auth.GithubAuthProvider();
      throw new Error('知らないログイン方法です: ' + kind);
    },

    /**
     * いまのアカウントに結びつける。
     * その鍵がもう別のアカウントのものなら { conflict, credential } を返す（切り替えるかは呼び出し側が聞く）。
     */
    async linkOAuth(kind) {
      var user = this.auth.currentUser;
      if (!user) throw new Error('ログインしていません');
      try {
        await user.linkWithPopup(this._provider(kind));
        await user.reload();
        return { linked: true };
      } catch (e) {
        if (e && e.code === 'auth/credential-already-in-use' && e.credential) {
          return { conflict: true, credential: e.credential };
        }
        throw new Error(TT.OAuth.explain(e, kind));
      }
    },

    /** 別のアカウントに入り直す（linkOAuth で conflict になったとき） */
    async signInWithOAuthCredential(credential, kind) {
      try {
        var cred = await this.auth.signInWithCredential(credential);
        return { uid: cred.user.uid };
      } catch (e) { throw new Error(TT.OAuth.explain(e, kind)); }
    },

    async unlinkOAuth(kind) {
      var user = this.auth.currentUser;
      if (!TT.OAuth.canUnlink(user, kind)) throw new Error('ほかのログイン方法が無いので外せません（外すと、ほかの端末から戻れなくなります）');
      try { await user.unlink(TT.OAuth.KINDS[kind].id); await user.reload(); }
      catch (e) { throw new Error(TT.OAuth.explain(e, kind)); }
    },
    async issueRestoreCode() {
      return await TT.RestoreCode.issue(this.auth, null, firebase.auth.EmailAuthProvider);
    },
    async rotateRestoreCode(oldCode) {
      return await TT.RestoreCode.rotate(this.auth, oldCode, firebase.auth.EmailAuthProvider);
    },
    async restoreWithCode(input) {
      return await TT.RestoreCode.restore(this.auth, input);
    },

    /* ---------------- 管理者：全プレイヤーの一覧（Ver.3.6） ----------------
     * 最後にオンラインだった順に、1回30人ずつ読む。一度に全員を読むと、
     * 人数が増えたときに読み取りの量と待ち時間がそのまま膨らむ。
     * 並べ替えに使う lastSeenAt を持たない人（オンラインに一度も出ていない人）は
     * この一覧に出ないので、IDで直接開けるようにしてある。 */

    ADMIN_PAGE: 30,

    async adminListUsers(cursor) {
      var q = this.db.collection('users').orderBy('lastSeenAt', 'desc').limit(this.ADMIN_PAGE);
      if (cursor) q = q.startAfter(cursor);
      var snap = await q.get();
      return {
        rows: snap.docs.map(function (d) { return TT.Admin.summarize(d.id, d.data()); }),
        cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
        done: snap.docs.length < this.ADMIN_PAGE
      };
    },

    async adminGetUser(uid) {
      uid = String(uid || '').trim();
      if (!uid) return null;
      var snap = await this.db.collection('users').doc(uid).get();
      return snap.exists ? TT.Admin.summarize(uid, snap.data()) : null;
    },

    /** フレンドの組だけを読む。チャットの中身（messages）は読まない。 */
    async adminFriends(uid) {
      var snap = await this.db.collection('friendLinks')
        .where('members', 'array-contains', uid).get();
      return TT.Admin.friendsOf(uid, snap.docs.map(function (d) { return d.data(); }));
    },

    startHeartbeat() {
      var self = this;
      if (this._hb) return;
      this.touchPresence();
      this._hb = setInterval(function () {
        if (!global.document || !global.document.hidden) self.touchPresence();
      }, 60000);
      global.addEventListener('pagehide', function () { self.touchPresence(); });
    },

    /** 最終ログインの表示。オンライン判定はサーバー時刻の推定値で行う。 */
    presenceLabel(lastSeenAt) {
      if (!lastSeenAt) return { online: false, text: '記録なし' };
      var diff = this.now() - lastSeenAt;
      if (diff < this.ONLINE_WINDOW_MS) return { online: true, text: 'オンライン' };
      var min = Math.floor(diff / 60000);
      if (min < 60) return { online: false, text: min + '分前' };
      var hr = Math.floor(min / 60);
      if (hr < 24) return { online: false, text: hr + '時間前' };
      var day = Math.floor(hr / 24);
      if (day < 30) return { online: false, text: day + '日前' };
      return { online: false, text: '30日以上前' };
    },

    /* ---------------- フレンドチャット（Ver.2.1） ---------------- */

    CHAT_MAX_LEN: 120,

    async sendMessage(pairId, text) {
      var body = String(text || '').trim().slice(0, this.CHAT_MAX_LEN);
      if (!body) return;

      // 同じミリ秒に2通送ると at が並び、並べ替えの結果が不定になる。
      // 自分の送信ぶんは必ず1ms以上ずらして単調増加させる。
      var at = Math.max(this.now(), (this._lastMsgAt || 0) + 1);
      this._lastMsgAt = at;

      // Firestore の orderBy は同値のとき文書IDで決着する。IDの先頭に
      // 時刻を固定長で入れておくと、別クライアント同士が同じミリ秒に
      // 送った場合でも両者が同じ順序を見る。
      var id = String(at).padStart(15, '0') + '_' + this.randomCode(6);
      var link = this.db.collection('friendLinks').doc(pairId);
      await link.collection('messages').doc(id)
        .set({ from: this.uid, text: body, at: at });

      // 未読の印は「最後のメッセージが誰のいつか」だけで判定できる。
      // これを関係の文書に写しておくと、一覧を引くときに
      // メッセージを読みに行かずに済む（フレンド数ぶんの読み取りが不要）。
      await link.set({ lastMessageAt: at, lastMessageFrom: this.uid }, { merge: true });
    },

    /** 直近50件を購読する。戻り値を呼ぶと解除。 */
    watchMessages(pairId, cb) {
      return this.db.collection('friendLinks').doc(pairId)
        .collection('messages').orderBy('at', 'desc').limit(50)
        .onSnapshot(function (snap) {
          var rows = [];
          snap.forEach(function (doc) {
            var v = doc.data();
            rows.push({ id: doc.id, from: v.from, text: v.text, at: v.at || 0 });
          });
          rows.reverse();
          cb(rows);
        }, function () { cb([]); });
    },

    async cancelMatchmaking() {
      var ref = this._queueRef;
      if (this._search) this._search.cancel();      // その探索だけを止める（ほかの探索には触れない）
      if (ref) { try { await ref.delete(); } catch (e) {} }
    }
  };

  /* ================================================================== *
   * オンライン対戦のトランスポート（仕様書 12.3〜12.5）
   * ================================================================== */

  function OnlineTransport(o) {
    this.db = Online.db;
    this.matchId = o.matchId;
    this.mySeat = o.seat;
    this.foeSeat = TT.other(o.seat);
    this.uid = Online.uid;
    this.foeUid = o.opponent.uid;
    this.myName = o.myName;
    this.foeName = o.opponent.name;
    this.myTitle = o.myTitle || null;                       // Ver.4.0
    this.foeTitle = (o.opponent && o.opponent.title) || null;
    // レート（Ver.4.2）。ランクマッチの画面で見せる。相手のは相手探しの時点の値
    this.myRating = typeof o.myRating === 'number' ? o.myRating : null;
    this.foeRating = (o.opponent && typeof o.opponent.rating === 'number') ? o.opponent.rating : null;
    this.matchRef = this.db.collection('matches').doc(o.matchId);
    this.selectMs = o.selectMs || TT.SELECT_MS;              // Ver.8.9
    this.state = null;
    this.myDeck = [];
  }

  OnlineTransport.prototype.bindState = function (st) { this.state = st; };

  /** ドキュメントの条件が満たされるまで待つ */
  function waitFor(ref, test, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false, timer = null;
      var unsub = ref.onSnapshot(function (snap) {
        if (done) return;
        var d = snap.exists ? snap.data() : null;
        var v = test(d);
        if (v !== undefined && v !== null && v !== false) {
          done = true; clearTimeout(timer); unsub(); resolve(v);
        }
      }, function (err) { if (!done) { done = true; clearTimeout(timer); reject(err); } });
      timer = setTimeout(function () {
        if (done) return;
        done = true; unsub();
        reject(new Error('timeout'));
      }, timeoutMs);
    });
  }

  /**
   * { map: { key: value } } を作る。
   * set(..., {merge:true}) に渡すと、そのキーだけを触ってドキュメントも作成する。
   * update() と違ってドキュメントの存在を前提にしなくてよい。
   */
  /**
   * Firestore に保存できない値を探す。見つかったら場所を文字列で返す。
   *   - 配列の入れ子（配列の要素が配列）
   *   - undefined
   *   - 関数
   */
  function findUnsupported(value, path, inArray) {
    path = path || '';
    if (value === undefined) return (path || '(ルート)') + ' が undefined';
    if (typeof value === 'function') return (path || '(ルート)') + ' が関数';
    if (Array.isArray(value)) {
      if (inArray) return path + ' が配列の入れ子';
      for (var i = 0; i < value.length; i++) {
        var r = findUnsupported(value[i], path + '[' + i + ']', true);
        if (r) return r;
      }
      return null;
    }
    if (value && typeof value === 'object') {
      for (var k in value) {
        if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
        var r2 = findUnsupported(value[k], path ? path + '.' + k : k, false);
        if (r2) return r2;
      }
    }
    return null;
  }

  function nest(map, key, value) {
    var o = {}; o[map] = {}; o[map][key] = value; return o;
  }

  OnlineTransport.prototype.roundRef = function (roundNo) {
    return this.matchRef.collection('rounds').doc(String(roundNo));
  };

  OnlineTransport.prototype.start = async function (myDeck) {
    // プログラムは山札に混ぜず脇に置く。相手には「持っているか」だけを伝える。
    var split = TT.splitProgram(myDeck);
    this.myProgram = split.program;
    var my = TT.shuffle(split.rest);
    this.myDeck = my;
    var hand = my.splice(0, 5);
    var setupRef = this.matchRef.collection('setup').doc(this.mySeat);
    await setupRef.set({
      hand: hand, deckCount: my.length, name: this.myName,
      hasProgram: !!split.program
    });

    var foeRef = this.matchRef.collection('setup').doc(this.foeSeat);
    var foe = await waitFor(foeRef, function (d) { return d && d.hand ? d : null; }, 60000);

    var decks = {}, hands = {}, counts = {}, names = {}, programs = {}, has = {};
    decks[this.mySeat] = my;           hands[this.mySeat] = hand;      counts[this.mySeat] = my.length;
    decks[this.foeSeat] = null;        hands[this.foeSeat] = foe.hand; counts[this.foeSeat] = foe.deckCount;
    names[this.mySeat] = this.myName;  names[this.foeSeat] = foe.name || this.foeName;
    programs[this.mySeat] = split.program;  programs[this.foeSeat] = null;
    has[this.mySeat] = !!split.program;     has[this.foeSeat] = !!foe.hasProgram;
    var titles = {}, ratings = {};
    titles[this.mySeat] = this.myTitle; titles[this.foeSeat] = this.foeTitle;
    ratings[this.mySeat] = this.myRating; ratings[this.foeSeat] = this.foeRating;
    return { decks: decks, hands: hands, deckCounts: counts, names: names, titles: titles, ratings: ratings,
             programs: programs, hasProgram: has };
  };

  /**
   * プログラムの中身を明かす（Ver.3.0）。
   * 山札の公開とまったく同じ形。持ち主が書き、もう一方が読む。
   * これで「展開されるまで相手には見えない」が、通信の上でも成り立つ。
   */
  OnlineTransport.prototype.revealProgram = async function (roundNo, seat) {
    var ref = this.roundRef(roundNo);
    var key = 'pg_' + seat;
    if (seat === this.mySeat) {
      var id = this.myProgram || 'none';
      await ref.set(nest('deckReveals', key, id), { merge: true });
      this.myProgram = null;
      return id === 'none' ? null : id;
    }
    try {
      var got = await waitFor(ref, function (d) {
        if (!d || !d.deckReveals) return null;
        var v = d.deckReveals[key];
        return v ? { v: v } : null;
      }, 20000);
      return got.v === 'none' ? null : got.v;
    } catch (e) { return null; }
  };

  /** コミット → リビール → 検証（仕様書 12.3） */
  OnlineTransport.prototype.exchangeCards = async function (roundNo, myCardId) {
    var ref = this.roundRef(roundNo);
    this.curRound = roundNo;
    var nonce = TT.randomNonce();
    var commit = await TT.commitHash(this.matchId, roundNo, this.uid, myCardId, nonce);

    // set(..., {merge:true}) のマスクはデータの「葉」から作られる。
    // つまり commits: {} は葉そのものとして扱われ、マップを丸ごと空で上書きしてしまう。
    // 両者がラウンド頭で初期化を書くと、後から着いた側が相手のコミットを消す。
    // ネストしたマップで自分の席だけを書けば、ドキュメントの作成と併存を両立できる。
    await ref.set(nest('commits', this.mySeat, commit), { merge: true });

    var foeSeat = this.foeSeat;
    try {
      var c = await waitFor(ref, function (d) {
        if (!d) return null;
        if (d.resign === foeSeat) return { resigned: true };
        return d.commits && d.commits[foeSeat] ? { resigned: false } : null;
      }, this.selectMs + GRACE_MS);
      if (c.resigned) return { foul: { seat: foeSeat, reason: '相手が投了しました' } };
    } catch (e) {
      return { foul: { seat: foeSeat, reason: '相手がコミットを提出しませんでした（切断）' } };
    }

    await ref.set(nest('reveals', this.mySeat, { cardId: myCardId, nonce: nonce }), { merge: true });

    var foeRev;
    try {
      foeRev = await waitFor(ref, function (d) {
        if (!d) return null;
        if (d.resign === foeSeat) return { __resigned: true };
        return d.reveals && d.reveals[foeSeat] ? d.reveals[foeSeat] : null;
      }, this.selectMs + GRACE_MS);
      if (foeRev.__resigned) return { foul: { seat: foeSeat, reason: '相手が投了しました' } };
    } catch (e) {
      return { foul: { seat: foeSeat, reason: '相手がリビールを提出しませんでした（切断）' } };
    }

    var snap = await ref.get();
    var foeCommit = snap.get('commits.' + foeSeat);
    var recomputed = await TT.commitHash(this.matchId, roundNo, this.foeUid, foeRev.cardId, foeRev.nonce);
    if (recomputed !== foeCommit) {
      return { foul: { seat: foeSeat, reason: 'コミットとリビールが一致しません（不正）' } };
    }

    var cards = {}, nonces = {};
    cards[this.mySeat] = myCardId;   cards[this.foeSeat] = foeRev.cardId;
    nonces[this.mySeat] = nonce;     nonces[this.foeSeat] = foeRev.nonce;
    return { cards: cards, nonces: nonces, foul: null };
  };

  /**
   * 効果の選択を同期する。
   *
   * 素朴に「選ぶ側が書き、待つ側が読む」だけにすると、期限ぎりぎりの書き込みで
   * 一方がタイムアウト扱い・他方が選択あり扱いになり、決定論的乱数の消費がずれる。
   * そこで両者とも「まだ書かれていなければ書き、すでにあればそれを読む」
   * というトランザクションを通す。先に着いた値が必ず両者の答えになる。
   */
  OnlineTransport.prototype.settleChoice = async function (ref, key, value) {
    var field = 'choices.' + key;
    return await this.db.runTransaction(async function (tx) {
      var snap = await tx.get(ref);
      var cur = snap.exists ? snap.get(field) : undefined;
      if (cur !== undefined && cur !== null) return cur;
      tx.set(ref, nest('choices', key, value), { merge: true });
      return value;
    });
  };

  OnlineTransport.prototype.exchangeChoice = async function (o) {
    var ref = this.roundRef(o.roundNo);
    var isMine = o.chooser === this.mySeat;

    if (isMine) {
      var pos = null;
      try {
        pos = await TT.withTimeout(o.decide(), Math.max(0, o.deadline - Date.now()));
      } catch (e) { pos = null; }
      if (pos === null || pos === undefined) pos = await o.rng.next(o.req.candidates.length);
      return await this.settleChoice(ref, o.key, pos);
    }

    try {
      var got = await waitFor(ref, function (d) {
        if (!d || !d.choices) return null;
        var v = d.choices[o.key];
        return (v === undefined || v === null) ? null : { v: v };
      }, Math.max(0, o.deadline - Date.now()) + CHOICE_GRACE_MS);
      return got.v;
    } catch (e) {
      // 相手がタイムアウトしたとみなす（仕様書 12.4）。ただし競合したら相手の値を採用する。
      var fallback = await o.rng.next(o.req.candidates.length);
      return await this.settleChoice(ref, o.key, fallback);
    }
  };

  /** 山札から公開されるカードは、持ち主が書き込んで相手が読む（仕様書 12.6） */
  OnlineTransport.prototype.revealDeckTop = async function (roundNo, key, seat) {
    var ref = this.roundRef(roundNo);
    if (seat === this.mySeat) {
      var card = this.myDeck.length ? this.myDeck.shift() : null;
      await ref.set(nest('deckReveals', key, card === null ? 'none' : card), { merge: true });
      return card;
    }
    try {
      var got = await waitFor(ref, function (d) {
        if (!d || !d.deckReveals) return null;
        var v = d.deckReveals[key];
        return v ? { v: v } : null;
      }, 20000);
      return got.v === 'none' ? null : got.v;
    } catch (e) { return null; }
  };

  OnlineTransport.prototype.returnToDeck = async function (seat, cardId, where) {
    if (seat !== this.mySeat) return;
    this.myDeck.push(cardId);                          // 引くのは先頭からなので、末尾＝一番下
    if (where !== 'bottom') TT.shuffle(this.myDeck);   // 「一番下」の指定があるときは混ぜない
  };

  /** 両クライアントの解決結果を突き合わせる（仕様書 12.3 手順6） */
  OnlineTransport.prototype.confirmResult = async function (roundNo, result) {
    var ref = this.roundRef(roundNo);
    var mine = JSON.stringify({ w: result.winner, p: result.points });
    await ref.set(nest('results', this.mySeat, mine), { merge: true });

    var foeSeat = this.foeSeat;
    try {
      var theirs = await waitFor(ref, function (d) {
        if (!d || !d.results) return null;
        return d.results[foeSeat] || null;
      }, 20000);
      if (theirs !== mine) {
        await ref.set({ voided: true }, { merge: true });
        return { voided: true };
      }
    } catch (e) {
      return { voided: false };   // 相手の書き込みが来ない場合は自分の結果を使う
    }
    return { voided: false };
  };

  OnlineTransport.prototype.finish = async function (result) {
    try {
      // 投了・中断で終わった場合、相手はこちらのコミットを待ち続けている。
      // 制限時間いっぱい待たせないよう、進行中のラウンドに投了を書いて即座に伝える。
      if (result && result.winner === null && this.curRound) {
        await this.roundRef(this.curRound).set({ resign: this.mySeat }, { merge: true });
      }
      await this.matchRef.set({ state: 'finished', result: result || null }, { merge: true });
    } catch (e) {}
  };

  TT.Online = Online;
  TT.findUnsupported = findUnsupported;
  TT.OnlineTransport = OnlineTransport;

})(typeof window !== 'undefined' ? window : globalThis);
