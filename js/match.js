/* THE TEN — マッチ進行（仕様書 6.2 のステップ1〜8）
 *
 * MatchRunner がラウンドの流れを回し、
 *   - 相手が何を出したか
 *   - 効果の選択結果
 *   - 山札から公開されたカード
 * の3つを transport 経由で取得する。transport を差し替えるとオンライン対戦になる。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var SELECT_MS = 30000;
  var CHOICE_MS = 10000;

  /* ================================================================== *
   * MatchRunner
   * ================================================================== */

  var ABORTED = { aborted: true };

  function MatchRunner(opts) {
    this.transport = opts.transport;
    this.mySeat = opts.transport.mySeat;
    this.mode = opts.mode || 'cpu';
    this.ui = opts.ui || {};
    this.state = null;
    this.aborted = false;
    this._abortWaiters = [];
    this._lastProgress = Date.now();
    this._watchdog = null;
    // カードを選ぶ制限時間（Ver.8.9）。フレンドマッチでは決められる。ほかは 30 秒
    this.selectMs = opts.selectMs || SELECT_MS;
  }

  /* ---------------- 進みが止まったときの保険（Ver.5.2） ----------------
   * 相手を待つ通信にはすべて制限時間があるが、自分の端末の中で止まったとき
   * （演出が終わらない、画面が凍る等）は、誰も待ちを解いてくれない。
   * その場合ここで打ち切る。何も進まないまま STALL_MS を過ぎたら中断し、
   * 投了と同じ道を通って「負け」として記録し、結果画面まで進む。
   * 相手の端末では先に「相手が切断」と出ているので、勝敗の見え方も食い違わない。
   *
   * 正しく動いていても、考える時間（30秒）＋相手のコミット待ち（35秒）で
   * 60秒ほど何も起きないことがあるので、それより十分長くとる。 */
  var STALL_MS = 90000;
  // 相手のいる対戦だけを見張る。CPU戦（練習・タワー・連勝）は、止まっても困るのは
  // 自分だけで、投了で抜けられる。裏に回したタブから戻ったときに、練習が勝手に
  // 負けで終わってしまうほうが困るので掛けない。
  var WATCHED_MODES = { free: 1, ranked: 1, friend: 1 };

  MatchRunner.prototype.markProgress = function () { this._lastProgress = Date.now(); };

  MatchRunner.prototype.startWatchdog = function () {
    var self = this;
    this.markProgress();
    if (!WATCHED_MODES[this.mode]) return;
    this._watchdog = setInterval(function () {
      if (self.aborted || (self.state && self.state.finished)) return;
      // 制限時間を長くしたフレンドマッチでは、そのぶん待つ
      if (Date.now() - self._lastProgress > Math.max(STALL_MS, self.selectMs * 2 + 30000)) {
        self.abort('通信が滞ったため、この対戦を打ち切りました');
      }
    }, 2000);
  };

  MatchRunner.prototype.stopWatchdog = function () {
    if (this._watchdog) { clearInterval(this._watchdog); this._watchdog = null; }
  };

  /** 中断の合図。await 中の待ちをその場で解く。 */
  MatchRunner.prototype.abort = function (reason) {
    if (this.aborted) return;
    this.aborted = true;
    this._abortReason = reason || '中断しました';
    var ws = this._abortWaiters;
    this._abortWaiters = [];
    for (var i = 0; i < ws.length; i++) ws[i](ABORTED);
  };

  /**
   * 中断されるまで解決しない Promise。
   * 入力待ちはこれと race させる。フラグを見るだけだと、
   * 投了してもカードを選ぶまで待ちが解けない。
   */
  MatchRunner.prototype.untilAbort = function () {
    var self = this;
    return new Promise(function (resolve) {
      if (self.aborted) return resolve(ABORTED);
      self._abortWaiters.push(resolve);
    });
  };

  /** 中断されうる待ち */
  MatchRunner.prototype.race = function (promise) {
    return Promise.race([Promise.resolve(promise), this.untilAbort()]);
  };

  /** 中断によって内側から投げられた例外だけを飲み込む */
  MatchRunner.prototype.guard = function (promise) {
    var self = this;
    return promise.catch(function (e) {
      if (self.aborted && e && e.message === '__aborted__') return null;
      throw e;
    });
  };

  /** 待ちに上限を付ける。時間内に終わらなければ、待つのをやめて先へ進む */
  MatchRunner.prototype.settleWithin = function (promise, ms) {
    return Promise.race([
      Promise.resolve(promise).catch(function () { return null; }),
      new Promise(function (r) { setTimeout(function () { r(null); }, ms); })
    ]);
  };

  MatchRunner.prototype.start = async function (myDeck) {
    var t = this.transport;
    // 見張りは準備の段階から掛ける。相手の手札を待つところで止まることもある
    this.startWatchdog();
    try {
      return await this.run(t, myDeck);
    } finally {
      this.stopWatchdog();
    }
  };

  MatchRunner.prototype.run = async function (t, myDeck) {
    var init = await this.race(t.start(myDeck.slice()));
    if (this.aborted || !init) return null;

    var p1 = TT.createPlayer(init.names.p1, init.decks.p1, init.deckCounts.p1);
    var p2 = TT.createPlayer(init.names.p2, init.decks.p2, init.deckCounts.p2);
    // 二つ名（Ver.4.0）。表示のためだけで、勝敗の計算には一切使わない
    p1.title = (init.titles && init.titles.p1) || null;
    p2.title = (init.titles && init.titles.p2) || null;
    // レート（Ver.4.2）。これも表示のためだけ
    p1.rating = init.ratings && typeof init.ratings.p1 === 'number' ? init.ratings.p1 : null;
    p2.rating = init.ratings && typeof init.ratings.p2 === 'number' ? init.ratings.p2 : null;
    var st = TT.createMatch(p1, p2);
    st.players.p1.hand = init.hands.p1.slice();
    st.players.p2.hand = init.hands.p2.slice();

    // プログラム（Ver.3.0）。中身は持ち主のクライアントだけが知る。
    // 相手には「持っているかどうか」だけが伝わる。
    TT.SEATS.forEach(function (s) {
      st.players[s].program = (init.programs && init.programs[s]) || null;
      st.players[s].hasProgram = !!(init.hasProgram && init.hasProgram[s]);
    });
    this.state = st;
    if (t.bindState) t.bindState(st);

    emit(this.ui.onMatchStart, st, this.mySeat);

    while (!st.finished && !this.aborted) {
      await this.playRound();
    }
    if (this.aborted && !st.finished) {
      st.finished = true;
      st.result = { winner: null, reason: this._abortReason };
    }
    /* おふとんの1（Ver.8.0 カオス）。使った人が勝っていたら、その勝ちを取り消す。
       勝敗が決まったあとに効くので、決まりかたは問わない（先取でも時間切れでも）。 */
    if (st.result && st.result.winner && st.result.winner !== 'draw'
        && st.players[st.result.winner] && st.players[st.result.winner].forceDraw) {
      st.result = { winner: 'draw', reason: 'おふとんの1：勝ちを取り消して引き分け' };
      emit(this.ui.onLog, 'おふとんの1：勝ったので、この試合は引き分けになった', { phase: 4 });
    }
    // 終わりの知らせは相手への気づかい。ここで通信が詰まっても、
    // 自分の結果画面が出ないままになってはいけないので上限を付ける
    await this.settleWithin(t.finish(st.result), 5000);
    emit(this.ui.onFinish, st.result, st);
    return st.result;
  };

  MatchRunner.prototype.playRound = async function () {
    var st = this.state, t = this.transport, ui = this.ui, self = this;
    var roundNo = st.round;
    emit(ui.onRoundStart, roundNo, st);

    /* --- ステップ1〜2: 選択とコミットメント公開 --- */
    var myLegal = TT.legalIndices(st, this.mySeat);
    if (myLegal.length === 0) {           // 保険。通常は終了判定Bで先に止まる
      st.finished = true;
      st.result = { winner: TT.other(this.mySeat), reason: '出せるカードがない' };
      return;
    }

    this.markProgress();
    var deadline = Date.now() + this.selectMs;
    var myIndex = await this.race(
      ui.onSelectCard ? ui.onSelectCard(myLegal, deadline, st) : myLegal[0]
    );
    if (this.aborted) return;
    if (myLegal.indexOf(myIndex) < 0) myIndex = myLegal[Math.floor(Math.random() * myLegal.length)];

    var exchange;
    try {
      this.markProgress();
      exchange = await this.race(t.exchangeCards(roundNo, st.players[this.mySeat].hand[myIndex]));
      if (this.aborted) return;
      this.markProgress();
    } catch (e) {
      st.finished = true;
      st.result = { winner: TT.other(this.mySeat), reason: e.message || '通信エラー' };
      return;
    }
    if (this.aborted) return;

    // 検証失敗（ハッシュ不一致・リビール未提出）はその場で敗北（仕様書 12.3 手順5 / 12.4）
    if (exchange.foul) {
      st.finished = true;
      st.result = { winner: TT.other(exchange.foul.seat), reason: exchange.foul.reason };
      return;
    }

    var rng = await TT.makeDetRng(exchange.nonces.p1, exchange.nonces.p2, roundNo);

    /* --- フェーズ1の再検証（仕様書 7.3） --- */
    var plays = {};
    for (var i = 0; i < TT.SEATS.length; i++) {
      var seat = TT.SEATS[i];
      var cardId = exchange.cards[seat];
      var hand = st.players[seat].hand;
      var idx = hand.indexOf(cardId);
      var ok = idx >= 0 && TT.canPlay(st, seat, cardId, hand.length);
      if (!ok) {
        var legal = TT.legalIndices(st, seat);
        if (legal.length === 0) {
          st.finished = true;
          st.result = { winner: TT.other(seat), reason: '不正なカードが提出され、合法な代替もない' };
          return;
        }
        var pos = await rng.next(legal.length);
        idx = legal[pos];
        cardId = hand[idx];
        emit(ui.onLog, '不正なカードが提出されたため、' + TT.CARDS[cardId].name + ' を出したものとして扱う', { seat: seat });
      }
      plays[seat] = { cardId: cardId, handIndex: idx };
    }

    // 演出も中断できるようにしておく。ここを待ちきりにすると、演出が終わらないとき
    // 投了も見張りも効かず、その端末は永久に止まる
    await this.race(emit(ui.onReveal, plays, st));
    if (this.aborted) return;
    this.markProgress();

    /* --- ステップ3: 効果解決 --- */
    var revealSeq = { n: 0 };
    var result = await this.race(this.guard(TT.resolveRound(st, plays, {
      rng: rng,
      log: function (msg, meta) { self.markProgress(); emit(ui.onLog, msg, meta || {}); },
      onPhase: function (n, board) { self.markProgress(); return emit(ui.onPhase, n, board, st); },
      // コイン（Ver.4.0）。画面のアニメーションを待ってから次へ進む
      onCoin: function (seat, heads, info) { self.markProgress(); return emit(ui.onCoin, seat, heads, info, st); },

      // 透視の2。持ち主のクライアントにだけ中身が渡る（相手の山札は null）。
      // ゲーム状態も乱数も動かさないので、両者の進行がずれることはない。
      peekDeck: function (seat, cards, count) { emit(ui.onPeekDeck, seat, cards, count, st); },

      requestChoice: async function (req) {
        self.markProgress();
        var localChooser = req.chooser === self.mySeat;
        var dl = Date.now() + CHOICE_MS;
        if (!localChooser) emit(ui.onWaitChoice, req, dl, st);
        var picked = await self.race(t.exchangeChoice({
          roundNo: roundNo, key: req.key, chooser: req.chooser, req: req,
          deadline: dl, rng: rng,
          decide: function () {
            if (localChooser && ui.onChoice) return self.race(ui.onChoice(req, dl, st));
            return null;   // 相手の選択、または UI がない場合
          }
        }));
        if (self.aborted) throw new Error('__aborted__');
        if (!localChooser) emit(ui.onWaitChoiceEnd, req, picked, st);
        return picked;
      },

      revealFromDeck: async function (seat) {
        revealSeq.n += 1;
        return await t.revealDeckTop(roundNo, 'rv' + revealSeq.n, seat);
      },

      revealProgram: async function (seat) {
        return await t.revealProgram(roundNo, seat);
      },

      returnToDeck: async function (seat, cardId) {
        await t.returnToDeck(seat, cardId);
      }
    })));
    if (this.aborted) return;
    this.markProgress();

    /* --- 直前に出したカードを覚える（最弱の5。Ver.8.0 カオス） --- *
     * 「変身」する前の、実際に出したカードを覚える。 */
    TT.SEATS.forEach(function (s) { st.players[s].lastPlayed = plays[s].cardId; });

    /* --- ステップ4: ポイント加算 --- */
    var agreed = await t.confirmResult(roundNo, { winner: result.winner, points: result.points });
    if (result.voidRound) emit(ui.onLog, '中心の0：このラウンドは無かったことになった', { phase: 4 });
    if (agreed.voided) {
      result.points = { p1: 0, p2: 0 };
      result.voided = true;
      emit(ui.onLog, '両者の解決結果が一致しなかったため、このラウンドを無効にした', { phase: 4 });
    }
    st.players.p1.points += result.points.p1;
    st.players.p2.points += result.points.p2;
    await emit(ui.onResolved, result, st);


    /* --- 相手の画面への働きかけ（Ver.8.0 カオス） --- *
     * moonの1 は相手の画面に YouTube を開き、かなたの1 は相手の名前を変える。
     * 相手の端末のデータは誰も書き換えられないので、「自分が狙われたもの」を
     * それぞれの端末が自分で適用する。 */
    if (result.sideEffects && result.sideEffects.length) {
      for (var si = 0; si < result.sideEffects.length; si++) {
        var fx = result.sideEffects[si];
        if (fx.target !== this.mySeat) continue;          // 自分が狙われたものだけ
        emit(ui.onSideEffect, fx, st);
      }
    }

    /* --- 恐怖の8：ラウンドではなくマッチそのものの敗北（Ver.2.0） --- */
    if (result.instantLoss && result.instantLoss.length) {
      st.finished = true;
      var losers = result.instantLoss;
      st.result = losers.length === 2
        ? { winner: 'draw', reason: '恐怖の8：両者が敗北' }
        : { winner: TT.other(losers[0]), reason: '恐怖の8：相手の確定値が10' };
      return;
    }

    /* --- ステップ5: 終了判定A --- */
    var endA = TT.checkEndA(st);
    if (endA.over) {
      st.finished = true;
      st.result = { winner: endA.winner, reason: endA.reason };
      return;
    }

    /* --- ステップ6: トラッシュ --- *
     * 忠誠の6 が出たラウンドは、捨てずに両者の手札へ戻す（Ver.4.2）。 */
    var toDeck = TT.settlePlayedCards(st, plays, result);
    if (result.returnToHand) emit(ui.onLog, '忠誠の6：両者のカードを手札に戻した', { phase: 4 });
    // 返却の6（Ver.5.0）。山札は持ち主の端末にしかないので、通信を通して一番下に戻す
    for (var ti = 0; ti < toDeck.length; ti++) {
      var ts = toDeck[ti];
      await this.transport.returnToDeck(ts, plays[ts].cardId, 'bottom');
      st.players[ts].deckCount += 1;
      emit(ui.onLog, '返却の6：山札の一番下に戻した', { seat: ts, phase: 4 });
    }

    /* --- ステップ7: ドロー --- */
    var drawn = await TT.drawStep(st, {
      revealFromDeck: async function (seat) {
        revealSeq.n += 1;
        return await t.revealDeckTop(roundNo, 'rv' + revealSeq.n, seat);
      }
    });
    if (this.aborted) return;
    await emit(ui.onDraw, drawn, st);

    /* --- 伝染病（Ver.8.0 カオス）。ドローのあとに1枚が 最弱の0 になる --- */
    var infected = await TT.spreadPlague(st, { rng: rng });
    infected.forEach(function (x) {
      emit(ui.onLog, '伝染病：手札の ' + TT.CARDS[x.was].name + ' が 最弱の0 になった',
        { seat: x.seat, phase: 4 });
    });

    /* --- 消去の5 で消される属性は、ここで消す（Ver.5.0） --- *
     * ドローのあとに消すので、消されたラウンドのあいだは効果が残る
     * （草属性なら、そのラウンドのドローも2枚のまま）。 */
    var elChanges = TT.clearMarkedElements(st);
    elChanges.forEach(function (c) {
      emit(ui.onLog, c.kind ? TT.ELEMENTS[c.kind].label + 'が効き始めた' : '属性が消えた',
        { seat: c.seat, phase: 4 });
    });

    /* --- 持ち越し制限の切り替え。次ラウンドの合法手に効く（Ver.2.0） --- */
    TT.rotateEffects(st);

    /* --- ステップ8: 終了判定B --- */
    var endB = TT.checkEndB(st);
    if (endB.over) {
      st.finished = true;
      st.result = { winner: endB.winner, reason: endB.reason };
      return;
    }

    st.round += 1;
  };

  function emit(fn) {
    if (typeof fn !== 'function') return;
    try { return fn.apply(null, Array.prototype.slice.call(arguments, 1)); }
    catch (e) { console.error(e); }
  }

  /* ================================================================== *
   * ローカル（CPU）トランスポート
   * ------------------------------------------------------------------
   * 相手の思考をこちらで回すだけなので通信はしない。
   * ただしコミットメント・決定論的乱数の経路はオンラインと同じものを通す。
   * ================================================================== */

  function LocalTransport(opts) {
    this.mySeat = opts.mySeat || 'p1';
    this.foeSeat = TT.other(this.mySeat);
    this.matchId = 'local-' + Date.now();
    this.myName = opts.myName || 'あなた';
    this.foeName = opts.foeName || 'CPU';
    this.myTitle = opts.myTitle || null;       // Ver.4.0
    this.foeTitle = opts.foeTitle || null;
    this.level = opts.level || 'normal';
    this.foeDeck = opts.foeDeck || TT.ai.buildDeck();
    this.state = null;      // MatchRunner が持つ state への参照
    this.thinkMs = opts.thinkMs != null ? opts.thinkMs : 650;
  }

  LocalTransport.prototype.bindState = function (st) { this.state = st; };

  LocalTransport.prototype.start = async function (myDeck) {
    var mine = TT.splitProgram(myDeck);
    var theirs = TT.splitProgram(this.foeDeck);
    var my = TT.shuffle(mine.rest);
    var foe = TT.shuffle(theirs.rest);
    var myHand = my.splice(0, 5), foeHand = foe.splice(0, 5);
    var decks = {}, hands = {}, counts = {}, names = {}, programs = {}, has = {};
    decks[this.mySeat] = my;      hands[this.mySeat] = myHand;   counts[this.mySeat] = my.length;
    decks[this.foeSeat] = foe;    hands[this.foeSeat] = foeHand; counts[this.foeSeat] = foe.length;
    names[this.mySeat] = this.myName; names[this.foeSeat] = this.foeName;
    programs[this.mySeat] = mine.program;  has[this.mySeat] = !!mine.program;
    programs[this.foeSeat] = theirs.program; has[this.foeSeat] = !!theirs.program;
    var titles = {};
    titles[this.mySeat] = this.myTitle; titles[this.foeSeat] = this.foeTitle;
    return { decks: decks, hands: hands, deckCounts: counts, names: names, titles: titles,
             programs: programs, hasProgram: has };
  };

  LocalTransport.prototype.revealProgram = async function (roundNo, seat) {
    return this.state ? this.state.players[seat].program : null;
  };

  LocalTransport.prototype.exchangeCards = async function (roundNo, myCardId) {
    var st = this.state;
    await sleep(this.thinkMs);
    var idx = await TT.ai.chooseCard(st, this.foeSeat, this.level);
    if (idx < 0) idx = 0;
    var foeCard = st.players[this.foeSeat].hand[idx];
    var cards = {}; cards[this.mySeat] = myCardId; cards[this.foeSeat] = foeCard;
    // ローカルでもコミットメントを通し、決定論的乱数の材料を用意する
    var n1 = TT.randomNonce(), n2 = TT.randomNonce();
    await TT.commitHash(this.matchId, roundNo, 'me', myCardId, n1);
    return { cards: cards, nonces: { p1: n1, p2: n2 }, foul: null };
  };

  LocalTransport.prototype.exchangeChoice = async function (o) {
    var local = o.decide();
    if (local !== null && local !== undefined) {
      var pos = null;
      try { pos = await withTimeout(local, Math.max(0, o.deadline - Date.now())); } catch (e) { pos = null; }
      if (pos === null || pos === undefined) pos = await o.rng.next(o.req.candidates.length);
      return pos;
    }
    await sleep(Math.min(this.thinkMs, 500));
    return await TT.ai.chooseEffect(o.req);
  };

  LocalTransport.prototype.revealDeckTop = async function (roundNo, key, seat) {
    var p = this.state.players[seat];
    if (!p.deck || p.deck.length === 0) return null;
    return p.deck.shift();
  };

  LocalTransport.prototype.returnToDeck = async function (seat, cardId, where) {
    var p = this.state.players[seat];
    if (!p.deck) return;
    p.deck.push(cardId);                               // 引くのは先頭からなので、末尾＝一番下
    if (where !== 'bottom') TT.shuffle(p.deck);        // 「一番下」の指定があるときは混ぜない
  };

  LocalTransport.prototype.confirmResult = async function () { return { voided: false }; };
  LocalTransport.prototype.finish = async function () {};

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /** 約束が期限内に解決しなければ reject する */
  function withTimeout(promise, ms) {
    if (promise === null || promise === undefined) return Promise.resolve(null);
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
      Promise.resolve(promise).then(
        function (v) { clearTimeout(t); resolve(v); },
        function (e) { clearTimeout(t); reject(e); }
      );
    });
  }

  TT.MatchRunner = MatchRunner;
  TT.LocalTransport = LocalTransport;
  TT.SELECT_MS = SELECT_MS;
  TT.CHOICE_MS = CHOICE_MS;
  TT.sleep = sleep;
  TT.withTimeout = withTimeout;

})(typeof window !== 'undefined' ? window : globalThis);
