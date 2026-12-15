/* THE TEN — ミニゲーム（Ver.3.3）
 *
 * 判定に関わる計算だけをここに置く。DOM も通信も触らないので検証できる。
 *
 * 2つのゲームは見た目が違うだけで、採点の形はそろえてある。
 *   得点 = 小さいほど良い数（ミリ秒）
 *     RENDA … 10回押し切るまでにかかった時間
 *     COUNT … 10秒との差の絶対値
 * こうしておくと勝敗の比較が1本で済み、オンライン対戦も同じ流れで書ける。
 *
 * オンライン対戦は「同時に始める」必要がない作りにしてある。
 * 比べるのは各自の手元で測った所要時間なので、開始時刻を合わせなくても
 * 公平になる。端末どうしの時計を合わせる処理を持たずに済む。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var TAPS = 10;
  var TARGET_MS = 10000;

  var GAMES = {
    renda: {
      id: 'renda',
      name: 'THE TEN RENDA',
      lead: '「RENDA」を10回。速さだけの勝負。',
      rule: '1回目を押すと計測が始まり、10回目でとまります。速いほうが勝ちです。',
      taps: TAPS
    },
    count: {
      id: 'count',
      name: 'THE TEN COUNT',
      lead: 'START から STOP まで、ぴったり10秒。',
      rule: '計測中は時間が見えません。10秒に近いほうが勝ちです。',
      target: TARGET_MS
    }
  };

  /**
   * 連打の結果。押した時刻の並びから、1回目と10回目の差を採る。
   * 押し始めるまでの時間は測らない（構えている時間を競っても仕方がない）。
   */
  function rendaScore(stamps) {
    if (!stamps || stamps.length < TAPS) return null;
    var s = stamps.slice(0, TAPS);
    return Math.max(0, s[TAPS - 1] - s[0]);
  }

  /** 10秒との差。早すぎても遅すぎても同じだけ悪い。 */
  function countScore(elapsedMs) {
    if (!isFinite(elapsedMs)) return null;
    return Math.abs(Math.round(elapsedMs) - TARGET_MS);
  }

  /** 得点はどちらも「小さいほど良い」。未提出は負け扱いにしない（引き分けにもしない）。 */
  function compare(a, b) {
    if (a == null && b == null) return 'draw';
    if (a == null) return 'b';
    if (b == null) return 'a';
    if (a === b) return 'draw';
    return a < b ? 'a' : 'b';
  }

  function better(prev, next) {
    if (next == null) return prev;
    if (prev == null) return next;
    return Math.min(prev, next);
  }

  /** 1.234 秒の形。ミリ秒まで見せないと連打の差が出ない。 */
  function fmtMs(ms) {
    if (ms == null) return '—';
    var sign = ms < 0 ? '-' : '';
    ms = Math.abs(Math.round(ms));
    return sign + Math.floor(ms / 1000) + '.' + String(ms % 1000).padStart(3, '0');
  }

  /** COUNT の表示用。ずれの向きが分かるように符号を残す。 */
  function fmtGap(elapsedMs) {
    var d = Math.round(elapsedMs) - TARGET_MS;
    return (d > 0 ? '+' : d < 0 ? '−' : '±') + fmtMs(Math.abs(d));
  }

  TT.MiniGames = {
    GAMES: GAMES,
    TAPS: TAPS,
    TARGET_MS: TARGET_MS,
    rendaScore: rendaScore,
    countScore: countScore,
    compare: compare,
    better: better,
    fmtMs: fmtMs,
    fmtGap: fmtGap
  };

})(typeof window !== 'undefined' ? window : globalThis);
