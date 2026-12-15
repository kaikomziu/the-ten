/* THE TEN — ボスバトル（Ver.7.2）
 *
 * 期間限定イベント。ボスは1体で、遊んでいる全員で同じ体力を削る。
 * 1回勝つごとに体力が 1 減り、その1点がそのプレイヤーの「与えたダメージ」になる。
 *
 * ここには決まりごとだけを置く（通信も DOM も触らない）。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  /* イベントの一覧。期間を変えたいときはここだけ直せばよい。
     日時はその端末の時計で読む（ms）。 */
  var EVENTS = [
    {
      id: 'boss01',
      name: 'ボスバトル01',
      lead: 'みんなで1体のボスに挑む期間限定イベント！',
      hpMax: 100,
      startAt: new Date(2026, 8, 26, 0, 0).getTime(),   // 2026/09/26
      endAt:   new Date(2026, 9, 1, 0, 0).getTime()     // 2026/09/30 の終わりまで
    }
  ];

  function eventById(id) {
    return EVENTS.filter(function (e) { return e.id === id; })[0] || null;
  }

  /** いま挑めるイベント。無ければ null */
  function currentEvent(now) {
    return EVENTS.filter(function (e) { return now >= e.startAt && now < e.endAt; })[0] || null;
  }

  /** 'before'（まだ）｜'open'（開催中）｜'ended'（終わった） */
  function phaseOf(ev, now) {
    if (!ev) return 'ended';
    if (now < ev.startAt) return 'before';
    if (now >= ev.endAt) return 'ended';
    return 'open';
  }

  /** 残り体力の見え方。倒しきったら 0 で止める */
  /**
   * これまでに全員で与えたダメージの合計（Ver.7.6）。
   *
   * 記録にはもともと「残り体力（hp）」だけを書いていた。ところが体力の最大値を
   * 変えると残りの数字は意味を持たなくなる。実際 Ver.7.6 で 300 → 100 にしたとき、
   * 残り270 が新しい上限100 に丸められて**満タンに戻って見えた**。
   *
   * そこで記録の意味を「残り」ではなく「与えた合計」に読み替える。
   * dealt があればそれを使い、無ければ**その記録が書かれた当時の最大値**
   * （hpMax）から引いて求める。こうすれば最大値をあとから変えても、
   * それまでのダメージはそのまま引き継がれる。
   */
  function dealtOf(ev, state) {
    if (!state) return 0;
    if (typeof state.dealt === 'number') return Math.max(0, state.dealt);
    var max = typeof state.hpMax === 'number' ? state.hpMax : ev.hpMax;
    var left = typeof state.hp === 'number' ? state.hp : max;
    return Math.max(0, max - left);
  }

  function hpOf(ev, state) {
    return Math.max(0, ev.hpMax - dealtOf(ev, state));
  }

  function isDefeated(ev, state) { return hpOf(ev, state) <= 0; }

  /** まだ挑めるか（開催中で、体力が残っている） */
  function canChallenge(ev, state, now) {
    return phaseOf(ev, now) === 'open' && !isDefeated(ev, state);
  }

  /**
   * ボスのデッキ。最強の10 ＋ 配布中のカードから9枚。
   * rand は 0以上1未満を返す関数（検証では固定のものを渡す）。
   *
   * 配布を終えたカードとプログラムは入れない。
   * 最強の10 は色違い（Ver.6.0）と合わせて1枚まで（Ver.7.5 の修正）。
   * 直す前は残り9枚のくじに 最強の10 と色違いも入っていたので、
   * 2枚以上入ることが 44% ほどあり（最大5枚）、デッキ編成の決まり
   * （最強の10 は色違いと合わせて1枚まで）とも食い違っていた。
   * 同じカードが重なること自体はある（ボスなので強くてよい）。
   */
  function makeDeck(rand) {
    rand = rand || Math.random;
    var pool = TT.activeCardIds().filter(function (id) {
      var c = TT.CARDS[id];
      if (!c || c.program) return false;   // プログラムは専用の置き場が要るので混ぜない
      return !TT.tenKey(id);               // 最強の10 とその色違いは、下で1枚だけ入れる
    });
    var deck = ['C019'];                   // 最強の10（必ず1枚）
    for (var i = 0; i < 9; i++) {
      deck.push(pool[Math.floor(rand() * pool.length) % pool.length]);
    }
    return deck;
  }

  /* 連勝ボーナス（Ver.7.4）。5連勝目からは1回の勝ちで2削れる。 */
  var STREAK_BONUS_AT = 5;
  var BONUS_DAMAGE = 2;
  var BASE_DAMAGE = 1;

  /** その勝ちで削れる量。連勝数は「その勝ちを数えたあと」の値を渡す */
  function damageFor(streakAfterWin) {
    return streakAfterWin >= STREAK_BONUS_AT ? BONUS_DAMAGE : BASE_DAMAGE;
  }

  /**
   * 勝ったときの結果（純粋な計算）。引数は書き換えない。
   * mine は自分の記録 { damage, streak, bestStreak }（無ければ 0 から）。
   * 体力が残っていないときは何も起きない（amount 0）。
   */
  function applyWin(ev, state, mine) {
    var have = mine || {};
    var hp = hpOf(ev, state);
    var streak0 = have.streak || 0;
    var best0 = have.bestStreak || 0;
    var dmg0 = have.damage || 0;
    if (hp <= 0) {
      return { hp: 0, dealt: dealtOf(ev, state), amount: 0,
               streak: streak0, bestStreak: best0, damage: dmg0 };
    }
    var streak = streak0 + 1;
    // 残り体力より多くは削らない。こうしないと「与えたダメージの合計」と
    // 「減った体力」が食い違う（最後の1点に2ダメージが入ったとき）
    var amount = Math.min(damageFor(streak), hp);
    return {
      hp: hp - amount,
      dealt: dealtOf(ev, state) + amount,
      amount: amount,
      streak: streak,
      bestStreak: Math.max(best0, streak),
      damage: dmg0 + amount
    };
  }

  /** 負け・引き分けのときは連勝が途切れる。最高記録は残る。 */
  function applyLoss(mine) {
    var have = mine || {};
    return { streak: 0, bestStreak: have.bestStreak || 0, damage: have.damage || 0 };
  }

  /** いま連勝ボーナスが乗っているか（次の勝ちで2削れるか） */
  function bonusActive(mine) {
    return ((mine && mine.streak) || 0) + 1 >= STREAK_BONUS_AT;
  }

  /* ---------------- 終わったあとの報酬（Ver.7.6） ----------------
   * 体力を1以上削った人に、二つ名「ボスハンター」と、削ったぶんのダイヤを渡す。
   * 受け取れるのはイベントが終わってから。1回だけ。 */
  var REWARD_TITLE_ID = 't_boss_hunter';

  /**
   * いま受け取れる報酬（純粋な計算）。row は自分の記録。
   * 'notYet'（まだ開催中）｜'none'（削っていない／受け取り済み）｜'ready'（受け取れる）
   */
  /**
   * イベントがもう終わっているか。
   * 期間が過ぎたときだけでなく、**ボスが倒れたときも終わり**とする。
   * 倒れたらもう誰も挑めない（canChallenge が false）ので、
   * そこから期間の終わりまで報酬を待たせる理由がないため。
   * state を渡さなければ「倒れていない」とみなす。
   */
  function isOver(ev, state, now) {
    return phaseOf(ev, now) === 'ended' || isDefeated(ev, state);
  }

  function rewardState(ev, row, now, state) {
    if (!isOver(ev, state, now)) return 'notYet';
    if (!row || !(row.damage > 0)) return 'none';
    if (row.rewardClaimed) return 'none';
    return 'ready';
  }

  function rewardFor(ev, row, now, state) {
    if (rewardState(ev, row, now, state) !== 'ready') return { diamonds: 0, titleId: null };
    return { diamonds: row.damage, titleId: REWARD_TITLE_ID };
  }

  /** ダメージの多い順。同じなら先に到達した人（updatedAt が早い）を上に */
  function rankDamage(rows) {
    return (rows || []).slice().sort(function (a, b) {
      if ((b.damage || 0) !== (a.damage || 0)) return (b.damage || 0) - (a.damage || 0);
      return (a.updatedAt || 0) - (b.updatedAt || 0);
    });
  }

  TT.Boss = {
    EVENTS: EVENTS,
    eventById: eventById,
    currentEvent: currentEvent,
    phaseOf: phaseOf,
    hpOf: hpOf,
    dealtOf: dealtOf,
    isDefeated: isDefeated,
    canChallenge: canChallenge,
    makeDeck: makeDeck,
    STREAK_BONUS_AT: STREAK_BONUS_AT,
    BONUS_DAMAGE: BONUS_DAMAGE,
    damageFor: damageFor,
    bonusActive: bonusActive,
    applyWin: applyWin,
    applyLoss: applyLoss,
    rankDamage: rankDamage,
    REWARD_TITLE_ID: REWARD_TITLE_ID,
    isOver: isOver,
    rewardState: rewardState,
    rewardFor: rewardFor
  };

})(typeof window !== 'undefined' ? window : globalThis);
