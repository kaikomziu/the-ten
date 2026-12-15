/* THE TEN — CPU の思考
 *
 * 手札は両者に公開されている。隠れているのは「そのうちどれを出すか」だけなので、
 * このゲームの1ラウンドは有限の同時手番ゲーム（利得行列）そのものになる。
 *
 *   1. 自分の合法手 × 相手の合法手 の全組み合わせをエンジンで実際に解決し、利得行列を作る
 *   2. 行列に regret matching を回して近似ナッシュ均衡の混合戦略を求める
 *   3. その分布から1手サンプリングする
 *
 * 決め打ちで最善手を返すと読まれる側になるので、混ぜること自体が強さになる。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var LEVELS = {
    easy:   { nash: 0.0, label: 'ひかえめ' },   // 一様ランダム
    normal: { nash: 0.6, label: 'ふつう'   },   // 均衡と一様の中間
    hard:   { nash: 1.0, label: '全力'     }    // 近似ナッシュ均衡どおり
  };

  /* ---------------- 行列ゲームの解 ---------------- */

  function positivePart(regret) {
    var sum = 0, out = new Array(regret.length), i;
    for (i = 0; i < regret.length; i++) { out[i] = regret[i] > 0 ? regret[i] : 0; sum += out[i]; }
    if (sum <= 1e-12) { for (i = 0; i < out.length; i++) out[i] = 1 / out.length; return out; }
    for (i = 0; i < out.length; i++) out[i] /= sum;
    return out;
  }

  function zeros(n) { var a = new Array(n); for (var i = 0; i < n; i++) a[i] = 0; return a; }

  /** regret matching。行プレイヤーの平均戦略（＝近似ナッシュ）を返す。 */
  function solveMixed(matrix, iters) {
    var n = matrix.length, m = matrix[0].length;
    var rR = zeros(n), rC = zeros(m), sR = zeros(n), sC = zeros(m);
    var t, i, j;
    for (t = 0; t < iters; t++) {
      var pR = positivePart(rR), pC = positivePart(rC);
      for (i = 0; i < n; i++) sR[i] += pR[i];
      for (j = 0; j < m; j++) sC[j] += pC[j];

      var uR = zeros(n), evR = 0;
      for (i = 0; i < n; i++) {
        for (j = 0; j < m; j++) uR[i] += pC[j] * matrix[i][j];
        evR += pR[i] * uR[i];
      }
      for (i = 0; i < n; i++) rR[i] += uR[i] - evR;

      var uC = zeros(m), evC = 0;
      for (j = 0; j < m; j++) {
        for (i = 0; i < n; i++) uC[j] -= pR[i] * matrix[i][j];
        evC += pC[j] * uC[j];
      }
      for (j = 0; j < m; j++) rC[j] += uC[j] - evC;
    }
    var total = sR.reduce(function (x, y) { return x + y; }, 0) || 1;
    return sR.map(function (v) { return v / total; });
  }

  function sample(dist) {
    var r = Math.random(), acc = 0;
    for (var i = 0; i < dist.length; i++) { acc += dist[i]; if (r < acc) return i; }
    return dist.length - 1;
  }

  /* ---------------- 効果選択のポリシー ---------------- */

  async function simChoice(req) {
    var c = req.candidates;

    // 相手の手札から選ぶときは、相手に見えている姿で比べる（擬態の4 は10に見える）
    if (req.kind === 'trashFromOpponentHand') {
      return argmax(c, function (x) { return TT.CARDS[TT.displayIdFor(x.cardId, false)].value; });
    }
    if (req.kind === 'reviveFromTrash') return argmax(c, function (x) { return TT.CARDS[x.cardId].value; });

    if (req.kind === 'trashOwnOne') {
      // 更新の7 は手札全部が候補なので、いちばん弱いカードを捨てる。
      // 攻撃の4 は「1」だけが候補なので、効果のある 絶望の1 を残さず 刺客の1 を残す。
      if (req.key && req.key.indexOf('C034') === 0) {
        return argmax(c, function (x) { return -TT.CARDS[x.cardId].value; });
      }
      return argmax(c, function (x) { return x.cardId === 'C001' ? 0 : 1; });
    }

    if (req.kind === 'nameNumber') {
      // 封印の4。手札は公開情報なので、相手がいちばん困る数字を選ぶ。
      var hand = req.foeHand || [];
      var count = {};
      hand.forEach(function (id) {
        var v = TT.CARDS[id].value;
        count[v] = (count[v] || 0) + 1;
      });
      return argmax(c, function (x) {
        var n = count[x.number] || 0;
        if (!n) return -1;                       // 持っていない数字を封じても無意味
        return n * 10 + x.number;                // 枚数優先、同数なら大きい数字
      });
    }
    return 0;
  }

  function argmax(list, score) {
    var best = 0, bv = -Infinity;
    for (var i = 0; i < list.length; i++) {
      var v = score(list[i]);
      if (v > bv) { bv = v; best = i; }
    }
    return best;
  }

  /* ---------------- 本体 ---------------- */

  /**
   * CPU から見た盤面（Ver.4.1）。相手の手札は、相手（＝CPU）に見えているとおりに扱う。
   * 擬態の4 は「相手には最強の10に見える」カードなので、CPU もそれを10だと思って読む。
   * 以前は本当の手札で先読みしていて、CPU だけは 擬態の4 を見破っていた。
   * 自分の手札は本当の姿のまま（自分のカードは分かっている）。
   */
  function viewFor(state, seat) {
    var v = TT.cloneState(state);
    var foe = TT.other(seat);
    v.players[foe].hand = v.players[foe].hand.map(function (id) { return TT.displayIdFor(id, false); });
    return v;
  }

  async function chooseCard(state, seat, level) {
    var cfg = LEVELS[level] || LEVELS.normal;
    var foe = TT.other(seat);
    state = viewFor(state, seat);
    var myLegal = TT.legalIndices(state, seat);
    var foeLegal = TT.legalIndices(state, foe);
    if (myLegal.length === 0) return -1;
    if (cfg.nash === 0 || foeLegal.length === 0 || myLegal.length === 1) {
      return myLegal[Math.floor(Math.random() * myLegal.length)];
    }

    var matrix = [];
    for (var a = 0; a < myLegal.length; a++) {
      var row = [];
      for (var b = 0; b < foeLegal.length; b++) {
        row.push(await payoff(state, seat, myLegal[a], foe, foeLegal[b]));
      }
      matrix.push(row);
    }

    var nash = solveMixed(matrix, 400);
    var u = 1 / myLegal.length;
    var dist = nash.map(function (p) { return cfg.nash * p + (1 - cfg.nash) * u; });
    return myLegal[sample(dist)];
  }

  /** 1ラウンドだけ実際に解決して利得を測る */
  async function payoff(state, seat, myIdx, foe, foeIdx) {
    var sim = TT.cloneState(state);
    var plays = {};
    plays[seat] = { cardId: sim.players[seat].hand[myIdx], handIndex: myIdx };
    plays[foe] = { cardId: sim.players[foe].hand[foeIdx], handIndex: foeIdx };

    var r;
    try {
      r = await TT.resolveRound(sim, plays, { log: function () {}, requestChoice: simChoice });
    } catch (e) { return 0; }

    // 恐怖の8：ラウンドではなくマッチが終わる
    if (r.instantLoss && r.instantLoss.length) {
      var iLose = r.instantLoss.indexOf(seat) >= 0;
      var theyLose = r.instantLoss.indexOf(foe) >= 0;
      if (iLose && theyLose) return 0;
      return iLose ? -50 : 50;
    }

    var mine = r.points[seat], theirs = r.points[foe];
    var myTotal = state.players[seat].points + mine;
    var foeTotal = state.players[foe].points + theirs;

    var v = mine - theirs;
    if (myTotal >= TT.TARGET_POINTS) v += 6;                 // 勝ち切れる手は別格
    if (foeTotal >= TT.TARGET_POINTS) v -= 6;
    if (myTotal === TT.TARGET_POINTS - 1) v += 0.4;          // リーチ
    if (foeTotal === TT.TARGET_POINTS - 1) v -= 0.4;
    // 出せるカードが尽きると負けるので、手札の消耗にも少し値をつける
    v += (sim.players[seat].hand.length - sim.players[foe].hand.length) * 0.15;

    // プログラムは以降のラウンドでずっと効くので、盤面としての価値を見る（Ver.3.0）
    var zoneScore = function (p) { return p.zone ? 1 : p.hasProgram ? 0.25 : 0; };
    v += (zoneScore(sim.players[seat]) - zoneScore(sim.players[foe])) * 0.9;
    return v;
  }

  async function chooseEffect(req) { return simChoice(req); }

  /**
   * CPU のデッキ。第一弾「十の輝き」のカードだけで組む。
   * ルールを覚えるための相手なので、持ち越し制限や即敗北のある第二弾は使わせない。
   */
  var CPU_PRESETS = [
    ['C019', 'C017', 'C018', 'C016', 'C015', 'C014', 'C013', 'C010', 'C008', 'C007'],
    ['C019', 'C017', 'C014', 'C013', 'C010', 'C009', 'C008', 'C005', 'C003', 'C001'],
    ['C019', 'C018', 'C016', 'C014', 'C012', 'C011', 'C010', 'C008', 'C004', 'C002'],
    ['C019', 'C017', 'C015', 'C014', 'C011', 'C009', 'C007', 'C006', 'C004', 'C001']
  ];

  /**
   * 連勝モード用。「十の輝き」から編成規則に沿った10枚を無作為に組む（Ver.3.1）。
   * 数字ごとに使える枠（1〜9は2枚、10は1枚）を並べ、そこから10枠を引いて、
   * 枠ごとにその数字のカードを選ぶ。これで規則違反が構造的に起きない。
   */
  function randomP1Deck() {
    var byValue = {};
    TT.CARD_LIST.forEach(function (c) {
      if (c.pack !== 'P1' || c.program) return;
      (byValue[c.value] = byValue[c.value] || []).push(c.id);
    });

    var slots = [];
    Object.keys(byValue).forEach(function (v) {
      var cap = Number(v) === 10 ? 1 : 2;
      for (var i = 0; i < cap; i++) slots.push(byValue[v]);
    });
    for (var i = slots.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = slots[i]; slots[i] = slots[j]; slots[j] = t;
    }

    var deck = slots.slice(0, 10).map(function (ids) {
      return ids[Math.floor(Math.random() * ids.length)];
    });

    // 組み方を間違えていたら、遊んでいる最中ではなくここで気づきたい
    var v = TT.validateDeck(deck);
    if (!v.ok) throw new Error('連勝モードのCPUデッキが規則違反: ' + v.errors.join(' / '));
    return deck;
  }

  function buildDeck() {
    var d = CPU_PRESETS[Math.floor(Math.random() * CPU_PRESETS.length)].slice();
    // 第二弾が混ざっていないことを実行時にも確かめる
    var bad = d.filter(function (id) { return TT.CARDS[id].pack !== 'P1'; });
    if (bad.length) throw new Error('CPU デッキに第一弾以外が混ざっている: ' + bad.join(','));
    return d;
  }

  /**
   * カオスマッチの CPU デッキ（Ver.8.0）。
   * カオス専用カードから無作為に10枚。同じカードは2枚まで、最強の10 は1枚まで。
   * ふつうの CPU と違ってプリセットを持たないのは、毎回ちがう組み合わせが
   * 出てくること自体がカオスマッチの手応えだから。
   */
  function buildChaosDeck() {
    var pool = TT.CHAOS_IDS.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    var deck = [], byId = {};
    for (var pass = 0; pass < 2 && deck.length < 10; pass++) {
      for (var k = 0; k < pool.length && deck.length < 10; k++) {
        var id = pool[k];
        if ((byId[id] || 0) >= 2) continue;
        deck.push(id); byId[id] = (byId[id] || 0) + 1;
      }
    }
    var v = TT.validateDeck(deck, null, { chaos: true });
    if (!v.ok) throw new Error('カオスCPUのデッキが規則違反: ' + v.errors.join(' / '));
    return deck;
  }

  TT.ai = {
    chooseCard: chooseCard, chooseEffect: chooseEffect, buildDeck: buildDeck, viewFor: viewFor,
    buildChaosDeck: buildChaosDeck,
    randomP1Deck: randomP1Deck,
    LEVELS: LEVELS, solveMixed: solveMixed, CPU_PRESETS: CPU_PRESETS
  };

})(typeof window !== 'undefined' ? window : globalThis);
