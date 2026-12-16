/* THE TEN — 二つ名（Ver.3.2）
 *
 * 名前の横に付ける称号。出どころで2種類に分かれる。
 *
 *   公式（official）… ショップでダイヤと交換する。文言は下の表で管理する。
 *   それ以外          … 大会の賞品など、誰かが決めた文言。文言そのものを持ち歩く。
 *
 * 表示色は出どころそのものを表す約束にしてある。公式は水色、それ以外は白。
 * 「珍しさ」ではなく「誰が決めた文言か」を色で言っているので、
 * 大会で取った二つ名が公式より地味に見えても、それは仕様どおり。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  /** ショップに並ぶ公式の二つ名。書く順番は自由（下で値段の安い順に並べ替える。Ver.8.10） */
  var SHOP_TITLES = [
    // Ver.8.8 で6つ増やした（カード好き〜伝説のプレイヤー）
    { id: 't_beginner', text: '初心者です', price: 10,  note: 'はじめまして。' },
    { id: 't_card_lover', text: 'カード好き',     price: 20,  note: 'とにかくカードが好き。' },
    { id: 't_easygoing',  text: 'のんびり屋',     price: 30,  note: '勝ち負けより、楽しく。' },
    { id: 't_lucky',      text: '運だのみ',       price: 40,  note: 'コインの神さま、お願いします。' },
    { id: 't_middle',   text: '中級者です', price: 50,  note: 'ひととおり分かってきた頃。' },
    { id: 't_tactician',  text: '策士',           price: 80,  note: '相手の一手先を読む。' },
    { id: 't_advanced', text: '上級者です', price: 100, note: 'ここまで来たら胸を張ろう。' },
    { id: 't_ten_master', text: '十の使い手',     price: 150, note: 'THE TEN を知りつくした者。' },
    { id: 't_legend',     text: '伝説のプレイヤー', price: 300, note: 'その名は語り継がれる。' }
  ];

  /** 公式だがショップでは売らないもの（ミッションの報酬など）。Ver.3.4 */
  var EARNED_TITLES = [
    { id: 't_tower_challenger', text: 'タワーに挑みし者', note: 'タワーモード1階を制覇した証。' },
    // Ver.3.8
    { id: 't_tower_oni',        text: 'タワーの鬼',       note: 'タワーモード10階を制覇した証。' },
    { id: 't_tower_king',       text: 'タワーの王',       note: 'タワーモード20階（ボス）を制覇した証。' },
    // Ver.3.9
    { id: 't_streak_oni',       text: '連勝の鬼',         note: 'CPU連勝モードで5連勝した証。' },
    { id: 't_streak_king',      text: '連勝の王',         note: 'CPU連勝モードで10連勝した証。' },
    // Ver.3.12
    { id: 't_rank_silver',      text: 'シルバー',         note: 'ランクマッチでシルバーランクに到達した証。' },
    { id: 't_rank_division',    text: 'ディビジョン',     note: 'ランクマッチでディビジョンランクに到達した証。' },
    { id: 't_rank_gold',        text: 'ゴールド',         note: 'ランクマッチでゴールドランクに到達した証。' },
    { id: 't_rank_master',      text: 'マスター',         note: 'ランクマッチでマスターランクに到達した証。' },
    // Ver.4.3
    { id: 't_tourney_host',     text: '大会運営',         note: '大会を主催した証。' },
    // Ver.7.6
    { id: 't_boss_hunter',      text: 'ボスハンター',     note: 'ボスバトルでボスの体力を削った証。' },
    // Ver.8.7
    { id: 't_season_pass',      text: 'シーズンパス制覇', note: 'シーズンパスのプレミアムを最後まで進めた証。' },
    // Ver.8.8
    { id: 't_win_100',          text: '百戦錬磨',         note: '対戦で100回勝った証。' },
    { id: 't_win_1000',         text: '千勝の覇者',       note: '対戦で1000回勝った証。' },
    { id: 't_collector',        text: 'コレクター',       note: 'カードを1000枚手に入れた証。' },
    { id: 't_shutout',          text: '完封職人',         note: '相手に1ポイントも取らせずに10回勝った証。' },
    { id: 't_zero_master',      text: '最弱使い',         note: '「最弱の0」を2枚入れたデッキで5回勝った証。' },
    { id: 't_pvp_10',           text: '無敗の挑戦者',     note: 'プレイヤーに10連勝した証。' },
    { id: 't_level_30',         text: 'ベテラン',         note: 'レベル30に到達した証。' },
    { id: 't_friend_10',        text: '人気者',           note: 'フレンドを10人作った証。' },
    { id: 't_tourney_champ',    text: '大会王者',         note: '大会で3回優勝した証。' }
  ];

  // 値段の安い順。同じ値段なら書いた順のまま（sort は安定）
  SHOP_TITLES.sort(function (a, b) { return a.price - b.price; });

  // 公式の二つ名はすべてここから引く。売り物かどうかは price の有無で分かる。
  var SHOP_BY_ID = {};
  SHOP_TITLES.concat(EARNED_TITLES).forEach(function (t) { SHOP_BY_ID[t.id] = t; });

  /** 所持している二つ名の1件を、表示に必要な形に整える */
  function normalize(entry) {
    if (!entry) return null;
    if (typeof entry === 'string') entry = { id: entry };
    var shop = SHOP_BY_ID[entry.id];
    if (shop) {
      return { id: shop.id, text: shop.text, official: true, note: entry.note || shop.note };
    }
    if (!entry.text) return null;
    var place = TT.Season && TT.Season.placeKindOf ? TT.Season.placeKindOf(entry.id) : null;
    if (place) return { id: entry.id, text: String(entry.text), official: false, place: place, note: entry.note || '' };
    return {
      id: entry.id, text: String(entry.text), official: false,
      // 運営からの贈り物かどうかは id の頭（g_）で決める（Ver.3.9）。
      // みんなのデッキや大会の参加者欄は二つ名を {id, text} だけで写して持つので、
      // 別の印を付けても写したときに落ちる。id に込めておけばどこでも金色で出る。
      gift: isGiftId(entry.id),
      note: entry.note || ''
    };
  }

  function isGiftId(id) { return String(id || '').indexOf('g_') === 0; }

  function hash(seed) {
    var h = 0;
    for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /**
   * 運営が贈る二つ名（Ver.3.9）。id は文言だけから決める。
   * 同じ文言を同じ人に2回贈っても、同じ見た目の二つ名が2つ並ばない。
   * 大会の賞品（c_）と文言が同じでも出どころが違うので、別の二つ名として並ぶ。
   */
  function makeGift(text, note) {
    text = String(text || '').trim().slice(0, TITLE_MAX);
    if (!text) return null;
    return { id: 'g_' + hash('g_' + text), text: text, official: false, gift: true, note: note || '' };
  }

  /** 大会の賞品などから新しい二つ名を作る。id は文言と出どころから決める。 */
  function makeCustom(text, note) {
    text = String(text || '').trim().slice(0, TITLE_MAX);
    if (!text) return null;
    var seed = 'c_' + text + '|' + (note || '');
    var h = 0;
    for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    return { id: 'c_' + h.toString(36), text: text, official: false, note: note || '' };
  }

  var TITLE_MAX = 12;

  /**
   * 保存された持ち物（生データ）から、いま付けている二つ名を引く。
   * 管理者の一覧（Ver.3.6）とレートランキング（Ver.3.11）の両方で使うので、ここに1つだけ置く。
   * 大会の賞品・運営の贈り物は文言を自分で持っているので、持ち物の中の実物から引く。
   * 持っていない二つ名を指している（壊れている）ときは出さない。
   */
  function equippedFrom(v) {
    if (!v || !v.titleId) return null;
    var list = Array.isArray(v.titles) ? v.titles : [];
    var hit = list.filter(function (t) { return (t && (t.id || t)) === v.titleId; })[0];
    return normalize(hit || null);
  }

  TT.Titles = {
    equippedFrom: equippedFrom,
    SHOP: SHOP_TITLES,
    MAX_LENGTH: TITLE_MAX,
    byId: function (id) { return SHOP_BY_ID[id] || null; },
    normalize: normalize,
    makeCustom: makeCustom,
    makeGift: makeGift,
    isGiftId: isGiftId
  };

})(typeof window !== 'undefined' ? window : globalThis);
