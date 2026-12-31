/* THE TEN — ルール検証テスト
 * 仕様書 9章「相互作用の裁定例」15件をそのままテストケース化したもの。
 * ブラウザ：TT.runTests() をコンソールで実行。 Node：node tools/run-tests.mjs
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  function mkState(o) {
    o = o || {};
    var st = TT.createMatch(TT.createPlayer('P1'), TT.createPlayer('P2'));
    st.round = o.round || 1;
    ['p1', 'p2'].forEach(function (s) {
      var c = o[s] || {};
      var p = st.players[s];
      p.hand = (c.hand || []).slice();
      p.trash = (c.trash || []).slice();
      p.points = c.points || 0;
      p.deck = (c.deck || []).slice();
      p.deckCount = p.deck.length;
      p.program = c.program || null;                 // 未展開のプログラム
      p.hasProgram = !!c.program;
      p.zone = c.zone || null;                       // 展開済み
      p.zoneRound = c.zoneRound || 0;                // 0 = 前のラウンドから出ている
    });
    return st;
  }

  // choice: { 'C002:p1': 0, ... } のように key → 選択位置 を指定できる。既定は先頭。
  function playRound(st, p1card, p2card, choices) {
    var plays = {
      p1: { cardId: p1card, handIndex: st.players.p1.hand.indexOf(p1card) },
      p2: { cardId: p2card, handIndex: st.players.p2.hand.indexOf(p2card) }
    };
    return TT.resolveRound(st, plays, {
      log: function () {},
      // 決定論的乱数の代わり。テストでは常に先頭を引く（choices で上書き可）
      rng: { next: async function () { return (choices && choices.rng) || 0; } },
      requestChoice: async function (req) {
        return (choices && req.key in choices) ? choices[req.key] : 0;
      }
    });
  }

  var CASES = [];
  function test(name, fn) { CASES.push({ name: name, fn: fn }); }

  function eq(actual, expected, what) {
    var a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error((what || '') + ' 期待値 ' + b + ' / 実際 ' + a);
  }

  /* ---------------- 仕様書 9章 ---------------- */

  test('#1 切削の4 vs 王手の2（両者2ポイント）→ 4 vs 9 で王手の2が1ポイント', async function () {
    var st = mkState({ p1: { hand: ['C008'], points: 2 }, p2: { hand: ['C004'], points: 2 } });
    var r = await playRound(st, 'C008', 'C004');
    eq([r.board.p1.value, r.board.p2.value], [4, 9], '確定値');
    eq(r.winner, 'p2', '勝者');
    eq(r.points, { p1: 0, p2: 1 }, 'ポイント');
  });

  test('#2 切削の4 vs 速攻の3（第1ラウンド）→ 4 vs 9 で速攻の3が1ポイント', async function () {
    var st = mkState({ round: 1, p1: { hand: ['C008'] }, p2: { hand: ['C005'] } });
    var r = await playRound(st, 'C008', 'C005');
    eq([r.board.p1.value, r.board.p2.value], [4, 9], '確定値');
    eq(r.winner, 'p2'); eq(r.points, { p1: 0, p2: 1 });
  });

  test('#3 切削の4 vs 交換の7 → 4 vs 4 で引き分け', async function () {
    var st = mkState({ p1: { hand: ['C008'] }, p2: { hand: ['C014'] } });
    var r = await playRound(st, 'C008', 'C014');
    eq([r.board.p1.value, r.board.p2.value], [4, 4], '確定値');
    eq(r.winner, 'draw'); eq(r.points, { p1: 0, p2: 0 });
  });

  test('#4 切削の4 vs 最強の10 → 4 vs 7 で最強の10が1ポイント', async function () {
    var st = mkState({ p1: { hand: ['C008'] }, p2: { hand: ['C019'] } });
    var r = await playRound(st, 'C008', 'C019');
    eq([r.board.p1.value, r.board.p2.value], [4, 7]);
    eq(r.winner, 'p2'); eq(r.points, { p1: 0, p2: 1 });
  });

  test('#5 攻撃の4 vs 切削の4 → ID昇順で C007 が先、確定値 1 vs 4', async function () {
    var st = mkState({ p1: { hand: ['C007'] }, p2: { hand: ['C008', 'C001'] } });
    var r = await playRound(st, 'C007', 'C008');
    eq(st.players.p2.hand, [], '攻撃の4 で相手の「1」が落ちる');
    eq(st.players.p2.trash, ['C001'], 'トラッシュ');
    eq([r.board.p1.value, r.board.p2.value], [1, 4]);
    eq(r.winner, 'p2'); eq(r.points, { p1: 0, p2: 1 });
  });

  test('#6 刺客の1 vs 王者の9 → 刺客の1が2ポイント', async function () {
    var st = mkState({ p1: { hand: ['C001'] }, p2: { hand: ['C017'] } });
    var r = await playRound(st, 'C001', 'C017');
    eq(r.winner, 'p1'); eq(r.points, { p1: 2, p2: 0 });
  });

  test('#7 刺客の1 vs 王手の2（両者2ポイント）→ 刺客の1が1ポイント', async function () {
    var st = mkState({ p1: { hand: ['C001'], points: 2 }, p2: { hand: ['C004'], points: 2 } });
    var r = await playRound(st, 'C001', 'C004');
    eq(r.board.p2.value, 9, '王手の2の確定値');
    eq(r.winner, 'p1'); eq(r.points, { p1: 1, p2: 0 });
  });

  test('#8 勝利の2 vs 刺客の1 → 勝利の2が2ポイント', async function () {
    var st = mkState({ p1: { hand: ['C003'] }, p2: { hand: ['C001'] } });
    var r = await playRound(st, 'C003', 'C001');
    eq(r.winner, 'p1'); eq(r.points, { p1: 2, p2: 0 });
  });

  test('#9 均衡の5 vs 絶望の1 → 両者0ポイント、均衡側は手札を1枚失う', async function () {
    var st = mkState({ p1: { hand: ['C009', 'C013'] }, p2: { hand: ['C002'] } });
    var r = await playRound(st, 'C009', 'C002');
    eq(r.winner, 'p1', '勝者は均衡の5');
    eq(r.points, { p1: 0, p2: 0 }, '差が4なのでポイント0');
    eq(st.players.p1.hand, [], '手札を失っている');
    eq(st.players.p1.trash, ['C013']);
  });

  test('#10 王者の9 vs 交換の7 → 交換の7が2ポイント', async function () {
    var st = mkState({ p1: { hand: ['C017'] }, p2: { hand: ['C014'] } });
    var r = await playRound(st, 'C017', 'C014');
    eq(r.winner, 'p2'); eq(r.points, { p1: 0, p2: 2 });
  });

  test('#11 切削の4 vs 切削の4 → 同時処理で 1 vs 1 の引き分け', async function () {
    var st = mkState({ p1: { hand: ['C008'] }, p2: { hand: ['C008'] } });
    var r = await playRound(st, 'C008', 'C008');
    eq([r.board.p1.value, r.board.p2.value], [1, 1], '互いに処理前の値を参照');
    eq(r.winner, 'draw');
  });

  test('#12 悪魔の6 vs 復活の6 → ID昇順で C011 が先。戻した6は山札で生存', async function () {
    var st = mkState({
      p1: { hand: ['C012', 'C012'], trash: [] },
      p2: { hand: ['C011', 'C013'], trash: ['C012'] }
    });
    var r = await playRound(st, 'C012', 'C011');
    eq(st.players.p2.deck, ['C012'], '復活の6 で山札に戻っている');
    eq(st.players.p2.deckCount, 1);
    eq(st.players.p1.hand, [], '悪魔の6 で手札の6が落ちる');
    eq(st.players.p1.trash, ['C012']);
    eq(st.players.p2.hand, ['C013']);
    eq([r.board.p1.value, r.board.p2.value], [6, 6]);
    eq(r.winner, 'draw');
  });

  test('#13 絶望の1 vs 攻撃の4 → C007 が先に解決、確定値 1 vs 4', async function () {
    var st = mkState({
      p1: { hand: ['C002', 'C001', 'C013'] },
      p2: { hand: ['C007', 'C013'] }
    });
    var r = await playRound(st, 'C002', 'C007');
    eq(st.players.p1.trash, ['C001'], '攻撃の4 で自分の「1」を捨てる');
    eq(st.players.p1.hand, ['C013']);
    eq(st.players.p2.hand, [], '絶望の1 で相手の手札が落ちる');
    eq(st.players.p2.trash, ['C013']);
    eq([r.board.p1.value, r.board.p2.value], [1, 4]);
    eq(r.winner, 'p2');
  });

  test('#14 絶望の1 で手札0枚（山札あり）→ ドローで補充されマッチ続行', async function () {
    var st = mkState({
      p1: { hand: ['C009', 'C013'], deck: ['C019'] },
      p2: { hand: ['C002'], deck: ['C013'] }
    });
    var r = await playRound(st, 'C009', 'C002');
    st.players.p1.points += r.points.p1;
    st.players.p2.points += r.points.p2;
    eq(TT.checkEndA(st).over, false, '終了判定Aは手札を見ない');
    st.players.p1.trash.push('C009'); st.players.p2.trash.push('C002');
    eq(st.players.p1.hand, [], 'ドロー前は手札0枚');
    await TT.drawStep(st, {});
    eq(st.players.p1.hand, ['C019'], 'ドローで補充');
    eq(TT.checkEndB(st).over, false, 'マッチ続行');
  });

  test('#15 手札0枚・山札0枚 → 終了判定Bで敗北', async function () {
    var st = mkState({ p1: { hand: [], deck: [] }, p2: { hand: ['C013'], deck: [] } });
    var e = TT.checkEndB(st);
    eq(e.over, true); eq(e.winner, 'p2');
    var st2 = mkState({ p1: { hand: [], points: 2 }, p2: { hand: [], points: 1 } });
    var e2 = TT.checkEndB(st2);
    eq(e2.over, true); eq(e2.winner, 'p1', '両者出せない場合はポイント比較');
  });

  /* ---------------- 追加テスト ---------------- */

  test('束縛の8 は自分自身を手札枚数に含める（3枚可 / 4枚不可）', async function () {
    var st3 = mkState({ p1: { hand: ['C016', 'C013', 'C019'] } });
    eq(TT.canPlay(st3, 'p1', 'C016', 3), true, '手札3枚');
    var st4 = mkState({ p1: { hand: ['C016', 'C013', 'C019', 'C001'] } });
    eq(TT.canPlay(st4, 'p1', 'C016', 4), false, '手札4枚');
    eq(TT.legalIndices(st4, 'p1'), [1, 2, 3], '束縛の8だけ選べない');
  });

  test('最初の9 はポイント取得後に出せない → 出せるカードなしで敗北', async function () {
    var st = mkState({ p1: { hand: ['C018'], points: 1 }, p2: { hand: ['C013'] } });
    eq(TT.hasPlayable(st, 'p1'), false);
    eq(TT.checkEndB(st).winner, 'p2');
  });

  test('二倍の5 と 王者の9 の合成（9 vs 5 で王者が敗北）', async function () {
    var st = mkState({ p1: { hand: ['C017'] }, p2: { hand: ['C010'] } });
    var r = await playRound(st, 'C017', 'C010');
    // 確定値 9 vs 5 → p1 勝利。王者の9(p1)は敗北していないので発動せず。二倍の5で 1→2
    eq(r.winner, 'p1'); eq(r.points, { p1: 2, p2: 0 });
  });

  test('均衡の5 は二倍の5 より先に解決される（ID昇順）', async function () {
    var st = mkState({ p1: { hand: ['C009'] }, p2: { hand: ['C010'] } });
    var r = await playRound(st, 'C009', 'C010');
    eq(r.winner, 'draw', '5 vs 5');
    eq(r.points, { p1: 0, p2: 0 });
  });

  test('自滅の8 は自分の山札の一番上を落とす', async function () {
    var st = mkState({ p1: { hand: ['C015'], deck: ['C019', 'C013'] }, p2: { hand: ['C013'] } });
    await playRound(st, 'C015', 'C013');
    eq(st.players.p1.trash, ['C019']);
    eq(st.players.p1.deckCount, 1);
  });

  test('デッキ構築の検証（10枚 / 同じ数字2枚まで / 最強の10は1枚）', function () {
    var ok = ['C001', 'C002', 'C003', 'C004', 'C005', 'C006', 'C007', 'C008', 'C009', 'C019'];
    eq(TT.validateDeck(ok, null).ok, true, '正しいデッキ');
    var tooMany = ['C001', 'C002', 'C007', 'C003', 'C004', 'C005', 'C006', 'C008', 'C009', 'C010'];
    // 数字1が2枚(C001,C002)、2が2枚、3が2枚、4が2枚、5が2枚 → 合法
    eq(TT.validateDeck(tooMany, null).ok, true);
    var bad = ['C019', 'C019', 'C001', 'C002', 'C003', 'C004', 'C005', 'C006', 'C007', 'C008'];
    eq(TT.validateDeck(bad, null).ok, false, '最強の10が2枚');
    var short = ['C001'];
    eq(TT.validateDeck(short, null).ok, false, '枚数不足');
  });

  test('Elo（K値の切り替えと丸め）', function () {
    eq(TT.kFactor(0), 48); eq(TT.kFactor(19), 48);
    eq(TT.kFactor(20), 32); eq(TT.kFactor(99), 32);
    eq(TT.kFactor(100), 24);
    eq(TT.eloUpdate(1500, 1500, 1, 0), 1524, '同レート勝利 K=48');
    eq(TT.eloUpdate(1500, 1500, 0, 0), 1476, '同レート敗北');
    eq(TT.eloUpdate(1500, 1500, 0.5, 0), 1500, '同レート引き分け');
    eq(TT.eloUpdate(1500, 1900, 1, 100), 1522, '格上に勝利 K=24（E=1/11, +21.8→四捨五入）');
    eq(TT.eloUpdate(1500, 1900, 0, 100), 1498, '格上に敗北はほぼ減らない');
  });

  test('決定論的乱数は両クライアントで一致する', async function () {
    var a = await TT.makeDetRng('aa', 'bb', 3);
    var b = await TT.makeDetRng('aa', 'bb', 3);
    var c = await TT.makeDetRng('aa', 'bb', 4);
    var ra = [await a.next(5), await a.next(5), await a.next(5)];
    var rb = [await b.next(5), await b.next(5), await b.next(5)];
    eq(ra, rb, '同じシードなら同じ列');
    var rc = await c.next(5);
    if (ra[0] === rc && ra[1] === rc && ra[2] === rc) throw new Error('ラウンド違いで同値が続く');
    ra.forEach(function (v) { if (v < 0 || v > 4) throw new Error('範囲外: ' + v); });
  });

  test('コミットメントのハッシュはラウンド・uid・カードで変化する', async function () {
    var h1 = await TT.commitHash('m1', 1, 'u1', 'C019', 'n');
    var h2 = await TT.commitHash('m1', 2, 'u1', 'C019', 'n');
    var h3 = await TT.commitHash('m1', 1, 'u2', 'C019', 'n');
    var h4 = await TT.commitHash('m1', 1, 'u1', 'C013', 'n');
    if (h1 === h2 || h1 === h3 || h1 === h4) throw new Error('ハッシュが衝突している');
    eq(h1.length, 64);
  });

  test('ランダム対戦100回：例外なく必ず決着する', async function () {
    var pool = TT.ALL_IDS;
    for (var n = 0; n < 100; n++) {
      var d1 = randomLegalDeck(pool), d2 = randomLegalDeck(pool);
      var st = TT.createMatch(TT.createPlayer('A', TT.shuffle(d1)), TT.createPlayer('B', TT.shuffle(d2)));
      for (var i = 0; i < 5; i++) {
        st.players.p1.hand.push(st.players.p1.deck.shift());
        st.players.p2.hand.push(st.players.p2.deck.shift());
      }
      st.players.p1.deckCount = st.players.p1.deck.length;
      st.players.p2.deckCount = st.players.p2.deck.length;

      var guard = 0;
      while (!st.finished) {
        if (++guard > 100) throw new Error('ラウンドが終わらない');
        var l1 = TT.legalIndices(st, 'p1'), l2 = TT.legalIndices(st, 'p2');
        if (!l1.length || !l2.length) { st.finished = true; break; }
        var i1 = l1[Math.floor(Math.random() * l1.length)];
        var i2 = l2[Math.floor(Math.random() * l2.length)];
        var plays = {
          p1: { cardId: st.players.p1.hand[i1], handIndex: i1 },
          p2: { cardId: st.players.p2.hand[i2], handIndex: i2 }
        };
        var played = { p1: plays.p1.cardId, p2: plays.p2.cardId };
        var r = await TT.resolveRound(st, plays, {
          log: function () {},
          requestChoice: async function (req) { return Math.floor(Math.random() * req.candidates.length); }
        });
        st.players.p1.points += r.points.p1;
        st.players.p2.points += r.points.p2;
        var ea = TT.checkEndA(st);
        if (ea.over) { st.finished = true; st.result = ea; break; }
        st.players.p1.trash.push(played.p1);
        st.players.p2.trash.push(played.p2);
        await TT.drawStep(st, {});
        var eb = TT.checkEndB(st);
        if (eb.over) { st.finished = true; st.result = eb; break; }
        st.round += 1;
      }
      if (!st.result) throw new Error('決着が記録されていない');
      ['p1', 'p2'].forEach(function (s) {
        var p = st.players[s];
        if (p.deck.length !== p.deckCount) throw new Error('山札の枚数が食い違う: ' + s);
      });
    }
  });

  function randomLegalDeck(pool) {
    for (var attempt = 0; attempt < 200; attempt++) {
      var deck = [], byVal = {}, ten = 0;
      var shuffled = TT.shuffle(pool.slice().concat(pool.slice()));
      for (var i = 0; i < shuffled.length && deck.length < 10; i++) {
        var id = shuffled[i], v = TT.CARDS[id].value;
        if ((byVal[v] || 0) >= 2) continue;
        if (id === 'C019' && ten >= 1) continue;
        deck.push(id); byVal[v] = (byVal[v] || 0) + 1;
        if (id === 'C019') ten++;
      }
      if (deck.length === 10) return deck;
    }
    throw new Error('デッキ生成に失敗');
  }


  /* ---------------- 第二弾 伝説の始まり（Ver.2.0） ---------------- */

  test('#26 怨念の1 — トラッシュ4枚で 1+4=5、普通の7 に負ける', async function () {
    var st = mkState({ p1: { hand: ['C021'], trash: ['C001', 'C002', 'C003', 'C004'] }, p2: { hand: ['C013'] } });
    var r = await playRound(st, 'C021', 'C013');
    eq([r.board.p1.value, r.board.p2.value], [5, 7], '確定値');
    eq(r.winner, 'p2', '勝者');
  });

  test('#27 逆転の1 — 2ポイント差で 10 になる', async function () {
    var st = mkState({ p1: { hand: ['C022'], points: 0 }, p2: { hand: ['C018'], points: 2 } });
    var r = await playRound(st, 'C022', 'C018');
    eq([r.board.p1.value, r.board.p2.value], [10, 9], '確定値');
    eq(r.winner, 'p1', '勝者');
  });

  test('#28 逆転の1 — 1ポイント差では不発', async function () {
    var st = mkState({ p1: { hand: ['C022'], points: 0 }, p2: { hand: ['C013'], points: 1 } });
    var r = await playRound(st, 'C022', 'C013');
    eq(r.board.p1.value, 1, '確定値');
  });

  test('#29 複製の5 — 相手の数値をコピーして引き分けになる', async function () {
    var st = mkState({ p1: { hand: ['C030'] }, p2: { hand: ['C013'] } });
    var r = await playRound(st, 'C030', 'C013');
    eq([r.board.p1.value, r.board.p2.value], [7, 7], '確定値');
    eq(r.winner, 'draw', '勝者');
  });

  test('#30 平均の5 vs 最強の10 — 小さいほう+1・大きいほう−1 で 6 vs 9', async function () {
    var st = mkState({ p1: { hand: ['C029'] }, p2: { hand: ['C019'] } });
    var r = await playRound(st, 'C029', 'C019');
    eq([r.board.p1.value, r.board.p2.value], [6, 9], '確定値');
  });

  test('#31 等号の4 — 引き分けで2ポイント', async function () {
    var st = mkState({ p1: { hand: ['C028'] }, p2: { hand: ['C007'] } });
    var r = await playRound(st, 'C028', 'C007');
    eq(r.winner, 'draw', '勝者');
    eq(r.points, { p1: 2, p2: 0 }, 'ポイント');
  });

  test('#32 等分の7 — 引き分けで両者1ポイント', async function () {
    var st = mkState({ p1: { hand: ['C033'] }, p2: { hand: ['C014'] } });
    var r = await playRound(st, 'C033', 'C014');
    eq(r.winner, 'draw', '勝者');
    eq(r.points, { p1: 1, p2: 1 }, 'ポイント');
  });

  test('#33 恐怖の8 — 相手が10ならマッチ敗北', async function () {
    var st = mkState({ p1: { hand: ['C035'] }, p2: { hand: ['C019'] } });
    var r = await playRound(st, 'C035', 'C019');
    eq(r.instantLoss, ['p1'], '敗北者');
  });

  test('#34 恐怖の8 — 相手が10でなければ何も起きない', async function () {
    var st = mkState({ p1: { hand: ['C035'] }, p2: { hand: ['C017'] } });
    var r = await playRound(st, 'C035', 'C017');
    eq(r.instantLoss, null, '敗北者');
    eq(r.winner, 'p2', '勝者');   // 8 vs 9 なので普通に負けるだけ
  });

  test('#35 打撃の3 — 相手の山札を1枚削る', async function () {
    var st = mkState({ p1: { hand: ['C025'] }, p2: { hand: ['C013'], deck: ['C019', 'C001'] } });
    var r = await playRound(st, 'C025', 'C013');
    eq(st.players.p2.deckCount, 1, '相手の山札');
    eq(st.players.p2.trash, ['C019'], '相手のトラッシュ');
  });

  test('#36 忠誠の6 — 勝敗とポイントはふつうに決まり、そのあと両者の手札に戻る（Ver.4.2）', async function () {
    var st = mkState({ p1: { hand: ['C032'] }, p2: { hand: ['C019'] } });
    var r = await playRound(st, 'C032', 'C019');
    eq(r.winner, 'p2', '数字の大きいほうが勝つ（6 対 10）');
    eq(r.points, { p1: 0, p2: 1 }, 'ポイントもふつうに動く');
    eq(r.returnToHand, true, '手札に戻す印');
    TT.settlePlayedCards(st, { p1: { cardId: 'C032' }, p2: { cardId: 'C019' } }, r);
    eq([st.players.p1.hand, st.players.p2.hand], [['C032'], ['C019']], '両者のカードが手札に戻る');
    eq([st.players.p1.trash, st.players.p2.trash], [[], []], 'トラッシュには行かない');
  });

  test('#37 忠誠の6 — 両者が出しても手札に戻るのは1枚ずつ', async function () {
    var st = mkState({ p1: { hand: ['C032'] }, p2: { hand: ['C032'] } });
    var r = await playRound(st, 'C032', 'C032');
    TT.settlePlayedCards(st, { p1: { cardId: 'C032' }, p2: { cardId: 'C032' } }, r);
    eq(st.players.p1.hand, ['C032'], 'P1の手札');
    eq(st.players.p2.hand, ['C032'], 'P2の手札');
  });

  test('#136 忠誠の6 — 以前と違い、数字の小さいカードの効果も止めない', async function () {
    // 切削の4（相手の数字を−3）は 忠誠の6 より後に解決する。以前は 忠誠の6 がラウンドを
    // 無効にして、この効果ごと止めていた（勝敗なし）。今は 6→3 になり、4 が勝つ
    var st = mkState({ p1: { hand: ['C032'] }, p2: { hand: ['C008'] } });
    var r = await playRound(st, 'C032', 'C008');
    eq(r.board.p1.value, 3, '切削の4 で 6 → 3');
    eq([r.winner, r.points.p2], ['p2', 1], '4 対 3 で相手が勝ち、ポイントも入る');
  });

  test('#137 忠誠の6 — 手札に戻すのはラウンドの最後（同じラウンドの効果に巻き込まれない）', async function () {
    // 相手の 絶望の1 は「自分の手札から1枚捨てさせる」。忠誠の6 はまだ場にあるので
    // 捨てられず、捨てられるのは残っていた 普通の7。忠誠の6 は最後に手札へ戻る
    var st = mkState({ p1: { hand: ['C032', 'C013'] }, p2: { hand: ['C002'] } });
    var r = await playRound(st, 'C032', 'C002');
    TT.settlePlayedCards(st, { p1: { cardId: 'C032' }, p2: { cardId: 'C002' } }, r);
    eq(st.players.p1.hand, ['C032'], '忠誠の6 は戻ってくる');
    eq(st.players.p1.trash, ['C013'], '絶望の1 で捨てられたのは 普通の7');
  });

  test('#38 下限の3 — 次ラウンドに相手は2以下を出せない', async function () {
    var st = mkState({ p1: { hand: ['C026'] }, p2: { hand: ['C013', 'C020', 'C004'] } });
    await playRound(st, 'C026', 'C013');
    TT.rotateEffects(st);
    eq(TT.canPlay(st, 'p2', 'C020', 2), false, '最弱の0');
    eq(TT.canPlay(st, 'p2', 'C004', 2), false, '王手の2');
    eq(TT.canPlay(st, 'p2', 'C005', 2), true, '速攻の3');
    eq(TT.canPlay(st, 'p1', 'C004', 1), true, '自分は縛られない');
  });

  test('#39 天井の6 — 次ラウンドは両者とも7以上を出せない', async function () {
    var st = mkState({ p1: { hand: ['C031'] }, p2: { hand: ['C013'] } });
    await playRound(st, 'C031', 'C013');
    TT.rotateEffects(st);
    ['p1', 'p2'].forEach(function (s) {
      eq(TT.canPlay(st, s, 'C019', 1), false, s + ' 最強の10');
      eq(TT.canPlay(st, s, 'C011', 1), true, s + ' 復活の6');
    });
  });

  test('#40 封印の4 — 指定した数字が次ラウンド出せなくなる', async function () {
    var st = mkState({ p1: { hand: ['C027'] }, p2: { hand: ['C013'] } });
    // candidates は 0..10 の昇順なので位置7＝数字7
    await playRound(st, 'C027', 'C013', { 'C027:p1': 7 });
    TT.rotateEffects(st);
    eq(TT.canPlay(st, 'p2', 'C013', 1), false, '普通の7');
    eq(TT.canPlay(st, 'p2', 'C014', 1), false, '交換の7');
    eq(TT.canPlay(st, 'p2', 'C012', 1), true, '悪魔の6');
  });

  test('#41 忠誠の6 — 次ラウンドは自分だけ出せない', async function () {
    var st = mkState({ p1: { hand: ['C032'] }, p2: { hand: ['C032', 'C013'] } });
    await playRound(st, 'C032', 'C013');
    TT.rotateEffects(st);
    eq(TT.canPlay(st, 'p1', 'C032', 1), false, 'P1');
    eq(TT.canPlay(st, 'p2', 'C032', 1), true, 'P2');
  });

  test('#42 制限の3種が重なったら厳しいほうが残る', async function () {
    var st = mkState({ p1: { hand: ['C026'] }, p2: { hand: ['C031'] } });
    await playRound(st, 'C026', 'C031');
    TT.rotateEffects(st);
    // P2 は 下限3（相手から）と 天井6（両者）を同時に受ける
    eq(TT.canPlay(st, 'p2', 'C004', 1), false, '2 は下限3で不可');
    eq(TT.canPlay(st, 'p2', 'C019', 1), false, '10 は天井6で不可');
    eq(TT.canPlay(st, 'p2', 'C005', 1), true, '3 は可');
    eq(TT.canPlay(st, 'p2', 'C011', 1), true, '6 は可');
  });

  test('#43 二枚の2 — そのラウンドのドローが2枚になる', async function () {
    var st = mkState({ p1: { hand: ['C023'], deck: ['C001', 'C002', 'C003'] }, p2: { hand: ['C013'], deck: ['C004'] } });
    await playRound(st, 'C023', 'C013');
    var drawn = await TT.drawStep(st);
    eq(drawn.p1.length, 2, 'P1のドロー枚数');
    eq(drawn.p2.length, 1, 'P2のドロー枚数');
    eq(st.players.p1.deckCount, 1, 'P1の山札');
  });

  test('#44 制限の8 — そのラウンドのドローを飛ばす', async function () {
    var st = mkState({ p1: { hand: ['C036'], deck: ['C001', 'C002'] }, p2: { hand: ['C013'], deck: ['C004'] } });
    await playRound(st, 'C036', 'C013');
    var drawn = await TT.drawStep(st);
    eq(drawn.p1.length, 0, 'P1のドロー枚数');
    eq(st.players.p1.deckCount, 2, 'P1の山札は減らない');
    eq(drawn.p2.length, 1, 'P2のドロー枚数');
  });

  test('#45 更新の7 — 手札1枚を捨てて1枚引く', async function () {
    var st = mkState({ p1: { hand: ['C034', 'C001', 'C019'], deck: ['C013'] }, p2: { hand: ['C012'] } });
    await playRound(st, 'C034', 'C012', { 'C034:p1': 0 });   // 候補は C001, C019 の順 → C001 を捨てる
    eq(st.players.p1.trash, ['C001'], 'トラッシュ');
    eq(st.players.p1.hand, ['C019', 'C013'], '手札');
    eq(st.players.p1.deckCount, 0, '山札');
  });

  test('#46 最弱の0 — 効果なしで必ず負ける', async function () {
    var st = mkState({ p1: { hand: ['C020'] }, p2: { hand: ['C002'] } });
    var r = await playRound(st, 'C020', 'C002');
    eq([r.board.p1.value, r.board.p2.value], [0, 1], '確定値');
    eq(r.winner, 'p2', '勝者');
  });

  test('#47 怨念の1 は切削の4 の後に解決し、削られた値に加算する', async function () {
    var st = mkState({ p1: { hand: ['C021'], trash: ['C001', 'C002', 'C003'] }, p2: { hand: ['C008'] } });
    var r = await playRound(st, 'C021', 'C008');
    // 基本値の降順なので 切削の4（4）が先。1 − 3 = −2 になったところへ トラッシュ3枚ぶん +3
    eq(r.board.p1.value, 1, '確定値');
  });

  test('#48 等分の7 で両者が4ポイントに到達すると引き分け決着', async function () {
    var st = mkState({ p1: { hand: ['C033'], points: 3 }, p2: { hand: ['C014'], points: 3 } });
    var r = await playRound(st, 'C033', 'C014');
    st.players.p1.points += r.points.p1;
    st.players.p2.points += r.points.p2;
    var end = TT.checkEndA(st);
    eq([end.over, end.winner], [true, 'draw'], '決着');
  });



  /* ---------------- ランク（Ver.2.2） ---------------- */

  test('#49 ランクの境界値が表どおり', async function () {
    var table = [
      [0, 'ブロンズ5'], [1529, 'ブロンズ5'], [1530, 'ブロンズ4'], [1560, 'ブロンズ3'],
      [1590, 'ブロンズ2'], [1620, 'ブロンズ1'], [1650, 'シルバー5'], [1680, 'シルバー4'],
      [1710, 'シルバー3'], [1740, 'シルバー2'], [1770, 'シルバー1'], [1800, 'ディビジョン3'],
      [1850, 'ディビジョン2'], [1900, 'ディビジョン1'], [1950, 'ゴールド3'], [2000, 'ゴールド2'],
      [2050, 'ゴールド1'], [2100, 'マスター']
    ];
    table.forEach(function (row) {
      eq(TT.rankLabel(row[0]), row[1], 'レート ' + row[0]);
    });
  });

  test('#50 各段位の1つ下のレートは前の段位に留まる', async function () {
    [[1650, 'ブロンズ1'], [1800, 'シルバー1'], [1950, 'ディビジョン1'], [2100, 'ゴールド1']]
      .forEach(function (row) {
        eq(TT.rankLabel(row[0] - 1), row[1], 'レート ' + (row[0] - 1));
      });
  });

  test('#51 マスターは順位が数字になる', async function () {
    eq(TT.rankLabel(2100, 1), 'マスター1', '1位');
    eq(TT.rankLabel(2400, 30), 'マスター30', '30位');
    eq(TT.rankLabel(2400), 'マスター', '順位が未取得');
    eq(TT.rankOf(2400).next, null, 'マスターの上は無い');
  });

  test('#52 次の段位までの差が取れる', async function () {
    eq(TT.rankOf(1500).toNext, 30, 'ブロンズ5からブロンズ4');
    eq(TT.rankOf(1649).toNext, 1, 'あと1でシルバー');
    eq(TT.rankOf(2099).toNext, 1, 'あと1でマスター');
  });

  test('#53 段位の到達判定', async function () {
    eq(TT.isAtLeast(1649, 'silver'), false, '1649 はシルバー未満');
    eq(TT.isAtLeast(1650, 'silver'), true, '1650 はシルバー');
    eq(TT.isAtLeast(2099, 'master'), false, '2099 はマスター未満');
    eq(TT.isAtLeast(2100, 'master'), true, '2100 はマスター');
  });



  /* ---------------- 第三弾 プログラム時代（Ver.3.0） ---------------- */

  test('#54 デッキ規則 — プログラムは1枚まで、数字の勘定には入らない', async function () {
    // プログラムの枚数ルールそのものを見る。配布終了の判定とは切り離す（Ver.3.4）
    var R = { allowRetired: true };
    eq(TT.validateDeck(['C046','C019','C017','C015','C013','C011','C009','C007','C005','C003'], null, R).ok, true, '1枚');
    eq(TT.validateDeck(['C046','C046','C019','C017','C015','C013','C011','C009','C007','C005'], null, R).ok, false, '2枚');
    eq(TT.validateDeck(['C046','C037','C037','C038','C038','C039','C039','C040','C040','C041'], null, R).ok, true, '数字は各2枚');
  });

  test('#55 プログラムはデッキから抜かれ、山札は9枚になる', async function () {
    var sp = TT.splitProgram(['C019','C046','C017','C015','C013','C011','C009','C007','C005','C003']);
    eq(sp.program, 'C046', '抜かれたプログラム');
    eq(sp.rest.length, 9, '残りの山札');
    var none = TT.splitProgram(['C019','C017']);
    eq(none.program, null, 'プログラム無し');
  });

  test('#56 ADD — 展開済みなら自分の数値が +2', async function () {
    var st = mkState({ p1: { hand: ['C013'], zone: 'C046' }, p2: { hand: ['C013'] } });
    st.round = 3;
    var r = await playRound(st, 'C013', 'C013');
    eq([r.board.p1.value, r.board.p2.value], [9, 7], '確定値');
    eq(r.winner, 'p1', '勝者');
  });

  test('#57 計算の1 — 出したラウンドは乗らないが、すでに出ているプログラムは効く', async function () {
    var st = mkState({ p1: { hand: ['C037'], program: 'C046' }, p2: { hand: ['C020'] } });
    var r = await playRound(st, 'C037', 'C020');
    eq(st.players.p1.zone, 'C046', 'ゾーンに出ている');
    eq(r.board.p1.value, 1, '出したラウンドは +2 されない');
    // 次のラウンドからは乗る
    st.round = 2;
    st.players.p1.hand = ['C013']; st.players.p2.hand = ['C013'];
    var r2 = await playRound(st, 'C013', 'C013');
    eq(r2.board.p1.value, 9, '次のラウンドは +2');

    // すでに展開済みの状態で 計算の1 を出した場合は、そのプログラムが効く
    var st2 = mkState({ p1: { hand: ['C037'], zone: 'C046' }, p2: { hand: ['C020'] } });
    st2.round = 4;
    var r3 = await playRound(st2, 'C037', 'C020');
    eq(r3.board.p1.value, 3, '1 + 2 で 3');
  });

  test('#58 自然の7 — このラウンドだけプログラムを止める', async function () {
    var st = mkState({ p1: { hand: ['C043'], zone: 'C046' }, p2: { hand: ['C013'], zone: 'C046' } });
    st.round = 5;
    var r = await playRound(st, 'C043', 'C013');
    eq([r.board.p1.value, r.board.p2.value], [7, 7], '両者とも +2 されない');
    eq(st.players.p1.zone, 'C046', 'ゾーンには残る');
  });

  test('#59 終了の3 — 相手のプログラムを壊すが、このラウンドは効果が残る', async function () {
    var st = mkState({ p1: { hand: ['C039'] }, p2: { hand: ['C013'], zone: 'C046' } });
    st.round = 4;
    var r = await playRound(st, 'C039', 'C013');
    eq(r.board.p2.value, 9, 'このラウンドは +2 のまま');
    eq(st.players.p2.zone, null, 'ゾーンから消えた');
    eq(st.players.p2.trash, ['C046'], '通常のトラッシュに置かれる');
  });

  test('#60 加算の5 — 両者が展開し、出したラウンドは乗らない', async function () {
    var st = mkState({
      p1: { hand: ['C041'], program: 'C046' },
      p2: { hand: ['C013'], program: 'C046', zone: null }
    });
    var r = await playRound(st, 'C041', 'C013');
    eq(st.players.p1.zone, 'C046', 'P1が展開');
    eq(st.players.p2.zone, 'C046', 'P2も展開');
    eq([r.board.p1.value, r.board.p2.value], [5, 7], '出したラウンドは +2 されない');
  });

  test('#60b 加算の5 — すでに出ているプログラムはこのラウンドも効く', async function () {
    var st = mkState({
      p1: { hand: ['C041'], zone: 'C046' },
      p2: { hand: ['C013'], program: 'C046' }
    });
    st.round = 3;
    var r = await playRound(st, 'C041', 'C013');
    eq(r.board.p1.value, 7, 'P1 は前から出ているので 5 + 2');
    eq(st.players.p2.zone, 'C046', 'P2 はこのラウンドに展開');
    eq(r.board.p2.value, 7, 'P2 は出したばかりなので乗らない');
  });

  test('#61 加算の5 — 相手がプログラムを持っていなければ出さない', async function () {
    var st = mkState({ p1: { hand: ['C041'], program: 'C046' }, p2: { hand: ['C013'] } });
    await playRound(st, 'C041', 'C013');
    eq(st.players.p1.zone, 'C046', 'P1は展開');
    eq(st.players.p2.zone, null, 'P2は何も起きない');
  });

  test('#62 偶数の8 — ポイントが偶数のときだけ出せる', async function () {
    var st = mkState({ p1: { hand: ['C044'], points: 0 }, p2: { hand: ['C013'] } });
    eq(TT.canPlay(st, 'p1', 'C044', 1), true, '0ポイント');
    st.players.p1.points = 1;
    eq(TT.canPlay(st, 'p1', 'C044', 1), false, '1ポイント');
    st.players.p1.points = 2;
    eq(TT.canPlay(st, 'p1', 'C044', 1), true, '2ポイント');
  });

  test('#63 完了の9 — プログラムが無いと出せない', async function () {
    var st = mkState({ p1: { hand: ['C045'] }, p2: { hand: ['C013'] } });
    eq(TT.canPlay(st, 'p1', 'C045', 1), false, 'プログラム無し');
    st.players.p1.hasProgram = true; st.players.p1.program = 'C046';
    eq(TT.canPlay(st, 'p1', 'C045', 1), true, '未展開を持っている');
    st.players.p1.hasProgram = false; st.players.p1.program = null; st.players.p1.zone = 'C046';
    eq(TT.canPlay(st, 'p1', 'C045', 1), true, '展開済みを持っている');
  });

  test('#64 完了の9 — 展開済みを捨てるが、このラウンドの効果は受ける', async function () {
    var st = mkState({ p1: { hand: ['C045'], zone: 'C046' }, p2: { hand: ['C019'] } });
    st.round = 6;
    var r = await playRound(st, 'C045', 'C019');
    eq(r.board.p1.value, 11, '9 + 2 で 11');
    eq(r.winner, 'p1', '最強の10 に勝つ');
    eq(st.players.p1.zone, null, 'ゾーンから消えた');
    eq(st.players.p1.trash, ['C046'], 'トラッシュへ');
  });

  test('#65 完了の9 — 未展開のプログラムを捨てる場合', async function () {
    var st = mkState({ p1: { hand: ['C045'], program: 'C046' }, p2: { hand: ['C013'] } });
    var r = await playRound(st, 'C045', 'C013');
    eq(r.board.p1.value, 9, '未展開なので +2 は無い');
    eq(st.players.p1.trash, ['C046'], 'トラッシュへ');
    eq(st.players.p1.hasProgram, false, '持っていない状態になる');
  });

  test('#66 復元の2 — トラッシュから1枚を手札に戻す', async function () {
    var st = mkState({ p1: { hand: ['C038'], trash: ['C019','C001'] }, p2: { hand: ['C013'] } });
    await playRound(st, 'C038', 'C013');
    eq(st.players.p1.hand, ['C019'], '先頭が戻る');
    eq(st.players.p1.trash, ['C001'], 'トラッシュから減る');
  });

  test('#67 破滅の6 — 両者が山札を1枚トラッシュ', async function () {
    var st = mkState({
      p1: { hand: ['C042'], deck: ['C019','C001'] },
      p2: { hand: ['C013'], deck: [] }
    });
    await playRound(st, 'C042', 'C013');
    eq(st.players.p1.trash, ['C019'], 'P1のトラッシュ');
    eq(st.players.p1.deckCount, 1, 'P1の山札');
    eq(st.players.p2.trash, [], '山札が0枚の側は何もしない');
  });

  test('#68 ADD は 切削の4 の後に当たる（フェーズ2の最後）', async function () {
    var st = mkState({ p1: { hand: ['C013'], zone: 'C046' }, p2: { hand: ['C008'] } });
    st.round = 2;
    var r = await playRound(st, 'C013', 'C008');
    // 切削の4 が 7 − 3 = 4 にした後、ADD が +2 して 6
    eq(r.board.p1.value, 6, 'P1の確定値');
  });

  test('#69 擬態の4 — 数値は4のまま、見え方だけ変わる', async function () {
    var st = mkState({ p1: { hand: ['C040'] }, p2: { hand: ['C009'] } });
    var r = await playRound(st, 'C040', 'C009');
    eq(r.board.p1.value, 4, '数値はただの4');
    eq(r.winner, 'p2', '5 に負ける');
    eq(TT.displayIdFor('C040', false), 'C019', '相手には最強の10に見える');
    eq(TT.displayIdFor('C040', true), 'C040', '自分には本当の姿が見える');
  });


  /* ================================================================== *
   * 大会（Ver.3.2）
   * ================================================================== */

  function mkTourney(n, opts) {
    opts = opts || {};
    var now = 1000;
    var t = TT.Tournament.create({
      id: 'T1', name: 'テスト杯', ownerUid: 'u1', ownerName: '主催',
      ratingMin: opts.min !== undefined ? opts.min : 0,
      ratingMax: opts.max !== undefined ? opts.max : 9999,
      prizeText: 'テスト王者', startAt: now + 1000, endAt: now + 100000
    }, now);
    for (var i = 1; i <= n; i++) {
      t.entries.push({ uid: 'u' + i, name: 'P' + i, rating: 1500 });
    }
    return t;
  }

  /** 順番を崩さない乱数。組み合わせの中身を検証で固定するため。 */
  function fixedRand() { return 0; }

  test('#71 大会 — 作成時の入力検証', function () {
    var now = 1000;
    var base = { name: 'A', ownerUid: 'u1', ratingMin: 0, ratingMax: 2000,
                 prizeText: '王者', startAt: now + 10, endAt: now + 20 };
    eq(TT.Tournament.validate(base, now).ok, true, '通る');
    eq(TT.Tournament.validate(Object.assign({}, base, { name: '' }), now).ok, false, '大会名は必須');
    eq(TT.Tournament.validate(Object.assign({}, base, { prizeText: '' }), now).ok, false, '賞品は必須');
    eq(TT.Tournament.validate(Object.assign({}, base, { startAt: now - 1 }), now).ok, false, '開始は未来');
    eq(TT.Tournament.validate(Object.assign({}, base, { endAt: now + 5 }), now).ok, false, '終了は開始より後');
    eq(TT.Tournament.validate(Object.assign({}, base, { ratingMin: 2500 }), now).ok, false, '下限>上限は不可');
  });

  test('#72 大会 — レート制限と締切で参加を弾く', function () {
    var t = mkTourney(0, { min: 1400, max: 1600 });
    var now = t.startAt - 100;
    eq(TT.Tournament.canJoin(t, { uid: 'x', rating: 1500 }, now).ok, true, '範囲内は参加できる');
    eq(TT.Tournament.canJoin(t, { uid: 'x', rating: 1700 }, now).ok, false, '上限超えは弾く');
    eq(TT.Tournament.canJoin(t, { uid: 'x', rating: 1300 }, now).ok, false, '下限未満は弾く');
    t.entries.push({ uid: 'x', name: 'X', rating: 1500 });
    eq(TT.Tournament.canJoin(t, { uid: 'x', rating: 1500 }, now).ok, false, '二重登録は弾く');
    eq(TT.Tournament.canJoin(t, { uid: 'y', rating: 1500 }, t.startAt).ok, false, '開始後は受付終了');
  });

  test('#73 大会 — 2の冪でない人数は不戦勝で埋まる', function () {
    var t = TT.Tournament.buildBracket(mkTourney(5), fixedRand);
    eq(t.bracket.rounds.length, 3, '8人枠なので3回戦');
    eq(t.bracket.rounds[0].length, 4, '1回戦は4試合');
    var byes = t.bracket.rounds[0].filter(function (m) { return !m.a || !m.b; });
    eq(byes.length, 3, '空席は3つ');
    byes.forEach(function (m) {
      eq(m.winner !== null, true, '不戦勝は自動で決まる');
    });
    // 空席どうしの取組ができていないこと
    t.bracket.rounds[0].forEach(function (m) {
      eq(!(!m.a && !m.b), true, '空席どうしの取組は無い');
    });
  });

  test('#74 大会 — 勝者が上の回戦へ進み、優勝者が決まる', function () {
    var t = TT.Tournament.buildBracket(mkTourney(4), fixedRand);
    eq(t.bracket.rounds.length, 2, '4人なので2回戦');
    var r0 = t.bracket.rounds[0];
    TT.Tournament.reportWinner(t, r0[0].id, r0[0].a);
    eq(t.championUid, null, 'まだ決まらない');
    TT.Tournament.reportWinner(t, r0[1].id, r0[1].b);
    var fin = t.bracket.rounds[1][0];
    eq([fin.a, fin.b], [r0[0].a, r0[1].b], '決勝の顔ぶれ');
    TT.Tournament.reportWinner(t, fin.id, fin.b);
    eq(t.championUid, fin.b, '優勝者が決まる');
    eq(TT.Tournament.phaseOf(t, t.startAt + 1), 'finished', '状態は終了');
  });

  test('#75 大会 — 二重報告は無視し、無関係な人の報告は弾く', function () {
    var t = TT.Tournament.buildBracket(mkTourney(4), fixedRand);
    var m = t.bracket.rounds[0][0];
    TT.Tournament.reportWinner(t, m.id, m.a);
    TT.Tournament.reportWinner(t, m.id, m.b);
    eq(m.winner, m.a, '先に入った結果が残る');
    var other = t.bracket.rounds[0][1];
    var threw = false;
    try { TT.Tournament.reportWinner(t, other.id, 'zzz'); } catch (e) { threw = true; }
    eq(threw, true, '対戦者でなければ弾く');
  });

  test('#76 大会 — いま戦う相手は、両者が揃った取組だけ', function () {
    var t = TT.Tournament.buildBracket(mkTourney(4), fixedRand);
    var r0 = t.bracket.rounds[0];
    var me = r0[0].a;
    var cur = TT.Tournament.matchFor(t, me);
    eq(cur.opponentUid, r0[0].b, '1回戦の相手');
    TT.Tournament.reportWinner(t, r0[0].id, me);
    eq(TT.Tournament.matchFor(t, me), null, '相手が決まるまでは待ち');
    TT.Tournament.reportWinner(t, r0[1].id, r0[1].a);
    eq(TT.Tournament.matchFor(t, me).opponentUid, r0[1].a, '決勝の相手が入る');
    eq(TT.Tournament.isOut(t, r0[0].b), true, '負けた人は敗退');
    eq(TT.Tournament.isOut(t, me), false, '勝ち残りは敗退していない');
  });

  test('#77 大会 — 人数不足と時間切れは不成立', function () {
    var t1 = mkTourney(1);
    eq(TT.Tournament.phaseOf(t1, t1.startAt + 1), 'void', '1人では成立しない');
    var t2 = mkTourney(4);
    eq(TT.Tournament.phaseOf(t2, t2.startAt - 1), 'recruiting', '開始前は受付中');
    eq(TT.Tournament.phaseOf(t2, t2.startAt + 1), 'running', '開始後は対戦中');
    eq(TT.Tournament.phaseOf(t2, t2.endAt + 1), 'void', '決着前に終了日時を過ぎたら不成立');
    TT.Tournament.buildBracket(t2, fixedRand);
    t2.championUid = 'u1';
    eq(TT.Tournament.phaseOf(t2, t2.endAt + 1), 'finished', '決着済みなら終了後も優勝は残る');
  });

  test('#78 大会 — 人数が増えても優勝者はちょうど1人', function () {
    for (var n = 2; n <= 33; n++) {
      var t = TT.Tournament.buildBracket(mkTourney(n), Math.random);
      var guard = 0;
      while (!t.championUid && guard++ < 200) {
        var next = null;
        t.bracket.rounds.forEach(function (round) {
          round.forEach(function (m) { if (!next && !m.winner && m.a && m.b) next = m; });
        });
        if (!next) break;
        TT.Tournament.reportWinner(t, next.id, next.a);
      }
      eq(!!t.championUid, true, n + '人で優勝者が決まる');
      eq(t.entries.some(function (e) { return e.uid === t.championUid; }), true,
         n + '人：優勝者は参加者の中にいる');
    }
  });

  test('#79 大会 — あいことばは両者で同じになる', function () {
    var t = TT.Tournament.buildBracket(mkTourney(4), fixedRand);
    var m = t.bracket.rounds[0][0];
    eq(TT.Tournament.roomWord(t, m.id), TT.Tournament.roomWord(t, m.id), '同じ取組は同じ');
    var other = t.bracket.rounds[0][1];
    eq(TT.Tournament.roomWord(t, m.id) !== TT.Tournament.roomWord(t, other.id), true,
       '別の取組は別のあいことば');
  });

  test('#80 二つ名 — 公式は水色、それ以外は白', function () {
    var a = TT.Titles.normalize({ id: 't_beginner' });
    eq([a.text, a.official], ['初心者です', true], '公式は表から文言を引く');
    var b = TT.Titles.makeCustom('テスト王者', 'テスト杯 優勝');
    eq(b.official, false, '大会の賞品は公式ではない');
    var c = TT.Titles.makeCustom('テスト王者', 'テスト杯 優勝');
    eq(b.id, c.id, '同じ文言と出どころなら同じ id');
    var d = TT.Titles.makeCustom('テスト王者', '別の杯 優勝');
    eq(b.id !== d.id, true, '出どころが違えば別の二つ名');
    eq(TT.Titles.makeCustom('   ', ''), null, '空の文言は作れない');
  });

  test('#81 ミニゲーム — 連打は1回目から10回目までを測る', function () {
    var base = 1000;
    var stamps = [];
    for (var i = 0; i < 10; i++) stamps.push(base + i * 120);
    eq(TT.MiniGames.rendaScore(stamps), 1080, '1回目と10回目の差');
    eq(TT.MiniGames.rendaScore(stamps.slice(0, 9)), null, '10回に満たなければ成立しない');
    // 構えている時間は関係ない
    var late = stamps.map(function (t) { return t + 50000; });
    eq(TT.MiniGames.rendaScore(late), 1080, '押し始めが遅くても結果は同じ');
    // 11回以上押しても10回目で止まる
    eq(TT.MiniGames.rendaScore(stamps.concat([base + 9999])), 1080, '余分な打鍵は数えない');
  });

  test('#82 ミニゲーム — 10秒からのずれは向きを問わない', function () {
    eq(TT.MiniGames.countScore(10000), 0, 'ぴったりは0');
    eq(TT.MiniGames.countScore(10420), 420, '遅い');
    eq(TT.MiniGames.countScore(9580), 420, '早い側も同じ重さ');
    eq(TT.MiniGames.countScore(Infinity), null, '計測できていなければ成立しない');
  });

  test('#83 ミニゲーム — 勝敗は小さいほうが勝ち', function () {
    eq(TT.MiniGames.compare(1200, 1500), 'a', '速いほうが勝ち');
    eq(TT.MiniGames.compare(1500, 1200), 'b', '逆も同じ');
    eq(TT.MiniGames.compare(1200, 1200), 'draw', '同着は引き分け');
    eq(TT.MiniGames.compare(null, 1200), 'b', '未提出は負け');
    eq(TT.MiniGames.compare(1200, null), 'a', '相手が未提出なら勝ち');
    eq(TT.MiniGames.compare(null, null), 'draw', '両方未提出は引き分け');
  });

  test('#84 ミニゲーム — 自己記録は小さいほうだけ残る', function () {
    eq(TT.MiniGames.better(null, 1500), 1500, '最初の記録');
    eq(TT.MiniGames.better(1500, 1800), 1500, '悪い結果では更新しない');
    eq(TT.MiniGames.better(1500, 1200), 1200, '良い結果で更新する');
    eq(TT.MiniGames.better(1500, null), 1500, '不成立では消えない');
  });

  test('#85 ミニゲーム — 表示はミリ秒まで出す', function () {
    eq(TT.MiniGames.fmtMs(1234), '1.234', '連打の差はミリ秒で出る');
    eq(TT.MiniGames.fmtMs(60), '0.060', '桁を詰めない');
    eq(TT.MiniGames.fmtMs(null), '—', '記録なし');
    eq(TT.MiniGames.fmtGap(10420), '+0.420', '遅れは +');
    eq(TT.MiniGames.fmtGap(9580), '−0.420', '早いは −');
    eq(TT.MiniGames.fmtGap(10000), '±0.000', 'ぴったり');
  });

  test('#86 第三弾の配布終了 — デッキには入れられない', function () {
    var p1 = ['C019','C017','C017','C015','C015','C013','C013','C010','C010','C008'];
    eq(TT.validateDeck(p1).ok, true, '第一弾だけなら通る');
    var mixed = ['C037','C017','C017','C015','C015','C013','C013','C010','C010','C008'];
    var v = TT.validateDeck(mixed);
    eq(v.ok, false, '第三弾が1枚でも混ざると通らない');
    eq(v.errors.some(function (e) { return e.indexOf('計算の1') >= 0; }), true, 'どのカードかを名指しする');
    eq(TT.isRetiredCard('C046'), true, 'ADD も対象');
    eq(TT.isRetiredCard('C001'), false, '第一弾は対象外');
    eq(TT.activePacks().map(function (p) { return p.id; }), ['P1', 'P2', 'P4', 'P5', 'P6', 'P7'], '引けるのは第一弾〜第五弾とスーパーパック（Ver.7.0）。プログラム時代は引けない');
  });

  /* ================================================================== *
   * カード売買（Ver.3.5）
   * ================================================================== */

  /** 独立した2人ぶんの持ち物。売買の前後で「全体の量」を比べるために使う。 */
  function mkWallet(diamonds, cards, byR, decks) {
    return { diamonds: diamonds, cards: cards, cardsByRarity: byR,
             decks: decks || { '0': [], '1': [], '2': [] },
             totalCardsObtained: 0 };
  }
  var BUYER = { uid: 'buyer', name: '買い手' };

  test('#87 売買 — 出品した時点でカードを預かる（同じ1枚を二度売れない）', function () {
    var s = mkWallet(0, { C017: 2 }, { C017: { 1: 2 } });
    var r1 = TT.Market.list(s, { id: 'L1', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 1, price: 30 }, 1);
    eq(r1.data.cards.C017, 1, '売り手の手元から1枚減る');
    var r2 = TT.Market.list(r1.data, { id: 'L2', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 1, price: 30 }, 2);
    eq(r2.data.cards.C017, 0, '2枚目も出せて、手元は0（キーは消さず0を書く）');
    var threw = false;
    try { TT.Market.list(r2.data, { id: 'L3', sellerUid: 'seller', cardId: 'C017', rarity: 1, price: 30 }, 3); }
    catch (e) { threw = true; }
    eq(threw, true, '持っていない3枚目は出せない');
  });

  test('#88 売買 — デッキで使っている分は売れない', function () {
    // 2枚持ちで、ある枠に2枚入っている → 余りは0
    var s = mkWallet(0, { C017: 2 }, { C017: { 1: 2 } },
      { '0': ['C017', 'C017'], '1': ['C017'], '2': [] });
    eq(TT.Market.sellable(s, 'C017', 1), 0, '最も多く使う枠が2枚なので余りなし');
    // 3枚に増えれば1枚売れる（枠ごとに独立なので、合計ではなく最大で見る）
    var s2 = mkWallet(0, { C017: 3 }, { C017: { 1: 3 } },
      { '0': ['C017', 'C017'], '1': ['C017', 'C017'], '2': [] });
    eq(TT.Market.sellable(s2, 'C017', 1), 1, '2枠で2枚ずつ使っても、余りは1枚');
  });

  test('#89 売買 — 値段と出品できないカード', function () {
    var s = mkWallet(0, { C017: 2, C046: 1 }, { C017: { 1: 2 }, C046: { 1: 1 } });
    var o = { id: 'L', sellerUid: 'seller', cardId: 'C017', rarity: 1 };
    [0, -5, 1.5, 10000, NaN].forEach(function (p) {
      var threw = false;
      try { TT.Market.list(s, Object.assign({}, o, { price: p }), 1); } catch (e) { threw = true; }
      eq(threw, true, '値段 ' + p + ' は弾く');
    });
    var threw2 = false;
    try { TT.Market.list(s, Object.assign({}, o, { cardId: 'C046', price: 10 }), 1); } catch (e) { threw2 = true; }
    eq(threw2, true, '配布終了のカードは出品できない');
    eq(TT.Market.sellable(s, 'C017', 4), 0, '持っていないレア度は売れない');
  });

  test('#90 売買 — 買うと代金が引かれ、カードが入る', function () {
    var s = mkWallet(0, { C017: 2 }, { C017: { 4: 2 } });
    var listed = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 4, price: 80 }, 1);
    var b = mkWallet(100, {}, {});
    var r = TT.Market.buy(b, listed.listing, BUYER, 2);
    eq(r.data.diamonds, 20, '100 − 80');
    eq(r.data.cardsByRarity.C017, { 4: 1 }, 'レア度もそのまま移る');
    eq(r.listing.status, 'sold', '売れた');
    eq(r.data.totalCardsObtained, 0, '売買は「獲得」に数えない（ミッション稼ぎ防止）');
  });

  test('#91 売買 — 売り切れ・自分の出品・ダイヤ不足は買えない', function () {
    var s = mkWallet(0, { C017: 1 }, { C017: { 1: 1 } });
    var listed = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 1, price: 50 }, 1);
    var first = TT.Market.buy(mkWallet(100, {}, {}), listed.listing, BUYER, 2);
    var threw = false;
    try { TT.Market.buy(mkWallet(100, {}, {}), first.listing, { uid: 'other', name: 'O' }, 3); } catch (e) { threw = true; }
    eq(threw, true, '同じ出品を2人目は買えない（取り合い）');
    var own = false;
    try { TT.Market.buy(mkWallet(100, {}, {}), listed.listing, { uid: 'seller', name: 'S' }, 3); } catch (e) { own = true; }
    eq(own, true, '自分の出品は買えない');
    var poor = false;
    try { TT.Market.buy(mkWallet(49, {}, {}), listed.listing, BUYER, 3); } catch (e) { poor = true; }
    eq(poor, true, 'ダイヤが足りなければ買えない');
  });

  test('#92 売買 — 取り下げるとカードが戻る。売れた後は取り下げられない', function () {
    var s = mkWallet(0, { C017: 1 }, { C017: { 3: 1 } });
    var listed = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 3, price: 50 }, 1);
    var back = TT.Market.cancel(listed.data, listed.listing, 'seller');
    eq(back.data.cardsByRarity.C017, { 3: 1 }, '同じレア度で戻る');
    eq(back.listing.status, 'cancelled', '取り下げ済み');
    var sold = TT.Market.buy(mkWallet(100, {}, {}), listed.listing, BUYER, 2);
    var threw = false;
    try { TT.Market.cancel(listed.data, sold.listing, 'seller'); } catch (e) { threw = true; }
    eq(threw, true, '売れた出品は取り下げられない');
    var other = false;
    try { TT.Market.cancel(listed.data, listed.listing, 'someone'); } catch (e) { other = true; }
    eq(other, true, '他人の出品は取り下げられない');
  });

  test('#93 売買 — 代金の受け取りは1回きり', function () {
    var s = mkWallet(10, { C017: 1 }, { C017: { 1: 1 } });
    var listed = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 1, price: 70 }, 1);
    var sold = TT.Market.buy(mkWallet(100, {}, {}), listed.listing, BUYER, 2);
    var c1 = TT.Market.collect(listed.data, [sold.listing], 'seller');
    eq([c1.data.diamonds, c1.total], [80, 70], '代金が入る');
    var c2 = TT.Market.collect(c1.data, c1.paid, 'seller');
    eq([c2.data.diamonds, c2.total], [80, 0], '受け取り済みは二度と入らない');
    var c3 = TT.Market.collect(mkWallet(0, {}, {}), [sold.listing], 'buyer');
    eq(c3.total, 0, '売り手以外は受け取れない');
  });

  test('#94 売買 — 一連の売買の前後で、ダイヤとカードの総量は変わらない', function () {
    var seller = mkWallet(40, { C017: 2, C019: 1 }, { C017: { 1: 1, 4: 1 }, C019: { 1: 1 } });
    var buyer = mkWallet(300, { C013: 1 }, { C013: { 1: 1 } });
    function totals(a, b) {
      var cards = 0;
      [a, b].forEach(function (w) { Object.keys(w.cards).forEach(function (k) { cards += w.cards[k]; }); });
      return { diamonds: a.diamonds + b.diamonds, cards: cards };
    }
    var before = totals(seller, buyer);
    var l1 = TT.Market.list(seller, { id: 'A', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 4, price: 120 }, 1);
    var l2 = TT.Market.list(l1.data, { id: 'B', sellerUid: 'seller', sellerName: 'S', cardId: 'C019', rarity: 1, price: 55 }, 2);
    var b1 = TT.Market.buy(buyer, l1.listing, BUYER, 3);
    var b2 = TT.Market.buy(b1.data, l2.listing, BUYER, 4);
    var col = TT.Market.collect(l2.data, [b1.listing, b2.listing], 'seller');
    var after = totals(col.data, b2.data);
    eq(after, before, 'ダイヤもカードも増えも減りもしない');
    eq([col.data.diamonds, b2.data.diamonds], [40 + 175, 300 - 175], '払った額がそのまま移る');
  });

  test('#96 売買 — 売り切ったレア度は 0 として残し、最高レア度に数えない', function () {
    var s = mkWallet(0, { C017: 2 }, { C017: { 1: 1, 4: 1 } });
    var r = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 4, price: 90 }, 1);
    eq(r.data.cardsByRarity.C017, { 1: 1, 4: 0 }, 'SR は消さずに 0（merge 保存で消えを伝えるため）');
    var best = Object.keys(r.data.cardsByRarity.C017)
      .filter(function (k) { return r.data.cardsByRarity.C017[k] > 0; }).map(Number);
    eq(Math.max.apply(null, best), 1, 'SR を売った後の最高レア度はノーマル');
  });

  test('#95 売買 — 引数を書き換えない（やり直しで二重に引かれない）', function () {
    var s = mkWallet(0, { C017: 1 }, { C017: { 1: 1 } });
    var snap = JSON.stringify(s);
    var listed = TT.Market.list(s, { id: 'L', sellerUid: 'seller', sellerName: 'S', cardId: 'C017', rarity: 1, price: 50 }, 1);
    eq(JSON.stringify(s), snap, '出品しても元の持ち物は変わらない');
    var b = mkWallet(100, {}, {}), bsnap = JSON.stringify(b), lsnap = JSON.stringify(listed.listing);
    // トランザクションのやり直しを模して、同じ入力で2回呼ぶ
    TT.Market.buy(b, listed.listing, BUYER, 2);
    var again = TT.Market.buy(b, listed.listing, BUYER, 2);
    eq(JSON.stringify(b), bsnap, '買っても元の持ち物は変わらない');
    eq(JSON.stringify(listed.listing), lsnap, '元の出品も変わらない');
    eq(again.data.diamonds, 50, '2回呼んでも引かれるのは1回ぶん');
  });

  /* ================================================================== *
   * 管理者の一覧（Ver.3.6）
   * ================================================================== */

  test('#97 管理者 — 全項目がそろった持ち物を整える', function () {
    var r = TT.Admin.summarize('u1', {
      name: 'おふとん', titleId: 't_advanced', titles: [{ id: 't_advanced' }],
      wins: 12, losses: 5, draws: 1, diamonds: 340,
      cards: { C001: 2, C019: 1, C017: 0 },       // C017 は売り切って 0（Ver.3.5）
      rankedRating: 1712, rating: 1712, rankedMatches: 20, towerCleared: 17
    });
    eq(r.title.text, '上級者です', '二つ名');
    eq(r.title.official, true, '公式の二つ名');
    eq([r.wins, r.losses, r.draws], [12, 5, 1], '勝敗');
    eq([r.cardsTotal, r.cardsKinds], [3, 2], '所持カード（0枚のものは数えない）');
    eq([r.diamonds, r.rating, r.towerCleared], [340, 1712, 17], 'ダイヤ・レート・タワー');
  });

  test('#98 管理者 — 古いプレイヤーのデータでも落ちない', function () {
    // Ver.2 以前のまま戻ってこない人を想定。後の版で足した項目が何も無い。
    var r = TT.Admin.summarize('old', { name: '古参', wins: 3 });
    eq([r.losses, r.diamonds, r.cardsTotal, r.towerCleared], [0, 0, 0, 0], '無い項目は0');
    eq(r.title, null, '二つ名なし');
    eq(r.rating, null, 'ランク戦をしていなければレートは出さない');
    var empty = TT.Admin.summarize('x', null);
    eq(empty.name, '（名前なし）', '中身が無くても落ちない');
  });

  test('#99 管理者 — 大会の二つ名は文言ごと出る', function () {
    var prize = TT.Titles.makeCustom('十の頂点', '第1回 THE TEN杯 優勝');
    var r = TT.Admin.summarize('u', { name: 'A', titleId: prize.id, titles: [prize] });
    eq([r.title.text, r.title.official], ['十の頂点', false], '大会の賞品は白（公式ではない）');
    var gone = TT.Admin.summarize('u', { name: 'A', titleId: 'c_missing', titles: [] });
    eq(gone.title, null, '持っていない二つ名を指していたら出さない');
  });

  test('#100 管理者 — 名前かIDで絞り込み、フレンドの相手だけ取り出す', function () {
    var rows = [TT.Admin.summarize('abcDEF', { name: 'おふとん' }),
                TT.Admin.summarize('zzz', { name: 'moon' })];
    eq(TT.Admin.filter(rows, 'MOON').map(function (r) { return r.uid; }), ['zzz'], '名前（大小を区別しない）');
    eq(TT.Admin.filter(rows, 'cde').map(function (r) { return r.uid; }), ['abcDEF'], 'IDの一部');
    eq(TT.Admin.filter(rows, '  ').length, 2, '空なら全員');
    var links = [
      { members: ['me', 'b'], names: { me: '自分', b: 'ぼぶ' } },
      { members: ['a', 'me'], names: { me: '自分', a: 'あり' } },
      { members: ['x', 'y'],  names: { x: '他人', y: '他人2' } }
    ];
    eq(TT.Admin.friendsOf('me', links).map(function (f) { return f.name; }), ['あり', 'ぼぶ'],
       '自分を含む組だけ・相手の名前だけ・名前順');
  });

  /* ================================================================== *
   * みんなのデッキ（Ver.3.7）
   * ================================================================== */

  var GOOD_DECK = ['C019','C017','C017','C015','C015','C013','C013','C010','C010','C008'];
  function mkPost(extra) {
    return TT.SharedDecks.makePost(Object.assign({
      id: 'D1', authorUid: 'author', authorName: '作者', authorTitle: null,
      title: '9と8で押す', description: 'テスト', cards: GOOD_DECK
    }, extra || {}), 1000);
  }

  test('#101 みんなのデッキ — 公開できるのは規則を満たすデッキだけ', function () {
    var ok = TT.SharedDecks.validatePost({ title: 'A', cards: GOOD_DECK });
    eq(ok.ok, true, '説明が無くても公開できる');
    eq(TT.SharedDecks.validatePost({ title: '  ', cards: GOOD_DECK }).ok, false, 'タイトルは必須');
    eq(TT.SharedDecks.validatePost({ title: 'x'.repeat(25), cards: GOOD_DECK }).ok, false, 'タイトルは24文字まで');
    eq(TT.SharedDecks.validatePost({ title: 'A', description: 'x'.repeat(201), cards: GOOD_DECK }).ok, false, '説明は200文字まで');
    eq(TT.SharedDecks.validatePost({ title: 'A', cards: GOOD_DECK.slice(0, 9) }).ok, false, '9枚は不可');
    var three9 = ['C017','C017','C018','C015','C015','C013','C013','C010','C010','C008'];
    eq(TT.SharedDecks.validatePost({ title: 'A', cards: three9 }).ok, false, '同じ数字3枚は不可');
    var retired = GOOD_DECK.slice(0, 9).concat(['C046']);
    eq(TT.SharedDecks.validatePost({ title: 'A', cards: retired }).ok, false, '配布終了のカードは不可');
  });

  test('#102 みんなのデッキ — コピー前に足りないカードを数える', function () {
    eq(TT.SharedDecks.copyPlan(GOOD_DECK, { C019: 1, C017: 2, C015: 2, C013: 2, C010: 2, C008: 1 }).ok,
       true, '全部持っていれば足りないものなし');
    var plan = TT.SharedDecks.copyPlan(GOOD_DECK, { C019: 1, C017: 1, C013: 2, C010: 2, C008: 1 });
    eq(plan.ok, false, '足りない');
    eq(plan.missing.map(function (m) { return m.name + ' ' + m.have + '/' + m.need; }),
       ['自滅の8 0/2', '王者の9 1/2'], '何が何枚足りないか（数字の小さい順）');
  });

  test('#103 みんなのデッキ — いいねは1人1回、押し直すと取り消し', function () {
    var p0 = mkPost();
    var p1 = TT.SharedDecks.toggleLike(p0, 'fan');
    eq([p1.likeCount, TT.SharedDecks.likedBy(p1, 'fan')], [1, true], '付く');
    var p2 = TT.SharedDecks.toggleLike(p1, 'fan');
    eq([p2.likeCount, TT.SharedDecks.likedBy(p2, 'fan')], [0, false], '押し直すと外れる');
    var p3 = TT.SharedDecks.toggleLike(TT.SharedDecks.toggleLike(p0, 'a'), 'b');
    eq(p3.likeCount, 2, '別の人ならそれぞれ数える');
    eq(p3.likeCount, p3.likedBy.length, '数は押している人数と常に一致');
    var threw = false;
    try { TT.SharedDecks.toggleLike(p0, 'author'); } catch (e) { threw = true; }
    eq(threw, true, '自分の投稿にはいいねできない');
    eq(p0.likeCount, 0, '元の投稿は書き換えない（やり直しで二重に数えない）');
  });

  test('#104 みんなのデッキ — 新着順といいね順', function () {
    var a = Object.assign(mkPost(), { id: 'a', createdAt: 1, likeCount: 5 });
    var b = Object.assign(mkPost(), { id: 'b', createdAt: 3, likeCount: 2 });
    var c = Object.assign(mkPost(), { id: 'c', createdAt: 2, likeCount: 5 });
    var ids = function (xs) { return xs.map(function (x) { return x.id; }); };
    eq(ids(TT.SharedDecks.sort([a, b, c], 'new')), ['b', 'c', 'a'], '新着順');
    eq(ids(TT.SharedDecks.sort([a, b, c], 'likes')), ['c', 'a', 'b'], 'いいね順、同数なら新しい順');
  });

  /* ================================================================== *
   * 復元コード（Ver.3.8）
   * ================================================================== */

  /**
   * Firebase の auth を真似た偽物。いちばん大事な性質を再現してある：
   * signInAnonymously() は、いま入っているのが「匿名」なら同じ人を返すが、
   * 匿名でない人（復元コードを結びつけた人）が入っていると、新しい匿名の人を作る。
   */
  var fakeUid = 0;   // 偽物どうしで番号が重なると、別の端末が同じ人に見えてしまう
  function fakeAuth(persisted, accounts) {
    accounts = accounts || {};
    var st = { current: persisted || null };
    function fail(code) { var e = new Error(code); e.code = code; throw e; }
    function mkUser(uid, anon) {
      var u = {
        uid: uid, isAnonymous: anon,
        linkWithCredential: async function (c) {
          if (accounts[c.email]) fail('auth/email-already-in-use');
          accounts[c.email] = { password: c.password, user: u };
          u.isAnonymous = false;
        },
        reauthenticateWithCredential: async function (c) {
          var a = accounts[c.email];
          if (!a || a.password !== c.password || a.user !== u) fail('auth/invalid-credential');
        },
        updatePassword: async function (pw) {
          Object.keys(accounts).forEach(function (k) { if (accounts[k].user === u) accounts[k].password = pw; });
        }
      };
      return u;
    }
    var auth = {
      get currentUser() { return st.current; },
      onAuthStateChanged: function (cb) { setTimeout(function () { cb(st.current); }, 0); return function () {}; },
      signInAnonymously: async function () {
        if (st.current && st.current.isAnonymous) return { user: st.current };
        st.current = mkUser('anon' + (++fakeUid), true);
        return { user: st.current };
      },
      signInWithEmailAndPassword: async function (email, pw) {
        var a = accounts[email];
        if (!a || a.password !== pw) fail('auth/invalid-credential');
        st.current = a.user;
        return { user: a.user };
      }
    };
    auth.mkUser = mkUser; auth.accounts = accounts;
    return auth;
  }
  var PROVIDER = { credential: function (email, password) { return { email: email, password: password }; } };
  function bytes(start) { return function (k) { var a = []; for (var i = 0; i < k; i++) a.push(start + i); return a; }; }

  test('#185 Google・GitHub ログイン — 結びつき方と、外せるかの判断（Ver.8.1）', function () {
    if (!TT.OAuth) return;   // ブラウザで oauth.js を読んでいないとき
    var u = function () { return { providerData: [].slice.call(arguments).map(function (id) { return { providerId: id }; }) }; };
    var k = TT.OAuth.linkedKinds(u('google.com', 'password'));
    eq([k.google, k.github, k.code], [true, false, true], 'providerData から読み取る');
    eq(TT.OAuth.linkedKinds(null).google, false, 'ログインしていなければ何も無い');
    eq(TT.OAuth.canUnlink(u('google.com'), 'google'), false, 'ほかに戻る方法が無ければ外せない');
    eq(TT.OAuth.canUnlink(u('google.com', 'password'), 'google'), true, '復元コードが残るなら外せる');
    eq(TT.OAuth.canUnlink(u('google.com', 'github.com'), 'github'), true, 'もう一方が残るなら外せる');
    eq(TT.OAuth.canUnlink(u('github.com'), 'google'), false, 'つながっていないものは外せない');
    eq(TT.OAuth.explain({ code: 'auth/popup-closed-by-user' }, 'google'), 'キャンセルしました', '閉じただけなら短く');
  });

  test('#105 復元コード — 形と、ゆるい入力の読み取り', function () {
    var code = TT.RestoreCode.generate(bytes(0));
    eq(code, '0123456789ABCDEF', '固定の乱数なら固定のコード');
    eq(TT.RestoreCode.format(code), '0123-4567-89AB-CDEF', '4文字ずつ区切る');
    var R = TT.RestoreCode.normalize;
    eq(R('0123-4567-89ab-cdef'), code, '小文字とハイフン');
    eq(R(' 0123 4567 89AB CDEF '), code, '空白');
    eq(R('０１２３−４５６７−８９ＡＢ−ＣＤＥＦ'), code, '全角（日本語入力のまま）');
    ['ー', '－', '‐', '–', '—', '−'].forEach(function (d) {
      eq(R(['0123', '4567', '89AB', 'CDEF'].join(d)), code, '区切り「' + d + '」');
    });
    eq(R('O123-4567-89AB-CDEF'), code, 'O は 0 と読む');
    eq(R('0I23-4567-89AB-CDEF'), code, 'I は 1 と読む');
    eq(R('0L23-4567-89AB-CDEF'), code, 'L も 1 と読む');
    eq(R('0123-4567-89AB-CDE'), null, '15文字は不可');
    eq(R('0123-4567-89AB-CDEU'), null, 'U は使わない文字');
    var all = TT.RestoreCode.generate();
    eq(TT.RestoreCode.normalize(all), all, '本物の乱数で作ったコードも自分で読める');
  });

  test('#106 復元コード — 同じコードからは同じ鍵、作り直しは後半だけ', function () {
    var code = '0123456789ABCDEF';
    var c = TT.RestoreCode.credentials(code);
    eq(c.email, '01234567@' + TT.RestoreCode.DOMAIN, '前半8文字がメール');
    eq(c.password, code, 'コード全体がパスワード');
    eq(TT.RestoreCode.credentials(code), c, '何度作っても同じ');
    var next = TT.RestoreCode.regenerate(code, bytes(10));
    eq(next.slice(0, 8), code.slice(0, 8), '前半（アカウントの識別）は変わらない');
    eq(next.slice(8) !== code.slice(8), true, '後半が変わる');
  });

  test('#107 復元コード — 結びつけた後、起動のたびに空のアカウントへ入れ替わらない', async function () {
    // 発行する：匿名で遊んでいた人がコードを結びつける
    var dev = fakeAuth();
    dev.onAuthStateChanged = function (cb) { setTimeout(function () { cb(null); }, 0); return function () {}; };
    var me = await TT.RestoreCode.resolveUser(dev);
    eq(me.isAnonymous, true, '最初は匿名');
    await TT.RestoreCode.issue(dev, bytes(0), PROVIDER);
    eq(dev.currentUser.isAnonymous, false, '結びつけると匿名ではなくなる');

    // 以前の起動（毎回 signInAnonymously）を真似ると、別人に入れ替わってしまう
    var old = fakeAuth(dev.currentUser, dev.accounts);
    var after = (await old.signInAnonymously()).user;
    eq(after.uid !== me.uid, true, '以前のやり方だと、読み込み直すたびにデータが消える（直した不具合）');

    // いまの起動：保存されたログインを先に待つので、同じアカウントのまま
    var now = fakeAuth(dev.currentUser, dev.accounts);
    eq((await TT.RestoreCode.resolveUser(now)).uid, me.uid, 'いまのやり方なら同じアカウント');

    // 初めて来た人は、これまでどおり匿名で入る
    var fresh = fakeAuth(null);
    var f = await TT.RestoreCode.resolveUser(fresh);
    eq([f.isAnonymous, !!f.uid], [true, true], '初めての人は匿名で入る');
  });

  test('#108 復元コード — 別の端末で入れると、元のアカウントに戻る', async function () {
    var home = fakeAuth(); var accounts = home.accounts;
    var me = await TT.RestoreCode.resolveUser(home);
    var code = await TT.RestoreCode.issue(home, bytes(3), PROVIDER);

    // 新しい端末：まず匿名の別人として起動している
    var phone = fakeAuth(null, accounts);
    var temp = await TT.RestoreCode.resolveUser(phone);
    eq(temp.uid !== me.uid, true, '新しい端末は最初は別人');
    var r = await TT.RestoreCode.restore(phone, TT.RestoreCode.format(code).toLowerCase());
    eq(r.uid, me.uid, 'コードを入れると元のアカウントに入る');

    var wrong = null;
    try { await TT.RestoreCode.restore(fakeAuth(null, accounts), 'ZZZZ-ZZZZ-ZZZZ-ZZZZ'); } catch (e) { wrong = e.message; }
    eq(/違います/.test(wrong), true, '違うコードは分かる言葉で断る');
    var shape = null;
    try { await TT.RestoreCode.restore(phone, '1234'); } catch (e) { shape = e.message; }
    eq(/形が違います/.test(shape), true, '形がおかしいときは、サーバーに聞く前に断る');
  });

  test('#109 復元コード — 作り直すと古いコードは使えなくなる', async function () {
    var home = fakeAuth(); var accounts = home.accounts;
    var me = await TT.RestoreCode.resolveUser(home);
    var oldCode = await TT.RestoreCode.issue(home, bytes(5), PROVIDER);
    var newCode = await TT.RestoreCode.rotate(home, oldCode, PROVIDER, bytes(20));
    eq(newCode !== oldCode, true, '新しいコード');
    var stale = null;
    try { await TT.RestoreCode.restore(fakeAuth(null, accounts), oldCode); } catch (e) { stale = e.message; }
    eq(/違います/.test(stale), true, '古いコードは効かない（漏れたコードを無効にできる）');
    eq((await TT.RestoreCode.restore(fakeAuth(null, accounts), newCode)).uid, me.uid, '新しいコードで入れる');
  });

  test('#110 復元コード — 前半が他人と重なっても引き直す／運営側の設定漏れは運営向けに言う', async function () {
    var home = fakeAuth(); var accounts = home.accounts;
    await TT.RestoreCode.resolveUser(home);
    // 1回目に出るコードの前半を、先に他人が使っている状態にする
    var taken = TT.RestoreCode.credentials(TT.RestoreCode.generate(bytes(0))).email;
    accounts[taken] = { password: 'x', user: {} };
    var seq = [bytes(0), bytes(7)], k = 0;
    var code = await TT.RestoreCode.issue(home, function (n) { return seq[Math.min(k++, 1)](n); }, PROVIDER);
    eq(TT.RestoreCode.credentials(code).email !== taken, true, '重なったら別のコードで結びつける');
    var msg = TT.RestoreCode.explain({ code: 'auth/operation-not-allowed' });
    eq(/メール\/パスワード/.test(msg), true, 'サーバー側で無効なときは、直し方まで書く');
  });

  /* ================================================================== *
   * 初心者の保護・運営からの二つ名（Ver.3.9）
   * ================================================================== */

  test('#111 レート — 2000 までは下がらず、2000 より上でも 2000 を割らない', function () {
    var P = TT.protectRating;
    eq(TT.RATING_PROTECT, 2000, '境目は 2000（Ver.3.10）');
    eq(P(1500, 1480), 1500, '2000 未満は負けても変わらない');
    eq(P(1850, 1830), 1850, '以前の境目（1700）より上でも、2000 までは守られる');
    eq(P(2000, 1985), 2000, 'ちょうど 2000 も守られる');
    eq(P(2001, 1990), 2000, '2001 から負けても 2000 で止まる（床）');
    eq(P(2060, 2035), 2035, '2000 より十分上なら普通に下がる');
    eq(P(2020, 1990), 2000, '下がり幅が大きくても 2000 を割らない');
    eq(P(1500, 1520), 1520, '上がるときは手を加えない');
    eq(P(2100, 2100), 2100, '変わらないときも手を加えない');
  });

  test('#112 レート — 実際の Elo と組み合わせても守られる（引き分けも）', function () {
    var loss = TT.eloUpdate(1950, 1400, 0, 50);
    eq(loss < 1950, true, '守らなければ下がる場面であること');
    eq(TT.protectRating(1950, loss), 1950, '負けても 1950 のまま');
    var draw = TT.eloUpdate(1950, 1400, 0.5, 50);
    eq(draw < 1950, true, 'Elo では格下との引き分けでも下がる');
    eq(TT.protectRating(1950, draw), 1950, '引き分けでも下がらない');
    var win = TT.eloUpdate(1950, 2000, 1, 50);
    eq(TT.protectRating(1950, win), win, '勝ちの上がり幅はそのまま');
    var high = TT.eloUpdate(2300, 1800, 0, 50);
    eq(TT.protectRating(2300, high), high, '2000 から遠い人は普通に下がる');
  });

  test('#113 二つ名 — 運営からの贈り物は金色、写しても金色のまま', function () {
    var g = TT.Titles.makeGift('神プレイヤー', '運営からの贈り物');
    eq([g.gift, g.official, g.id.slice(0, 2)], [true, false, 'g_'], '贈り物');
    eq(TT.Titles.makeGift('神プレイヤー', '別の添え書き').id, g.id,
       '同じ文言なら同じ二つ名（2回贈っても2つ並ばない）');
    // みんなのデッキ・大会の参加者欄は {id, text} だけを写す。それでも金色で出ること
    var snap = TT.Titles.normalize({ id: g.id, text: g.text });
    eq([snap.gift, snap.official], [true, false], '写しから読んでも贈り物');
    var prize = TT.Titles.makeCustom('神プレイヤー', '第1回 優勝');
    eq(prize.id !== g.id, true, '大会の賞品と文言が同じでも別の二つ名');
    eq(TT.Titles.normalize(prize).gift, false, '大会の賞品は白（贈り物ではない）');
    eq(TT.Titles.normalize({ id: 't_advanced' }).gift, undefined, '公式は水色（贈り物ではない）');
    eq(TT.Titles.makeGift('   '), null, '空の文言は贈れない');
  });

  /* ================================================================== *
   * Firestore に保存できる形か（不具合修正：大会の組み合わせ）
   * ================================================================== */

  /**
   * Firestore が受け付けない形を探す。いちばんの落とし穴は「配列の中の配列」。
   * このブラウザの置き場（localStorage）は何でも保存できてしまうので、
   * 画面で試しただけでは気づけない。保存する形はここで必ず確かめる。
   */
  function firestoreProblem(v, path, inArray) {
    path = path || '(ルート)';
    if (v === undefined) return path + ' が undefined';
    if (Array.isArray(v)) {
      if (inArray) return path + ' が配列の中の配列';
      for (var i = 0; i < v.length; i++) {
        var r = firestoreProblem(v[i], path + '[' + i + ']', true);
        if (r) return r;
      }
      return null;
    }
    if (v && typeof v === 'object') {
      for (var k in v) {
        var r2 = firestoreProblem(v[k], path + '.' + k, false);
        if (r2) return r2;
      }
    }
    return null;
  }

  test('#114 大会 — 組み合わせを作っても Firestore に保存できる形になる', function () {
    var t = TT.Tournament.buildBracket(mkTourney(6), fixedRand);
    eq(firestoreProblem(t) !== null, true, '決まりごとの側の形は、そのままでは保存できない（直した不具合）');
    var stored = TT.Tournament.toStored(t);
    eq(firestoreProblem(stored), null, '保存する形は Firestore が受け付ける');
    eq(TT.Tournament.fromStored(stored), t, '読み戻すと元どおり');
    eq(TT.Tournament.toStored(TT.Tournament.create({ id: 'x', name: 'A', ownerUid: 'u', ownerName: 'o',
      ratingMin: 0, ratingMax: 1, prizeText: 'P', startAt: 2, endAt: 3 }, 1)).bracket, null,
      '組み合わせが無い大会もそのまま');
  });

  test('#115 大会 — 保存と読み込みを挟みながら、優勝者まで進められる', function () {
    for (var n = 2; n <= 17; n++) {
      var stored = TT.Tournament.toStored(TT.Tournament.buildBracket(mkTourney(n), Math.random));
      var guard = 0;
      while (guard++ < 100) {
        eq(firestoreProblem(stored), null, n + '人：どの時点で保存しても受け付けられる');
        var t = TT.Tournament.fromStored(stored);      // サーバーから読んだつもり
        if (t.championUid) break;
        var next = null;
        t.bracket.rounds.forEach(function (round) {
          round.forEach(function (m) { if (!next && !m.winner && m.a && m.b) next = m; });
        });
        if (!next) break;
        stored = TT.Tournament.toStored(TT.Tournament.reportWinner(t, next.id, next.b));
      }
      var fin = TT.Tournament.fromStored(stored);
      eq(!!fin.championUid, true, n + '人：優勝者が決まる');
    }
  });

  test('#116 大会 — 以前の形で保存された大会も読める', function () {
    // このブラウザの置き場には、修正前の形（配列の中の配列）で保存された大会が残りうる
    var t = TT.Tournament.buildBracket(mkTourney(4), fixedRand);
    var legacy = JSON.parse(JSON.stringify(t));
    eq(TT.Tournament.fromStored(legacy), t, '以前の形をそのまま読める');
    eq(firestoreProblem(TT.Tournament.toStored(legacy)), null, '以前の形から保存し直すと直る');
    var cur = TT.Tournament.matchFor(TT.Tournament.fromStored(legacy), t.bracket.rounds[0][0].a);
    eq(!!cur, true, '読んだ後も、いま戦う相手が引ける');
  });

  test('#117 すべての保存物 — Firestore に保存できない形が無い', function () {
    // オンラインで保存するものを一通り作って確かめる（同じ種類の不具合がほかに無いか）
    var t = TT.Tournament.buildBracket(mkTourney(8), fixedRand);
    var seller = { diamonds: 0, cards: { C017: 2 }, cardsByRarity: { C017: { 1: 2 } }, decks: {} };
    var listing = TT.Market.list(seller, { id: 'L', sellerUid: 's', sellerName: 'S', cardId: 'C017', rarity: 1, price: 5 }, 1);
    var sold = TT.Market.buy({ diamonds: 9, cards: {}, cardsByRarity: {} }, listing.listing, { uid: 'b', name: 'B' }, 2);
    var post = TT.SharedDecks.toggleLike(TT.SharedDecks.makePost({ id: 'D', authorUid: 'a', authorName: 'A',
      authorTitle: TT.Titles.makeGift('金'), title: 'T', description: '',
      cards: ['C019','C017','C017','C015','C015','C013','C013','C010','C010','C008'] }, 1), 'fan');
    var gift = TT.Titles.makeGift('神プレイヤー', '運営からの贈り物');
    var docs = {
      '大会': TT.Tournament.toStored(TT.Tournament.reportWinner(t, t.bracket.rounds[0][0].id, t.bracket.rounds[0][0].a)),
      '出品': listing.listing, '売れた出品': sold.listing, '売り手の持ち物': listing.data,
      'みんなのデッキ': post,
      '運営からの受け箱': { body: 'x', fromName: 'o', createdAt: 1, readAt: null, title: { id: gift.id, text: gift.text, note: gift.note } }
    };
    Object.keys(docs).forEach(function (k) { eq(firestoreProblem(docs[k]), null, k); });
  });

  /* ================================================================== *
   * 掲示板（Ver.3.10）
   * ================================================================== */

  test('#118 掲示板 — 書き込みの形', function () {
    var V = TT.Board.validate;
    eq(V('こんにちは').ok, true, 'ふつうの書き込み');
    eq(V('   \n  ').ok, false, '空白だけは書けない');
    eq(V('x'.repeat(200)).ok, true, '200文字ちょうどは書ける');
    eq(V('x'.repeat(201)).ok, false, '201文字は書けない');
    eq(V('  前後の空白  ').text, '前後の空白', '前後の空白は取る');
    eq(V('一行目\r\n二行目').text, '一行目\n二行目', '改行はそろえて残す');
    var p = TT.Board.makePost({ id: 'b1', authorUid: 'u', authorName: 'おふとん',
      authorTitle: TT.Titles.makeGift('神プレイヤー'), body: ' やあ ' }, 5);
    eq([p.body, p.createdAt, p.authorTitle.text], ['やあ', 5, '神プレイヤー'], '投稿の中身');
    eq(TT.Titles.normalize(p.authorTitle).gift, true, '写した二つ名も金色のまま');
  });

  test('#119 掲示板 — 連投を防ぐ／運営の印は名前でなくIDで決める', function () {
    eq(TT.Board.waitMs(null, 1000), 0, '初めてならすぐ書ける');
    eq(TT.Board.waitMs(1000, 1000 + 5000), TT.Board.COOLDOWN_MS - 5000, '書いた直後は待つ');
    eq(TT.Board.waitMs(1000, 1000 + TT.Board.COOLDOWN_MS), 0, '待てばまた書ける');
    var admins = ['ADMIN'];
    eq(TT.Board.isStaff({ authorUid: 'ADMIN', authorName: 'だれか' }, admins), true, '運営のIDなら名前が何でも運営');
    eq(TT.Board.isStaff({ authorUid: 'someone', authorName: 'おふとん' }, admins), false,
       '運営と同じ名前を名乗っても、IDが違えば運営ではない（なりすまし対策）');
  });

  /* ================================================================== *
   * スレッド・ランキングの二つ名（Ver.3.11）
   * ================================================================== */

  test('#120 スレッド — 題名と立て方', function () {
    var V = TT.Board.validateThreadTitle;
    eq(V('デッキ相談').ok, true, 'ふつうの題名');
    eq(V('   ').ok, false, '空の題名は不可');
    eq(V('x'.repeat(30)).ok, true, '30文字ちょうどは可');
    eq(V('x'.repeat(31)).ok, false, '31文字は不可');
    eq(V('  デッキ   相談  ').title, 'デッキ 相談', '空白の連なりはひとつにまとめる');
    eq(V('最初の会話').ok, false, '「最初の会話」と同じ題名は紛らわしいので不可');
    var t = TT.Board.makeThread({ id: 't1', title: 'デッキ相談', authorUid: 'u', authorName: 'A',
      authorTitle: TT.Titles.makeGift('神') }, 100);
    eq([t.postCount, t.createdAt, t.lastPostAt], [1, 100, 100], '最初の書き込み1件つきで立つ');
    eq(TT.Titles.normalize(t.authorTitle).gift, true, '立てた人の二つ名も色ごと写る');
  });

  test('#121 スレッド — 「最初の会話」は一番上に固定、残りは新しく書かれた順', function () {
    var ids = function (xs) { return xs.map(function (x) { return x.id; }); };
    var list = [
      { id: 'old', lastPostAt: 10 }, TT.Board.FIRST_THREAD,
      { id: 'hot', lastPostAt: 99 }, { id: 'mid', lastPostAt: 50 }
    ];
    eq(ids(TT.Board.sortThreads(list)), ['first', 'hot', 'mid', 'old'], '並び順');
    eq(TT.Board.FIRST_THREAD.title, '最初の会話', '既存の書き込みの置き場の名前');
  });

  test('#122 スレッド — 消せるのは管理者と、まだ誰も書いていないときの立てた本人', function () {
    var C = TT.Board.canDeleteThread;
    var lone = { id: 't', authorUid: 'me', postCount: 1 };
    var busy = { id: 't', authorUid: 'me', postCount: 5 };
    eq(C(lone, 'me', false), true, '自分の書き込みだけなら立てた本人が消せる');
    eq(C(busy, 'me', false), false, '他の人が話し始めたら、立てた本人でも消せない');
    eq(C(busy, 'other', false), false, '他人は消せない');
    eq(C(busy, 'admin', true), true, '管理者はいつでも消せる');
    eq(C(TT.Board.FIRST_THREAD, 'admin', true), false, '「最初の会話」は管理者でも消せない');
  });

  test('#123 ランキング — 保存された持ち物から付けている二つ名を引く', function () {
    var prize = TT.Titles.makeCustom('十の頂点', '第1回');
    var E = TT.Titles.equippedFrom;
    eq(E({ titleId: 't_advanced', titles: [{ id: 't_advanced' }] }).official, true, '公式');
    eq(E({ titleId: prize.id, titles: [prize] }).text, '十の頂点', '大会の賞品は文言ごと');
    eq(E({ titleId: 'g_zz', titles: [{ id: 'g_zz', text: '神' }] }).gift, true, '運営の贈り物は金');
    eq(E({ name: 'A' }), null, '付けていなければ出さない');
    eq(E({ titleId: 'c_gone', titles: [] }), null, '持っていない二つ名を指していたら出さない');
    eq(E(null), null, '中身が無くても落ちない');
  });

  /* ================================================================== *
   * レベル（Ver.3.12）
   * ================================================================== */

  test('#124 レベル — 境目はご指定の表どおり', function () {
    var L = TT.Level;
    var want = { 1: 0, 2: 10, 3: 30, 4: 60, 5: 100, 6: 200, 7: 300, 8: 400, 10: 600, 20: 1600 };
    Object.keys(want).forEach(function (lv) {
      eq(L.threshold(+lv), want[lv], 'Lv' + lv + ' は ' + want[lv] + 'EXP');
      eq(L.levelOf(want[lv]), +lv, want[lv] + 'EXP ちょうどで Lv' + lv);
      if (+lv > 1) eq(L.levelOf(want[lv] - 1), +lv - 1, (want[lv] - 1) + 'EXP ではまだ Lv' + (+lv - 1));
    });
    eq(L.levelOf(0), 1, '0EXP は Lv1');
    eq(L.levelOf(-5), 1, 'おかしな値でも Lv1');
  });

  test('#125 レベル — すべての経験値でレベルと境目が食い違わない', function () {
    var L = TT.Level;
    for (var exp = 0; exp <= 5000; exp++) {
      var lv = L.levelOf(exp);
      if (!(L.threshold(lv) <= exp && exp < L.threshold(lv + 1))) {
        eq(exp + 'EXP → Lv' + lv, '境目の内側', 'レベルが境目と合わない');
      }
    }
    var p = L.progress(45);
    eq([p.level, p.into, p.span], [3, 15, 30], '45EXP は Lv3 で、次まで 15/30');
  });

  test('#126 レベル — もらえる経験値（フレンドマッチ・負けは入らない）', function () {
    var F = TT.Level.forMatch;
    eq([F('cpu', 'win', false), F('streak', 'win', false), F('tower', 'win', false)], [5, 5, 5], 'CPU に勝つと 5');
    eq([F('free', 'win', true), F('ranked', 'win', true), F('friend', 'win', true)], [10, 10, 10],
       'プレイヤーに勝つと 10（大会はフレンドの仕組みでも pvp として渡る）');
    eq(F('friend', 'win', false), 0, 'フレンドマッチは入らない');
    eq([F('cpu', 'lose', false), F('ranked', 'draw', true)], [0, 0], '負け・引き分けは入らない');
    eq(TT.Level.GAIN.pack, 10, 'パックは 10');
    var g = TT.Level.gain(95, 10);
    eq([g.levelBefore, g.levelAfter, g.leveledUp], [4, 5, true], '95→105 で Lv4→Lv5');
    var jump = TT.Level.gain(0, 35);
    eq([jump.levelBefore, jump.levelAfter], [1, 3], '一度に2つ上がることもある');
  });

  /* ================================================================== *
   * 第三弾「ラッキー・ナンバー」（Ver.4.0）
   * ================================================================== */

  /** 乱数を順番どおりに返し、コインの知らせを記録する（0 が表、1 が裏） */
  function playSeq(st, p1card, p2card, seq, coins) {
    var i = 0;
    return TT.resolveRound(st, {
      p1: { cardId: p1card, handIndex: st.players.p1.hand.indexOf(p1card) },
      p2: { cardId: p2card, handIndex: st.players.p2.hand.indexOf(p2card) }
    }, {
      log: function () {},
      rng: { next: async function () { return i < seq.length ? seq[i++] : 1; } },
      requestChoice: async function () { return 0; },
      onCoin: async function (seat, heads, info) {
        if (coins) coins.push(seat + (heads ? '表' : '裏') + (info.forced ? '!' : ''));
      }
    });
  }

  test('#127 強運の3 — 裏が出るまで投げ、表の数だけ大きくなる', async function () {
    var coins = [];
    var r = await playSeq(mkState({ p1: { hand: ['C048'] }, p2: { hand: ['C020'] } }), 'C048', 'C020', [0, 0, 1], coins);
    eq(r.board.p1.value, 5, '表・表・裏 → 3 + 2');
    eq(coins, ['p1表', 'p1表', 'p1裏'], '1回ずつ画面に知らせる（アニメーション用）');
    var r2 = await playSeq(mkState({ p1: { hand: ['C048'] }, p2: { hand: ['C020'] } }), 'C048', 'C020', [1]);
    eq(r2.board.p1.value, 3, 'いきなり裏なら 3 のまま');
    var r3 = await playSeq(mkState({ p1: { hand: ['C048'] }, p2: { hand: ['C020'] } }), 'C048', 'C020', new Array(50).fill(0));
    eq(r3.board.p1.value, 3 + 20, 'ずっと表でも上限（20回）で止まる');
  });

  test('#128 豪運の5 — 表なら +3、裏なら −3', async function () {
    eq((await playSeq(mkState({ p1: { hand: ['C049'] }, p2: { hand: ['C020'] } }), 'C049', 'C020', [0])).board.p1.value, 8, '表');
    eq((await playSeq(mkState({ p1: { hand: ['C049'] }, p2: { hand: ['C020'] } }), 'C049', 'C020', [1])).board.p1.value, 2, '裏');
  });

  test('#129 幸運の7 — 次のラウンド、両者の最初のコインだけ必ず表', async function () {
    var st = mkState({ p1: { hand: ['C050', 'C049'] }, p2: { hand: ['C013', 'C048'] } });
    await playSeq(st, 'C050', 'C013', []);
    st.round = 2;
    var coins = [];
    // 乱数は「裏」だけを用意。強制の表は乱数を引かないので、裏は 強運の3 の2回目に使われる
    var r = await playSeq(st, 'C049', 'C048', [1], coins);
    eq(r.board.p1.value, 8, 'P1 の 豪運の5 は必ず表 → +3');
    eq(r.board.p2.value, 4, 'P2 の 強運の3 は1回目だけ必ず表、2回目は乱数どおり裏 → +1');
    eq(coins, ['p1表!', 'p2表!', 'p2裏'], '強制の表は乱数を消費しない（両者の端末で引く回数がそろう）');
    st.round = 3;
    st.players.p1.hand = ['C049']; st.players.p2.hand = ['C013'];
    var r3 = await playSeq(st, 'C049', 'C013', [1]);
    eq(r3.board.p1.value, 2, 'その次のラウンドはもう効かない');
  });

  test('#130 偶数の8／奇数の9 — 自分のポイントの偶奇で出せるかが決まる', function () {
    var st = mkState({ p1: { hand: ['C044', 'C051'], points: 0 }, p2: { hand: ['C013'] } });
    eq([TT.canPlay(st, 'p1', 'C044', 2), TT.canPlay(st, 'p1', 'C051', 2)], [true, false], '0点（偶数）');
    st.players.p1.points = 1;
    eq([TT.canPlay(st, 'p1', 'C044', 2), TT.canPlay(st, 'p1', 'C051', 2)], [false, true], '1点（奇数）');
    eq(TT.blockReason(st, 'p1', 'C044', 2), '偶数の8：ポイントが奇数', '出せない理由');
    st.players.p1.points = 2;
    eq(TT.blockReason(st, 'p1', 'C051', 2), '奇数の9：ポイントが偶数', '出せない理由');
  });

  test('#131 奇跡の1 — 勝ったら相手のポイントを1減らす（0未満にはならない）', async function () {
    var st = mkState({ p1: { hand: ['C047'] }, p2: { hand: ['C020'], points: 2 } });
    var r = await playSeq(st, 'C047', 'C020', []);
    eq(r.winner, 'p1', '1 対 0 で勝つ');
    eq([r.points.p1, st.players.p2.points + r.points.p2], [1, 1], '自分は +1、相手は 2 → 1');
    var st0 = mkState({ p1: { hand: ['C047'] }, p2: { hand: ['C020'], points: 0 } });
    var r0 = await playSeq(st0, 'C047', 'C020', []);
    eq(st0.players.p2.points + r0.points.p2, 0, '相手が0点なら0のまま（マイナスにならない）');
    var lose = mkState({ p1: { hand: ['C047'] }, p2: { hand: ['C013'], points: 2 } });
    var rl = await playSeq(lose, 'C047', 'C013', []);
    eq(rl.points.p2, 1, '負けたときは何もしない（相手はふつうに +1）');
  });

  test('#132 コイン — 同じ種から始めた2つの端末は、同じ表裏・同じ盤面になる', async function () {
    // オンラインでは、両者の nonce から作った決定論的乱数を2つの端末がそれぞれ持つ
    async function oneClient() {
      var st = mkState({ p1: { hand: ['C048'] }, p2: { hand: ['C049'] } });
      var rng = await TT.makeDetRng('nonce-of-p1', 'nonce-of-p2', 1);
      var coins = [];
      var r = await TT.resolveRound(st, {
        p1: { cardId: 'C048', handIndex: 0 }, p2: { cardId: 'C049', handIndex: 0 }
      }, { log: function () {}, rng: rng, requestChoice: async function () { return 0; },
           onCoin: async function (seat, h) { coins.push(seat + (h ? '表' : '裏')); } });
      return JSON.stringify({ coins: coins, v1: r.board.p1.value, v2: r.board.p2.value });
    }
    var a = await oneClient(), b = await oneClient();
    eq(a, b, '2つの端末の結果が一致する（食い違うと盤面がずれていく）');
  });

  test('#133 大会のデッキ制限 — 8種類それぞれ、出られるデッキと出られないデッキ', function () {
    var P1 = ['C019','C017','C017','C015','C015','C013','C013','C010','C010','C008'];     // 第一弾・10あり
    // 第一弾・数字1〜8（7は普通の7=C013、8は自滅の8=C015）。ID は数字の順ではないので値で選んだ
    var LOW = ['C001','C003','C005','C007','C009','C011','C013','C015','C002','C004'];
    var P4 = ['C047','C038','C048','C040','C049','C042','C050','C044','C051','C047'];     // 第三弾だけ
    var t = function (rule) { return { deckRule: rule }; };
    var A = TT.Tournament.deckAllowed;
    eq(A(t('none'), P4).ok, true, '制限なし');
    eq(A({}, P1).ok, true, '制限の欄が無い以前の大会は「制限なし」');
    eq([A(t('p1'), P1).ok, A(t('p1'), P4).ok], [true, false], '第1弾のみ');
    eq([A(t('p2'), P1).ok, A(t('p2'), ['C020']).ok], [false, true], '第2弾のみ');
    eq([A(t('p4'), P4).ok, A(t('p4'), P1).ok], [true, false], '第3弾のみ');
    eq([A(t('no10'), P1).bad, A(t('no10'), LOW).ok], [['C019'], true], '最強の10禁止（引っかかったカードを返す）');
    eq([A(t('lt9'), P1).bad.length, A(t('lt9'), LOW).ok], [2, true], '9以上禁止（10と9。同じカードは重ねない）');
    eq(TT.validateDeck(LOW).ok, true, '（前提）LOW は規則を満たすデッキ');
    eq(A(t('lt8'), LOW).bad, ['C015'], '8以上禁止（自滅の8 が引っかかる）');
    eq(A(t('lt7'), LOW).bad.sort(), ['C013', 'C015'], '7以上禁止（普通の7 と 自滅の8）');
  });

  test('#134 擬態の4 — CPU も相手の 擬態の4 を「最強の10」だと思って読む', async function () {
    // CPU（P2）は 普通の7 と 刺客の1。相手（P1）は 擬態の4 しか持っていない。
    // 本当の姿（4）が見えていれば 普通の7 で勝てるが、10に見えているなら
    // 「相手が9か10なら勝つ」刺客の1 を選ぶはず。全力（均衡どおり）で確かめる。
    var picks = {};
    for (var i = 0; i < 20; i++) {
      var st = mkState({ p1: { hand: ['C040'] }, p2: { hand: ['C013', 'C001'] } });
      var idx = await TT.ai.chooseCard(st, 'p2', 'hard');
      var name = TT.CARDS[st.players.p2.hand[idx]].name;
      picks[name] = (picks[name] || 0) + 1;
    }
    // CPU は混合戦略から引くので、ごくまれに（実測 0.09%）別のカードを選ぶ。
    // 「だまされているか」は大勢で見る：見破っていれば 普通の7 を選び続けるので、
    // 刺客の1 が大半を占めれば、だまされていると分かる
    eq((picks['刺客の1'] || 0) >= 17, true,
       'CPU はほぼ毎回 刺客の1 を選ぶ（擬態にだまされている）。実際：' + JSON.stringify(picks));
    // 実際に解決すると、出てくるのは4なので 刺客の1 は負ける＝擬態が効いた
    var real = mkState({ p1: { hand: ['C040'] }, p2: { hand: ['C001'] } });
    eq((await playRound(real, 'C040', 'C001')).winner, 'p1', '本当の勝負では 擬態の4 が勝つ');
  });

  test('#135 擬態の4 — CPU の見え方は相手の手札だけを化けさせ、盤面そのものは変えない', function () {
    var st = mkState({ p1: { hand: ['C040', 'C013'] }, p2: { hand: ['C040'] } });
    var v = TT.ai.viewFor(st, 'p2');
    eq(v.players.p1.hand, ['C019', 'C013'], '相手（P1）の 擬態の4 は 最強の10 に見える');
    eq(v.players.p2.hand, ['C040'], '自分（P2）の 擬態の4 は本当の姿のまま');
    eq(st.players.p1.hand, ['C040', 'C013'], '元の盤面は書き換えない');
    // 絶望の1 で相手の手札から捨てさせるときも、見えている姿で「いちばん強い」を選ぶ
    return TT.ai.chooseEffect({ kind: 'trashFromOpponentHand',
      candidates: [{ cardId: 'C040' }, { cardId: 'C013' }] }).then(function (pick) {
      eq(pick, 0, '10に見える 擬態の4 を選ぶ（本当の値なら 普通の7 を選んでいた）');
    });
  });

  /* ================================================================== *
   * 大会の賞品のダイヤ（Ver.4.3）
   * ================================================================== */

  /** 4人の大会を、優勝者（u1）まで進める */
  function playOut(t) {
    TT.Tournament.buildBracket(t, function () { return 0; });
    for (var g = 0; g < 20 && !t.championUid; g++) {
      var next = null;
      t.bracket.rounds.forEach(function (r) { r.forEach(function (m) { if (!next && !m.winner && m.a && m.b) next = m; }); });
      if (!next) break;
      TT.Tournament.reportWinner(t, next.id, next.a === 'u1' || next.b === 'u1' ? 'u1' : next.a);
    }
    return t;
  }

  test('#138 賞品のダイヤ — 入力の決まり', function () {
    var now = 1000, base = { name: 'A', ownerUid: 'o', ratingMin: 0, ratingMax: 9999,
      prizeText: '王', startAt: now + 10, endAt: now + 20 };
    var V = function (d) { return TT.Tournament.validate(Object.assign({}, base, { prizeDiamonds: d }), now).ok; };
    eq([V(undefined), V(''), V(0), V(30), V(9999)], [true, true, true, true, true], '0（出さない）〜9999');
    eq([V(-1), V(1.5), V(10000), V('たくさん')], [false, false, false, false], 'マイナス・小数・上限超え・数でないもの');
    eq(TT.Tournament.create(Object.assign({}, base, { prizeDiamonds: 30 }), now).prizeDiamonds, 30, '大会に記録される');
    eq(TT.Tournament.prizeState({ startAt: 1, endAt: 2, entries: [] }, 5), 'none', '以前の大会（欄が無い）はダイヤ無し');
  });

  test('#139 賞品のダイヤ — 受け取れるのは優勝者だけ、1回だけ', function () {
    var t = mkTourney(4); t.prizeDiamonds = 50;
    var now = t.startAt + 1;
    eq(TT.Tournament.claimPrize(t, 'u1', now).amount, 0, '優勝者が決まる前は受け取れない');
    playOut(t);
    eq(t.championUid, 'u1', '（前提）u1 が優勝');
    eq(TT.Tournament.prizeState(t, now), 'claimable', '受け取れる状態');
    eq(TT.Tournament.claimPrize(t, 'u2', now).amount, 0, '優勝者でない人は受け取れない');
    var snap = JSON.stringify(t);
    var r = TT.Tournament.claimPrize(t, 'u1', now);
    eq(r.amount, 50, '優勝者は 50 受け取る');
    eq(JSON.stringify(t), snap, '元の大会は書き換えない（やり直しで二重に受け取らない）');
    eq(TT.Tournament.claimPrize(r.t, 'u1', now).amount, 0, '2回目は受け取れない');
    eq(TT.Tournament.refundPrize(r.t, t.ownerUid, t.endAt + 1).amount, 0, '受け取られた後は払い戻せない');
  });

  test('#140 賞品のダイヤ — 不成立なら主催者に払い戻す、1回だけ', function () {
    var t = mkTourney(1); t.prizeDiamonds = 20;      // 1人しか集まらなかった
    eq(TT.Tournament.refundPrize(t, t.ownerUid, t.startAt - 1).amount, 0, '受付中は払い戻さない');
    var now = t.startAt + 1;
    eq(TT.Tournament.prizeState(t, now), 'refundable', '不成立 → 払い戻せる');
    eq(TT.Tournament.refundPrize(t, 'someone', now).amount, 0, '主催者でない人には返さない');
    var r = TT.Tournament.refundPrize(t, t.ownerUid, now);
    eq(r.amount, 20, '主催者に 20 返る');
    eq(TT.Tournament.refundPrize(r.t, t.ownerUid, now).amount, 0, '2回目は返さない');
    var late = mkTourney(4); late.prizeDiamonds = 20;
    TT.Tournament.buildBracket(late, function () { return 0; });
    eq(TT.Tournament.prizeState(late, late.endAt + 1), 'refundable', '終了日時までに決着しなかったときも払い戻す');
  });

  test('#141 賞品のダイヤ — どちらの行き先でも、ダイヤの総量は変わらない', function () {
    [['優勝者へ', 4], ['払い戻し', 1]].forEach(function (c) {
      var host = { d: 100 }, champ = { d: 7 };
      var total = host.d + champ.d;
      var t = mkTourney(c[1]); t.prizeDiamonds = 40;
      host.d -= t.prizeDiamonds;                                 // 開いた時点で預かる
      var now = t.startAt + 1;
      if (c[1] === 4) { playOut(t); champ.d += TT.Tournament.claimPrize(t, 'u1', now).amount; }
      else { host.d += TT.Tournament.refundPrize(t, t.ownerUid, now).amount; }
      eq(host.d + champ.d, total, c[0] + '：ダイヤは増えも減りもしない');
    });
  });

  test('#142 最初のデッキ — 中身と、編成の規則を満たすこと（Ver.4.4）', function () {
    var want = { '刺客の1': 2, '速攻の3': 2, '切削の4': 2, '普通の7': 2, '王者の9': 2 };
    var got = {};
    TT.STARTER_DECK.forEach(function (id) {
      var n = TT.CARDS[id].name;
      got[n] = (got[n] || 0) + 1;
    });
    eq(got, want, 'ご指定のとおりの10枚');
    eq(TT.STARTER_DECK.length, 10, '10枚');
    eq(TT.validateDeck(TT.STARTER_DECK).ok, true, '編成の規則を満たす');
    var owned = {};
    TT.STARTER_DECK.forEach(function (id) { owned[id] = (owned[id] || 0) + 1; });
    eq(TT.validateDeck(TT.STARTER_DECK, owned).ok, true, '配られた枚数だけで足りる');
    eq(TT.STARTER_DECK.some(TT.isRetiredCard), false, '配布を終えたカードは入っていない');
  });

  /* ================================================================== *
   * 属性と第四弾「スリー・エレメント」（Ver.5.0）
   * ================================================================== */

  /** すでに効いている属性を身につけた状態を作る */
  function withElement(st, seat, kind) {
    st.players[seat].element = kind;       // element は「いま効いているもの」
    st.players[seat].elementPending = null;
    return st;
  }

  /** ラウンドの終わり（属性の入れ替わり）まで進める */
  function endRound(st) { return TT.clearMarkedElements(st); }

  test('#143 属性 — まとったラウンドは効かず、次のラウンドから効く', async function () {
    var st = mkState({ p1: { hand: ['C052', 'C013'] }, p2: { hand: ['C013', 'C013'] } });
    var r = await playSeq(st, 'C052', 'C013', []);
    eq(r.board.p1.value, 0, 'まとったラウンドは上乗せされない（火炎の0 は 0 のまま）');
    eq(TT.activeElement(st.players.p1), null, 'このラウンドはまだ効いていない');
    endRound(st);
    eq(TT.activeElement(st.players.p1), 'fire', 'ラウンドの終わりに効き始める');
    st.round = 2;
    var r2 = await playSeq(st, 'C013', 'C013', []);
    eq(r2.board.p1.value, 7 + TT.FIRE_BONUS, '次のラウンドから上乗せ（普通の7 → 8）');
    eq(r2.winner, 'p1', '相手の 7 に勝つ');
  });

  test('#144 属性 — 消された（消去の5）ラウンドは、まだ効いている', async function () {
    var st = withElement(mkState({ p1: { hand: ['C013'] }, p2: { hand: ['C059'] } }), 'p1', 'fire');
    st.round = 3;
    var r = await playSeq(st, 'C013', 'C059', []);
    eq(r.board.p1.value, 7 + TT.FIRE_BONUS, '消された当のラウンドは上乗せが乗る');
    eq(TT.activeElement(st.players.p1), 'fire', 'ラウンドの途中ではまだ消えない');
    endRound(st);
    eq(TT.activeElement(st.players.p1), null, 'ラウンドの終わりに消える');
    st.round = 4;
    st.players.p1.hand = ['C013']; st.players.p2.hand = ['C013'];
    var r2 = await playSeq(st, 'C013', 'C013', []);
    eq(r2.board.p1.value, 7, '次のラウンドはもう上乗せされない');
  });

  test('#144b 属性 — 持ち替えたラウンドは、前の属性がまだ効いている', async function () {
    // 火属性をまとっているところへ 水流の0 を出す。
    // 「まとったラウンドは効かない」「消えるラウンドはまだ効く」を合わせると、
    // そのラウンドは火のまま（上乗せが乗る）で、水は次のラウンドから
    var st = withElement(mkState({ p1: { hand: ['C053'] }, p2: { hand: ['C013'] } }), 'p1', 'fire');
    st.round = 2;
    var r = await playSeq(st, 'C053', 'C013', []);
    eq(r.board.p1.value, TT.FIRE_BONUS, '水流の0（0）に火属性の上乗せが乗る');
    eq(TT.activeElement(st.players.p1), 'fire', 'このラウンドはまだ火属性');
    endRound(st);
    eq(TT.activeElement(st.players.p1), 'water', '次のラウンドから水属性');
    // 水属性になったので、自分の 自滅の8 の効果（自分の山札を1枚トラッシュ）は働かない
    st.round = 3;
    st.players.p1.hand = ['C015']; st.players.p2.hand = ['C013'];
    st.players.p1.deck = ['C001', 'C003'];
    await playSeq(st, 'C015', 'C013', []);
    eq(st.players.p1.deck.length, 2, '水属性になったので 自滅の8 は不発');
  });

  test('#145 水属性 — 自分の 8・9 の効果だけが働かなくなる', async function () {
    // 自滅の8（自分の山札を1枚トラッシュ）
    var st = withElement(mkState({ p1: { hand: ['C015'], deck: ['C013', 'C013'] }, p2: { hand: ['C013'] } }), 'p1', 'water');
    st.round = 2;
    var before = st.players.p1.deckCount;
    await playSeq(st, 'C015', 'C013', []);
    eq(st.players.p1.deckCount, before, '水属性なら 自滅の8 で山札が減らない');
    // 王者の9（負けたとき相手に +1）はポイントの段。これも働かない
    var st2 = withElement(mkState({ p1: { hand: ['C017'] }, p2: { hand: ['C019'] } }), 'p1', 'water');
    st2.round = 2;
    var r2 = await playSeq(st2, 'C017', 'C019', []);
    eq(r2.points.p2, 1, '相手は勝ちぶんの 1 だけ（王者の9 の +1 は乗らない）');
    // 相手の 8・9 は止められない（王者の9 は「出した側が負けたとき」に働くので、相手に負けてもらう）
    var st3 = withElement(mkState({ p1: { hand: ['C019'] }, p2: { hand: ['C017'] } }), 'p1', 'water');
    st3.round = 2;
    var r3 = await playSeq(st3, 'C019', 'C017', []);
    eq(r3.points.p1, 2, '相手の 王者の9 はふつうに働く（自分の勝ち1＋王者の9 の1）');
    // 8・9 以外は止まらない
    var st4 = withElement(mkState({ p1: { hand: ['C008'] }, p2: { hand: ['C013'] } }), 'p1', 'water');
    st4.round = 2;
    var r4 = await playSeq(st4, 'C008', 'C013', []);
    eq(r4.board.p2.value, 4, '切削の4（数字4）の効果はふつうに働く');
  });

  test('#146 草属性 — ドローが毎ラウンド2枚になる', async function () {
    var st = withElement(mkState({ p1: { hand: [], deck: ['C013', 'C014', 'C015'] }, p2: { hand: [], deck: ['C013', 'C014'] } }), 'p1', 'grass');
    st.round = 2;
    var drawn = await TT.drawStep(st, { revealFromDeck: async function (seat) { return st.players[seat].deck.shift(); } });
    eq([drawn.p1.length, drawn.p2.length], [2, 1], '草属性の側だけ2枚');
    eq(st.players.p1.hand.length, 2, '手札に2枚入る');
  });

  test('#147 第四弾 — 手札・山札・トラッシュを動かすカード', async function () {
    // 吸収の1：相手の手札からランダムで1枚
    var st = mkState({ p1: { hand: ['C055'] }, p2: { hand: ['C013', 'C014'] } });
    await playSeq(st, 'C055', 'C013', [0]);
    eq([st.players.p1.hand.length, st.players.p2.hand.length], [1, 0],
       '相手の手札が1枚減り、自分の手札に入る（出した2枚は場にあるので手札から抜けている）');
    // 補給の3：山札を1枚引く
    var st2 = mkState({ p1: { hand: ['C057'], deck: ['C013', 'C014'] }, p2: { hand: ['C013'] } });
    await playSeq(st2, 'C057', 'C013', []);
    eq(st2.players.p1.hand.length, 1, '1枚引いて手札に入る');
    // 蘇生の2：相手のポイントの数だけトラッシュ → 山札
    var st3 = mkState({ p1: { hand: ['C056'], trash: ['C013', 'C014', 'C015'] }, p2: { hand: ['C013'], points: 2 } });
    var dc = st3.players.p1.deckCount;
    await playSeq(st3, 'C056', 'C013', [0, 0]);
    eq([st3.players.p1.trash.length, st3.players.p1.deckCount], [1, dc + 2], '2枚がトラッシュから山札へ');
    // 相手が0ポイントなら不発
    var st4 = mkState({ p1: { hand: ['C056'], trash: ['C013'] }, p2: { hand: ['C013'], points: 0 } });
    await playSeq(st4, 'C056', 'C013', []);
    eq(st4.players.p1.trash.length, 1, '不発（トラッシュは動かない）');
  });

  test('#148 追加の4／返却の6', async function () {
    // 追加の4：表2回 → トラッシュから2枚
    var st = mkState({ p1: { hand: ['C058'], trash: ['C013', 'C014', 'C015'] }, p2: { hand: ['C013'] } });
    await playSeq(st, 'C058', 'C013', [0, 0, 1, 0, 0]);
    eq([st.players.p1.hand.length, st.players.p1.trash.length], [2, 1], '表2回 → 2枚が手札に');
    // 返却の6：出した札はトラッシュではなく山札へ（席を返す）
    var st2 = mkState({ p1: { hand: ['C060'] }, p2: { hand: ['C013'] } });
    var r = await playSeq(st2, 'C060', 'C013', []);
    eq(r.toDeckBottom, { p1: true, p2: false }, '自分のカードだけ山札に戻る印');
    var toDeck = TT.settlePlayedCards(st2, { p1: { cardId: 'C060' }, p2: { cardId: 'C013' } }, r);
    eq(toDeck, ['p1'], '山札に戻す席を返す');
    eq(st2.players.p1.trash, [], 'トラッシュには行かない');
    eq(st2.players.p2.trash, ['C013'], '相手のカードはふつうにトラッシュへ');
  });

  /* ================================================================== *
   * スーパーパック（Ver.6.0）
   * ================================================================== */

  test('#150 スーパーパック — 中身と、色違いの最強の10', function () {
    var pk = TT.PACK_BY_ID.P6;
    eq(pk.cards.map(function (id) { return TT.CARDS[id].name; }),
      ['火炎の0', '刺客の1', '復活の6', '交換の7', '制限の8', '王者の9', '最強の10', '最強の10', '最強の10'],
      'ご指定の9枚');
    var tens = pk.cards.filter(function (id) { return TT.tenKey(id); });
    eq(tens.length, 3, '最強の10 は3枚（色違い）');
    eq(tens.map(function (id) { return TT.CARDS[id].variant; }), ['赤', '青', '緑'], '赤・青・緑');
    eq(tens.map(function (id) { return TT.imageCandidates(id)[0]; }),
      ['assets/cards/最強の10_赤.png', 'assets/cards/最強の10_青.png', 'assets/cards/最強の10_緑.png'],
      '色ごとの絵を読む');
    eq(TT.CARDS.C019.name, TT.CARDS.C061.name, '名前は本家と同じ「最強の10」');
    eq(TT.CARDS.C019.text, TT.CARDS.C061.text, '効果も同じ');
    eq(TT.CARDS.C019.value, TT.CARDS.C061.value, '数字も同じ 10');
    // ほかのパックにもあるカードは、同じカード（同じID）をここからも引ける
    eq([TT.CARDS.C001.pack, TT.CARDS.C052.pack], ['P1', 'P5'], '元のパックの所属は変えない');
    eq(TT.PACKS.filter(function (p) { return !p.retired; }).length, 6, '配布中のパックは6つ（Ver.7.0 で第五弾）');
  });

  test('#151 スーパーパック — 最強の10 は色違いも合わせて1枚まで', function () {
    var base = ['C001', 'C003', 'C005', 'C007', 'C009', 'C011', 'C013', 'C015'];
    var deck = function (a, b) { return base.concat([a, b]); };
    eq(TT.validateDeck(deck('C019', 'C017')).ok, true, '本家を1枚なら組める');
    eq(TT.validateDeck(deck('C061', 'C017')).ok, true, '赤を1枚でも組める');
    eq(TT.validateDeck(deck('C019', 'C061')).ok, false, '本家＋赤は組めない');
    eq(TT.validateDeck(deck('C061', 'C062')).ok, false, '赤＋青も組めない');
    eq(TT.validateDeck(deck('C061', 'C062')).errors[0], '最強の10 は色違いも合わせて1枚までです', '理由');
    eq(TT.tenKey('C019') === TT.tenKey('C063'), true, '本家と色違いは同じ仲間');
    eq(TT.tenKey('C017'), null, '王者の9 は仲間ではない');
  });

  test('#152 スーパーパック — 種類の数を重ねて数えない', function () {
    var ids = TT.activeCardIds();
    var uniq = {}; ids.forEach(function (id) { uniq[id] = 1; });
    eq(ids.length, Object.keys(uniq).length, '同じカードを2回数えない');
    eq(ids.indexOf('C061') >= 0 && ids.indexOf('C001') >= 0, true, '色違いも元のカードも入っている');
    eq(ids.filter(function (id) { return TT.isRetiredCard(id); }).length, 0, '配布を終えたカードは入らない');
  });

  test('#153 水属性 — 自分の 8・9 は使用条件も無くなる（Ver.6.1）', function () {
    var mk = function (el, pts) {
      var st = mkState({ p1: { hand: ['C044', 'C051', 'C016', 'C018'], points: pts }, p2: { hand: ['C013'] } });
      st.players.p1.element = el;
      return st;
    };
    var can = function (st, id) { return TT.canPlay(st, 'p1', id, 4); };
    var plain = mk(null, 1);
    eq([can(plain, 'C044'), can(plain, 'C051')], [false, true], '属性なしなら偶奇のとおり');
    var water = mk('water', 1);
    eq([can(water, 'C044'), can(water, 'C051')], [true, true], '水属性なら偶奇に関係なく出せる');
    eq([can(water, 'C016'), can(water, 'C018')], [true, true], '束縛の8・最初の9 の条件も消える');
    eq(TT.blockReason(water, 'p1', 'C044', 4), null, '出せない理由も無くなる');
    // ほかのカードから受けている制限は、8・9 のカードの効果ではないので消さない
    water.players.p1.effects = { minValue: null, maxValue: 6, bannedNumber: null, locked: [] };
    eq(can(water, 'C044'), false, '天井の6（6以下）の制限は水属性でも消えない');
    var fire = mk('fire', 1);
    eq(can(fire, 'C044'), false, '火属性では消えない');
  });

  /* ================================================================== *
   * 第五弾「逆襲の始まり」と雷属性（Ver.7.0）
   * ================================================================== */

  test('#154 雷属性 — もともとの数字が 1〜4 のカードだけ +2', async function () {
    var one = function (card, el) {
      var st = mkState({ p1: { hand: [card] }, p2: { hand: ['C013'] } });
      st.players.p1.element = el || 'thunder';
      st.round = 2;
      return playSeq(st, card, 'C013', []);
    };
    return one('C001').then(function (r) {           // 刺客の1（もともと 1）
      eq(r.board.p1.value, 1 + 2, 'もともと 1 → +2');
      return one('C008');                            // 切削の4（もともと 4）
    }).then(function (r) {
      eq(r.board.p1.value, 4 + 2, 'もともと 4 → +2');
      return one('C020');                            // 最弱の0
    }).then(function (r) {
      eq(r.board.p1.value, 0, 'もともと 0 は乗らない');
      return one('C019');                            // 最強の10
    }).then(function (r) {
      eq(r.board.p1.value, 10, 'もともと 10 は乗らない');
      return one('C001', 'fire');
    }).then(function (r) {
      eq(r.board.p1.value, 1 + TT.FIRE_BONUS, '火属性は今までどおり（数字に関係なく上乗せ）');
    });
  });

  test('#155 逆襲の1 — ポイントで負けているときだけ 9 になる', async function () {
    var play = function (mine, theirs) {
      var st = mkState({ p1: { hand: ['C065'], points: mine }, p2: { hand: ['C013'], points: theirs } });
      return playSeq(st, 'C065', 'C013', []);
    };
    return play(0, 2).then(function (r) {
      eq(r.board.p1.value, 9, '0 対 2（負けている）→ 9');
      eq(r.winner, 'p1', '相手の 普通の7 に勝つ');
      return play(2, 2);
    }).then(function (r) {
      eq(r.board.p1.value, 1, '同点なら 1 のまま');
      return play(3, 1);
    }).then(function (r) {
      eq(r.board.p1.value, 1, '勝っているなら 1 のまま');
    });
  });

  test('#156 連続の1 — 表の数だけ数字が2倍になる', async function () {
    var st1 = mkState({ p1: { hand: ['C066'] }, p2: { hand: ['C013'] } });
    var coins = [];
    return playSeq(st1, 'C066', 'C013', [0, 0, 0, 1], coins).then(function (r) {
      eq(r.board.p1.value, 8, '表3回 → 1→2→4→8');
      eq(coins, ['p1表', 'p1表', 'p1表', 'p1裏'], '1回ずつ画面に知らせる');
      return playSeq(mkState({ p1: { hand: ['C066'] }, p2: { hand: ['C013'] } }), 'C066', 'C013', [1]);
    }).then(function (r) {
      eq(r.board.p1.value, 1, 'いきなり裏なら 1 のまま');
      return playSeq(mkState({ p1: { hand: ['C066'] }, p2: { hand: ['C013'] } }), 'C066', 'C013', [0, 1]);
    }).then(function (r) {
      eq(r.board.p1.value, 2, '表1回 → 2');
    });
  });

  test('#157 奪取の2 — 相手の属性を奪い、次のラウンドから自分のものになる', async function () {
    var st = withElement(mkState({ p1: { hand: ['C067'] }, p2: { hand: ['C013'] } }), 'p2', 'fire');
    st.round = 2;
    var r = await playSeq(st, 'C067', 'C013', []);
    eq(TT.activeElement(st.players.p2), 'fire', '相手のぶんはこのラウンドまだ効いている');
    eq(TT.activeElement(st.players.p1), null, '自分のぶんはこのラウンドはまだ効かない');
    eq(r.board.p2.value, 7 + TT.FIRE_BONUS, '相手は火属性のぶんが乗ったまま');
    endRound(st);
    eq([TT.activeElement(st.players.p1), TT.activeElement(st.players.p2)], ['fire', null],
       '次のラウンドから、火属性は自分のものになり相手からは消える');
    // 相手が属性を持っていなければ不発
    var none = mkState({ p1: { hand: ['C067'] }, p2: { hand: ['C013'] } });
    await playSeq(none, 'C067', 'C013', []);
    endRound(none);
    eq(TT.activeElement(none.players.p1), null, '奪うものが無ければ何も起きない');
  });

  test('#158 裏切の2 — 交換の7 に勝つと 2 ポイント', async function () {
    var st = mkState({ p1: { hand: ['C068'] }, p2: { hand: ['C014'] } });
    var r = await playSeq(st, 'C068', 'C014', []);
    eq(r.winner, 'p1', '交換の7 は数字の小さいほうが勝つので 2 が勝つ');
    eq(r.points, { p1: 2, p2: 0 }, '2ポイント入る');
    // 交換の7 以外に勝っても 1 ポイントのまま
    var other = mkState({ p1: { hand: ['C068'] }, p2: { hand: ['C020'] } });
    var r2 = await playSeq(other, 'C068', 'C020', []);
    eq([r2.winner, r2.points.p1], ['p1', 1], '最弱の0 に勝っても 1 ポイント');
  });

  test('#159 革命の3 — 次のラウンド、もともと 1・2 のカードが 10 になる', async function () {
    var st = mkState({ p1: { hand: ['C069', 'C001', 'C013'] }, p2: { hand: ['C013', 'C013', 'C013'] } });
    var r0 = await playSeq(st, 'C069', 'C013', []);
    eq(r0.board.p1.value, 3, '出したラウンドは 3 のまま');
    TT.rotateEffects(st);
    st.round = 2;
    var r1 = await playSeq(st, 'C001', 'C013', []);
    eq(r1.board.p1.value, 10, 'もともと 1 のカードが 10 になる');
    eq(r1.board.p1.base, 1, 'もともとの数字は 1 のまま（雷属性の判定に使う）');
    TT.rotateEffects(st);
    st.round = 3;
    st.players.p1.hand = ['C013']; st.players.p2.hand = ['C013'];
    var r2 = await playSeq(st, 'C013', 'C013', []);
    eq(r2.board.p1.value, 7, '次の次のラウンドはもう効かない。7 のカードは元から対象外');
  });

  test('#160 反転の3 — 相手の 最強の10 に反応して、ポイントを入れ替える', async function () {
    var st = mkState({ p1: { hand: ['C070'], points: 1 }, p2: { hand: ['C019'], points: 3 } });
    var r = await playSeq(st, 'C070', 'C019', []);
    eq(r.winner, 'draw', 'このラウンドは無効（勝敗なし）');
    eq([st.players.p1.points + r.points.p1, st.players.p2.points + r.points.p2], [3, 1], 'ポイントが入れ替わる');
    // 色違いの 最強の10 にも反応する（Ver.6.0）
    var v = mkState({ p1: { hand: ['C070'], points: 0 }, p2: { hand: ['C061'], points: 2 } });
    var rv = await playSeq(v, 'C070', 'C061', []);
    eq([v.players.p1.points + rv.points.p1, v.players.p2.points + rv.points.p2], [2, 0], '赤の 最強の10 でも入れ替わる');
    // 擬態の4 は「最強の10」に見えるだけなので反応しない
    var m = mkState({ p1: { hand: ['C070'], points: 0 }, p2: { hand: ['C040'], points: 2 } });
    var rm = await playSeq(m, 'C070', 'C040', []);
    eq(m.players.p1.points + rm.points.p1, 0, '擬態の4 には反応しない');
    // 相手が 最強の10 でなければ、ふつうのバトル
    var n = mkState({ p1: { hand: ['C070'], points: 0 }, p2: { hand: ['C013'], points: 2 } });
    var rn = await playSeq(n, 'C070', 'C013', []);
    eq(rn.winner, 'p2', '3 対 7 で相手の勝ち');
  });

  test('#161 天然の4 — 次のラウンド、相手のカードの効果が働かない', async function () {
    var st = mkState({ p1: { hand: ['C071', 'C013'] }, p2: { hand: ['C013', 'C005'] } });
    await playSeq(st, 'C071', 'C013', []);
    TT.rotateEffects(st);
    st.round = 1;                       // 速攻の3 は第1ラウンドだけ 9 になる
    var r = await playSeq(st, 'C013', 'C005', []);
    eq(r.board.p2.value, 3, '相手の 速攻の3 の効果が働かない（9 にならない）');
    eq(r.winner, 'p1', 'そのぶん 普通の7 が勝つ');
    // 自分の効果はふつうに働く
    var mine = mkState({ p1: { hand: ['C071', 'C005'] }, p2: { hand: ['C013', 'C013'] } });
    await playSeq(mine, 'C071', 'C013', []);
    TT.rotateEffects(mine);
    mine.round = 1;
    var r2 = await playSeq(mine, 'C005', 'C013', []);
    eq(r2.board.p1.value, 9, '自分の 速攻の3 は働く');
    // 次の次のラウンドには戻る
    TT.rotateEffects(st);
    st.round = 1;
    st.players.p1.hand = ['C013']; st.players.p2.hand = ['C005'];
    var r3 = await playSeq(st, 'C013', 'C005', []);
    eq(r3.board.p2.value, 9, '次の次のラウンドは相手の効果が戻る');
  });

  test('#162 討伐の4 — 確定値が 8 の相手に勝つ', async function () {
    var st = mkState({ p1: { hand: ['C072'] }, p2: { hand: ['C015'] } });   // 自滅の8
    var r = await playSeq(st, 'C072', 'C015', []);
    eq(r.winner, 'p1', '4 でも 8 に勝つ');
    var st9 = mkState({ p1: { hand: ['C072'] }, p2: { hand: ['C017'] } });  // 王者の9
    var r9 = await playSeq(st9, 'C072', 'C017', []);
    eq(r9.winner, 'p2', '9 には勝てない');
    // 確定値が 8 になった相手にも勝つ（もともと 8 でなくてもよい）
    var made = mkState({ p1: { hand: ['C072'] }, p2: { hand: ['C013'] } });
    made.players.p2.element = 'thunder';   // 普通の7 は base 7 なので雷では上がらない
    var rm = await playSeq(made, 'C072', 'C013', []);
    eq(rm.winner, 'p2', '確定値が 8 でなければ勝てない（7 のまま）');
  });

  test('#163 封印・制限は、使用条件つきのカードにも効く（Ver.7.2 の不具合修正）', function () {
    var mk = function (eff, pts) {
      var st = mkState({ p1: { hand: ['C044', 'C016', 'C018', 'C051', 'C045', 'C015'], points: pts }, p2: { hand: ['C013'] } });
      st.players.p1.program = 'C037';          // 完了の9 の条件を満たしておく
      st.players.p1.effects = Object.assign({ minValue: null, maxValue: null, bannedNumber: null, locked: [] }, eff);
      return st;
    };
    // 封印の4 で「8」を封じた。ポイントが偶数でも 偶数の8 は出せない
    var sealed = mk({ bannedNumber: 8 }, 2);
    eq(TT.canPlay(sealed, 'p1', 'C044', 6), false, '偶数の8：ポイントが偶数でも、封印されていれば出せない');
    eq(TT.canPlay(sealed, 'p1', 'C015', 6), false, '自滅の8 も封印される（前から効いていた）');
    // 天井の6（6以下しか出せない）
    var cap = mk({ maxValue: 6 }, 2);
    eq(TT.canPlay(cap, 'p1', 'C044', 3), false, '偶数の8：天井の6 でも出せない');
    eq(TT.canPlay(cap, 'p1', 'C045', 3), false, '完了の9：天井の6 でも出せない');
    var cap0 = mk({ maxValue: 6 }, 0);
    eq(TT.canPlay(cap0, 'p1', 'C018', 3), false, '最初の9：0ポイントでも 天井の6 なら出せない');
    var cap1 = mk({ maxValue: 6 }, 1);
    eq(TT.canPlay(cap1, 'p1', 'C051', 3), false, '奇数の9：ポイントが奇数でも 天井の6 なら出せない');
    // 束縛の8 は手札が3枚以下でも、封印されていれば出せない
    eq(TT.canPlay(mk({ bannedNumber: 8 }, 2), 'p1', 'C016', 3), false, '束縛の8：手札が少なくても封印は効く');
    // 制限が無ければ、条件どおりに出せる
    var free = mk({}, 2);
    eq([TT.canPlay(free, 'p1', 'C044', 3), TT.canPlay(free, 'p1', 'C045', 3)], [true, true], '制限が無ければ出せる');
  });

  test('#164 「出せるか」と「出せない理由」は、どんな場面でも食い違わない', function () {
    // canPlay が true なのに blockReason が理由を返す（またはその逆）ことが無いかを総当たりで見る。
    // #163 の不具合は、まさにこの食い違いとして現れていた
    var effs = [
      {}, { bannedNumber: 8 }, { bannedNumber: 9 }, { maxValue: 6 }, { minValue: 3 },
      { maxValue: 6, bannedNumber: 8 }, { locked: ['C032'] }
    ];
    var bad = [];
    TT.CARD_LIST.forEach(function (c) {
      effs.forEach(function (e) {
        [0, 1, 2].forEach(function (pts) {
          [1, 3, 5].forEach(function (hand) {
            ['water', null].forEach(function (el) {
              var st = mkState({ p1: { hand: [c.id], points: pts }, p2: { hand: ['C013'] } });
              st.players.p1.program = 'C037';
              st.players.p1.element = el;
              st.players.p1.effects = Object.assign({ minValue: null, maxValue: null, bannedNumber: null, locked: [] }, e);
              var can = TT.canPlay(st, 'p1', c.id, hand);
              var why = TT.blockReason(st, 'p1', c.id, hand);
              if (can === !!why) {
                bad.push(c.name + '／' + JSON.stringify(e) + '／' + pts + '点／手札' + hand +
                         '／' + (el || '属性なし') + ' → canPlay=' + can + ' 理由=' + why);
              }
            });
          });
        });
      });
    });
    eq(bad.slice(0, 3), [], '食い違いは無い（最初の3件を表示）');
  });

  /* ================================================================== *
   * ボスバトル（Ver.7.2）
   * ================================================================== */

  test('#165 ボスバトル — 体力と期間の決まり', function () {
    var ev = TT.Boss.EVENTS[0];
    eq([ev.name, ev.hpMax], ['ボスバトル01', 100], 'ご指定どおりのイベント（Ver.7.6 で 300 → 100）');
    eq(TT.Boss.phaseOf(ev, ev.startAt - 1), 'before', '始まる前');
    eq(TT.Boss.phaseOf(ev, ev.startAt), 'open', '始まった瞬間から挑める');
    eq(TT.Boss.phaseOf(ev, ev.endAt - 1), 'open', '終わりの直前まで挑める');
    eq(TT.Boss.phaseOf(ev, ev.endAt), 'ended', '終了');
    eq(TT.Boss.currentEvent(ev.startAt).id, ev.id, '開催中のイベントを引ける');
    eq(TT.Boss.currentEvent(ev.endAt), null, '終わっていれば引けない');
    eq(TT.Boss.hpOf(ev, null), ev.hpMax, 'まだ誰も挑んでいなければ満タン');
    eq(TT.Boss.hpOf(ev, { hp: 42 }), 42, '途中の体力');
    eq(TT.Boss.hpOf(ev, { hp: -5 }), 0, 'マイナスにはならない');
    eq(TT.Boss.hpOf(ev, { hp: 9999 }), ev.hpMax, '満タンを超えない');
  });

  test('#166 ボスバトル — 勝つと体力が減り、0で止まる', function () {
    var ev = TT.Boss.EVENTS[0];
    var r = TT.Boss.applyWin(ev, { hp: ev.hpMax }, null);
    eq([r.hp, r.amount, r.streak], [ev.hpMax - 1, 1, 1], '1回勝つと 1 減る');
    var last = TT.Boss.applyWin(ev, { hp: 1 }, null);
    eq([last.hp, last.amount], [0, 1], 'とどめ');
    var over = TT.Boss.applyWin(ev, { hp: 0 }, { damage: 3, streak: 2, bestStreak: 2 });
    eq([over.hp, over.amount, over.damage], [0, 0, 3], '倒れたあとは減らないし、ダメージも入らない');
    var state = { hp: 5 }, mine = { damage: 1, streak: 1, bestStreak: 1 };
    TT.Boss.applyWin(ev, state, mine);
    eq([state.hp, mine.streak], [5, 1], '元の状態は書き換えない（やり直しても二重に減らない）');
    eq(TT.Boss.canChallenge(ev, { hp: 0 }, ev.startAt), false, '倒れていたら挑めない');
    eq(TT.Boss.canChallenge(ev, { hp: 1 }, ev.endAt), false, '期間が終わっていたら挑めない');
    eq(TT.Boss.canChallenge(ev, { hp: 1 }, ev.startAt), true, '開催中で体力が残っていれば挑める');
  });

  test('#169 ボスバトル — 5連勝目から1回で2削れる（Ver.7.4）', function () {
    var ev = TT.Boss.EVENTS[0];
    eq(TT.Boss.STREAK_BONUS_AT, 5, '5連勝から');
    eq([1, 2, 3, 4].map(TT.Boss.damageFor), [1, 1, 1, 1], '4連勝目までは 1');
    eq([5, 6, 20].map(TT.Boss.damageFor), [2, 2, 2], '5連勝目からは 2');
    // 実際に連勝させてみる
    var state = { hp: ev.hpMax }, mine = null, amounts = [];
    for (var i = 0; i < 7; i++) {
      var r = TT.Boss.applyWin(ev, state, mine);
      amounts.push(r.amount);
      state = { hp: r.hp };
      mine = { damage: r.damage, streak: r.streak, bestStreak: r.bestStreak };
    }
    eq(amounts, [1, 1, 1, 1, 2, 2, 2], '5回目から 2 になる');
    eq([state.hp, mine.damage, mine.bestStreak], [ev.hpMax - 10, 10, 7], '体力・累計・最高連勝');
    eq(ev.hpMax - state.hp, mine.damage, '減った体力と与えたダメージの合計は必ず同じ');
    // 負けると連勝が切れ、最高記録は残る
    var afterLoss = TT.Boss.applyLoss(mine);
    eq([afterLoss.streak, afterLoss.bestStreak, afterLoss.damage], [0, 7, 10], '連勝だけ 0 に戻る');
    var again = TT.Boss.applyWin(ev, state, afterLoss);
    eq([again.amount, again.streak, again.bestStreak], [1, 1, 7], '切れたあとは 1 から。最高記録はそのまま');
    // 残り体力より多くは削らない
    var edge = TT.Boss.applyWin(ev, { hp: 1 }, { damage: 20, streak: 9, bestStreak: 9 });
    eq([edge.amount, edge.hp], [1, 0], '残り1のときに連勝中でも、削るのは 1 だけ');
    eq(TT.Boss.bonusActive({ streak: 4 }), true, '4連勝中なら、次の勝ちでボーナス');
    eq(TT.Boss.bonusActive({ streak: 3 }), false, '3連勝中ではまだ');
    eq(TT.Boss.bonusActive(null), false, 'まだ挑んでいなければ、もちろんまだ');
  });

  test('#170 ボスバトル — 連勝を重ねても、合計ダメージと減った体力は必ず一致する', function () {
    // 勝ち負けを混ぜて長く回し、ずれが出ないかを見る
    var ev = TT.Boss.EVENTS[0];
    var state = { hp: ev.hpMax };
    var players = { a: null, b: null };
    var total = 0;
    var seq = [1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1];
    for (var i = 0; i < 120; i++) {
      var who = i % 3 === 0 ? 'a' : 'b';
      if (seq[i % seq.length]) {
        var r = TT.Boss.applyWin(ev, state, players[who]);
        state = { hp: r.hp };
        players[who] = { damage: r.damage, streak: r.streak, bestStreak: r.bestStreak };
        total += r.amount;
      } else {
        players[who] = TT.Boss.applyLoss(players[who]);
      }
    }
    var sum = (players.a ? players.a.damage : 0) + (players.b ? players.b.damage : 0);
    eq(sum, total, '2人ぶんのダメージを足すと、削られた量と同じ');
    eq(ev.hpMax - state.hp, total, '減った体力とも同じ');
    eq(state.hp >= 0, true, '体力がマイナスにならない');
  });

  test('#167 ボスバトル — デッキは 最強の10 ＋ 配布中のカード9枚', function () {
    // 最強の10 が2枚以上入らないこと（Ver.7.5 の修正）。
    // 直す前は 44% ほどの確率で2枚以上入っていたので、回数を多めに見る
    var tooManyTens = 0;
    for (var t = 0; t < 300; t++) {
      var d = TT.Boss.makeDeck();
      eq(d.length, 10, '10枚');
      eq(d[0], 'C019', '1枚目は 最強の10');
      var bad = d.filter(function (id) { return TT.isRetiredCard(id) || TT.CARDS[id].program; });
      if (bad.length) eq(bad, [], '配布を終えたカードとプログラムは入らない');
      var tens = d.filter(function (id) { return TT.tenKey(id); }).length;
      if (tens !== 1) tooManyTens++;
    }
    eq(tooManyTens, 0, '最強の10 は色違いと合わせて必ず1枚（300回ぶん確かめる）');
    // デッキ編成の決まり（最強の10 は1枚まで）とも食い違わない
    var one = TT.Boss.makeDeck();
    eq(one.filter(function (id) { return TT.tenKey(id); }).length <= 1, true,
       'デッキ編成の「最強の10 は色違いと合わせて1枚まで」と同じ');
    // 同じ乱数からは同じデッキ（検証で形を決められる）
    var seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], i = 0, j = 0;
    var a = TT.Boss.makeDeck(function () { return seq[i++]; });
    var b2 = TT.Boss.makeDeck(function () { return seq[j++]; });
    eq(a, b2, '同じ乱数なら同じデッキ');
  });

  test('#168 ボスバトル — ダメージの多い順に並べる', function () {
    var rows = [
      { uid: 'a', name: 'A', damage: 3, updatedAt: 300 },
      { uid: 'b', name: 'B', damage: 9, updatedAt: 100 },
      { uid: 'c', name: 'C', damage: 3, updatedAt: 100 },
      { uid: 'd', name: 'D', damage: 0, updatedAt: 50 }
    ];
    eq(TT.Boss.rankDamage(rows).map(function (r) { return r.name; }), ['B', 'C', 'A', 'D'],
       '多い順。同じなら先に到達した人が上');
    eq(rows[0].name, 'A', '元の並びは変えない');
    eq(TT.Boss.rankDamage([]), [], '誰もいなくても落ちない');
  });

  /* ---------------- Ver.7.6 ---------------- */

  test('#171 おまかせ編成 — 最強の10 は色違いも合わせて1枚（Ver.7.6）', function () {
    // 不具合：通常の 最強の10 と色違いが両方入ってしまい、
    // 出来上がったデッキが編成の決まりを満たさず、そのままでは対戦できなかった。
    function auto(owned) { return TT.Profile.autoDeck.call({ data: { cards: owned } }); }
    function tens(deck) {
      return deck.filter(function (id) { return TT.tenKey(id); }).length;
    }
    function ownedExcept(skip) {
      var o = {};
      TT.activeCardIds().forEach(function (id) {
        if (skip.indexOf(id) >= 0) return;
        o[id] = 2;
      });
      return o;
    }

    // 1) 全部持っている人（通常＋色違い3種）
    var all = ownedExcept([]);
    var d1 = auto(all);
    eq(d1.length, 10, '10枚組める');
    eq(tens(d1), 1, '最強の10は色違いと合わせて1枚だけ');
    eq(TT.validateDeck(d1, all).ok, true, '組んだデッキはそのまま対戦できる');

    // 2) 色違いだけ3種持っている人
    var v = ownedExcept(['C019']);
    var d2 = auto(v);
    eq(tens(d2), 1, '色違いどうしでも1枚だけ');
    eq(TT.validateDeck(d2, v).ok, true, '対戦できる');

    // 3) 赤だけ持っている人
    var red = ownedExcept(['C062', 'C063']);
    var d3 = auto(red);
    eq(tens(d3), 1, '通常と赤でも1枚だけ');
    eq(TT.validateDeck(d3, red).ok, true, '対戦できる');

    // 4) 10を1枚も持っていない人（ここは今までどおり）
    var none = ownedExcept(['C019', 'C061', 'C062', 'C063']);
    var d4 = auto(none);
    eq(tens(d4), 0, '持っていなければ0枚');
    eq(TT.validateDeck(d4, none).ok, true, '対戦できる');
  });

  test('#174 ボスバトル — 体力の上限を変えても、与えたダメージは引き継がれる（Ver.7.6）', function () {
    var ev = TT.Boss.EVENTS[0];                         // いまの上限は 100
    var old = { hpMax: 300, hp: 270 };                  // 体力300だった頃の記録（30 削ってある）

    eq(TT.Boss.dealtOf(ev, old), 30, '当時の上限から引いて、30 削ったと読める');
    eq(TT.Boss.hpOf(ev, old), 70, '新しい上限100 から30 を引いて 70。満タンには戻らない');

    // 引き継いだあとも、勝てばそこから続けて減る
    var r = TT.Boss.applyWin(ev, old, null);
    eq([r.hp, r.dealt, r.amount], [69, 31, 1], '70 から1 削れて 69');

    // 一度書き直したあとの記録（dealt を持っている）
    var now = { hpMax: 100, hp: 69, dealt: 31 };
    eq([TT.Boss.dealtOf(ev, now), TT.Boss.hpOf(ev, now)], [31, 69], 'dealt があればそれを使う');

    // すでに新しい上限を超えて削っていたら、倒れた扱い
    var over = { hpMax: 300, hp: 130 };                 // 170 削ってある
    eq(TT.Boss.dealtOf(ev, over), 170, '170 削った記録');
    eq(TT.Boss.hpOf(ev, over), 0, '新しい上限100 を超えているので 0');
    eq(TT.Boss.isDefeated(ev, over), true, '倒れている扱い');
    eq(TT.Boss.applyWin(ev, over, { damage: 5, streak: 1, bestStreak: 1 }).amount, 0,
       '倒れているのでもう削れない');

    // 上限を書いていない記録（ごく初期）は、いまの上限から見た残りとして読む
    eq(TT.Boss.dealtOf(ev, { hp: 80 }), 20, '上限が無ければ今の上限から引く');
    eq(TT.Boss.hpOf(ev, { hp: 80 }), 80, '残り80 のまま');
    eq(TT.Boss.dealtOf(ev, null), 0, '記録が無ければ 0');
    eq(TT.Boss.hpOf(ev, null), ev.hpMax, '記録が無ければ満タン');

    // 上限を下げても上げても、合計ダメージは動かない
    var fake = { id: 'x', name: 'x', lead: 'x', hpMax: 500, startAt: ev.startAt, endAt: ev.endAt };
    eq(TT.Boss.dealtOf(fake, old), 30, '上限を上げても削った量は 30 のまま');
    eq(TT.Boss.hpOf(fake, old), 470, '500 − 30');
  });

  test('#172 ボスバトル — 報酬の決まり（Ver.7.6）', function () {
    var ev = TT.Boss.EVENTS[0];
    var during = ev.startAt + 1, after = ev.endAt + 1;
    var hit = { damage: 7 }, zero = { damage: 0 };

    eq(TT.Boss.rewardState(ev, hit, during), 'notYet', '開催中はまだ受け取れない');
    eq(TT.Boss.rewardState(ev, hit, after), 'ready', '終わったら受け取れる');
    eq(TT.Boss.rewardState(ev, zero, after), 'none', '1も削っていない人にはない');
    eq(TT.Boss.rewardState(ev, null, after), 'none', '挑んでいない人にもない');
    eq(TT.Boss.rewardState(ev, { damage: 7, rewardClaimed: true }, after), 'none', '受け取り済み');

    var got = TT.Boss.rewardFor(ev, hit, after);
    eq([got.diamonds, got.titleId], [7, 't_boss_hunter'], '削ったぶんのダイヤと「ボスハンター」');
    eq(TT.Boss.rewardFor(ev, { damage: 1 }, after).diamonds, 1, '1だけ削った人は1個');
    eq(TT.Boss.rewardFor(ev, hit, during).diamonds, 0, '開催中は0');
    eq(TT.Boss.rewardFor(ev, zero, after).titleId, null, '削っていなければ二つ名もなし');

    // 倒されたら、期間の途中でも「終わり」として受け取れる（Ver.7.6）
    var dead = { hp: 0 }, alive = { hp: 5 };
    eq(TT.Boss.isOver(ev, alive, during), false, '開催中で体力が残っていればまだ');
    eq(TT.Boss.isOver(ev, dead, during), true, '倒されたらそこで終わり');
    eq(TT.Boss.isOver(ev, alive, after), true, '体力が残っていても期間が終われば終わり');
    eq(TT.Boss.rewardState(ev, hit, during, dead), 'ready', '倒したその日に受け取れる');
    eq(TT.Boss.rewardState(ev, hit, during, alive), 'notYet', 'まだ生きていれば待つ');
    eq(TT.Boss.rewardFor(ev, hit, during, dead).diamonds, 7, '倒したときも削ったぶん');
    eq(TT.Boss.rewardState(ev, zero, during, dead), 'none', '削っていない人にはない');
    eq(TT.Boss.rewardState(ev, hit, after), 'ready', '体力を渡さなくても期間切れなら受け取れる');

    var t = TT.Titles.byId(TT.Boss.REWARD_TITLE_ID);
    eq(!!t, true, '二つ名が用意されている');
    eq(t.text, 'ボスハンター', '名前');
    eq(t.price === undefined, true, 'ショップでは売っていない（もらうもの）');
    var shown = TT.Titles.normalize(TT.Boss.REWARD_TITLE_ID);
    eq([shown.text, shown.official], ['ボスハンター', true], '公式＝水色で表示される');
  });

  test('#173 ボスバトル — 報酬は1回だけ受け取れる（保存つき）', async function () {
    var ev = TT.Boss.EVENTS[0];
    TT.BossStore._testLocal = true;
    localStorage.removeItem('theten:boss');
    var store = TT.BossStore.get();
    var me = { uid: 'u1', name: 'ぼく', title: null };
    var other = { uid: 'u2', name: 'きみ', title: null };

    for (var i = 0; i < 3; i++) await store.recordWin(ev.id, ev, me);
    await store.recordWin(ev.id, ev, other);

    eq((await store.myRow(ev.id, me.uid)).damage, 3, '3回勝って3削った');
    eq((await store.claimReward(ev.id, ev, me.uid, ev.startAt + 1)).diamonds, 0,
       '開催中は受け取れない');

    var got = await store.claimReward(ev.id, ev, me.uid, ev.endAt + 1);
    eq([got.diamonds, got.titleId], [3, 't_boss_hunter'], '削った3ぶんのダイヤと二つ名');

    var again = await store.claimReward(ev.id, ev, me.uid, ev.endAt + 1);
    eq([again.diamonds, again.titleId], [0, null], '2回目はもらえない');

    eq((await store.claimReward(ev.id, ev, 'u3', ev.endAt + 1)).diamonds, 0,
       '挑んでいない人はもらえない');
    eq((await store.claimReward(ev.id, ev, other.uid, ev.endAt + 1)).diamonds, 1,
       '他の人は他の人のぶんだけ');
    eq((await store.myRow(ev.id, me.uid)).damage, 3, '受け取ってもダメージの記録は変わらない');

    // 倒しきった場合は、期間の途中でも受け取れる
    localStorage.removeItem('theten:boss');
    var hunter = { uid: 'u9', name: 'とどめ役', title: null };
    for (var k = 0; k < ev.hpMax; k++) await store.recordWin(ev.id, ev, hunter);
    eq(TT.Boss.isDefeated(ev, await store.get(ev.id)), true, 'ボスは倒れた');
    var mid = ev.startAt + 1;
    var win = await store.claimReward(ev.id, ev, hunter.uid, mid);
    eq([win.diamonds, win.titleId], [ev.hpMax, 't_boss_hunter'], '期間中でも倒したら受け取れる');
    eq((await store.claimReward(ev.id, ev, hunter.uid, mid)).diamonds, 0, 'やはり1回だけ');

    TT.BossStore._testLocal = false;
    localStorage.removeItem('theten:boss');
  });

  /* ---------------- カオスマッチ（Ver.8.0） ---------------- */

  /** カオスの1ラウンドを解く小道具。rng は数列、choice は選択の答え */
  async function chaosRound(a, b, opt) {
    opt = opt || {};
    var p1 = TT.createPlayer('A', null, 5), p2 = TT.createPlayer('B', null, 5);
    p1.hand = [a]; p2.hand = [b];
    var st = TT.createMatch(p1, p2);
    st.round = opt.round || 1;
    if (opt.setup) opt.setup(st);
    var i = 0, seq = opt.rng || [];
    var r = await TT.resolveRound(st,
      { p1: { cardId: a, handIndex: 0 }, p2: { cardId: b, handIndex: 0 } },
      {
        log: function () {},
        rng: { next: async function (n) { var v = i < seq.length ? seq[i] : 0; i++; return v % n; } },
        requestChoice: async function () { return typeof opt.choice === 'number' ? opt.choice : 0; }
      });
    return { r: r, st: st };
  }

  test('#175 カオス — 円周のπ は 3 に勝ち 4 に負ける（Ver.8.0）', async function () {
    eq(Math.abs(TT.CARDS.X001.value - Math.PI) < 1e-12, true, '数字は円周率そのもの');
    var a = await chaosRound('X001', 'C006', { round: 3 });     // 最後の3（効果は出ない場面）
    eq([a.r.board.p2.value, a.r.winner], [3, 'p1'], '3 には勝つ');
    var b = await chaosRound('X001', 'C007', { round: 3 });     // 攻撃の4
    eq([b.r.board.p2.value, b.r.winner], [4, 'p2'], '4 には負ける');
    var c = await chaosRound('X001', 'X001', { round: 3 });
    eq(c.r.winner, 'draw', 'π どうしは引き分け');
  });

  test('#176 カオス — 最弱の5 は「最」の次だけ 1e+308（Ver.8.0）', async function () {
    var hit = await chaosRound('X002', 'C013', { setup: function (st) { st.players.p1.lastPlayed = 'C019'; } });
    eq([hit.r.board.p1.value, hit.r.winner], [1e308, 'p1'], '最強の10 の次なら 1e+308');
    var hit2 = await chaosRound('X002', 'C013', { setup: function (st) { st.players.p1.lastPlayed = 'C020'; } });
    eq(hit2.r.board.p1.value, 1e308, '最弱の0 の次でも効く（名前に「最」があればよい）');
    var miss = await chaosRound('X002', 'C013', { setup: function (st) { st.players.p1.lastPlayed = 'C013'; } });
    eq(miss.r.board.p1.value, 5, '普通の7 の次なら 5 のまま');
    var none = await chaosRound('X002', 'C013');
    eq(none.r.board.p1.value, 5, '第1ラウンド（直前が無い）なら 5 のまま');
  });

  test('#177 カオス — 鮫肌の4・運命の6 の出目（Ver.8.0）', async function () {
    // 鮫肌：1つめの乱数が数字、2つめがコイン（0=表 / 1=裏）
    var tails = await chaosRound('X003', 'C020', { rng: [3, 1] });
    eq(tails.r.board.p1.value, 3, '数字は 0〜4 の出目');
    eq(tails.r.board.pointPenalty.p1, 1, '裏ならポイント −1 の印が立つ');
    var heads = await chaosRound('X003', 'C020', { rng: [0, 0] });
    eq([heads.r.board.p1.value, !!heads.r.board.pointPenalty], [0, false], '表なら罰は無い');
    // 0ポイントのときは減らせない（マイナスにしない）
    eq(tails.r.points.p1 >= 0, true, 'ポイントは負にならない');
    // 運命の6：1〜6
    for (var k = 0; k < 6; k++) {
      var f = await chaosRound('X005', 'C013', { rng: [k] });
      eq(f.r.board.p1.value, k + 1, '運命の6：出目 ' + k + ' → ' + (k + 1));
    }
  });

  test('#178 カオス — 破壊の0 と 破滅の0（Ver.8.0）', async function () {
    // 破壊の0 は「このラウンドの勝者」に入る。出した本人とはかぎらない
    var lost = await chaosRound('X004', 'C013');          // 0 vs 7 → 相手の勝ち
    eq(lost.r.winner, 'p2', '数字で負けている');
    eq([lost.r.points.p1, lost.r.points.p2], [0, 5], '勝った相手に入る（勝ちの1 ＋ 破壊の4）');

    var won = await chaosRound('X004', 'C020', {           // 炎属性で 2 vs 0 → 自分の勝ち
      setup: function (st) { st.players.p1.element = 'blaze'; }
    });
    eq(won.r.winner, 'p1', '数字で勝っている');
    eq([won.r.points.p1, won.r.points.p2], [5, 0], '勝った自分に入る');

    var tie = await chaosRound('X004', 'C020');            // 0 vs 0 → 引き分け
    eq(tie.r.winner, 'draw', '引き分け');
    eq([tie.r.points.p1, tie.r.points.p2], [0, 0], '勝者がいないので誰にも入らない');

    var both = await chaosRound('X004', 'X004');
    eq([both.r.winner, both.r.points.p1, both.r.points.p2], ['draw', 0, 0], '破壊の0 どうしも不発');

    eq(tie.st.targetPoints, 4, '先取点はふつう 4');

    var z = await chaosRound('X006', 'C013');
    eq(z.st.targetPoints, TT.CHAOS_TARGET, '破滅の0：先取点が 5 になる');
    eq(TT.CHAOS_TARGET, 5, '5 ポイント先取');

    // 4ポイントでは終わらず、5ポイントで終わる
    var st = TT.createMatch(TT.createPlayer('A'), TT.createPlayer('B'));
    st.targetPoints = 5;
    st.players.p1.points = 4;
    eq(TT.checkEndA(st).over, false, '5 先取なら 4 では終わらない');
    st.players.p1.points = 5;
    eq([TT.checkEndA(st).over, TT.checkEndA(st).winner], [true, 'p1'], '5 で終わる');
    eq(TT.checkEndA(st).reason, '5ポイント先取', '理由の文言も 5 になる');
  });

  test('#179 カオス — 選択のN はトラッシュのカードになる（Ver.8.0）', async function () {
    var got = await chaosRound('X007', 'C013', {
      setup: function (st) { st.players.p1.trash = ['C019']; }
    });
    eq([got.r.board.p1.cardId, got.r.board.p1.value], ['C019', 10], '最強の10 になった');
    eq(got.r.winner, 'p1', 'なった姿で勝敗が決まる');

    // 効果まで引き継ぐ（刺客の1 になれば、相手の 9 を討ち取れる）
    var killer = await chaosRound('X007', 'C017', {        // 相手は 王者の9
      setup: function (st) { st.players.p1.trash = ['C001']; }   // 刺客の1
    });
    eq([killer.r.board.p1.cardId, killer.r.winner], ['C001', 'p1'], '刺客の1 の効果まで働く');

    var empty = await chaosRound('X007', 'C013');
    eq([empty.r.board.p1.cardId, empty.r.board.p1.value], ['X007', 0], 'トラッシュが空なら 0 のまま');
  });

  test('#180 カオス — 炎属性と伝染病（Ver.8.0）', async function () {
    var w = await chaosRound('X008', 'C013');
    eq(w.st.players.p1.elementPending, 'blaze', 'まとうのは次のラウンドから');
    eq(w.st.players.p1.element, null, 'まとったラウンドはまだ効かない');

    var lit = await chaosRound('C013', 'C013', {
      setup: function (st) { st.players.p1.element = 'blaze'; }
    });
    eq(lit.r.board.p1.value, 9, '炎属性：普通の7 が 9 になる（+2）');

    var fire = await chaosRound('C013', 'C013', {
      setup: function (st) { st.players.p1.element = 'fire'; }
    });
    eq(fire.r.board.p1.value, 8, '火属性は +1 のまま（炎とは別物）');

    // 伝染の0 は相手にかける
    var inf = await chaosRound('X011', 'C013');
    eq(inf.st.players.p2.elementPending, 'plague', '相手が伝染病になる');

    // 伝染病：毎ラウンド手札の1枚が 最弱の0 になる
    var st = TT.createMatch(TT.createPlayer('A'), TT.createPlayer('B'));
    st.players.p2.element = 'plague';
    st.players.p2.hand = ['C019', 'C017', 'C013'];
    var ch = await TT.spreadPlague(st, { rng: { next: async function () { return 1; } } });
    eq(st.players.p2.hand[1], 'C020', '選ばれた1枚が 最弱の0 になる');
    eq([ch.length, ch[0].was], [1, 'C017'], '何が変わったかを返す');
    eq(st.players.p1.hand.length, 0, 'かかっていない側は変わらない');

    // 全部 最弱の0 になっていれば、もう何も起きない（乱数も引かない）
    st.players.p2.hand = ['C020', 'C020'];
    var none = await TT.spreadPlague(st, {
      rng: { next: async function () { throw new Error('乱数を引いてはいけない'); } }
    });
    eq(none.length, 0, '変えるものが無ければ何もしない');
  });

  test('#181 カオス — 中心の0・進化の0・連打の0（Ver.8.0）', async function () {
    var mid = await chaosRound('X012', 'C019', { round: 2 });   // 相手は 最強の10
    eq(mid.r.winner, 'draw', '中心の0：勝敗は無効');
    eq([mid.r.points.p1, mid.r.points.p2], [0, 0], 'ポイントは両者とも入らない');
    eq([mid.r.returnToHand, mid.r.voidRound], [true, true], 'カードは手札に戻る');
    // 忠誠の6 と違って「次は出せない」縛りが付かない（続けて使える）
    eq((mid.st.players.p1.nextEffects.locked || []).indexOf('X012'), -1, '次のラウンドも出せる');

    var evo = await chaosRound('X013', 'C013', { round: 7 });
    eq(evo.r.board.p1.value, 7, '進化の0：7ラウンド目なら 7');
    var evo1 = await chaosRound('X013', 'C020', { round: 1 });
    eq(evo1.r.board.p1.value, 1, '1ラウンド目なら 1');

    var tap = await chaosRound('X009', 'C013', { choice: 12 });
    eq(tap.r.board.p1.value, 12, '連打の0：12回たたけば 12');
    var tapMax = await chaosRound('X009', 'C013', { choice: 999 });
    eq(tapMax.r.board.p1.value, TT.TAP_MAX, '上限を超えても ' + TT.TAP_MAX + ' で止まる');
  });

  test('#182 カオス — 復活の0・kaitoの1（Ver.8.0）', async function () {
    var rev = await chaosRound('X010', 'C013', {
      setup: function (st) { st.players.p1.trash = ['C001', 'C002', 'C003']; }
    });
    eq(rev.st.players.p1.trash.length, 0, '復活の0：トラッシュが空になる');
    eq(rev.st.players.p1.hand.length, 3, '3枚とも手札に戻る');

    var k = await chaosRound('X015', 'C013', {
      setup: function (st) {
        st.players.p1.trash = ['C001', 'C002'];
        st.players.p2.trash = ['C003'];
      }
    });
    eq([k.st.players.p1.trash.length, k.st.players.p2.trash.length], [0, 0], 'kaitoの1：両者とも空に');
    eq([k.st.players.p1.deckCount, k.st.players.p2.deckCount], [7, 6], '戻ったぶんだけ山札が増える');
  });

  test('#183 カオス — moonの1・かなたの1・おふとんの1（Ver.8.0）', async function () {
    var m = await chaosRound('X016', 'C013');
    eq(m.r.sideEffects.length, 1, 'moonの1：働きかけが1件');
    eq([m.r.sideEffects[0].type, m.r.sideEffects[0].target], ['openUrl', 'p2'], '相手の画面に向けて開く');
    eq(m.r.sideEffects[0].url, TT.MOON_URL, '開き先');

    var kn = await chaosRound('X017', 'C013');
    eq([kn.r.sideEffects[0].type, kn.r.sideEffects[0].target], ['rename', 'p2'], 'かなたの1：相手の名前を変える');
    eq(kn.r.sideEffects[0].name, TT.KANATA_NAME, '変える先の名前');
    eq(kn.st.players.p2.name, TT.KANATA_NAME, '対戦中の表示もすぐ変わる');

    var o = await chaosRound('X014', 'C013');
    eq(o.st.players.p1.forceDraw, true, 'おふとんの1：強制引き分けの印が立つ');
    eq(o.st.players.p2.forceDraw, false, '相手には付かない');
  });

  test('#184 カオス — デッキの決まりは通常と別（Ver.8.0）', function () {
    var C = { chaos: true };
    // 0 のカードばかりでも、同じカードが2枚までなら通る
    var zeros = ['X004', 'X004', 'X006', 'X006', 'X010', 'X010', 'X012', 'X012', 'X013', 'X013'];
    eq(TT.validateDeck(zeros, {}, C).ok, true, 'カオス：0 が10枚でも通る');
    eq(TT.validateDeck(zeros, {}, {}).ok, false, '通常：同じ数字が3枚以上あるので通らない');

    var three = ['X004', 'X004', 'X004', 'X006', 'X006', 'X010', 'X010', 'X012', 'X012', 'X013'];
    eq(TT.validateDeck(three, {}, C).ok, false, 'カオス：同じカード3枚は通らない');

    var twoTens = ['C019', 'C061', 'X004', 'X004', 'X006', 'X006', 'X010', 'X010', 'X012', 'X012'];
    eq(TT.validateDeck(twoTens, { C019: 1, C061: 1 }, C).ok, false, 'カオスでも 最強の10 は1枚まで');

    // カオス専用カードは持っていなくても使える。通常カードは持っている必要がある
    var mixed = ['C019', 'X004', 'X004', 'X006', 'X006', 'X010', 'X010', 'X012', 'X012', 'X013'];
    eq(TT.validateDeck(mixed, {}, C).ok, false, '持っていない通常カードは入れられない');
    eq(TT.validateDeck(mixed, { C019: 1 }, C).ok, true, '持っていれば通る');

    // 逆向き：カオス専用カードはふつうのデッキに入らない
    var intrude = ['X004', 'C001', 'C001', 'C003', 'C003', 'C005', 'C005', 'C007', 'C007', 'C013'];
    var v = TT.validateDeck(intrude, null, {});
    eq(v.ok, false, '通常：カオス専用カードは弾く');
    eq(/カオス専用カード/.test(v.errors.join('')), true, '理由もそう言う');

    // カオス専用カードは、ふつうの遊びのどこにも出てこない
    eq(TT.activeCardIds().filter(function (id) { return TT.isChaosCard(id); }).length, 0,
       'パックからも出ないし、カード鑑賞にも出ない');
    eq(TT.CHAOS_IDS.length, 17, 'カオス専用カードは17種');
    eq(TT.CHAOS_IDS.every(function (id) { return TT.isChaosCard(id); }), true, 'すべてカオス印がある');
  });

  test('#186 シーズン — 月ごとの切り替え・レートの持ち越し・パスの報酬（Ver.8.7）', async function () {
    var S = TT.Season;
    // 日本時間で月が決まる（UTC 11/30 15:00 は日本の 12/1 0:00）
    eq(S.idOf(Date.UTC(2026, 10, 30, 14, 59)), '2026-11', '日本時間の 11/30 23:59 は11月');
    eq(S.idOf(Date.UTC(2026, 10, 30, 15, 0)), '2026-12', '日本時間の 12/1 0:00 は12月');
    eq(S.numberOf('2026-12'), 1, '2026年12月がシーズン1');
    eq(S.numberOf('2027-01'), 2, '年をまたいでも数える');
    eq(S.endsAt('2026-12'), Date.UTC(2026, 11, 31, 15, 0), '終わりは1月1日 0:00 日本時間');
    eq(S.field('2026-12'), 'sr_202612', 'ランキングの欄');
    eq(S.softReset(2100), 1800, '1500 との差を半分に');
    eq(S.softReset(1400), 1400, '1500 以下はそのまま');
    eq(S.xpFor('ranked', 'win', true), 40, 'ランク勝ち');
    eq(S.xpFor('cpu', 'lose', false), 10, 'CPU 負け');

    // 保存の流れ（手元の保存先を使わず、仮の入れ物で）
    var saved = null;
    var mem = { load: async function () { return saved; }, save: async function (d) { saved = JSON.parse(JSON.stringify(d)); }, now: async function () { return Date.UTC(2026, 11, 10); } };
    await TT.Profile.init(mem);
    var d = TT.Profile.data;
    eq(d.season, '2026-12', 'はじめは今のシーズン');
    d.rating = 1500;
    await TT.Profile.recordResult('win', 'ranked', 1500, {});
    eq(typeof d.sr_202612, 'number', 'ランクマッチでシーズンの欄に載る');
    eq(d.seasonWins, 1, 'シーズンの勝ち');
    d.rating = 1960; d.seasonPeak = 1960;               // ゴールド3
    TT.Profile.gainPassXp(350);                          // Lv.3
    eq(TT.Profile.passState().level, 3, 'パスのレベル');
    eq(TT.Profile.passState().claimable, 3, '無料の3つが受け取れる');
    var dia = d.diamonds;
    var end = TT.Profile.rolloverSeason(Date.UTC(2027, 0, 5));
    eq(end.endGift, 50, 'ゴールドの終了報酬');
    eq(end.passDiamonds, 9, '受け取り忘れた無料報酬（3×3）');
    eq(d.diamonds, dia + 59, 'ダイヤが入る');
    eq(d.rating, 1730, 'レートは差の半分');
    eq(d.season, '2027-01', '次のシーズン');
    eq(d.passXp, 0, 'パスは 0 から');
    eq(d.seasonHistory.length, 1, '記録が残る');
    eq(TT.Profile.rolloverSeason(Date.UTC(2027, 0, 6)), null, '同じ月ではもう切り替えない');

    // プレミアム
    d.diamonds = 100;
    await TT.Profile.buyPassPremium();
    eq(d.passPremium, true, 'プレミアムを買える');
    TT.Profile.gainPassXp(9999);
    var got = await TT.Profile.claimPassAll();
    eq(got.diamonds, 16 * 3 + 4 * 10 + 20 * 7, '20レベル分の報酬');
    eq(TT.Profile.hasTitle('t_season_pass'), true, '最後に二つ名');
  });

  test('#187 二つ名の追加 — ミッションの報酬がすべて実在し、ショップに並ぶ（Ver.8.8）', function () {
    var ms = TT.Profile.missionState();
    ms.normal.forEach(function (x) {
      if (!x.def.rewardTitle) return;
      var t = TT.Titles.normalize({ id: x.def.rewardTitle });
      eq(!!(t && t.official), true, x.def.id + ' の二つ名がある');
    });
    eq(TT.Titles.normalize({ id: 't_legend' }).text, '伝説のプレイヤー', 'ショップの新しい二つ名');
    eq(TT.Titles.normalize({ id: 't_tourney_champ' }).text, '大会王者', 'ミッションの新しい二つ名');
  });

  test('#188 フレンドマッチの制限時間 — 決めた秒数を使い、無ければ 30 秒（Ver.8.9）', function () {
    if (!TT.MatchRunner) return;   // 対戦の仕組みを読み込まない環境では見ない
    eq(new TT.MatchRunner({ transport: { mySeat: 'p1' }, selectMs: 10000 }).selectMs, 10000, '10 秒にできる');
    eq(new TT.MatchRunner({ transport: { mySeat: 'p1' } }).selectMs, TT.SELECT_MS, 'ふだんは 30 秒');
  });

  test('#189 ショップの二つ名は値段の安い順に自動で並ぶ（Ver.8.10）', function () {
    var ps = TT.Titles.SHOP.map(function (t) { return t.price; });
    for (var i = 1; i < ps.length; i++) eq(ps[i - 1] <= ps[i], true, i + ' 番目が前より安くない');
  });

  test('#190 チュートリアル — ページがあり、最後のページから練習へ進める（Ver.8.10）', function () {
    if (!TT.Tutorial) return;   // 画面の部品を読み込まない環境では見ない
    var ps = TT.Tutorial.PAGES;
    eq(ps.length >= 5, true, 'ページが少なすぎる');
    eq(!!ps[ps.length - 1].last, true, '最後のページに last の印がない');
    ps.forEach(function (p, i) { eq(!!(p.title && p.lines && p.lines.length), true, (i + 1) + ' ページ目に題か文がない'); });
  });

  test('#191 シーズンの順位のバッジとダイヤ（Ver.8.10）', async function () {
    var S = TT.Season;
    eq(S.END_REWARD.master, 150, 'マスターの報酬');
    eq(S.placeOf(1).diamonds, 300); eq(S.placeOf(3).diamonds, 150); eq(S.placeOf(7).key, 't10');
    eq(S.placeOf(100).key, 't100'); eq(S.placeOf(101), null, '101位はなし');
    var b = S.placeBadge('2026-12', 1);
    eq(b.id, 'p1_202612'); eq(b.text, 'S1 1位'); eq(S.placeKindOf(b.id), '1');
    eq(TT.Titles.normalize(b).place, '1', '二つ名として色が付く');
    eq(S.placeKindOf('g_abc'), null);
    // 受け取り：上に4人 → 5位（TOP10）。2回目はもらえない
    var P = TT.Profile, saved = P.data, commit = P.commit;
    P.data = { diamonds: 0, titles: [], seasonHistory: [{ season: '2026-12', matches: 3 }], sr_202612: 1900 };
    P.commit = async function () {};
    try {
      var got = await P.claimSeasonPlace(async function () { return 4; });
      eq(got.position, 5); eq(P.data.diamonds, 100); eq(P.data.titles[0].id, 'pt10_202612');
      eq(await P.claimSeasonPlace(async function () { return 0; }), null, '2回目');
      eq(P.data.diamonds, 100);
    } finally { P.data = saved; P.commit = commit; }
  });

  test('#192 シーズンのランクの二つ名（Ver.8.11）', function () {
    var S = TT.Season, P = TT.Profile, saved = P.data;
    eq(S.rankTitle('2026-12', 1500).text, 'S1 ブロンズ');
    eq(S.rankTitle('2027-01', 2100).id, 'rmaster_202701');
    eq(S.rankTierOf('rgold_202612'), 'gold'); eq(S.rankTierOf('p1_202612'), null);
    P.data = { titles: [], seasonHistory: [
      { season: '2026-12', matches: 3, peak: 1960, rating: 1800 },   // 最高ランクで決まる
      { season: '2027-01', matches: 0, peak: 1730, rating: 1730 }    // 遊んでいないシーズンはなし
    ] };
    try {
      eq(P.grantRankTitles().length, 1);
      eq(P.data.titles[0].id, 'rgold_202612');
      eq(TT.Titles.normalize(P.data.titles[0]).text, 'S1 ゴールド');
      eq(P.grantRankTitles().length, 0, '2回目はなし');
      eq(P.data.titles.length, 1);
    } finally { P.data = saved; }
  });

  async function runTests(report) {
    var out = [], pass = 0, fail = 0;
    for (var i = 0; i < CASES.length; i++) {
      var c = CASES[i];
      try {
        await c.fn();
        pass++; out.push({ ok: true, name: c.name });
        if (report) report(true, c.name, '');
      } catch (e) {
        fail++; out.push({ ok: false, name: c.name, error: e.message });
        if (report) report(false, c.name, e.message);
      }
    }
    return { pass: pass, fail: fail, results: out };
  }

  TT.runTests = runTests;
  TT.testCases = CASES;

})(typeof window !== 'undefined' ? window : globalThis);
