/* THE TEN — レベル（Ver.3.12）
 *
 * 経験値（EXP）をためるとレベルが上がる。決まりごとだけをここに置く。
 *
 *   もらえる経験値
 *     CPU に勝つ（ひとりで練習・連勝モード・タワー）  5
 *     プレイヤーに勝つ（フリー・ランク・大会）        10   ※フレンドマッチは入らない
 *     パックを開ける                                   10
 *
 *   レベルの境目（そのレベルになるのに必要な累計）
 *     Lv1 0 / Lv2 10 / Lv3 30 / Lv4 60 / Lv5 100 / Lv6 200 / Lv7 300 …
 *     Lv5 から先は 100 ごとに1つ上がる（LvN = (N−4)×100）
 *
 * フレンドマッチを入れないのは、プレイヤーへの連勝（Ver.3.10）と同じ理由。
 * 友達にわざと負けてもらえば、いくらでも経験値を稼げてしまう。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var GAIN = { cpuWin: 5, pvpWin: 10, pack: 10 };
  var EARLY = [0, 10, 30, 60, 100];   // Lv1〜Lv5

  /** そのレベルになるのに必要な累計経験値 */
  function threshold(level) {
    if (level <= 1) return 0;
    if (level <= EARLY.length) return EARLY[level - 1];
    return (level - 4) * 100;
  }

  /** 累計経験値からレベルを出す */
  function levelOf(exp) {
    exp = Math.max(0, Math.floor(exp || 0));
    if (exp < EARLY[EARLY.length - 1]) {
      var lv = 1;
      while (lv < EARLY.length && exp >= EARLY[lv]) lv++;
      return lv;
    }
    return Math.floor(exp / 100) + 4;     // 100 以上は 100 ごと
  }

  /** 次のレベルまでの進み具合（表示用） */
  function progress(exp) {
    exp = Math.max(0, Math.floor(exp || 0));
    var lv = levelOf(exp);
    var from = threshold(lv), to = threshold(lv + 1);
    return { level: lv, exp: exp, from: from, to: to, into: exp - from, span: to - from,
             ratio: (exp - from) / (to - from) };
  }

  /** 経験値を足した結果。レベルが2つ以上いっぺんに上がることもある。 */
  function gain(exp, amount) {
    var before = Math.max(0, Math.floor(exp || 0));
    var after = before + Math.max(0, Math.floor(amount || 0));
    var lb = levelOf(before), la = levelOf(after);
    return { before: before, after: after, amount: after - before,
             levelBefore: lb, levelAfter: la, leveledUp: la > lb };
  }

  /**
   * 対戦の結果でもらえる経験値。勝ったときだけ。
   * pvp は「プレイヤーに勝ったと数える対戦か」（app.js で決める。フレンドマッチは false）。
   */
  function forMatch(mode, outcome, pvp) {
    if (outcome !== 'win') return 0;
    if (pvp) return GAIN.pvpWin;
    if (mode === 'cpu' || mode === 'streak' || mode === 'tower' || mode === 'boss') return GAIN.cpuWin;
    return 0;
  }

  TT.Level = {
    GAIN: GAIN, threshold: threshold, levelOf: levelOf, progress: progress,
    gain: gain, forMatch: forMatch
  };

})(typeof window !== 'undefined' ? window : globalThis);
