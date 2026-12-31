/* THE TEN — プレイヤーデータ / パック / ミッション（仕様書 2章・4章・11章）
 *
 * バックエンドを差し替えるだけで、ローカル保存とも Firestore とも同じ API で動く。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var P3_APOLOGY = 50;   // 第三弾の配布終了のお詫び（Ver.3.4）
  var PACK_COST = 10;
  var DECK_SLOT_MAX = 3;
  var CHAOS_SLOTS = 3;         // カオスデッキの枠数（Ver.8.0）。はじめから全部使える
  var DECK_SLOT_COST = 30;
  var REVENGE_GIFT = 50;           // 第五弾の記念ダイヤ（Ver.7.1）
  var PACK_COOLDOWN_MS = 12 * 60 * 60 * 1000;
  var CARDS_PER_PACK = 3;
  var START_DIAMONDS = 50;

  var NORMAL_MISSIONS = [
    { id: 'n_card_10',   label: 'カードを10枚獲得',   metric: 'cards', goal: 10,   reward: 10 },
    { id: 'n_card_50',   label: 'カードを50枚獲得',   metric: 'cards', goal: 50,   reward: 10 },
    { id: 'n_card_100',  label: 'カードを100枚獲得',  metric: 'cards', goal: 100,  reward: 10 },
    { id: 'n_card_500',  label: 'カードを500枚獲得',  metric: 'cards', goal: 500,  reward: 30 },
    { id: 'n_card_1000', label: 'カードを1000枚獲得', metric: 'cards', goal: 1000, reward: 50 },
    { id: 'n_win_1',     label: '対戦で1回勝利',      metric: 'wins',  goal: 1,    reward: 10 },
    { id: 'n_win_3',     label: '対戦で3回勝利',      metric: 'wins',  goal: 3,    reward: 10 },
    { id: 'n_win_10',    label: '対戦で10回勝利',     metric: 'wins',  goal: 10,   reward: 10 },
    { id: 'n_win_30',    label: '対戦で30回勝利',     metric: 'wins',  goal: 30,   reward: 30 },
    { id: 'n_win_100',   label: '対戦で100回勝利',    metric: 'wins',  goal: 100,  reward: 30 },
    { id: 'n_win_1000',  label: '対戦で1000回勝利',   metric: 'wins',  goal: 1000, reward: 300 },
    { id: 'n_friend_1',  label: 'フレンドを1人作ろう！', metric: 'friends', goal: 1, reward: 10 },
    { id: 'n_friend_2',  label: 'フレンドを2人作ろう！', metric: 'friends', goal: 2, reward: 10 },
    { id: 'n_friend_5',  label: 'フレンドを5人作ろう！', metric: 'friends', goal: 5, reward: 30 },

    // Ver.2.2
    { id: 'n_shutout',   label: '相手に1ポイントも取らせず勝利しよう', metric: 'shutout',  goal: 1, reward: 10 },
    { id: 'n_zero2',     label: '「最弱の0」を2枚入れて勝利しよう',    metric: 'zeroDeck', goal: 1, reward: 20 },
    // Ver.3.12：ランクの到達はダイヤではなく二つ名に。id を新しくしてあるので、
    // 以前のダイヤ版をすでに受け取った人も、あらためて二つ名を受け取れる
    // （受け取り済みの記録は id ごと。同じ id のままだと二つ名がもらえなかった）。
    // 以前に受け取ったダイヤはそのまま残る（持ち物から何も引かない）。
    { id: 'n_rank_silver',   label: 'シルバーランクに到達しよう',   metric: 'peak', tier: 'silver',   reward: 0, rewardTitle: 't_rank_silver' },
    { id: 'n_rank_division', label: 'ディビジョンランクに到達しよう', metric: 'peak', tier: 'division', reward: 0, rewardTitle: 't_rank_division' },
    { id: 'n_rank_gold',     label: 'ゴールドランクに到達しよう',   metric: 'peak', tier: 'gold',     reward: 0, rewardTitle: 't_rank_gold' },
    { id: 'n_rank_master',   label: 'マスターランクに到達しよう',   metric: 'peak', tier: 'master',   reward: 0, rewardTitle: 't_rank_master' },
    { id: 'n_master_1',  label: 'マスターランク1位になろう',    metric: 'masterTop', goal: 1, reward: 999 },

    // Ver.3.0
    { id: 'n_tower_5',  label: 'タワーモードで5Fを制覇しよう！',  metric: 'tower', goal: 5,  reward: 20 },
    { id: 'n_tower_10', label: 'タワーモードで10Fを制覇しよう！', metric: 'tower', goal: 10, reward: 50 },

    // Ver.3.4 報酬がダイヤではなく二つ名のミッション
    { id: 'n_tower_1', label: 'タワーモード1階を制覇しよう！', metric: 'tower', goal: 1,
      reward: 0, rewardTitle: 't_tower_challenger' },
    // Ver.3.8。「到達」はその階を制覇したこととして数える（既存のタワーの
    // ミッションはすべて制覇基準で、20F はボスを倒してこそ「王」なので）。
    // 文言に二つ名の名前を入れて、◆50 の「10Fを制覇しよう」と見分けられるようにした。
    { id: 'n_tower_10_title', label: 'タワー10Fを制覇して「タワーの鬼」になろう！', metric: 'tower', goal: 10,
      reward: 0, rewardTitle: 't_tower_oni' },
    { id: 'n_tower_20_title', label: 'タワー20Fを制覇して「タワーの王」になろう！', metric: 'tower', goal: 20,
      reward: 0, rewardTitle: 't_tower_king' },
    // Ver.3.9。進捗は最高連勝（streakBest）を見るので、連勝が途切れても達成は消えない。
    { id: 'n_streak_5_title',  label: '5連勝して「連勝の鬼」になろう！',  metric: 'streak', goal: 5,
      reward: 0, rewardTitle: 't_streak_oni' },
    { id: 'n_streak_10_title', label: '10連勝して「連勝の王」になろう！', metric: 'streak', goal: 10,
      reward: 0, rewardTitle: 't_streak_king' },
    // Ver.3.10。フリー・ランク・大会の対戦だけを数える（フレンドマッチは数えない。app.js を参照）。
    // 進捗は最高記録を見るので、連勝が途切れても達成は消えない。
    { id: 'n_pvp_3',  label: 'プレイヤーに3連勝しよう！',  metric: 'pvpStreak', goal: 3,  reward: 10 },
    { id: 'n_pvp_5',  label: 'プレイヤーに5連勝しよう！',  metric: 'pvpStreak', goal: 5,  reward: 30 },
    { id: 'n_pvp_10', label: 'プレイヤーに10連勝しよう！', metric: 'pvpStreak', goal: 10, reward: 200 },
    // Ver.3.12
    { id: 'n_level_10', label: 'レベル10に到達しよう', metric: 'level', goal: 10, reward: 20 },
    { id: 'n_level_20', label: 'レベル20に到達しよう', metric: 'level', goal: 20, reward: 40 },
    // Ver.4.3
    { id: 'n_tourney_host', label: '大会を主催しよう', metric: 'tourneyHosted', goal: 1,
      reward: 0, rewardTitle: 't_tourney_host' },
    { id: 'n_tourney_win',  label: '大会で優勝しよう', metric: 'tourneyWins',   goal: 1, reward: 20 },

    // Ver.8.8 二つ名がもらえるミッションを増やした（どれも今までの記録から数えるので、達成済みならすぐ受け取れる）
    { id: 'n_win_100_title',  label: '100回勝って「百戦錬磨」になろう',      metric: 'wins',      goal: 100,  reward: 0, rewardTitle: 't_win_100' },
    { id: 'n_win_1000_title', label: '1000回勝って「千勝の覇者」になろう',   metric: 'wins',      goal: 1000, reward: 0, rewardTitle: 't_win_1000' },
    { id: 'n_card_1000_title', label: 'カードを1000枚集めて「コレクター」になろう', metric: 'cards', goal: 1000, reward: 0, rewardTitle: 't_collector' },
    { id: 'n_shutout_10',     label: '完封勝ちを10回して「完封職人」になろう', metric: 'shutout',  goal: 10,   reward: 0, rewardTitle: 't_shutout' },
    { id: 'n_zero_5',         label: '「最弱の0」2枚で5回勝って「最弱使い」になろう', metric: 'zeroDeck', goal: 5, reward: 0, rewardTitle: 't_zero_master' },
    { id: 'n_pvp_10_title',   label: 'プレイヤーに10連勝して「無敗の挑戦者」になろう', metric: 'pvpStreak', goal: 10, reward: 0, rewardTitle: 't_pvp_10' },
    { id: 'n_level_30',       label: 'レベル30で「ベテラン」になろう',       metric: 'level',     goal: 30,   reward: 0, rewardTitle: 't_level_30' },
    { id: 'n_friend_10',      label: 'フレンドを10人作って「人気者」になろう', metric: 'friends', goal: 10,   reward: 0, rewardTitle: 't_friend_10' },
    { id: 'n_tourney_win_3',  label: '大会で3回優勝して「大会王者」になろう', metric: 'tourneyWins', goal: 3, reward: 0, rewardTitle: 't_tourney_champ' },

    // Ver.3.1
    { id: 'n_streak_5',  label: '連勝モードで5連勝しよう！',  metric: 'streak', goal: 5,  reward: 30 },
    { id: 'n_streak_10', label: '連勝モードで10連勝しよう！', metric: 'streak', goal: 10, reward: 100 }
  ];

  var DAILY_MISSIONS = [
    { id: 'd_login',  label: 'ログインする',       metric: 'login', goal: 1, reward: 10 },
    { id: 'd_card_6', label: 'カードを6枚獲得する', metric: 'cards', goal: 6, reward: 10 },
    { id: 'd_win_1',  label: '対戦で1回勝利する',   metric: 'wins',  goal: 1, reward: 10 }
  ];

  /** 次の JST 00:00 を epoch ms で返す */
  function nextJstMidnight(nowMs) {
    var JST = 9 * 3600 * 1000;
    var day = 24 * 3600 * 1000;
    return (Math.floor((nowMs + JST) / day) + 1) * day - JST;
  }

  function randomGuestName() {
    return 'ゲスト-' + String(Math.floor(1000 + Math.random() * 9000));
  }

  function emptyProfile() {
    return {
      name: randomGuestName(),
      cards: {},            // 仕様書 12.2 のとおり ID → 所持枚数
      cardsByRarity: {},    // 拡張：カード鑑賞のレア度別表示のため ID → { レア度: 枚数 }
      deck: [],            // 互換：現在選んでいるデッキの写し
      // Firestore は配列の入れ子を保存できないので、枠番号をキーにしたマップで持つ。
      // 値そのものは普通の配列なので、d.decks[0] のように数値でも引ける。
      decks: { '0': [], '1': [], '2': [] },
      deckSlots: 1,        // 解放済みの枠数（1〜3）
      activeDeck: 0,       // いま使う枠
      // カオスマッチ専用のデッキ（Ver.8.0）。3枠ともはじめから使える。
      // ふつうのデッキとは別物なので、枠の解放（ダイヤ30）とも関係しない。
      chaosDecks: { '0': [], '1': [], '2': [] },
      activeChaosDeck: 0,
      diamonds: START_DIAMONDS,
      rating: 1500,
      rankedMatches: 0,
      peakRating: 1500,          // 一度上がったランクは落ちても記録に残す
      bestMasterPosition: 0,     // マスター内の最高順位（0 は未到達）
      // シーズン（Ver.8.7）。season は 'YYYY-MM'。null は「まだ切り替えを一度もしていない」
      season: null,
      seasonMatches: 0, seasonWins: 0, seasonLosses: 0, seasonDraws: 0,
      seasonPeak: 1500,          // このシーズンで一番高かったレート（終了報酬に使う）
      seasonHistory: [],         // 終わったシーズンの記録 {season, rating, peak, matches, wins, losses}
      passXp: 0,                 // シーズンパスの経験値
      passPremium: false,        // プレミアムを買ったか
      passClaimed: { free: {}, premium: {} },
      shutoutWins: 0,            // 相手に1ポイントも渡さず勝った回数
      zeroDeckWins: 0,           // 最弱の0 を2枚入れたデッキでの勝利数
      towerCleared: 0,           // タワーで突破済みの最上階（0 は未突破。Ver.3.0）
      streakCurrent: 0,          // 連勝モードの現在の連勝数（Ver.3.1）
      streakBest: 0,             // 連勝モードの最高連勝数（Ver.3.1）
      pvpStreakCurrent: 0,       // プレイヤーへの現在の連勝数（Ver.3.10）
      pvpStreakBest: 0,          // プレイヤーへの最高連勝数（Ver.3.10）
      exp: 0,                    // 経験値の累計（Ver.3.12）。レベルはここから計算する
      revengeGiftDone: false,    // 第五弾の記念ダイヤを配ったか（Ver.7.1）
      tourneyHostedIds: [],      // 主催した大会の id（Ver.4.3）。回数ではなく id で持つので二重に数えない
      tourneyWonIds: [],         // 優勝した大会の id（Ver.4.3）
      minigames: {},             // ミニゲームの記録（Ver.3.3）
      titles: [],                // 所持している二つ名（Ver.3.2）
      titleId: null,             // いま付けている二つ名の id（null は無し）
      chatSeen: {},              // フレンドごとの既読時刻
      // rankedRating は意図的にここに置かない。
      // ランクマッチを1回でもやった人だけが持つ派生フィールドで、
      // ランキングは orderBy('rankedRating') で引く。orderBy は
      // フィールドを持たない文書を除外するので、未参加者が自動的に外れる。
      // （where('rankedMatches','>',0) + orderBy('rating') は Firestore では組めない）
      wins: 0, losses: 0, draws: 0,
      totalCardsObtained: 0,
      lastPackOpenedAt: 0,
      lastPackId: 'P1',
      missions: {
        normal: { claimed: {} },
        daily: { login: 0, cards: 0, wins: 0, claimed: {} },
        dailyResetAt: 0
      }
    };
  }

  /* ------------------------------------------------------------------ *
   * バックエンド
   * ------------------------------------------------------------------ */

  var LocalBackend = {
    key: 'theten:profile',
    id: 'local',
    async load() {
      try {
        var raw = localStorage.getItem(this.key);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    },
    async save(data) {
      localStorage.setItem(this.key, JSON.stringify(data));
    },
    async now() { return Date.now(); }
  };

  /* ------------------------------------------------------------------ *
   * Profile
   * ------------------------------------------------------------------ */

  var Profile = {
    backend: LocalBackend,
    data: null,
    listeners: [],

    onChange(fn) { this.listeners.push(fn); },
    emit() { this.listeners.forEach(function (f) { try { f(Profile.data); } catch (e) {} }); },

    async init(backend) {
      this.backend = backend || LocalBackend;
      var loaded = await this.backend.load();
      this.data = Object.assign(emptyProfile(), loaded || {});
      this.data.missions = Object.assign(emptyProfile().missions, this.data.missions || {});
      this.data.missions.daily = Object.assign({ login: 0, cards: 0, wins: 0, claimed: {} }, this.data.missions.daily);
      this.data.missions.normal = Object.assign({ claimed: {} }, this.data.missions.normal);
      // 以前のデータに rankedRating が無い場合の埋め合わせ
      if (this.data.rankedMatches > 0 && typeof this.data.rankedRating !== 'number') {
        this.data.rankedRating = this.data.rating;
      }
      // 新しく始めた人には、最初のデッキ10枚を配る（Ver.4.4）。
      // 保存データがまったく無いとき（＝初回）だけ。以前からの人の持ち物やデッキには触れない。
      // migrateDecks より前に入れて、data.deck と1枠目が同じ配列を指す関係（Ver.3.4）を保つ
      if (!loaded) this.grantStarterDeck();
      this.migrateDecks();
      var retired = this.retireCards();        // Ver.3.4 第三弾の配布終了
      var fresh = !loaded;
      var revengeGift = this.grantRevengeGift();   // Ver.7.1 第五弾の記念ダイヤ
      var nowMs = await this.backend.now();
      var seasonEnd = this.rolloverSeason(nowMs);   // Ver.8.7
      var rankTitles = this.grantRankTitles();      // Ver.8.11 ランクの二つ名
      this.rolloverDaily(nowMs);
      this.data.missions.daily.login = 1;      // ログインミッションの達成
      await this.commit();
      this.emit();
      return { fresh: fresh, retiredNotice: retired, revengeGift: revengeGift, seasonEnd: seasonEnd, rankTitles: rankTitles };
    },

    async commit() { await this.backend.save(this.data); this.emit(); },

    rolloverDaily(nowMs) {
      var m = this.data.missions;
      if (!m.dailyResetAt || nowMs >= m.dailyResetAt) {
        m.daily = { login: 0, cards: 0, wins: 0, claimed: {} };
        m.dailyResetAt = nextJstMidnight(nowMs);
        return true;
      }
      return false;
    },

    /* ---------------- 所持カード ---------------- */

    ownedCount(cardId) { return this.data.cards[cardId] || 0; },
    totalOwned() {
      var d = this.data.cards, n = 0;
      for (var k in d) n += d[k];
      return n;
    },

    addCard(cardId, rarity) {
      this.data.cards[cardId] = (this.data.cards[cardId] || 0) + 1;
      var r = this.data.cardsByRarity[cardId] || (this.data.cardsByRarity[cardId] = {});
      r[rarity] = (r[rarity] || 0) + 1;
      this.data.totalCardsObtained += 1;
      this.data.missions.daily.cards += 1;
    },

    /* ---------------- パック ---------------- */

    packStatus(nowMs) {
      var last = this.data.lastPackOpenedAt || 0;
      var remain = Math.max(0, last + PACK_COOLDOWN_MS - nowMs);
      return {
        free: remain === 0,
        remainMs: remain,
        cost: PACK_COST,
        canPay: this.data.diamonds >= PACK_COST
      };
    },

    /** 排出枠を重み付き抽選 → 枠内のカードIDから均等抽選（仕様書 4章） */
    rollCard(packId) {
      var pack = TT.PACK_BY_ID[packId] || TT.PACKS[0];
      var slots = pack.slots;
      var total = slots.reduce(function (s, x) { return s + x.weight; }, 0);
      var r = Math.random() * total, acc = 0, slot = slots[slots.length - 1];
      for (var i = 0; i < slots.length; i++) {
        acc += slots[i].weight;
        if (r < acc) { slot = slots[i]; break; }
      }
      var id = slot.pool[Math.floor(Math.random() * slot.pool.length)];
      return { cardId: id, rarity: slot.rarity, slot: slot.key };
    },

    /**
     * パックを1つ開ける。
     * 無料枠のクールダウンは2種のパックで共有する（12時間に1回、どちらかを選ぶ）。
     * ダイヤを払う場合も好きなほうを選べる。
     */
    async openPack(nowMs, packId) {
      var pack = TT.PACK_BY_ID[packId] || TT.PACKS[0];
      if (pack.retired) throw new Error('このパックは配布を終了しました');
      var st = this.packStatus(nowMs);
      if (st.free) {
        // 無料枠を使ったときだけクールダウンを始める。
        // ダイヤで開けたぶんまでタイマーを押し戻すと、
        // 課金するほど無料枠が遠のくという逆の挙動になる。
        this.data.lastPackOpenedAt = nowMs;
      } else {
        if (!st.canPay) throw new Error('ダイヤが足りません（' + PACK_COST + '個必要）');
        this.data.diamonds -= PACK_COST;
      }
      this.data.lastPackId = pack.id;
      var got = [];
      for (var i = 0; i < CARDS_PER_PACK; i++) {
        var c = this.rollCard(pack.id);
        var isNew = this.ownedCount(c.cardId) === 0;
        this.addCard(c.cardId, c.rarity);
        got.push({ cardId: c.cardId, rarity: c.rarity, isNew: isNew });
      }
      var lv = this.gainExp(TT.Level.GAIN.pack);        // パックを開けると経験値（Ver.3.12）
      await this.commit();
      return { cards: got, usedDiamonds: !st.free, pack: pack, level: lv };
    },

    /* ---------------- 対戦結果 ---------------- */

    /**
     * @param info {{ foePoints, deck }} ミッション判定に使う付帯情報（Ver.2.2）
     */
    async recordResult(outcome, mode, opponentRating, info) {
      if (outcome === 'win') { this.data.wins += 1; this.data.missions.daily.wins += 1; }
      else if (outcome === 'lose') this.data.losses += 1;
      else this.data.draws += 1;

      // プレイヤーへの連勝（Ver.3.10）。数える対戦かどうかは呼び出し側が決める（info.pvp）。
      // 勝ちだけが伸ばし、負けと引き分けは 0 に戻す（CPU連勝モードと同じ考え方）。
      if (info && info.pvp) {
        if (outcome === 'win') {
          this.data.pvpStreakCurrent = (this.data.pvpStreakCurrent || 0) + 1;
          if (this.data.pvpStreakCurrent > (this.data.pvpStreakBest || 0)) {
            this.data.pvpStreakBest = this.data.pvpStreakCurrent;
          }
        } else {
          this.data.pvpStreakCurrent = 0;
        }
      }

      if (outcome === 'win' && info) {
        if (info.foePoints === 0) this.data.shutoutWins = (this.data.shutoutWins || 0) + 1;
        var zeros = (info.deck || []).filter(function (id) { return id === 'C020'; }).length;
        if (zeros >= 2) this.data.zeroDeckWins = (this.data.zeroDeckWins || 0) + 1;
      }

      var delta = 0, protectedLoss = false;
      if (mode === 'ranked') {
        var score = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
        var before = this.data.rating;
        var raw = TT.eloUpdate(before, opponentRating, score, this.data.rankedMatches);
        this.data.rating = TT.protectRating(before, raw);   // 1700 までは下がらない（Ver.3.9）
        protectedLoss = this.data.rating > raw;
        this.data.rankedMatches += 1;
        this.data.rankedRating = this.data.rating;   // ランキングの並べ替えキー
        if (this.data.rating > (this.data.peakRating || 0)) this.data.peakRating = this.data.rating;
        // シーズンの記録（Ver.8.7）。ランキングはこのシーズンの欄で並べる
        this.data.seasonMatches = (this.data.seasonMatches || 0) + 1;
        if (outcome === 'win') this.data.seasonWins = (this.data.seasonWins || 0) + 1;
        else if (outcome === 'lose') this.data.seasonLosses = (this.data.seasonLosses || 0) + 1;
        else this.data.seasonDraws = (this.data.seasonDraws || 0) + 1;
        if (this.data.rating > (this.data.seasonPeak || 0)) this.data.seasonPeak = this.data.rating;
        if (this.data.season) this.data[TT.Season.field(this.data.season)] = this.data.rating;
        delta = this.data.rating - before;
      }
      await this.commit();
      return { ratingDelta: delta, protectedLoss: protectedLoss };
    },

    /** ランキングで自分の順位が分かったときに呼ぶ（マスター1位のミッション用） */
    async recordRankPosition(position) {
      if (!position || !TT.isAtLeast(this.data.rating, 'master')) return;
      var best = this.data.bestMasterPosition || 0;
      if (best === 0 || position < best) {
        this.data.bestMasterPosition = position;
        await this.commit();
      }
    },

    /**
     * 最初のデッキを配る（Ver.4.4）。カード10枚を持ち物に入れ、1枠目をそのデッキにする。
     * 「獲得枚数」には数えない。ミッション（カードを10枚獲得・カードを6枚獲得する）は
     * パックを開けて集めるためのものなので、配ったカードで最初から達成にはしない。
     */
    grantStarterDeck() {
      var d = this.data;
      TT.STARTER_DECK.forEach(function (id) {
        d.cards[id] = (d.cards[id] || 0) + 1;
        var r = d.cardsByRarity[id] || (d.cardsByRarity[id] = {});
        r[1] = (r[1] || 0) + 1;                   // ノーマルで配る
      });
      d.decks['0'] = TT.STARTER_DECK.slice();
    },

    /**
     * 第五弾「逆襲の始まり」の記念ダイヤ（Ver.7.1）。
     * この版になって初めてログインした人に、一度だけ配る。
     *
     * 印は Ver.5.1 のもの（elementGiftDone）とは別にしてあるので、
     * あのとき受け取った人も、今回のぶんをきちんと受け取れる。
     * 印とダイヤは同じ1回の保存に入るので、保存に失敗しても二重には配られない。
     */
    grantRevengeGift() {
      var d = this.data;
      if (d.revengeGiftDone) return null;
      d.revengeGiftDone = true;
      d.diamonds += REVENGE_GIFT;
      return { amount: REVENGE_GIFT };
    },

    /* ---------------- 大会の記録（Ver.4.3） ----------------
     * 回数ではなく大会の id を残す。同じ大会を何度開き直しても数は増えず、
     * Ver.4.3 より前に主催・優勝した大会も、一覧を開いたときに拾える。 */
    noteTournament(kind, id) {
      var key = kind === 'won' ? 'tourneyWonIds' : 'tourneyHostedIds';
      var list = this.data[key] || (this.data[key] = []);
      if (!id || list.indexOf(id) >= 0) return false;
      list.push(id);
      return true;
    },

    /* ---------------- レベル（Ver.3.12） ---------------- */

    /** 経験値を足す。保存は呼び出し側がまとめて行う（1回の出来事で2回保存しない） */
    /* ---------------- シーズン（Ver.8.7） ---------------- */

    /**
     * 開いたときに呼ぶ。シーズンが変わっていたら、前のシーズンを締めて新しく始める。
     * はじめての人（season が null）は締めずに今のシーズンから始める。
     * 締めたときだけ、お知らせ用の中身を返す。
     */
    rolloverSeason(nowMs) {
      var S = TT.Season, d = this.data, cur = S.idOf(nowMs);
      if (d.season === cur) return null;
      if (!d.season) {
        // Ver.8.7 より前から遊んでいる人は、いまのレートのままシーズン1 のランキングに載せる
        d.season = cur;
        d.seasonPeak = d.rating;
        if (d.rankedMatches > 0) d[S.field(cur)] = d.rating;
        return null;
      }
      var prev = d.season;
      // 受け取り忘れたパスの報酬は、締めるときにまとめて渡す
      var pass = this._claimPassAll();
      var played = (d.seasonMatches || 0) > 0;
      var endGift = played ? S.endReward(d.seasonPeak || d.rating) : 0;
      d.diamonds += endGift;
      var entry = {
        season: prev, rating: d.rating, peak: d.seasonPeak || d.rating,
        matches: d.seasonMatches || 0, wins: d.seasonWins || 0, losses: d.seasonLosses || 0
      };
      d.seasonHistory = (d.seasonHistory || []).concat([entry]).slice(-24);
      var before = d.rating;
      d.rating = S.softReset(d.rating);
      if (d.rankedMatches > 0) d.rankedRating = d.rating;
      d.season = cur;
      d.seasonMatches = 0; d.seasonWins = 0; d.seasonLosses = 0; d.seasonDraws = 0;
      d.seasonPeak = d.rating;
      d.passXp = 0; d.passPremium = false; d.passClaimed = { free: {}, premium: {} };
      return {
        prev: prev, next: cur, played: played, endGift: endGift,
        passDiamonds: pass.diamonds, passTitle: pass.titles.length > 0,
        ratingBefore: before, ratingAfter: d.rating, peak: entry.peak
      };
    },

    /**
     * 終わったシーズンの最高ランクの二つ名を渡す（Ver.8.11）。保存は呼び出し側。
     * 履歴をすべて見るので、この機能が入る前にシーズンを締めた人にもさかのぼって渡る。
     * 渡したら履歴に rankTitle を書くので、2回は渡さない。
     */
    grantRankTitles() {
      var S = TT.Season, d = this.data, got = [];
      var list = Array.isArray(d.titles) ? d.titles : (d.titles = []);
      (d.seasonHistory || []).forEach(function (h) {
        if (h.rankTitle || !(h.matches > 0)) return;
        var t = S.rankTitle(h.season, h.peak);
        h.rankTitle = t.id;
        if (list.some(function (x) { return (x && (x.id || x)) === t.id; })) return;
        list.push(t);
        got.push({ season: h.season, title: t });
      });
      return got;
    },

    /**
     * 終わったシーズンの順位の報酬（Ver.8.10）。
     * 順位はオンラインでしか分からないので、締めたあと（オンラインにつながったとき）に別で受け取る。
     * countAbove(field, rating) は「そのシーズンの欄で自分より上の人数」を返す関数。
     * 受け取ったら履歴に place を書くので、2回はもらえない。
     */
    async claimSeasonPlace(countAbove) {
      var S = TT.Season, d = this.data;
      var h = (d.seasonHistory || [])[(d.seasonHistory || []).length - 1];
      if (!h || h.place !== undefined) return null;
      var key = S.field(h.season);
      var final = d[key];
      if (typeof final !== 'number') { h.place = 0; await this.commit(); return null; }
      var above = await countAbove(key, final);
      if (typeof above !== 'number') return null;   // 数えられなかったら次に開いたとき
      var position = above + 1;
      h.place = position;
      var p = S.placeOf(position), badge = S.placeBadge(h.season, position);
      if (p) {
        d.diamonds += p.diamonds;
        var list = Array.isArray(d.titles) ? d.titles : (d.titles = []);
        if (!list.some(function (t) { return (t && (t.id || t)) === badge.id; })) list.push(badge);
      }
      await this.commit();
      return { season: h.season, position: position, diamonds: p ? p.diamonds : 0, badge: p ? badge : null };
    },

    /** パスの経験値を足す。上がったレベルを返す（保存は呼び出し側の commit でまとめて） */
    gainPassXp(amount) {
      var S = TT.Season;
      var before = S.levelOf(this.data.passXp);
      this.data.passXp = Math.min((this.data.passXp || 0) + (amount || 0), S.PASS.LEVELS * S.PASS.XP_PER_LEVEL);
      var after = S.levelOf(this.data.passXp);
      return { gained: amount, before: before, after: after, up: after > before };
    },

    /** パスの状態。画面に出す1レベルごとの報酬と、受け取れるかどうか */
    passState() {
      var S = TT.Season, d = this.data;
      var lv = S.levelOf(d.passXp);
      var cl = d.passClaimed || { free: {}, premium: {} };
      var rows = [];
      for (var i = 1; i <= S.PASS.LEVELS; i++) {
        var f = S.reward('free', i), p = S.reward('premium', i);
        rows.push({
          level: i, reached: lv >= i,
          free: { reward: f, claimed: !!(cl.free || {})[i], claimable: lv >= i && !(cl.free || {})[i] },
          premium: { reward: p, claimed: !!(cl.premium || {})[i],
                     claimable: d.passPremium && lv >= i && !(cl.premium || {})[i] }
        });
      }
      var claimable = rows.filter(function (r) { return r.free.claimable || r.premium.claimable; }).length;
      return {
        season: d.season, number: S.numberOf(d.season), endsAt: S.endsAt(d.season),
        level: lv, xp: d.passXp || 0, xpInLevel: (d.passXp || 0) % S.PASS.XP_PER_LEVEL,
        maxed: lv >= S.PASS.LEVELS, premium: !!d.passPremium, rows: rows, claimable: claimable
      };
    },

    /** 受け取れる報酬をすべて渡す（保存はしない） */
    _claimPassAll() {
      var S = TT.Season, d = this.data;
      var st = this.passState(), got = { diamonds: 0, titles: [] };
      d.passClaimed = d.passClaimed || { free: {}, premium: {} };
      d.passClaimed.free = d.passClaimed.free || {};
      d.passClaimed.premium = d.passClaimed.premium || {};
      var self = this;
      st.rows.forEach(function (r) {
        ['free', 'premium'].forEach(function (t) {
          if (!r[t].claimable) return;
          d.passClaimed[t][r.level] = true;
          got.diamonds += r[t].reward.diamonds || 0;
          if (r[t].reward.title && !self.hasTitle(r[t].reward.title)) {
            d.titles.push({ id: r[t].reward.title });
            if (!d.titleId) d.titleId = r[t].reward.title;
            got.titles.push(TT.Titles.normalize({ id: r[t].reward.title }));
          }
        });
      });
      d.diamonds += got.diamonds;
      return got;
    },

    async claimPassAll() {
      var got = this._claimPassAll();
      await this.commit();
      return got;
    },

    async buyPassPremium() {
      var price = TT.Season.PASS.PREMIUM_PRICE;
      if (this.data.passPremium) throw new Error('すでに持っています');
      if (this.data.diamonds < price) throw new Error('ダイヤが足りません（' + price + '個必要）');
      this.data.diamonds -= price;
      this.data.passPremium = true;
      await this.commit();
    },

    gainExp(amount) {
      var g = TT.Level.gain(this.data.exp || 0, amount);
      this.data.exp = g.after;
      return g;
    },

    level() { return TT.Level.levelOf(this.data.exp || 0); },

    /* ---------------- カード売買（Ver.3.5） ---------------- */

    /**
     * 売買の結果を取り込む。書き換わるのはダイヤ・枚数・レア度別枚数の3つだけなので、
     * その3つだけを写す。持ち物をまるごと差し替えると、data.deck と
     * 選んでいるデッキ枠が同じ配列を指している関係（Ver.3.4）が切れてしまう。
     */
    applyMarket(next) {
      this.data.diamonds = next.diamonds;
      this.data.cards = next.cards;
      this.data.cardsByRarity = next.cardsByRarity;
    },

    /* ---------------- ミニゲーム（Ver.3.3） ---------------- */

    /** 記録は後から増えうるので、読むときに既定値を補う */
    miniRecord(game) {
      var all = this.data.minigames || (this.data.minigames = {});
      if (!all[game]) all[game] = { best: null, wins: 0, losses: 0, draws: 0, plays: 0 };
      return all[game];
    },

    /** 一人用の結果。自己記録は小さいほうだけ残る。 */
    async recordMiniPlay(game, score) {
      var r = this.miniRecord(game);
      var before = r.best;
      r.plays += 1;
      r.best = TT.MiniGames.better(r.best, score);
      await this.commit();
      return { best: r.best, newBest: r.best !== before && score != null };
    },

    /** オンライン対戦の結果。自己記録も同じように更新する。 */
    async recordMiniBattle(game, score, outcome) {
      var r = this.miniRecord(game);
      var before = r.best;
      r.plays += 1;
      r.best = TT.MiniGames.better(r.best, score);
      if (outcome === 'win') r.wins += 1;
      else if (outcome === 'lose') r.losses += 1;
      else r.draws += 1;
      await this.commit();
      return { best: r.best, newBest: r.best !== before && score != null };
    },

    /* ---------------- 二つ名（Ver.3.2） ---------------- */

    /** いま付けている二つ名（付けていなければ null） */
    equippedTitle() {
      if (!this.data.titleId) return null;
      var hit = (this.data.titles || []).filter(function (t) {
        return (t.id || t) === this.data.titleId;
      }, this)[0];
      return TT.Titles.normalize(hit || null);
    },

    ownedTitles() {
      return (this.data.titles || []).map(TT.Titles.normalize).filter(Boolean);
    },

    hasTitle(id) {
      return (this.data.titles || []).some(function (t) { return (t.id || t) === id; });
    },

    /** ショップで公式の二つ名を買う */
    async buyTitle(id) {
      var def = TT.Titles.byId(id);
      if (!def) throw new Error('その二つ名はありません');
      if (this.hasTitle(id)) throw new Error('すでに持っています');
      if (this.data.diamonds < def.price) throw new Error('ダイヤが足りません');
      this.data.diamonds -= def.price;
      this.data.titles.push({ id: def.id });
      if (!this.data.titleId) this.data.titleId = def.id;   // 最初の1つは自動で付ける
      await this.commit();
      return TT.Titles.normalize({ id: def.id });
    },

    /** 大会の賞品などで受け取る。すでに持っていれば何もしない。 */
    async grantTitle(entry) {
      if (!entry || !entry.id) return null;
      if (this.hasTitle(entry.id)) return TT.Titles.normalize(entry);
      this.data.titles.push(entry);
      if (!this.data.titleId) this.data.titleId = entry.id;
      await this.commit();
      return TT.Titles.normalize(entry);
    },

    /** 付け替える。null で外す。 */
    async setTitle(id) {
      if (id && !this.hasTitle(id)) throw new Error('持っていない二つ名です');
      this.data.titleId = id || null;
      await this.commit();
    },

    /* ---------------- 連勝モード（Ver.3.1） ---------------- */

    /**
     * 連勝モードの1戦ぶんを記録する。
     * 勝ちだけが連勝を伸ばす。引き分けも負けと同じく 0 に戻る
     * （「連勝」は勝ち続けた本数なので、勝っていない試合は数えない）。
     * @returns {{current:number, best:number, brokeAt:number, newBest:boolean}}
     */
    async recordStreak(won) {
      var before = this.data.streakCurrent || 0;
      var bestBefore = this.data.streakBest || 0;
      this.data.streakCurrent = won ? before + 1 : 0;
      var newBest = this.data.streakCurrent > bestBefore;
      if (newBest) this.data.streakBest = this.data.streakCurrent;
      await this.commit();
      return {
        current: this.data.streakCurrent,
        best: this.data.streakBest || 0,
        brokeAt: won ? 0 : before,
        newBest: newBest
      };
    },

    /* ---------------- タワー（Ver.3.0） ---------------- */

    /** 挑戦できる最上階 */
    towerFloor() { return TT.Tower.reachedFloor(this.data.towerCleared || 0); },

    towerUnlocked(floor) { return floor <= this.towerFloor(); },

    /**
     * タワーで1階ぶん勝った。
     * 記録が伸びるのは「今いちばん上の階」を初めて抜けたときだけ。
     * 下の階を遊び直しても進捗は動かない。
     * @returns {{ advanced: boolean, cleared: number, allClear: boolean }}
     */
    async clearTowerFloor(floor) {
      var before = this.data.towerCleared || 0;
      var top = TT.Tower.TOP_FLOOR;
      if (floor !== before + 1 || floor > top) {
        return { advanced: false, cleared: before, allClear: before >= top };
      }
      this.data.towerCleared = floor;
      await this.commit();
      return { advanced: true, cleared: floor, allClear: floor >= top };
    },

    /** 未読のあるフレンドかどうか（Ver.2.2） */
    chatUnread(link) {
      if (!link || !link.lastMessageAt) return false;
      if (link.lastMessageFrom === TT.Online.uid) return false;
      return link.lastMessageAt > ((this.data.chatSeen || {})[link.pairId] || 0);
    },

    async markChatRead(pairId, atMs) {
      if (!this.data.chatSeen) this.data.chatSeen = {};
      if ((this.data.chatSeen[pairId] || 0) >= atMs) return;
      this.data.chatSeen[pairId] = atMs;
      await this.commit();
    },

    /* ---------------- ミッション ---------------- */

    missionState() {
      var d = this.data;
      var normal = NORMAL_MISSIONS.map(function (m) {
        // ランク系の目標値はレートの下限そのもの
        var goal = m.tier ? TT.TIER_MIN[m.tier] : m.goal;
        var cur;
        switch (m.metric) {
          case 'cards':     cur = d.totalCardsObtained; break;
          case 'friends':   cur = d.friendCount || 0; break;
          case 'shutout':   cur = d.shutoutWins || 0; break;
          case 'zeroDeck':  cur = d.zeroDeckWins || 0; break;
          case 'peak':      cur = d.peakRating || d.rating || 0; break;
          case 'masterTop': cur = d.bestMasterPosition === 1 ? 1 : 0; break;
          case 'tower':     cur = d.towerCleared || 0; break;
          case 'streak':    cur = d.streakBest || 0; break;
          case 'pvpStreak': cur = d.pvpStreakBest || 0; break;
          case 'level':     cur = TT.Level.levelOf(d.exp || 0); break;
          case 'tourneyHosted': cur = (d.tourneyHostedIds || []).length; break;
          case 'tourneyWins':   cur = (d.tourneyWonIds || []).length; break;
          default:          cur = d.wins;
        }
        return {
          def: m, current: Math.min(cur, goal), goal: goal,
          claimed: !!d.missions.normal.claimed[m.id],
          claimable: cur >= goal && !d.missions.normal.claimed[m.id]
        };
      });
      var daily = DAILY_MISSIONS.map(function (m) {
        var cur = d.missions.daily[m.metric] || 0;
        return {
          def: m, current: Math.min(cur, m.goal), goal: m.goal,
          claimed: !!d.missions.daily.claimed[m.id],
          claimable: cur >= m.goal && !d.missions.daily.claimed[m.id]
        };
      });
      return { normal: normal, daily: daily, resetAt: d.missions.dailyResetAt };
    },

    /**
     * 報酬を渡す。ダイヤと二つ名のどちらか、または両方（Ver.3.4）。
     * ここを1か所にしておかないと、個別受け取りとまとめ受け取りで
     * 片方だけ二つ名を渡し忘れる、といった食い違いが起きる。
     */
    applyReward(def) {
      var bucket = def.id.charAt(0) === 'n' ? this.data.missions.normal : this.data.missions.daily;
      bucket.claimed[def.id] = true;
      var got = { diamonds: def.reward || 0, title: null };
      this.data.diamonds += got.diamonds;
      if (def.rewardTitle && !this.hasTitle(def.rewardTitle)) {
        this.data.titles.push({ id: def.rewardTitle });
        if (!this.data.titleId) this.data.titleId = def.rewardTitle;
        got.title = TT.Titles.normalize({ id: def.rewardTitle });
      }
      return got;
    },

    async claimMission(id) {
      var st = this.missionState();
      var all = st.normal.concat(st.daily);
      var hit = all.find(function (x) { return x.def.id === id; });
      if (!hit || !hit.claimable) throw new Error('まだ受け取れません');
      var got = this.applyReward(hit.def);
      await this.commit();
      return got;
    },

    /** まとめて受け取る。ダイヤ0でも二つ名だけ受け取った場合があるので、件数で判断する。 */
    async claimAll() {
      var st = this.missionState();
      var claimables = st.normal.concat(st.daily).filter(function (x) { return x.claimable; });
      var total = { diamonds: 0, titles: [], count: claimables.length };
      for (var i = 0; i < claimables.length; i++) {
        var got = this.applyReward(claimables[i].def);
        total.diamonds += got.diamonds;
        if (got.title) total.titles.push(got.title);
      }
      if (claimables.length) await this.commit();
      return total;
    },

    /* ---------------- デッキ ---------------- */

    /* ---------------- デッキ枠（Ver.2.0） ---------------- */

    /**
     * 1枠だけだった頃のデータを3枠の形に移す。
     * data.deck は「今選んでいる枠の写し」として残す。対戦開始や
     * 保存済みデータを読む経路がここを見ているため、消さずに同期させる。
     */
    /**
     * 配布を終えたパックのカードを、すべてのデッキ枠から外す（Ver.3.4）。
     * 持ち物からは消さない。カードはそのまま残り、カード鑑賞でも見られる。
     *
     * お詫びは「第三弾を持っていた人」に1回だけ。フラグを持ち物と一緒に
     * 保存するので、何度起動しても二重には配らない。
     * @returns {{ removed:number, compensated:number } | null} 知らせるものが無ければ null
     */
    retireCards() {
      var d = this.data;
      var removed = 0;
      Object.keys(d.decks || {}).forEach(function (k) {
        var deck = d.decks[k];
        if (!Array.isArray(deck)) return;
        for (var i = deck.length - 1; i >= 0; i--) {
          if (TT.isRetiredCard(deck[i])) { deck.splice(i, 1); removed++; }
        }
      });

      if (d.p3RetiredNoticed) return null;
      var owned = Object.keys(d.cards || {}).some(function (id) {
        return d.cards[id] > 0 && TT.isRetiredCard(id);
      });
      d.p3RetiredNoticed = true;          // 持っていなかった人にも立てておく（あとで引けないので）
      if (!owned) return null;
      d.diamonds += P3_APOLOGY;
      return { removed: removed, compensated: P3_APOLOGY };
    },

    migrateDecks() {
      var d = this.data;
      // 受け取りうる形は3通り：
      //   1. マップ  { "0": [...], ... }        … 現行
      //   2. 配列の配列 [[...], ...]            … 一時的に保存していた形
      //   3. decks が無く deck だけ             … 1枠だった頃
      var raw = d.decks;
      var next = { '0': [], '1': [], '2': [] };
      if (raw && typeof raw === 'object') {
        for (var i = 0; i < DECK_SLOT_MAX; i++) {
          var v = raw[i] !== undefined ? raw[i] : raw[String(i)];
          if (Array.isArray(v)) next[String(i)] = v.filter(function (x) { return typeof x === 'string'; });
        }
      }
      d.decks = next;

      // カオスデッキ（Ver.8.0）。同じ形で、こちらは常に3枠。
      var rawC = d.chaosDecks;
      var nextC = { '0': [], '1': [], '2': [] };
      if (rawC && typeof rawC === 'object') {
        for (var ci = 0; ci < CHAOS_SLOTS; ci++) {
          var cv = rawC[ci] !== undefined ? rawC[ci] : rawC[String(ci)];
          if (Array.isArray(cv)) nextC[String(ci)] = cv.filter(function (x) { return typeof x === 'string'; });
        }
      }
      d.chaosDecks = nextC;
      d.activeChaosDeck = Math.min(CHAOS_SLOTS - 1, Math.max(0, d.activeChaosDeck || 0));

      // 全枠が空で deck だけ中身があるなら、それが1枠だった頃のデータ
      var allEmpty = true;
      for (var k = 0; k < DECK_SLOT_MAX; k++) if (d.decks[String(k)].length) allEmpty = false;
      if (allEmpty && Array.isArray(d.deck) && d.deck.length) {
        d.decks['0'] = d.deck.slice();
      }
      d.deckSlots = Math.min(DECK_SLOT_MAX, Math.max(1, d.deckSlots || 1));
      d.activeDeck = Math.min(d.deckSlots - 1, Math.max(0, d.activeDeck || 0));
      this.syncActiveDeck();
    },

    /** decks[activeDeck] と deck を同じ配列にする（どちらから触っても壊れないように） */
    syncActiveDeck() {
      this.data.deck = this.data.decks[String(this.data.activeDeck)];
    },

    activeDeckCards() { return this.data.decks[String(this.data.activeDeck)]; },

    /* ---------------- カオスデッキ（Ver.8.0） ---------------- */

    chaosDeckCards(i) {
      var idx = typeof i === 'number' ? i : this.data.activeChaosDeck;
      return (this.data.chaosDecks || {})[String(idx)] || [];
    },
    async setChaosDeck(cards, i) {
      var idx = typeof i === 'number' ? i : this.data.activeChaosDeck;
      this.data.chaosDecks[String(idx)] = cards.slice();
      await this.commit();
    },
    async selectChaosDeck(i) {
      var idx = Math.min(CHAOS_SLOTS - 1, Math.max(0, i | 0));
      this.data.activeChaosDeck = idx;
      await this.commit();
    },
    /** いまのカオスデッキが対戦に使える形か */
    chaosDeckValid(i) {
      return TT.validateDeck(this.chaosDeckCards(i), this.data.cards, { chaos: true });
    },
    /** カオスマッチで選べるカード：持っている通常カード ＋ カオス専用カード全部 */
    chaosPool() {
      var owned = this.data.cards, out = [];
      TT.activeCardIds().forEach(function (id) {
        if (TT.CARDS[id] && TT.CARDS[id].program) return;   // プログラムは配布終了
        if ((owned[id] || 0) > 0) out.push(id);
      });
      return TT.CHAOS_IDS.concat(out);
    },
    /** カオスデッキのおまかせ編成。カオス専用カードを軸にして10枚そろえる */
    autoChaosDeck() {
      var pool = TT.CHAOS_IDS.slice();
      var deck = [], byId = {}, tens = 0;
      var self = this;
      function push(id) {
        if (deck.length >= 10) return;
        if ((byId[id] || 0) >= 2) return;
        if (TT.tenKey(id) && tens >= 1) return;
        deck.push(id); byId[id] = (byId[id] || 0) + 1;
        if (TT.tenKey(id)) tens++;
      }
      pool.forEach(function (id) { push(id); });          // まずカオス専用を1枚ずつ
      pool.forEach(function (id) { push(id); });          // 足りなければ2枚目
      if (deck.length < 10) {
        this.chaosPool().forEach(function (id) {
          if ((self.data.cards[id] || 0) > 0 || TT.isChaosCard(id)) push(id);
        });
      }
      return deck.length === 10 ? deck : null;
    },

    deckSlotCost() { return DECK_SLOT_COST; },
    deckSlotMax() { return DECK_SLOT_MAX; },

    async selectDeck(i) {
      if (i < 0 || i >= this.data.deckSlots) return;
      this.data.activeDeck = i;
      this.syncActiveDeck();
      await this.commit();
    },

    async unlockDeckSlot() {
      var d = this.data;
      if (d.deckSlots >= DECK_SLOT_MAX) throw new Error('デッキ枠はすでに最大です');
      if (d.diamonds < DECK_SLOT_COST) {
        throw new Error('ダイヤが足りません（' + DECK_SLOT_COST + '個必要）');
      }
      d.diamonds -= DECK_SLOT_COST;
      d.deckSlots += 1;
      await this.commit();
      return d.deckSlots;
    },

    deckValidation(i) {
      var deck = typeof i === 'number' ? this.data.decks[String(i)] : this.activeDeckCards();
      return TT.validateDeck(deck, this.data.cards);
    },

    /** 所持カードから合法なデッキを自動で組む。組めなければ null。 */
    /** 指定した枠に組む。省略時は今選んでいる枠。 */
    async setDeck(cards, i) {
      var idx = typeof i === 'number' ? i : this.data.activeDeck;
      this.data.decks[String(idx)] = cards.slice();
      if (idx === this.data.activeDeck) this.syncActiveDeck();
      await this.commit();
    },

    autoDeck() {
      var owned = this.data.cards;
      var pool = [];
      Object.keys(owned).forEach(function (id) {
        // プログラムはおまかせ編成では入れない。山札から1枚抜けるうえ、
        // 展開のタイミングまで含めて組む札なので、自分で選んでもらう。
        if (TT.CARDS[id] && TT.CARDS[id].program) return;
        if (TT.isRetiredCard(id)) return;          // 配布終了のカード（Ver.3.4）
        for (var i = 0; i < owned[id]; i++) pool.push(id);
      });
      // 数値が高いものを優先しつつ、同じ数字は2枚まで。
      pool.sort(function (a, b) { return TT.CARDS[b].value - TT.CARDS[a].value; });
      var deck = [], byVal = {}, tens = 0;
      pool.forEach(function (id) {
        if (deck.length >= 10) return;
        var c = TT.CARDS[id];
        if ((byVal[c.value] || 0) >= 2) return;
        // 最強の10 は色違い（Ver.6.0）と合わせて1枚まで（Ver.7.6 の不具合修正）。
        // 以前は C019 だけを見ていたので、通常＋色違いの2枚が入り、
        // 出来上がったデッキが編成の決まりを満たさず対戦できなかった。
        if (TT.tenKey(id) && tens >= 1) return;
        deck.push(id); byVal[c.value] = (byVal[c.value] || 0) + 1;
        if (TT.tenKey(id)) tens++;
      });
      return deck.length === 10 ? deck : null;
    }
  };

  TT.Profile = Profile;
  TT.LocalBackend = LocalBackend;
  TT.NORMAL_MISSIONS = NORMAL_MISSIONS;
  TT.DAILY_MISSIONS = DAILY_MISSIONS;
  TT.PACK_COST = PACK_COST;
  TT.PACK_COOLDOWN_MS = PACK_COOLDOWN_MS;
  TT.nextJstMidnight = nextJstMidnight;
  TT.randomGuestName = randomGuestName;

})(typeof window !== 'undefined' ? window : globalThis);
