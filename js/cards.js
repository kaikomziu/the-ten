/* THE TEN — カードデータ（仕様書 8章 / Ver.2.0 で第二弾を追加） */
(function (global) {
  'use strict';

  // phase: 効果の発動フェーズ（null は効果なし）
  // choice: 'self' | 'opponent' | 'both' | null  … 選択処理を誰が行うか
  // pack:   収録パック

  /* ============================ 第一弾 十の輝き ============================ */
  var PACK1 = [
    { id: 'C001', value: 1,  name: '刺客の1', phase: 3, choice: null,
      text: '相手の確定値が 9 または 10 の場合、このラウンドの勝者を自分にする。' },
    { id: 'C002', value: 1,  name: '絶望の1', phase: 2, choice: 'self',
      text: '相手の手札を1枚選び、トラッシュする。相手の手札が0枚なら不発。' },
    { id: 'C003', value: 2,  name: '勝利の2', phase: 4, choice: null,
      text: '相手の確定値が 1 の場合、このラウンドで自分が得るポイントを2倍にする。' },
    { id: 'C004', value: 2,  name: '王手の2', phase: 2, choice: null,
      text: '自分と相手がともに2ポイントの場合、このカードの数値を 9 にする。' },
    { id: 'C005', value: 3,  name: '速攻の3', phase: 2, choice: null,
      text: '第1ラウンドでこのカードを使った場合、このカードの数値を 9 にする。' },
    { id: 'C006', value: 3,  name: '最後の3', phase: 2, choice: null,
      text: '自分と相手がともに3ポイントの場合、このカードの数値を 8 にする。' },
    { id: 'C007', value: 4,  name: '攻撃の4', phase: 2, choice: 'opponent',
      text: '相手は自分の手札から「1」のカードを1枚選び、トラッシュする。なければ不発。' },
    { id: 'C008', value: 4,  name: '切削の4', phase: 2, choice: null,
      text: '相手のカードの数値を −3 する。' },
    { id: 'C009', value: 5,  name: '均衡の5', phase: 4, choice: null,
      text: 'このラウンドの確定値の差が3以上の場合、両者が得るポイントを 0 にする。' },
    { id: 'C010', value: 5,  name: '二倍の5', phase: 4, choice: null,
      text: 'このラウンドで両者が得るポイントを2倍にする。' },
    { id: 'C011', value: 6,  name: '復活の6', phase: 2, choice: 'both',
      text: '自分と相手は、それぞれ自分のトラッシュから1枚を自分の山札に戻してシャッフルする。' },
    { id: 'C012', value: 6,  name: '悪魔の6', phase: 2, choice: null,
      text: '自分と相手は、手札にある「6」のカードをすべてトラッシュする。' },
    { id: 'C013', value: 7,  name: '普通の7', phase: null, choice: null,
      text: '効果なし。何の変哲もない7。' },
    { id: 'C014', value: 7,  name: '交換の7', phase: 3, choice: null,
      text: 'このラウンドの勝敗を反転し、確定値が小さいほうを勝者にする。' },
    { id: 'C015', value: 8,  name: '自滅の8', phase: 2, choice: null,
      text: '自分の山札を上から1枚トラッシュする。山札が0枚なら不発。' },
    { id: 'C016', value: 8,  name: '束縛の8', phase: 1, choice: null,
      text: '選択時点で自分の手札が3枚以下のときしか出せない（このカード自身も含む）。' },
    { id: 'C017', value: 9,  name: '王者の9', phase: 4, choice: null,
      text: 'このラウンドで自分が敗北した場合、相手が得るポイントを +1 する。' },
    { id: 'C018', value: 9,  name: '最初の9', phase: 1, choice: null,
      text: '自分が0ポイントのときしか出せない。' },
    { id: 'C019', value: 10, name: '最強の10', phase: null, choice: null,
      text: 'デッキに1枚しか入れられない。' }
  ];

  /* =========================== 第二弾 伝説の始まり =========================== */
  var PACK2 = [
    { id: 'C020', value: 0,  name: '最弱の0', phase: null, choice: null,
      text: 'ハズレカード。残念！（効果なし）' },
    { id: 'C021', value: 1,  name: '怨念の1', phase: 2, choice: null,
      text: 'このカードの数値を、自分のトラッシュの枚数ぶん +する。' },
    { id: 'C022', value: 1,  name: '逆転の1', phase: 2, choice: null,
      text: '相手のポイントが自分より2以上多い場合、このカードの数値を 10 にする。' },
    { id: 'C023', value: 2,  name: '二枚の2', phase: 2, choice: null,
      text: 'このラウンドのドローで、自分は2枚引く。' },
    { id: 'C024', value: 2,  name: '透視の2', phase: 2, choice: null,
      text: '自分の山札をすべて見る。（相手には見えない）' },
    { id: 'C025', value: 3,  name: '打撃の3', phase: 2, choice: null,
      text: '相手の山札を上から1枚トラッシュする。山札が0枚なら不発。' },
    { id: 'C026', value: 3,  name: '下限の3', phase: 2, choice: null,
      text: '次のラウンド、相手は数値 3 以上のカードしか出せない。' },
    { id: 'C027', value: 4,  name: '封印の4', phase: 2, choice: 'self',
      text: '数字を1つ指定する。次のラウンド、相手はその数字のカードを出せない。' },
    { id: 'C028', value: 4,  name: '等号の4', phase: 4, choice: null,
      text: 'このラウンドが引き分けの場合、自分は 2 ポイントを得る。' },
    { id: 'C029', value: 5,  name: '平均の5', phase: 2, choice: null,
      text: 'このラウンドの確定値のうち、小さいほうを +1、大きいほうを −1 する。' },
    { id: 'C030', value: 5,  name: '複製の5', phase: 2, choice: null,
      text: 'このカードの数値を、相手のカードの数値と同じにする。' },
    { id: 'C031', value: 6,  name: '天井の6', phase: 2, choice: null,
      text: '次のラウンド、両者とも数値 6 以下のカードしか出せない。' },
    { id: 'C032', value: 6,  name: '忠誠の6', phase: 2, choice: null,
      text: '勝敗とポイントはふつうに決まり、そのあと両者のカードを手札に戻す。次のラウンド、自分は 忠誠の6 を出せない。' },
    { id: 'C033', value: 7,  name: '等分の7', phase: 4, choice: null,
      text: 'このラウンドが引き分けの場合、両者とも 1 ポイントを得る。' },
    { id: 'C034', value: 7,  name: '更新の7', phase: 2, choice: 'self',
      text: '自分の手札を1枚選んでトラッシュし、山札から1枚引く。' },
    { id: 'C035', value: 8,  name: '恐怖の8', phase: 3, choice: null,
      text: '相手の確定値が 10 の場合、自分はこのマッチに敗北する。' },
    { id: 'C036', value: 8,  name: '制限の8', phase: 2, choice: null,
      text: 'このラウンドのドローで、自分は引けない。' }
  ];

  /* =========================== 第三弾 プログラム時代 =========================== */
  var PACK3 = [
    { id: 'C037', value: 1, name: '計算の1', phase: 2, choice: null,
      text: '自分はプログラムを出す。出したプログラムは次のラウンドから作動する。' },
    { id: 'C039', value: 3, name: '終了の3', phase: 2, choice: null,
      text: '相手のプログラムをトラッシュする。ただしこのラウンドは相手もその効果を受ける。' },
    { id: 'C041', value: 5, name: '加算の5', phase: 2, choice: null,
      text: '自分と相手はそれぞれプログラムを出す。出したプログラムは次のラウンドから作動する。' },
    { id: 'C043', value: 7, name: '自然の7', phase: 2, choice: null,
      text: 'このラウンド、自分と相手はプログラムの効果を受けない。' },
    { id: 'C045', value: 9, name: '完了の9', phase: 1, choice: null,
      text: '自分のプログラムを捨てないと出せない。展開済みを捨てた場合、このラウンドはその効果を受ける。' },
    { id: 'C046', value: null, name: 'ADD', phase: null, choice: null, program: true,
      text: 'プログラム。プログラムゾーンに出ている間、自分のカードの数値を +2 する。' }
  ];

  /* --- 第三弾「ラッキー・ナンバー」（Ver.4.0）---
   * 数字 1〜9 が1枚ずつ。うち4枚（復元の2・擬態の4・破滅の6・偶数の8）は、
   * 配布を終えた「プログラム時代」にあったものと効果がまったく同じなので、
   * 同じカードのまま新しいパックへ移した（同じ名前のカードが2種類あると、
   * カード鑑賞・売買・画像の読み込みがどれも名前で紛らわしくなる）。
   * その結果、プログラム時代でこの4枚を持っていた人は、また使えるようになる。
   * 残りの5枚は新しいカード。 */
  var PACK4 = [
    { id: 'C047', value: 1, name: '奇跡の1', phase: 4, choice: null,
      text: 'このバトルに勝ったとき、相手のポイントを1減らす（0未満にはならない）。' },
    { id: 'C038', value: 2, name: '復元の2', phase: 2, choice: null,
      text: '自分のトラッシュからランダムで1枚を手札に加える。トラッシュが0枚なら不発。' },
    { id: 'C048', value: 3, name: '強運の3', phase: 2, choice: null, coin: true,
      text: '裏が出るまでコインを投げ続け、表が出た回数だけ数字が大きくなる。' },
    { id: 'C040', value: 4, name: '擬態の4', phase: null, choice: null,
      text: '手札にある間、相手にはこのカードが「最強の10」に見える。数値はただの 4。' },
    { id: 'C049', value: 5, name: '豪運の5', phase: 2, choice: null, coin: true,
      text: 'コインを1回投げ、表なら数字を +3、裏なら −3 する。' },
    { id: 'C042', value: 6, name: '破滅の6', phase: 2, choice: null,
      text: '自分と相手は山札を上から1枚トラッシュする。山札が0枚のほうは何もしない。' },
    { id: 'C050', value: 7, name: '幸運の7', phase: 2, choice: null,
      text: '次のラウンド、自分も相手も、最初に投げるコインは必ず表になる。' },
    { id: 'C044', value: 8, name: '偶数の8', phase: 1, choice: null,
      text: '自分のポイントが偶数のときしか出せない（0 を含む）。' },
    { id: 'C051', value: 9, name: '奇数の9', phase: 1, choice: null,
      text: '自分のポイントが奇数のときしか出せない。' }
  ];

  /* --- 第四弾「スリー・エレメント」（Ver.5.0）---
   * 属性（火・水・草）をまとうカードと、手札・山札・トラッシュを動かすカード。
   * 属性の3枚はどれも数字が 0 なので、編成の規則（同じ数字は2枚まで）から、
   * 1つのデッキに入れられる属性のカードは最大2枚。3属性は同時に仕込めない。 */
  var PACK5 = [
    { id: 'C052', value: 0, name: '火炎の0', phase: 2, choice: null, element: 'fire',
      text: '火属性をまとう。火属性の間、自分の数字はいつも +1。' },
    { id: 'C053', value: 0, name: '水流の0', phase: 2, choice: null, element: 'water',
      text: '水属性をまとう。水属性の間、自分の 8 と 9 のカードの効果は働かない。' },
    { id: 'C054', value: 0, name: '草原の0', phase: 2, choice: null, element: 'grass',
      text: '草属性をまとう。草属性の間、毎ラウンドのドローが2枚になる。' },
    { id: 'C055', value: 1, name: '吸収の1', phase: 2, choice: null,
      text: '相手の手札からランダムで1枚もらう。相手の手札が0枚なら不発。' },
    { id: 'C056', value: 2, name: '蘇生の2', phase: 2, choice: null,
      text: '相手のポイントの数だけ、自分のトラッシュから山札に戻す。相手が0ポイントなら不発。' },
    { id: 'C057', value: 3, name: '補給の3', phase: 2, choice: null,
      text: '山札を1枚引く。山札が0枚なら不発。' },
    { id: 'C058', value: 4, name: '追加の4', phase: 2, choice: null, coin: true,
      text: '裏が出るまでコインを投げ、表が出た回数だけトラッシュから手札に加える。' },
    { id: 'C059', value: 5, name: '消去の5', phase: 2, choice: null,
      text: '自分と相手の属性を消す（このラウンドの終わりに消える）。' },
    { id: 'C060', value: 6, name: '返却の6', phase: 2, choice: null,
      text: 'このカードは使ったあと、トラッシュではなく山札の一番下に戻る。' }
  ];

  /* --- スーパーパック（Ver.6.0）の色違い ---
   * 中身は 最強の10 とまったく同じカードで、絵だけが違う。名前も「最強の10」のまま。
   * デッキに入れられるのは、本家と色違いを合わせて1枚まで（tenKey で同じ仲間として数える）。 */
  var PACK6_TENS = [
    { id: 'C061', value: 10, name: '最強の10', phase: null, choice: null, art: '最強の10_赤', variant: '赤' },
    { id: 'C062', value: 10, name: '最強の10', phase: null, choice: null, art: '最強の10_青', variant: '青' },
    { id: 'C063', value: 10, name: '最強の10', phase: null, choice: null, art: '最強の10_緑', variant: '緑' }
  ];
  PACK6_TENS.forEach(function (c) { c.pack = 'P6'; });

  /* --- 第五弾「逆襲の始まり」（Ver.7.0）---
   * 数字 0〜4 の9種。負けている側が巻き返すための効果が多い。
   * 雷属性は「もともとの数字が 1〜4」のカードを +2 するので、この弾とかみ合う。 */
  var PACK7 = [
    { id: 'C064', value: 0, name: '雷鳴の0', phase: 2, choice: null, element: 'thunder',
      text: '雷属性をまとう。雷属性の間、もともとの数字が 1〜4 のカードは +2。' },
    { id: 'C065', value: 1, name: '逆襲の1', phase: 2, choice: null,
      text: '自分のポイントが相手より少ないとき、この数字は 9 になる。' },
    { id: 'C066', value: 1, name: '連続の1', phase: 2, choice: null, coin: true,
      text: '裏が出るまでコインを投げ、表が出た回数だけこの数字を2倍にする（1→2→4→8…）。' },
    { id: 'C067', value: 2, name: '奪取の2', phase: 2, choice: null,
      text: '相手の属性を消し、それを自分の属性にする（効き始めるのは次のラウンドから）。' },
    { id: 'C068', value: 2, name: '裏切の2', phase: 4, choice: null,
      text: 'このカードで「交換の7」に勝ったとき、ポイントを2ポイント得る。' },
    { id: 'C069', value: 3, name: '革命の3', phase: 2, choice: null,
      text: '次のラウンド、自分のもともとの数字が 1・2 のカードは数字が 10 になる。' },
    { id: 'C070', value: 3, name: '反転の3', phase: 3, choice: null,
      text: '相手が「最強の10」を出していたら、このラウンドを無効にし、両者のポイントを入れ替える。' },
    { id: 'C071', value: 4, name: '天然の4', phase: 2, choice: null,
      text: '次のラウンド、相手のカードの効果は働かない（自分は効果を受けない）。' },
    { id: 'C072', value: 4, name: '討伐の4', phase: 3, choice: null,
      text: '相手の確定値が 8 のとき、このバトルに勝利する。' }
  ];
  PACK7.forEach(function (c) { c.pack = 'P7'; });

  PACK1.forEach(function (c) { c.pack = 'P1'; });
  PACK2.forEach(function (c) { c.pack = 'P2'; });
  PACK3.forEach(function (c) { c.pack = 'P3'; });
  PACK4.forEach(function (c) { c.pack = 'P4'; });
  PACK5.forEach(function (c) { c.pack = 'P5'; });

  var CARD_LIST = PACK1.concat(PACK2, PACK3, PACK4, PACK5, PACK6_TENS, PACK7);
  var CARDS = {};
  CARD_LIST.forEach(function (c) { CARDS[c.id] = c; });

  // 色違いの中身は本家の 最強の10 をそのまま写す（本家を直したら色違いも同じになる）
  PACK6_TENS.forEach(function (c) {
    var src = CARDS.C019;
    c.text = src.text; c.phase = src.phase; c.choice = src.choice; c.program = src.program;
  });

  var ALL_IDS = CARD_LIST.map(function (c) { return c.id; });

  function idsOf(list, fn) {
    return list.filter(fn).map(function (c) { return c.id; });
  }

  /* --- パック定義（仕様書 4章）。どちらも枠の重みは 72/4/18/1/5 で同じ --- *
   *
   * 第一弾は「最強の10」だけが専用枠を持つ。第二弾には数値10のカードが無いので、
   * 同じ位置に唯一の単独カードである「最弱の0」を置いた。結果として
   * 最弱の0 の総排出率は 最強の10 と同じ 5.29% になる。
   * 第二弾のレア度は ☆ が基本で、☆☆☆ と ☆☆☆☆ が低確率で出る（☆☆ は無い）。
   */
  var P1_1_9 = idsOf(PACK1, function (c) { return c.value <= 9; });
  var P1_10  = idsOf(PACK1, function (c) { return c.value === 10; });
  var P2_1_8 = idsOf(PACK2, function (c) { return c.value >= 1; });
  var P2_0   = idsOf(PACK2, function (c) { return c.value === 0; });

  var PACKS = [
    {
      id: 'P1', name: '十の輝き', label: '第一弾',
      lead: '最初のパック。まずはこのパックがおすすめ！',
      cards: PACK1.map(function (c) { return c.id; }),
      slots: [
        { key: 'n1_9', label: 'ノーマル',     rarity: 1, weight: 72, pool: P1_1_9 },
        { key: 'n10',  label: 'ノーマル',     rarity: 2, weight: 4,  pool: P1_10 },
        { key: 'r1_9', label: 'レア',         rarity: 3, weight: 18, pool: P1_1_9 },
        { key: 'r10',  label: 'レア',         rarity: 3, weight: 1,  pool: P1_10 },
        { key: 'sr',   label: 'スーパーレア', rarity: 4, weight: 5,  pool: PACK1.map(function (c) { return c.id; }) }
      ]
    },
    {
      id: 'P2', name: '伝説の始まり', label: '第二弾',
      lead: '慣れてきたらこちらのパックを引いてみよう！',
      cards: PACK2.map(function (c) { return c.id; }),
      slots: [
        { key: 'n1_8', label: 'ノーマル',     rarity: 1, weight: 72, pool: P2_1_8 },
        { key: 'n0',   label: 'ノーマル',     rarity: 1, weight: 4,  pool: P2_0 },
        { key: 'r1_8', label: 'レア',         rarity: 3, weight: 18, pool: P2_1_8 },
        { key: 'r0',   label: 'レア',         rarity: 3, weight: 1,  pool: P2_0 },
        { key: 'sr',   label: 'スーパーレア', rarity: 4, weight: 5,  pool: PACK2.map(function (c) { return c.id; }) }
      ]
    }
  ];

  var P3_ALL = PACK3.map(function (c) { return c.id; });

  PACKS.push({
    // 新しい第三弾（ラッキー・ナンバー）と紛れないよう「旧第三弾」と呼ぶ（Ver.4.0）
    id: 'P3', name: 'プログラム時代', label: '旧第三弾',
    // Ver.3.4 で配布を終了した。カードは持ち物に残るが、デッキには入れられない。
    // 定義は消さない：持ち物の表示・カード鑑賞・ルール確認がこの定義を引くため。
    retired: true,
    lead: 'プログラムゾーンが開く。盤面を作り替える10種！',
    // 10種が等確率で出る。レア度の割合は第二弾と同じ 76 / 19 / 5。
    cards: P3_ALL,
    slots: [
      { key: 'n', label: 'ノーマル',     rarity: 1, weight: 76, pool: P3_ALL },
      { key: 'r', label: 'レア',         rarity: 3, weight: 19, pool: P3_ALL },
      { key: 'sr', label: 'スーパーレア', rarity: 4, weight: 5,  pool: P3_ALL }
    ]
  });

  // 第三弾「ラッキー・ナンバー」（Ver.4.0）。単独で扱うカードが無いので、
  // 9枚が同じ確率で出る。レア度の割合は第一弾・第二弾と同じ 76 / 19 / 5。
  var P4_ALL = PACK4.map(function (c) { return c.id; });
  PACKS.push({
    id: 'P4', name: 'ラッキー・ナンバー', label: '第三弾',
    lead: 'コインで運命が変わる！数字1〜9の9種。',
    cards: P4_ALL,
    slots: [
      { key: 'n',  label: 'ノーマル',     rarity: 1, weight: 76, pool: P4_ALL },
      { key: 'r',  label: 'レア',         rarity: 3, weight: 19, pool: P4_ALL },
      { key: 'sr', label: 'スーパーレア', rarity: 4, weight: 5,  pool: P4_ALL }
    ]
  });

  // 第四弾「スリー・エレメント」（Ver.5.0）。9枚が同じ確率で出る。
  // レア度の割合はこれまでと同じ 76 / 19 / 5。
  var P5_ALL = PACK5.map(function (c) { return c.id; });
  PACKS.push({
    id: 'P5', name: 'スリー・エレメント', label: '第四弾',
    lead: '火・水・草の属性をまとう9種。',
    cards: P5_ALL,
    slots: [
      { key: 'n',  label: 'ノーマル',     rarity: 1, weight: 76, pool: P5_ALL },
      { key: 'r',  label: 'レア',         rarity: 3, weight: 19, pool: P5_ALL },
      { key: 'sr', label: 'スーパーレア', rarity: 4, weight: 5,  pool: P5_ALL }
    ]
  });

  /* スーパーパック（Ver.6.0）。強いカードだけを集めたパック。
   * 6枚はほかのパックにもあるカードで、同じカード（同じID）をここからも引ける。
   * カードの pack は元のパックのまま（大会の「第1弾のみ」などの判定を変えないため）。 */
  var P6_ALL = ['C052', 'C001', 'C011', 'C014', 'C036', 'C017', 'C061', 'C062', 'C063'];
  PACKS.push({
    id: 'P6', name: 'スーパーパック', label: '特別',
    lead: '強いカードだけを集めたパック。最強の10 は色違い3種。',
    cards: P6_ALL,
    slots: [
      { key: 'n',  label: 'ノーマル',     rarity: 1, weight: 76, pool: P6_ALL },
      { key: 'r',  label: 'レア',         rarity: 3, weight: 19, pool: P6_ALL },
      { key: 'sr', label: 'スーパーレア', rarity: 4, weight: 5,  pool: P6_ALL }
    ]
  });

  // 第五弾「逆襲の始まり」（Ver.7.0）。9枚が同じ確率で出る
  var P7_ALL = PACK7.map(function (c) { return c.id; });
  PACKS.push({
    id: 'P7', name: '逆襲の始まり', label: '第五弾',
    lead: '負けていても巻き返す！雷属性と、9種の逆転カード。',
    cards: P7_ALL,
    slots: [
      { key: 'n',  label: 'ノーマル',     rarity: 1, weight: 76, pool: P7_ALL },
      { key: 'r',  label: 'レア',         rarity: 3, weight: 19, pool: P7_ALL },
      { key: 'sr', label: 'スーパーレア', rarity: 4, weight: 5,  pool: P7_ALL }
    ]
  });

  /* =========================== カオス専用カード（Ver.8.0）===========================
   *
   * 公式サーバーでみんなが考えたカードを、そのまま遊べるようにしたもの。
   * **カオスマッチでしか使えない**。ふつうの対戦には出てこないし、パックからも出ない。
   * 持っているかどうかに関係なく、はじめから全員が使える。
   *
   * 数字の釣り合いも、効果の強さも、わざと取っていない。それがカオスマッチの趣旨。
   */
  var CHAOS = [
    { id: 'X001', value: Math.PI, name: '円周のπ', phase: null, choice: null, display: 'π',
      text: 'この数字は 3.141592… になる（3 に勝ち、4 に負ける）。' },
    { id: 'X002', value: 5, name: '最弱の5', phase: 2, choice: null,
      text: '直前のラウンドで「最」とつくカードを出していた場合、この数字は 1e+308 になる。' },
    { id: 'X003', value: 4, name: '鮫肌の4', phase: 2, choice: null,
      text: 'この数字はランダムで 0〜4 のどれかになる。さらにコインを1回投げ、裏なら自分のポイントを −1 する。' },
    { id: 'X004', value: 0, name: '破壊の0', phase: 4, choice: null,
      text: 'このラウンドの勝者が 4 ポイント獲得する。引き分けなら不発。' },
    { id: 'X005', value: 6, name: '運命の6', phase: 2, choice: null,
      text: 'この数字はランダムで 1〜6 のどれかになる。' },
    { id: 'X006', value: 0, name: '破滅の0', phase: 2, choice: null,
      text: 'この試合を、自分も相手も 5 ポイント先取にする。' },
    { id: 'X007', value: 0, name: '選択のN', phase: 2, choice: 'self', morph: true,
      text: '自分のトラッシュから好きな1枚を選び、このカードはその数字と効果になる。トラッシュが0枚なら数字は 0 のまま。' },
    { id: 'X008', value: 0, name: '火炎の0(Re)', phase: 2, choice: null, element: 'blaze', art: '火炎の0Re',
      text: '炎属性をまとう。炎属性の間、自分の数字はいつも +2。' },
    { id: 'X009', value: 0, name: '連打の0', phase: 2, choice: 'self', tap: true,
      text: 'ボタンが出る。スタートから1秒のあいだにタップした回数だけ、この数字が増える。' },
    { id: 'X010', value: 0, name: '復活の0', phase: 2, choice: null,
      text: '自分のトラッシュのカードが、すべて自分の手札に戻る。' },
    { id: 'X011', value: 0, name: '伝染の0', phase: 2, choice: null, element: 'plague', inflict: true,
      text: '相手を伝染病にする。伝染病の間、相手は毎ラウンド、手札の1枚がランダムで「最弱の0」になる。' },
    { id: 'X012', value: 0, name: '中心の0', phase: 3, choice: null,
      text: 'このラウンドの勝敗を無効にし、両者のカードを手札に戻す。続けて何回でも使える。' },
    { id: 'X013', value: 0, name: '進化の0', phase: 2, choice: null,
      text: 'いまのラウンド数だけ、この数字がプラスされる。' },
    { id: 'X014', value: 1, name: 'おふとんの1', phase: 2, choice: null,
      text: 'この試合に自分が勝った場合、その勝ちを取り消して引き分けにする。' },
    { id: 'X015', value: 1, name: 'kaitoの1', phase: 2, choice: null,
      text: '両者のトラッシュが、すべてそれぞれの山札に戻る。' },
    { id: 'X016', value: 1, name: 'moonの1', phase: 2, choice: null,
      text: '相手の画面に YouTube が開かれる。' },
    { id: 'X017', value: 1, name: 'かなたの1', phase: 2, choice: null,
      text: '相手の名前が「かなた」になる。このラウンドだけでなく、試合が終わったあともそのまま。' }
  ];
  CHAOS.forEach(function (c) { c.pack = 'CHAOS'; c.chaos = true; });
  CHAOS.forEach(function (c) { CARDS[c.id] = c; CARD_LIST.push(c); ALL_IDS.push(c.id); });

  var CHAOS_IDS = CHAOS.map(function (c) { return c.id; });

  /** カオス専用カードか（ふつうの対戦では使えない） */
  function isChaosCard(id) {
    var c = CARDS[id];
    return !!(c && c.chaos);
  }

  var PACK_BY_ID = {};
  PACKS.forEach(function (p) { PACK_BY_ID[p.id] = p; });

  /** 配布を終えたパックのカードか（Ver.3.4） */
  function isRetiredCard(id) {
    var c = CARDS[id];
    return !!(c && PACK_BY_ID[c.pack] && PACK_BY_ID[c.pack].retired);
  }
  /** いまパックとして引けるもの */
  function activePacks() { return PACKS.filter(function (p) { return !p.retired; }); }
  /** 配布中のパックのカード（Ver.3.12）。カード鑑賞とルール確認は、これだけを見せる */
  function activeCardIds() {
    var out = [], seen = {};
    activePacks().forEach(function (p) {
      p.cards.forEach(function (id) { if (!seen[id]) { seen[id] = 1; out.push(id); } });
    });
    return out;   // スーパーパックは他のパックと同じカードを含むので、重ねて数えない
  }

  /** 最強の10 の仲間（本家と色違い）。デッキに入れられるのは合わせて1枚まで */
  function tenKey(id) {
    var c = CARDS[id];
    return c && c.value === 10 && c.name === '最強の10' ? 'TEN' : null;
  }

  var RARITY_NAME = { 1: 'ノーマル', 2: 'ノーマル', 3: 'レア', 4: 'スーパーレア' };

  function stars(n) { return '★'.repeat(n) + '☆'.repeat(4 - n); }

  /** そのパックで実際に出うるレア度（カード鑑賞の表示に使う） */
  function raritiesFor(cardId) {
    var pack = PACK_BY_ID[CARDS[cardId].pack];
    if (!pack) return [1];            // カオス専用カードはパックに属さない（Ver.8.0）
    var set = {};
    pack.slots.forEach(function (s) {
      if (s.pool.indexOf(cardId) >= 0) set[s.rarity] = true;
    });
    return Object.keys(set).map(Number).sort();
  }

  /* カード画像のパス候補。レア度別の絵があればそちらを優先する。 */
  function imageCandidates(cardId, rarity) {
    var c = CARDS[cardId];
    var base = 'assets/cards/' + (c.art || c.name);   // 色違いは専用の絵（Ver.6.0）
    var list = [];
    if (rarity) list.push(base + '_r' + rarity + '.png');
    list.push(base + '.png');
    return list;
  }

  global.TT = global.TT || {};
  global.TT.VERSION = 'Ver. 8.10';
  global.TT.CARDS = CARDS;
  global.TT.CARD_LIST = CARD_LIST;
  global.TT.ALL_IDS = ALL_IDS;
  global.TT.PACKS = PACKS;
  global.TT.PACK_BY_ID = PACK_BY_ID;
  global.TT.isRetiredCard = isRetiredCard;
  global.TT.activePacks = activePacks;
  global.TT.activeCardIds = activeCardIds;
  global.TT.tenKey = tenKey;
  global.TT.CHAOS_IDS = CHAOS_IDS;
  global.TT.isChaosCard = isChaosCard;

  /* 新しく始めた人に配る最初のデッキ（Ver.4.4）。数字は 1・3・4・7・9 が2枚ずつで、
     編成の規則（10枚・同じ数字は2枚まで）を満たしている。 */
  global.TT.STARTER_DECK = [
    'C001', 'C001',   // 刺客の1
    'C005', 'C005',   // 速攻の3
    'C008', 'C008',   // 切削の4
    'C013', 'C013',   // 普通の7
    'C017', 'C017'    // 王者の9
  ];
  global.TT.PACK_SLOTS = PACKS[0].slots;   // 互換：第一弾の排出枠
  global.TT.RARITY_NAME = RARITY_NAME;
  global.TT.stars = stars;
  global.TT.raritiesFor = raritiesFor;
  global.TT.imageCandidates = imageCandidates;
  global.TT.isProgram = function (cardId) { return !!(CARDS[cardId] && CARDS[cardId].program); };
  global.TT.PROGRAM_IDS = CARD_LIST.filter(function (c) { return c.program; })
                                   .map(function (c) { return c.id; });

})(typeof window !== 'undefined' ? window : globalThis);
