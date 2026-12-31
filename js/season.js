/* THE TEN — ランクマッチのシーズンとシーズンパス（Ver.8.7）
 *
 * シーズンは日本時間の暦の月ごと。毎月1日 0:00 に切り替わる。
 * 決まりごとだけをここに置き、保存は profile.js、画面は ui.js が受け持つ。
 *
 * 切り替えはサーバーで一斉にではなく、各プレイヤーが次に開いたときに行う
 * （Firebase の設定に手を入れずに作るため）。ランキングはシーズンごとに別の欄
 * （例：sr_202612）で並べるので、今シーズンにまだ遊んでいない人は自然に外れる。
 */
(function (global) {
  'use strict';
  var TT = global.TT = global.TT || {};

  var JST = 9 * 3600 * 1000;
  var FIRST = { y: 2026, m: 12 };          // シーズン1 の月

  /** その時刻のシーズン id（'2026-12' の形） */
  function idOf(ms) {
    var d = new Date(ms + JST);
    var m = d.getUTCMonth() + 1;
    return d.getUTCFullYear() + '-' + (m < 10 ? '0' : '') + m;
  }

  function parse(id) {
    var p = String(id).split('-');
    return { y: +p[0], m: +p[1] };
  }

  /** シーズン番号（2026年12月が 1） */
  function numberOf(id) {
    var p = parse(id);
    return (p.y - FIRST.y) * 12 + (p.m - FIRST.m) + 1;
  }

  /** シーズンが終わる時刻（次の月の1日 0:00 日本時間） */
  function endsAt(id) {
    var p = parse(id);
    return Date.UTC(p.y, p.m, 1) - JST;    // Date.UTC の月は0始まりなので p.m がそのまま「次の月」
  }

  /** ランキングの並べ替えに使う欄の名前 */
  function field(id) { return 'sr_' + String(id).replace('-', ''); }

  /* ---------------- シーズンの切り替え ----------------
   * レートは 1500 との差を半分にする（下がるのは 1500 まで）。
   * 上の人ほど次のシーズンも少し有利に始まるが、また登りなおしになる。 */
  function softReset(rating) {
    var r = typeof rating === 'number' ? rating : 1500;
    if (r <= 1500) return r;
    return 1500 + Math.floor((r - 1500) / 2);
  }

  /** シーズン終了時の報酬。そのシーズンで一番高かったランクで決まる */
  var END_REWARD = { bronze: 10, silver: 20, division: 30, gold: 50, master: 150 };   // マスターは 80→150（Ver.8.10）
  function endReward(peakRating) {
    return END_REWARD[TT.rankOf(peakRating).tier] || 0;
  }

  /** シーズンを終えたランクの二つ名（Ver.8.11）。例：S1 ゴールド。
   *  id は r<ランク>_<シーズン>。シーズンごとに別のものとして残る。 */
  function rankTitle(seasonId, peakRating) {
    var k = TT.rankOf(peakRating), n = numberOf(seasonId);
    return {
      id: 'r' + k.tier + '_' + String(seasonId).replace('-', ''),
      text: 'S' + n + ' ' + k.name,
      note: 'シーズン ' + n + ' のランクマッチで' + k.name + 'ランクに到達した証。'
    };
  }
  /** 二つ名の id からランク（色）を取り出す。ランクの二つ名でなければ null */
  function rankTierOf(id) {
    var m = /^r(bronze|silver|division|gold|master)_\d{6}$/.exec(String(id || ''));
    return m ? m[1] : null;
  }

  /* ---------------- 順位別バッジ（Ver.8.10） ----------------
   * シーズンが終わったときのランキングの順位で、バッジ（二つ名）とダイヤがもらえる。
   * バッジの id は p<区分>_<シーズン> にして、どこに写しても色が分かるようにする。 */
  var PLACES = [
    { key: '1',   max: 1,   label: '1位',    diamonds: 300 },
    { key: '2',   max: 2,   label: '2位',    diamonds: 200 },
    { key: '3',   max: 3,   label: '3位',    diamonds: 150 },
    { key: 't10', max: 10,  label: 'TOP10',  diamonds: 100 },
    { key: 't100', max: 100, label: 'TOP100', diamonds: 30 }
  ];
  function placeOf(position) {
    if (!position || position < 1) return null;
    for (var i = 0; i < PLACES.length; i++) if (position <= PLACES[i].max) return PLACES[i];
    return null;
  }
  /** 順位のバッジ（二つ名の形）。100位より下なら null */
  function placeBadge(seasonId, position) {
    var p = placeOf(position);
    if (!p) return null;
    return {
      id: 'p' + p.key + '_' + String(seasonId).replace('-', ''),
      text: 'S' + numberOf(seasonId) + ' ' + p.label,
      note: 'シーズン ' + numberOf(seasonId) + ' のランクマッチを ' + position + ' 位で終えた証。'
    };
  }
  /** バッジの id から区分（色）を取り出す。順位のバッジでなければ null */
  function placeKindOf(id) {
    var m = /^p(1|2|3|t10|t100)_\d{6}$/.exec(String(id || ''));
    return m ? m[1] : null;
  }

  /* ---------------- シーズンパス ----------------
   * 対戦するとパスの経験値がたまり、100 ごとに1レベル上がる（20レベルまで）。
   * 無料の報酬はだれでも、プレミアムの報酬はダイヤで買ったときだけ受け取れる。 */
  var PASS = {
    LEVELS: 20,
    XP_PER_LEVEL: 100,
    PREMIUM_PRICE: 100,
    TITLE_ID: 't_season_pass'
  };

  /** 1試合でたまるパスの経験値。負けても少しはたまる */
  function xpFor(mode, outcome, pvp) {
    var base, bonus;
    if (mode === 'ranked') { base = 20; bonus = 20; }
    else if (pvp) { base = 15; bonus = 15; }
    else { base = 10; bonus = 10; }
    if (outcome === 'win') return base + bonus;
    if (outcome === 'draw') return base + Math.floor(bonus / 2);
    return base;
  }

  function levelOf(xp) {
    return Math.min(PASS.LEVELS, Math.floor((xp || 0) / PASS.XP_PER_LEVEL));
  }

  /** そのレベルの報酬。track は 'free' か 'premium' */
  function reward(track, level) {
    if (track === 'free') return { diamonds: level % 5 === 0 ? 10 : 3 };
    if (level === PASS.LEVELS) return { diamonds: 7, title: PASS.TITLE_ID };
    return { diamonds: 7 };
  }

  TT.Season = {
    idOf: idOf, numberOf: numberOf, endsAt: endsAt, field: field,
    softReset: softReset, endReward: endReward, END_REWARD: END_REWARD,
    rankTitle: rankTitle, rankTierOf: rankTierOf,
    PASS: PASS, xpFor: xpFor, levelOf: levelOf, reward: reward,
    PLACES: PLACES, placeOf: placeOf, placeBadge: placeBadge, placeKindOf: placeKindOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
