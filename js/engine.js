/* THE TEN — ルールエンジン（仕様書 6章・7章）
 *
 * このファイルは DOM にも Firebase にも依存しない。
 * 外部とのやりとりはすべて ctx（選択要求・山札の公開）経由で行う。
 */
(function (global) {
  'use strict';

  var TT = global.TT = global.TT || {};
  var CARDS = TT.CARDS;
  var SEATS = ['p1', 'p2'];

  function other(seat) { return seat === 'p1' ? 'p2' : 'p1'; }

  /* ------------------------------------------------------------------ *
   * 状態の生成
   * ------------------------------------------------------------------ */

  /**
   * deck が配列なら中身を把握している（自分の山札）。
   * null なら枚数だけ分かっている（オンライン対戦での相手の山札）。
   */
  /**
   * 次のラウンドに持ち越す制限（Ver.2.0）。
   *   effects     … 今まさに効いている制限。カード選択の可否に使う。
   *   nextEffects … このラウンドの効果が積んでいく、次ラウンド用の制限。
   * ラウンド末（ドローの後、終了判定Bの前）に nextEffects → effects へ回す。
   *
   *   drawMod … このラウンドのドロー枚数の増減。積んだ当ラウンドのステップ7で使う。
   */
  function emptyEffects() {
    return {
      minValue: null, maxValue: null, bannedNumber: null, locked: [],
      revolution: false,   // 革命の3（Ver.7.0）：もともと 1・2 の自分のカードは 10 になる
      immune: false        // 天然の4（Ver.7.0）：相手のカードの効果が働かない
    };
  }
  function emptyDrawMod() { return { bonus: 0, skip: false }; }

  function createPlayer(name, deck, deckCount) {
    return {
      name: name || '',
      hand: [],
      deck: deck || null,
      deckCount: typeof deckCount === 'number' ? deckCount : (deck ? deck.length : 0),
      trash: [],
      points: 0,
      // プログラム（Ver.3.0）
      program: null,        // 未展開のプログラム。持ち主だけが中身を知る
      hasProgram: false,    // 未展開のプログラムを持っているか（両者に公開）
      zone: null,           // プログラムゾーンに出ているカード（両者に公開）
      zoneRound: 0,         // 展開されたラウンド番号
      // 属性（Ver.5.0）
      element: null,        // いま効いている属性 'fire' | 'water' | 'grass' | null
      elementPending: null, // このラウンドの終わりに引き継ぐ属性（まとったラウンドは効かない）
      elementClear: false,  // 消去の5 の印。このラウンドの終わりに消える
      effects: emptyEffects(),
      nextEffects: emptyEffects(),
      drawMod: emptyDrawMod(),
      // カオス（Ver.8.0）
      lastPlayed: null,     // 直前のラウンドで出したカード（最弱の5 が見る）
      forceDraw: false      // おふとんの1：この人が勝ったら引き分けにする
    };
  }

  /**
   * デッキ10枚からプログラムを取り分ける（Ver.3.0）。
   * 「プログラムを入れた場合デッキは9枚として扱う」ため、
   * 山札に混ぜずに脇へ置く。展開されるまで相手には中身が見えない。
   */
  function splitProgram(deck) {
    var program = null, rest = [];
    for (var i = 0; i < deck.length; i++) {
      if (program === null && CARDS[deck[i]] && CARDS[deck[i]].program) program = deck[i];
      else rest.push(deck[i]);
    }
    return { program: program, rest: rest };
  }

  /** ラウンド末に呼ぶ。次ラウンド用の制限を有効化する。 */
  function rotateEffects(state) {
    SEATS.forEach(function (s) {
      var p = state.players[s];
      p.effects = p.nextEffects || emptyEffects();
      p.nextEffects = emptyEffects();
      p.drawMod = emptyDrawMod();
    });
  }

  /** 制限を積む。複数枚が重なったら厳しいほうを採る。 */
  function raiseMin(eff, v) { eff.minValue = eff.minValue === null ? v : Math.max(eff.minValue, v); }
  function lowerMax(eff, v) { eff.maxValue = eff.maxValue === null ? v : Math.min(eff.maxValue, v); }

  function createMatch(p1, p2) {
    return {
      round: 1,
      targetPoints: TARGET_POINTS,   // 破滅の0 でこの試合だけ 5 になる（Ver.8.0）
      players: { p1: p1, p2: p2 },
      finished: false,
      result: null,   // { winner: 'p1'|'p2'|'draw', reason: string }
      history: []
    };
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  /* ------------------------------------------------------------------ *
   * フェーズ1：使用条件（仕様書 7.3）
   * ------------------------------------------------------------------ */

  /**
   * handSize には「そのカード自身」を含めた手札枚数を渡す。
   * 束縛の8 は自分自身を枚数に数える（仕様書 v1.1 変更点3）。
   */
  function canPlay(state, seat, cardId, handSize) {
    // 水属性は、自分の 8・9 のカードの効果を消す（Ver.6.1）。
    // 「〜のときしか出せない」という使用条件も、そのカードの効果欄に書かれた
    // マイナス効果なので、ここに含める（29F ウォーターはこれが前提の階）。
    // 他のカードから受けている制限（天井の6 など）は、8・9 のカードの効果ではないので消さない。
    /* カード自身の使用条件（Ver.7.2 で不具合修正）。
     * 条件を満たさないときだけ「出せない」と返し、満たしていても下の
     * 持ち越し制限まで必ず見る。
     * 以前はここで「出せる」と即答していたため、封印の4 や 天井の6 で封じられていても、
     * 条件さえ合えば出せてしまっていた（例：8 を封印されていても、ポイントが偶数なら
     * 偶数の8 が出せた）。canPlay は「出せる」、blockReason は「封印されている」と
     * 食い違う状態だった。 */
    var pts = state.players[seat].points;
    var freeFrom89 = elementBlocks(state, seat, cardId);
    if (!freeFrom89) {
      if (cardId === 'C016' && handSize > 3) return false;        // 束縛の8
      if (cardId === 'C018' && pts !== 0) return false;           // 最初の9
      if (cardId === 'C044' && pts % 2 !== 0) return false;       // 偶数の8
      if (cardId === 'C051' && pts % 2 !== 1) return false;       // 奇数の9（Ver.4.0）
    }
    // 完了の9（値は9でないので水属性でも消えない）
    if (cardId === 'C045' && !hasAnyProgram(state.players[seat])) return false;

    // 前のラウンドから持ち越した制限（Ver.2.0）
    var eff = state.players[seat].effects;
    if (eff) {
      var v = CARDS[cardId].value;
      if (eff.minValue !== null && v < eff.minValue) return false;
      if (eff.maxValue !== null && v > eff.maxValue) return false;
      if (eff.bannedNumber !== null && v === eff.bannedNumber) return false;
      if (eff.locked && eff.locked.indexOf(cardId) >= 0) return false;
    }
    return true;
  }

  /** 未展開・展開済みのどちらかにプログラムを持っているか */
  function hasAnyProgram(p) { return !!(p.zone || p.program || p.hasProgram); }

  /** 制限で出せない理由を日本語で返す（UI 用） */
  function blockReason(state, seat, cardId, handSize) {
    var freeFrom89 = elementBlocks(state, seat, cardId);   // 水属性で使用条件が消えている（Ver.6.1）
    if (!freeFrom89) {
      if (cardId === 'C016' && handSize > 3) return '束縛の8：手札が4枚以上';
      if (cardId === 'C018' && state.players[seat].points !== 0) return '最初の9：0ポイントではない';
      if (cardId === 'C044' && state.players[seat].points % 2 !== 0) return '偶数の8：ポイントが奇数';
      if (cardId === 'C051' && state.players[seat].points % 2 !== 1) return '奇数の9：ポイントが偶数';
    }
    if (cardId === 'C045' && !hasAnyProgram(state.players[seat])) return '完了の9：捨てるプログラムが無い';
    var eff = state.players[seat].effects;
    if (!eff) return null;
    var v = CARDS[cardId].value;
    if (eff.minValue !== null && v < eff.minValue) return '下限の3：' + eff.minValue + ' 以上しか出せない';
    if (eff.maxValue !== null && v > eff.maxValue) return '天井の6：' + eff.maxValue + ' 以下しか出せない';
    if (eff.bannedNumber !== null && v === eff.bannedNumber) return '封印の4：' + eff.bannedNumber + ' は封印されている';
    if (eff.locked && eff.locked.indexOf(cardId) >= 0) return '忠誠の6：このラウンドは使えない';
    return null;
  }

  /** 手札のうち出せるカードの添字一覧 */
  function legalIndices(state, seat) {
    var hand = state.players[seat].hand;
    var out = [];
    for (var i = 0; i < hand.length; i++) {
      if (canPlay(state, seat, hand[i], hand.length)) out.push(i);
    }
    return out;
  }

  function hasPlayable(state, seat) {
    return legalIndices(state, seat).length > 0;
  }

  /* ------------------------------------------------------------------ *
   * 解決順（仕様書 7.2）
   * ------------------------------------------------------------------ */

  /**
   * 基本値の降順 → カードIDの昇順。
   * 両者が同一IDを出した場合は1つのグループにまとめ、同時処理する。
   */
  function resolutionGroups(board) {
    var entries = SEATS.map(function (s) {
      return { seat: s, id: board[s].cardId, base: board[s].base };
    });
    entries.sort(function (a, b) {
      if (a.base !== b.base) return b.base - a.base;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    var groups = [];
    entries.forEach(function (e) {
      var last = groups[groups.length - 1];
      if (last && last[0].id === e.id) last.push(e);
      else groups.push([e]);
    });
    return groups;
  }

  /**
   * 選択候補の正規化（仕様書 12.5）
   * カードIDの昇順 → 元配列での位置の昇順。決定論的乱数の剰余はこの並びに対して取る。
   */
  function normalizeCandidates(cardIds, filterFn) {
    var list = [];
    for (var i = 0; i < cardIds.length; i++) {
      if (!filterFn || filterFn(cardIds[i], i)) list.push({ index: i, cardId: cardIds[i] });
    }
    list.sort(function (a, b) {
      if (a.cardId !== b.cardId) return a.cardId < b.cardId ? -1 : 1;
      return a.index - b.index;
    });
    return list;
  }

  /* ------------------------------------------------------------------ *
   * ctx のヘルパ
   * ------------------------------------------------------------------ */

  function makeCtx(state, opts) {
    opts = opts || {};
    var log = opts.log || function () {};
    return {
      round: state.round,
      // 決定論的乱数。オンラインでは必ず渡される。
      // 渡されない経路（単体テストなど）でも落ちないよう素の乱数を用意する。
      rng: opts.rng || { next: async function (n) { return Math.floor(Math.random() * n); } },
      log: log,

      // UI にフェーズの切り替わりを知らせる。await されるので演出の間を入れられる。
      phase: opts.onPhase || function () {},

      // コインを投げたことを UI に知らせる（Ver.4.0）。await されるので、
      // 表裏のアニメーションが終わってから次へ進む。画面の無い経路では何もしない。
      coin: opts.onCoin || async function () {},

      // 選択を要求する。candidates の位置（0..n-1）を返す。
      requestChoice: opts.requestChoice || async function (req) {
        if (this.rng) return await this.rng.next(req.candidates.length);
        return 0;
      },

      // 山札の一番上を取り出して公開する。cardId か null を返す。
      revealFromDeck: opts.revealFromDeck || async function (seat) {
        var p = state.players[seat];
        if (!p.deck || p.deck.length === 0) return null;
        return p.deck.shift();
      },

      // 未展開のプログラムの中身を明かす（Ver.3.0）。
      // 山札の公開と同じで、持ち主のクライアントが書き、相手が読む。
      revealProgram: opts.revealProgram || async function (seat) {
        return state.players[seat].program;
      },

      // 自分の山札を持ち主にだけ見せる（透視の2）。
      // 相手の山札は中身を持っていないので何も起きない。ゲーム状態は変えない。
      peekDeck: opts.peekDeck || function () {},

      // カードを山札に戻してシャッフルする。
      returnToDeck: opts.returnToDeck || async function (seat, cardId) {
        var p = state.players[seat];
        if (p.deck) { p.deck.push(cardId); TT.shuffle(p.deck); }
      }
    };
  }

  /* ------------------------------------------------------------------ *
   * フェーズ2：数値変更・カード操作
   * ------------------------------------------------------------------ */

  /* ---------------- 属性（Ver.5.0） ----------------
   * 火・水・草の3つ。まとうと、そのプレイヤーにずっと効く。
   *   火 … 自分の数字がいつも +2
   *   水 … 自分の 8 と 9 のカードの効果が働かない（8・9 の効果はどれも自分に不利なもの）
   *   草 … 毎ラウンドのドローが2枚になる
   *
   * まとったラウンドはまだ効かず、消されたラウンドはまだ効く。
   * プログラム（Ver.3.0）と同じ考え方で、「まとったラウンド番号」を覚えておき、
   * それより後のラウンドでだけ効くようにしている。消すほうは、印だけ付けて
   * ラウンドの最後（ドローのあと）に実際に消す。 */
  var ELEMENTS = {
    fire:  { id: 'fire',  label: '火属性' },
    water: { id: 'water', label: '水属性' },
    grass: { id: 'grass', label: '草属性' },
    thunder: { id: 'thunder', label: '雷属性' },  // Ver.7.0
    // カオス（Ver.8.0）
    blaze:  { id: 'blaze',  label: '炎属性' },   // 火炎の0(Re)：火属性より強い +2
    plague: { id: 'plague', label: '伝染病' }    // 伝染の0：毎ラウンド手札が1枚 最弱の0 になる
  };

  /**
   * いま効いている属性（Ver.5.0）。
   * element は「いま効いているもの」、elementPending は「このラウンドの終わりに入れ替わるもの」。
   * こうすると、まとったラウンドは効かず（pending にいるだけ）、消された・持ち替えられた
   * ラウンドはまだ効いている（element に残っている）という決まりが、そのまま形になる。
   */
  function activeElement(p) {
    return (p && p.element) || null;
  }

  /** 数字をログに出すときの形（カオスの π や 1e+308 のため。Ver.8.0） */
  function fmtValue(v) {
    if (!isFinite(v)) return String(v);
    if (Number.isInteger(v)) return String(v);
    if (Math.abs(v - Math.PI) < 1e-9) return 'π';
    if (Math.abs(v) >= 1e15) return v.toExponential();
    return String(Math.round(v * 1000000) / 1000000);
  }

  function setElement(state, seat, kind, ctx, name) {
    var p = state.players[seat];
    p.elementPending = kind;      // 効き始めるのは次のラウンドから
    var had = p.element && p.element !== kind;
    ctx.log(name + '：' + ELEMENTS[kind].label + 'をまとった（効き始めるのは次のラウンドから'
      + (had ? '。' + ELEMENTS[p.element].label + 'はこのラウンドまで' : '') + '）', { seat: seat });
  }

  /**
   * そのカードの効果が働かないか（Ver.7.0）。
   * 水属性（自分の 8・9）に加えて、相手が 天然の4 を使っていれば自分の効果は働かない。
   * 使用条件（canPlay）には効かせない。天然の4 は「効果を受けない」だけで、
   * 相手が出せるカードまで変えるものではないため。
   */
  function effectsBlocked(state, seat, cardId) {
    if (elementBlocks(state, seat, cardId)) return 'water';
    var foeEff = state.players[other(seat)].effects;
    if (foeEff && foeEff.immune) return 'immune';
    return null;
  }

  /** 水属性：自分の 8・9 のカードの効果は働かない */
  function elementBlocks(state, seat, cardId) {
    var c = CARDS[cardId];
    if (!c || (c.value !== 8 && c.value !== 9)) return false;
    return activeElement(state.players[seat]) === 'water';
  }

  var FIRE_BONUS = 1;          // 火属性の上乗せ（Ver.5.3 で +2 → +1）
  var BLAZE_BONUS = 2;         // 炎属性の上乗せ（Ver.8.0 カオス）。火属性の上位
  var THUNDER_BONUS = 2;       // 雷属性の上乗せ（Ver.7.0）
  var THUNDER_MIN = 1, THUNDER_MAX = 4;   // 雷属性が乗る「もともとの数字」の範囲

  /** 火属性・雷属性：数字を上乗せする。カードの効果とプログラムのあとに乗せる */
  function applyElements(state, board, ctx) {
    SEATS.forEach(function (s) {
      var el = activeElement(state.players[s]);
      if (el === 'fire') {
        board[s].value += FIRE_BONUS;
        ctx.log('火属性：数字を +' + FIRE_BONUS + '（' + board[s].value + '）', { seat: s });
      } else if (el === 'blaze') {
        board[s].value += BLAZE_BONUS;
        ctx.log('炎属性：数字を +' + BLAZE_BONUS + '（' + fmtValue(board[s].value) + '）', { seat: s });
      } else if (el === 'thunder') {
        // 「もともとの数字」＝カードに書かれている数字（base）で見る。
        // 効果で数字が変わっていても、元が 1〜4 なら乗る（革命の3 との組み合わせなど）
        var base = board[s].base;
        if (base >= THUNDER_MIN && base <= THUNDER_MAX) {
          board[s].value += THUNDER_BONUS;
          ctx.log('雷属性：もともとの数字が ' + base + ' → +' + THUNDER_BONUS + '（' + board[s].value + '）', { seat: s });
        }
      }
    });
  }

  /* ---------------- コイン（Ver.4.0） ----------------
   * 表裏は必ずラウンドの決定論的乱数（ctx.rng）で決める。オンラインでは両者が
   * 同じ乱数を持つので、2つの端末でコインの結果が食い違うことはない。
   * Math.random を使うと、2人の盤面がずれていく。
   *
   * 幸運の7 が効いているラウンドは、各プレイヤーの最初の1回だけ必ず表。
   * その1回は乱数を引かない（引くと、引く回数が相手と食い違いうるため、
   * 「強制で表」は両者が同じ判断で決められる形にしてある）。 */
  var COIN_STREAK_MAX = 20;   // 強運の3 の上限。表が20回続く確率は約100万分の1

  /* ---------------- カオス専用の決まり（Ver.8.0） ---------------- */
  var CHAOS_TARGET = 5;              // 破滅の0 が変える先取点
  var TAP_MAX = 30;                  // 連打の0 で数えるタップの上限
  var MOON_URL = 'https://www.youtube.com/@moon180-m1n';
  var KANATA_NAME = 'かなた';
  var WEAKEST_ZERO = 'C020';         // 伝染病が手札に植えつけるカード（最弱の0）

  /** 連打の回数を「候補」の形にして、既存の選択のしくみにそのまま載せる */
  function tapCandidates() {
    var out = [];
    for (var i = 0; i <= TAP_MAX; i++) out.push({ index: i, cardId: null, count: i });
    return out;
  }

  async function tossCoin(seat, state, ctx, card, nth) {
    var L = state.lucky && state.lucky[state.round];
    var forced = !!(L && !L[seat]);
    var heads;
    if (forced) { L[seat] = true; heads = true; }
    else heads = (await ctx.rng.next(2)) === 0;
    await ctx.coin(seat, heads, { forced: forced, card: card, nth: nth });
    return { heads: heads, forced: forced };
  }

  function coinText(results) {
    return results.map(function (r) { return (r.heads ? '表' : '裏') + (r.forced ? '（幸運）' : ''); }).join('・');
  }

  async function applyPhase2(seat, state, board, snap, ctx) {
    var id = board[seat].cardId;
    var opp = other(seat);
    var me = state.players[seat];
    var foe = state.players[opp];
    var name = CARDS[id].name;

    // 効果が働かない場合（水属性 Ver.5.0／相手の 天然の4 Ver.7.0）
    var blocked = effectsBlocked(state, seat, id);
    if (blocked) {
      ctx.log(name + '：' + (blocked === 'water' ? '水属性' : '相手の 天然の4') + 'のため効果は働かない', { seat: seat });
      return;
    }

    switch (id) {

      case 'C002': { // 絶望の1 — 相手の手札を1枚選んでトラッシュ
        if (foe.hand.length === 0) { ctx.log(name + '：相手の手札が0枚のため不発', { seat: seat }); break; }
        var cands = normalizeCandidates(foe.hand);
        var pos = await ctx.requestChoice({
          key: 'C002:' + seat, kind: 'trashFromOpponentHand',
          chooser: seat, ownerSeat: opp, zone: 'hand',
          candidates: cands, prompt: '相手の手札から1枚選んでトラッシュ'
        });
        var pick = cands[clamp(pos, cands.length)];
        foe.hand.splice(pick.index, 1);
        foe.trash.push(pick.cardId);
        ctx.log(name + '：' + CARDS[pick.cardId].name + ' をトラッシュ', { seat: seat });
        break;
      }

      /* ==================== 第三弾 プログラム時代 ==================== */

      case 'C037': { // 計算の1 — 自分のプログラムを展開（出したラウンドは乗らない）
        await deployProgram(seat, state, board, ctx, name);
        break;
      }

      case 'C038': { // 復元の2 — トラッシュからランダムで1枚
        if (me.trash.length === 0) { ctx.log(name + '：トラッシュが0枚のため不発', { seat: seat }); break; }
        var pos = await ctx.rng.next(me.trash.length);
        var back = me.trash.splice(pos, 1)[0];
        me.hand.push(back);
        ctx.log(name + '：' + CARDS[back].name + ' を手札に戻した', { seat: seat });
        break;
      }

      case 'C039': { // 終了の3 — 相手のプログラムを破壊（このラウンドの効果は残る）
        if (!foe.zone) { ctx.log(name + '：相手のプログラムが無いため不発', { seat: seat }); break; }
        trashZone(opp, state, ctx, name);
        ctx.log(name + '：ただしこのラウンドは相手も効果を受ける', { seat: seat });
        break;
      }

      case 'C041': { // 加算の5 — 両者が展開（出したラウンドは乗らない）
        await deployProgram(seat, state, board, ctx, name);
        await deployProgram(opp, state, board, ctx, name);
        break;
      }

      case 'C042': { // 破滅の6 — 両者が山札を1枚トラッシュ
        for (var si = 0; si < SEATS.length; si++) {
          var s6 = SEATS[si], p6 = state.players[s6];
          if (p6.deckCount <= 0) { ctx.log(name + '：' + s6.toUpperCase() + ' は山札が0枚', { seat: seat }); continue; }
          var top6 = await ctx.revealFromDeck(s6);
          p6.deckCount -= 1;
          if (top6) {
            p6.trash.push(top6);
            ctx.log(name + '：' + s6.toUpperCase() + ' の ' + CARDS[top6].name + ' をトラッシュ', { seat: seat });
          }
        }
        break;
      }

      case 'C043': { // 自然の7 — このラウンドはプログラム無効
        board.programSuppressed = true;
        ctx.log(name + '：このラウンド、両者ともプログラムの効果を受けない', { seat: seat });
        break;
      }

      case 'C045': { // 完了の9 — 自分のプログラムを捨てる（効果は受ける）
        if (me.zone) {
          trashZone(seat, state, ctx, name);
        } else if (me.hasProgram) {
          var held = await ctx.revealProgram(seat);
          if (held) {
            me.trash.push(held);
            ctx.log(name + '：未展開の ' + CARDS[held].name + ' をトラッシュ', { seat: seat });
          }
          me.program = null;
          me.hasProgram = false;
        }
        break;
      }

      /* ==================== 第二弾 伝説の始まり ==================== */

      case 'C021': { // 怨念の1 — 自分のトラッシュの枚数ぶん +
        var n = me.trash.length;
        board[seat].value = snap[seat] + n;
        ctx.log(name + '：トラッシュ ' + n + ' 枚ぶん加算 → ' + board[seat].value, { seat: seat });
        break;
      }

      case 'C022': { // 逆転の1 — 2ポイント以上離されていたら 10
        var gap = foe.points - me.points;
        if (gap >= 2) {
          board[seat].value = 10;
          ctx.log(name + '：' + gap + 'ポイント差 → 数値を 10 に上書き', { seat: seat });
        } else {
          ctx.log(name + '：ポイント差が ' + gap + ' のため不発', { seat: seat });
        }
        break;
      }

      case 'C023': { // 二枚の2 — このラウンドのドローで2枚引く
        me.drawMod.bonus += 1;
        ctx.log(name + '：このラウンドのドローは2枚', { seat: seat });
        break;
      }

      case 'C024': { // 透視の2 — 自分の山札をすべて見る
        ctx.peekDeck(seat, me.deck ? me.deck.slice() : null, me.deckCount);
        ctx.log(name + '：自分の山札 ' + me.deckCount + ' 枚を確認した', { seat: seat });
        break;
      }

      case 'C025': { // 打撃の3 — 相手の山札を上から1枚トラッシュ
        if (foe.deckCount <= 0) { ctx.log(name + '：相手の山札が0枚のため不発', { seat: seat }); break; }
        var hit = await ctx.revealFromDeck(opp);
        foe.deckCount -= 1;
        if (hit) {
          foe.trash.push(hit);
          ctx.log(name + '：相手の ' + CARDS[hit].name + ' をトラッシュ', { seat: seat });
        }
        break;
      }

      case 'C026': { // 下限の3 — 次ラウンド、相手は3以上しか出せない
        raiseMin(foe.nextEffects, 3);
        ctx.log(name + '：次のラウンド、相手は 3 以上のみ', { seat: seat });
        break;
      }

      case 'C027': { // 封印の4 — 数字を1つ指定して相手に封印
        var nums = [];
        for (var k = 0; k <= 10; k++) nums.push({ index: k, cardId: null, number: k });
        var np = await ctx.requestChoice({
          key: 'C027:' + seat, kind: 'nameNumber',
          chooser: seat, ownerSeat: opp, zone: 'number',
          candidates: nums, foeHand: foe.hand.slice(),
          prompt: '次のラウンド、相手に出させない数字を選ぶ'
        });
        var num = nums[clamp(np, nums.length)].number;
        foe.nextEffects.bannedNumber = num;
        ctx.log(name + '：次のラウンド、相手は「' + num + '」を出せない', { seat: seat });
        break;
      }

      case 'C029': { // 平均の5 — 小さいほう +1、大きいほう −1
        if (snap.p1 === snap.p2) { ctx.log(name + '：同値のため不発', { seat: seat }); break; }
        var lo = snap.p1 < snap.p2 ? 'p1' : 'p2', hi = other(lo);
        board[lo].value = snap[lo] + 1;
        board[hi].value = snap[hi] - 1;
        ctx.log(name + '：' + lo.toUpperCase() + ' +1 / ' + hi.toUpperCase() + ' −1', { seat: seat });
        break;
      }

      case 'C030': { // 複製の5 — 相手の数値と同じになる
        board[seat].value = snap[opp];
        ctx.log(name + '：数値を相手と同じ ' + snap[opp] + ' にした', { seat: seat });
        break;
      }

      case 'C031': { // 天井の6 — 次ラウンド、両者6以下
        lowerMax(me.nextEffects, 6);
        lowerMax(foe.nextEffects, 6);
        ctx.log(name + '：次のラウンド、両者とも 6 以下のみ', { seat: seat });
        break;
      }

      case 'C032': { // 忠誠の6 — 勝敗・ポイントはふつうに決め、そのあと両者のカードを手札に戻す（Ver.4.2）
        // 以前はラウンドそのものを無効にしていた（勝敗なし・以降の効果も止める）。
        // 今は何も止めない。数字の大きいほうが勝ち、ポイントもふつうに動いてから、
        // 出した2枚を捨てずに持ち主の手札へ戻す（戻すのはラウンドの最後。settlePlayedCards）。
        // ロックは出した本人ごとに掛かる。両者が出したなら両者とも次ラウンド出せない。
        me.nextEffects.locked.push('C032');
        if (board.returnToHand) break;   // 両者が出しても、戻すのは1回だけ
        board.returnToHand = true;
        ctx.log(name + '：このラウンドのあと、両者のカードを手札に戻す', { seat: seat, phase: 2 });
        break;
      }

      case 'C034': { // 更新の7 — 手札1枚を捨てて1枚引く
        if (me.hand.length === 0) { ctx.log(name + '：手札が0枚のため捨てられない', { seat: seat }); }
        else {
          var hc = normalizeCandidates(me.hand);
          var hp = await ctx.requestChoice({
            key: 'C034:' + seat, kind: 'trashOwnOne',
            chooser: seat, ownerSeat: seat, zone: 'hand',
            candidates: hc, prompt: '捨てる手札を1枚選ぶ'
          });
          var hpick = hc[clamp(hp, hc.length)];
          me.hand.splice(hpick.index, 1);
          me.trash.push(hpick.cardId);
          ctx.log(name + '：' + CARDS[hpick.cardId].name + ' を捨てた', { seat: seat });
        }
        if (me.deckCount > 0) {
          var got = await ctx.revealFromDeck(seat);
          me.deckCount -= 1;
          if (got) { me.hand.push(got); ctx.log(name + '：山札から1枚引いた', { seat: seat }); }
        } else {
          ctx.log(name + '：山札が0枚のため引けない', { seat: seat });
        }
        break;
      }

      case 'C036': { // 制限の8 — このラウンドのドローを飛ばす
        me.drawMod.skip = true;
        ctx.log(name + '：このラウンドはドローできない', { seat: seat });
        break;
      }

      case 'C004': { // 王手の2 — 両者2ポイントなら 9
        if (me.points === 2 && foe.points === 2) {
          board[seat].value = 9;
          ctx.log(name + '：数値を 9 に上書き', { seat: seat });
        }
        break;
      }

      /* ---- 第四弾「スリー・エレメント」（Ver.5.0） ---- */

      case 'C052': setElement(state, seat, 'fire',  ctx, name); break;   // 火炎の0
      case 'C053': setElement(state, seat, 'water', ctx, name); break;   // 水流の0
      case 'C054': setElement(state, seat, 'grass', ctx, name); break;   // 草原の0

      /* ---- 第五弾「逆襲の始まり」（Ver.7.0） ---- */
      case 'C064': setElement(state, seat, 'thunder', ctx, name); break;  // 雷鳴の0

      case 'C065': { // 逆襲の1 — ポイントで負けているなら 9
        if (me.points < foe.points) {
          board[seat].value = 9;
          ctx.log(name + '：ポイントで負けている（' + me.points + ' 対 ' + foe.points + '）→ 数字を 9 に', { seat: seat });
        } else {
          ctx.log(name + '：ポイントで負けていないため数字はそのまま', { seat: seat });
        }
        break;
      }

      case 'C066': { // 連続の1 — 裏が出るまで投げ、表の数だけ2倍
        var seqR = [], headsR = 0;
        for (var tR = 0; tR < COIN_STREAK_MAX; tR++) {
          var rR = await tossCoin(seat, state, ctx, name, tR + 1);
          seqR.push(rR);
          if (!rR.heads) break;
          headsR++;
        }
        board[seat].value = board[seat].value * Math.pow(2, headsR);
        ctx.log(name + '：' + coinText(seqR) + ' → 表 ' + headsR + ' 回で ' + headsR + ' 回2倍（' + board[seat].value + '）', { seat: seat });
        break;
      }

      case 'C067': { // 奪取の2 — 相手の属性を消して、自分のものにする
        var stolen = activeElement(foe);
        if (!stolen) { ctx.log(name + '：相手が属性を持っていないため不発', { seat: seat }); break; }
        foe.elementClear = true;                 // 相手のぶんはこのラウンドの終わりに消える
        ctx.log(name + '：相手の' + ELEMENTS[stolen].label + 'を奪う', { seat: seat });
        setElement(state, seat, stolen, ctx, name);
        break;
      }

      case 'C069': { // 革命の3 — 次のラウンド、自分の 1・2 は 10 になる
        me.nextEffects.revolution = true;
        ctx.log(name + '：次のラウンド、もともとの数字が 1・2 のカードは 10 になる', { seat: seat });
        break;
      }

      case 'C071': { // 天然の4 — 次のラウンド、相手のカードの効果が働かない
        me.nextEffects.immune = true;
        ctx.log(name + '：次のラウンド、相手のカードの効果は働かない', { seat: seat });
        break;
      }

      case 'C055': { // 吸収の1 — 相手の手札からランダムで1枚もらう
        if (foe.hand.length === 0) { ctx.log(name + '：相手の手札が0枚のため不発', { seat: seat }); break; }
        var apos = await ctx.rng.next(foe.hand.length);
        var taken = foe.hand.splice(apos, 1)[0];
        me.hand.push(taken);
        ctx.log(name + '：相手の手札から ' + CARDS[taken].name + ' をもらった', { seat: seat });
        break;
      }

      case 'C056': { // 蘇生の2 — 相手のポイントの数だけ、トラッシュから山札へ
        if (foe.points <= 0) { ctx.log(name + '：相手のポイントが0のため不発', { seat: seat }); break; }
        var moved2 = 0;
        for (var r2 = 0; r2 < foe.points && me.trash.length; r2++) {
          var rpos = await ctx.rng.next(me.trash.length);
          var rcard = me.trash.splice(rpos, 1)[0];
          await ctx.returnToDeck(seat, rcard);
          me.deckCount += 1;
          moved2++;
        }
        ctx.log(name + '：トラッシュから ' + moved2 + ' 枚を山札に戻した（相手 ' + foe.points + ' ポイント）', { seat: seat });
        break;
      }

      case 'C057': { // 補給の3 — 山札を1枚引く
        if (me.deckCount <= 0) { ctx.log(name + '：山札が0枚のため不発', { seat: seat }); break; }
        var got3 = await ctx.revealFromDeck(seat);
        me.deckCount -= 1;
        if (got3) me.hand.push(got3);
        ctx.log(name + '：山札から1枚引いた', { seat: seat });
        break;
      }

      case 'C058': { // 追加の4 — 裏が出るまで投げ、表の数だけトラッシュから手札へ
        var seq4 = [], heads4 = 0;
        for (var t4 = 0; t4 < COIN_STREAK_MAX; t4++) {
          var r4 = await tossCoin(seat, state, ctx, name, t4 + 1);
          seq4.push(r4);
          if (!r4.heads) break;
          heads4++;
        }
        var back4 = 0;
        for (var b4 = 0; b4 < heads4 && me.trash.length; b4++) {
          var bpos = await ctx.rng.next(me.trash.length);
          me.hand.push(me.trash.splice(bpos, 1)[0]);
          back4++;
        }
        ctx.log(name + '：' + coinText(seq4) + ' → 表 ' + heads4 + ' 回、トラッシュから ' + back4 + ' 枚を手札に', { seat: seat });
        break;
      }

      case 'C059': { // 消去の5 — 両者の属性を消す（このラウンドの終わりに）
        var any5 = false;
        SEATS.forEach(function (s5) {
          if (state.players[s5].element) { state.players[s5].elementClear = true; any5 = true; }
        });
        ctx.log(name + (any5 ? '：両者の属性を消す（このラウンドの終わりに消える）' : '：消す属性が無かった'), { seat: seat });
        break;
      }

      case 'C060': { // 返却の6 — 使ったあと、トラッシュではなく山札の一番下へ
        board[seat].toDeckBottom = true;
        ctx.log(name + '：このラウンドのあと、山札の一番下に戻る', { seat: seat });
        break;
      }

      case 'C048': { // 強運の3 — 裏が出るまで投げ、表の数だけ +1（Ver.4.0）
        var seq3 = [], heads3 = 0;
        for (var t3 = 0; t3 < COIN_STREAK_MAX; t3++) {
          var r3 = await tossCoin(seat, state, ctx, name, t3 + 1);
          seq3.push(r3);
          if (!r3.heads) break;
          heads3++;
        }
        board[seat].value += heads3;
        ctx.log(name + '：' + coinText(seq3) + ' → 表 ' + heads3 + ' 回で +' + heads3 + '（' + board[seat].value + '）', { seat: seat });
        break;
      }

      case 'C049': { // 豪運の5 — 表なら +3、裏なら −3（Ver.4.0）
        var r5 = await tossCoin(seat, state, ctx, name, 1);
        board[seat].value += r5.heads ? 3 : -3;
        ctx.log(name + '：' + coinText([r5]) + ' → ' + (r5.heads ? '+3' : '−3') + '（' + board[seat].value + '）', { seat: seat });
        break;
      }

      case 'C050': { // 幸運の7 — 次のラウンド、両者の最初のコインは表（Ver.4.0）
        // ラウンドごとに持つ。次のラウンドにまた 幸運の7 が出ても、
        // 今のラウンドの分を上書きしないように、ラウンド番号で分けて記録する
        var nr = state.round + 1;
        state.lucky = state.lucky || {};
        if (!state.lucky[nr]) state.lucky[nr] = { p1: false, p2: false };
        ctx.log(name + '：次のラウンド、両者とも最初のコインは必ず表', { seat: seat });
        break;
      }

      case 'C005': { // 速攻の3 — 第1ラウンドなら 9
        if (state.round === 1) {
          board[seat].value = 9;
          ctx.log(name + '：数値を 9 に上書き', { seat: seat });
        }
        break;
      }

      case 'C006': { // 最後の3 — 両者3ポイントなら 8
        if (me.points === 3 && foe.points === 3) {
          board[seat].value = 8;
          ctx.log(name + '：数値を 8 に上書き', { seat: seat });
        }
        break;
      }

      case 'C007': { // 攻撃の4 — 相手が自分の手札の「1」を選んでトラッシュ
        var ones = normalizeCandidates(foe.hand, function (cid) { return CARDS[cid].value === 1; });
        if (ones.length === 0) { ctx.log(name + '：相手の手札に「1」がないため不発', { seat: seat }); break; }
        var p2pos = await ctx.requestChoice({
          key: 'C007:' + seat, kind: 'trashOwnOne',
          chooser: opp, ownerSeat: opp, zone: 'hand',
          candidates: ones, prompt: '自分の手札の「1」を1枚選んでトラッシュ'
        });
        var one = ones[clamp(p2pos, ones.length)];
        foe.hand.splice(one.index, 1);
        foe.trash.push(one.cardId);
        ctx.log(name + '：相手が ' + CARDS[one.cardId].name + ' をトラッシュ', { seat: seat });
        break;
      }

      case 'C008': { // 切削の4 — 相手の数値 −3（同時処理時は処理前の値を参照）
        board[opp].value = snap[opp] - 3;
        ctx.log(name + '：相手の数値を −3（' + snap[opp] + ' → ' + board[opp].value + '）', { seat: seat });
        break;
      }

      case 'C011': { // 復活の6 — 両者が自分のトラッシュから1枚を山札へ
        for (var k = 0; k < SEATS.length; k++) {
          var s = (k === 0) ? seat : opp;             // 使用者 → 相手 の順に処理する
          var pl = state.players[s];
          if (pl.trash.length === 0) { ctx.log(name + '：トラッシュが0枚のため不発', { seat: s }); continue; }
          var tc = normalizeCandidates(pl.trash);
          var tp = await ctx.requestChoice({
            key: 'C011:' + seat + ':' + s, kind: 'reviveFromTrash',
            chooser: s, ownerSeat: s, zone: 'trash',
            candidates: tc, prompt: '自分のトラッシュから1枚選んで山札に戻す'
          });
          var tpick = tc[clamp(tp, tc.length)];
          pl.trash.splice(tpick.index, 1);
          await ctx.returnToDeck(s, tpick.cardId);
          pl.deckCount += 1;
          ctx.log(name + '：' + CARDS[tpick.cardId].name + ' を山札に戻した', { seat: s });
        }
        break;
      }

      case 'C012': { // 悪魔の6 — 両者の手札の「6」をすべてトラッシュ
        SEATS.forEach(function (s) {
          var pl = state.players[s];
          var keep = [];
          pl.hand.forEach(function (cid) {
            if (CARDS[cid].value === 6) pl.trash.push(cid);
            else keep.push(cid);
          });
          if (keep.length !== pl.hand.length) {
            ctx.log(name + '：手札の「6」を ' + (pl.hand.length - keep.length) + ' 枚トラッシュ', { seat: s });
          }
          pl.hand = keep;
        });
        break;
      }

      case 'C015': { // 自滅の8 — 自分の山札の上から1枚トラッシュ
        if (me.deckCount === 0) { ctx.log(name + '：山札が0枚のため不発', { seat: seat }); break; }
        var top = await ctx.revealFromDeck(seat);
        me.deckCount -= 1;
        if (top) { me.trash.push(top); ctx.log(name + '：' + CARDS[top].name + ' をトラッシュ', { seat: seat }); }
        break;
      }

      /* =============== カオス専用カード（Ver.8.0）=============== */

      case 'X002': { // 最弱の5 — 直前に「最」とつくカードを出していたら 1e+308
        var prev = me.lastPlayed;
        if (prev && CARDS[prev] && CARDS[prev].name.indexOf('最') >= 0) {
          board[seat].value = 1e308;
          ctx.log(name + '：直前が ' + CARDS[prev].name + ' → 数字が ' + fmtValue(1e308), { seat: seat });
        } else {
          ctx.log(name + '：直前に「最」のカードを出していないので 5 のまま', { seat: seat });
        }
        break;
      }

      case 'X003': { // 鮫肌の4 — 数字は 0〜4 のランダム。さらにコインで裏ならポイント −1
        var sh = await ctx.rng.next(5);
        board[seat].value = sh;
        ctx.log(name + '：数字は ' + sh + ' になった', { seat: seat });
        var shCoin = await tossCoin(seat, state, ctx, id, 1);
        if (!shCoin.heads) {
          board.pointPenalty = board.pointPenalty || { p1: 0, p2: 0 };
          board.pointPenalty[seat] += 1;
          ctx.log(name + '：' + coinText([shCoin]) + ' → 自分のポイントを −1', { seat: seat });
        } else {
          ctx.log(name + '：' + coinText([shCoin]) + ' → ポイントはそのまま', { seat: seat });
        }
        break;
      }

      case 'X005': { // 運命の6 — 数字は 1〜6 のランダム
        var fate = (await ctx.rng.next(6)) + 1;
        board[seat].value = fate;
        ctx.log(name + '：数字は ' + fate + ' になった', { seat: seat });
        break;
      }

      case 'X006': { // 破滅の0 — この試合を 5 ポイント先取にする
        if (state.targetPoints >= CHAOS_TARGET) {
          ctx.log(name + '：すでに ' + state.targetPoints + ' ポイント先取', { seat: seat });
        } else {
          state.targetPoints = CHAOS_TARGET;
          ctx.log(name + '：この試合は ' + CHAOS_TARGET + ' ポイント先取になった', { seat: seat });
        }
        break;
      }

      case 'X008': { // 火炎の0(Re) — 炎属性
        setElement(state, seat, 'blaze', ctx, name);
        break;
      }

      case 'X009': { // 連打の0 — タップした回数だけ数字が増える
        var taps = await ctx.requestChoice({
          key: 'X009:' + seat, kind: 'tapCount', chooser: seat, ownerSeat: seat, zone: 'tap',
          candidates: tapCandidates(), prompt: '1秒のあいだに連打！'
        });
        var n9 = clamp(taps, TAP_MAX + 1);
        board[seat].value += n9;
        ctx.log(name + '：' + n9 + ' 回たたいた → 数字が ' + fmtValue(board[seat].value), { seat: seat });
        break;
      }

      case 'X010': { // 復活の0 — 自分のトラッシュが全部手札に戻る
        if (me.trash.length === 0) { ctx.log(name + '：トラッシュが0枚のため不発', { seat: seat }); break; }
        var back = me.trash.length;
        me.hand = me.hand.concat(me.trash);
        me.trash = [];
        ctx.log(name + '：トラッシュの ' + back + ' 枚がすべて手札に戻った', { seat: seat });
        break;
      }

      case 'X011': { // 伝染の0 — 相手を伝染病にする
        foe.elementPending = 'plague';
        ctx.log(name + '：相手を伝染病にした（効き始めるのは次のラウンドから）', { seat: seat });
        break;
      }

      case 'X013': { // 進化の0 — ラウンド数だけ数字が増える
        board[seat].value += state.round;
        ctx.log(name + '：ラウンド ' + state.round + ' ぶん増えて ' + fmtValue(board[seat].value), { seat: seat });
        break;
      }

      case 'X014': { // おふとんの1 — 自分が勝ったら引き分けにする
        me.forceDraw = true;
        ctx.log(name + '：この試合に自分が勝ったら、引き分けになる', { seat: seat });
        break;
      }

      case 'X015': { // kaitoの1 — 両者のトラッシュが山札に戻る
        for (var ki = 0; ki < SEATS.length; ki++) {
          var ks = (ki === 0) ? seat : opp;
          var kp = state.players[ks];
          if (kp.trash.length === 0) { ctx.log(name + '：トラッシュが0枚のため不発', { seat: ks }); continue; }
          var kn = kp.trash.length;
          // 1枚ずつ戻す（山札の中身は持ち主の端末にしかないので、戻すのは ctx 経由）
          for (var kj = 0; kj < kn; kj++) await ctx.returnToDeck(ks, kp.trash[kj]);
          kp.deckCount += kn;
          kp.trash = [];
          ctx.log(name + '：トラッシュの ' + kn + ' 枚が山札に戻った', { seat: ks });
        }
        break;
      }

      case 'X016': { // moonの1 — 相手の画面に YouTube が開く
        board.sideEffects = board.sideEffects || [];
        board.sideEffects.push({ type: 'openUrl', target: opp, by: seat, url: MOON_URL });
        ctx.log(name + '：相手の画面に YouTube が開く', { seat: seat });
        break;
      }

      case 'X017': { // かなたの1 — 相手の名前が「かなた」になる（試合後もそのまま）
        board.sideEffects = board.sideEffects || [];
        board.sideEffects.push({ type: 'rename', target: opp, by: seat, name: KANATA_NAME });
        foe.name = KANATA_NAME;
        ctx.log(name + '：相手の名前が「' + KANATA_NAME + '」になった', { seat: seat });
        break;
      }

      default: break;
    }
  }

  function clamp(pos, n) {
    if (typeof pos !== 'number' || !isFinite(pos)) return 0;
    if (pos < 0) return 0;
    if (pos >= n) return n - 1;
    return pos;
  }

  async function phase2(state, board, ctx) {
    var groups = resolutionGroups(board);
    for (var g = 0; g < groups.length; g++) {
      // 同一IDのグループは「処理前の値」を共有して参照する（仕様書 7.2）
      var snap = { p1: board.p1.value, p2: board.p2.value };
      for (var i = 0; i < groups[g].length; i++) {
        await applyPhase2(groups[g][i].seat, state, board, snap, ctx);
      }
    }
    applyPrograms(state, board, ctx);
    applyElements(state, board, ctx);     // 属性（Ver.5.0）はいちばん最後に乗る
  }

  /**
   * プログラムの効果を当てる（Ver.3.0）。
   *
   * フェーズ2のカードを全部片づけた後に当てる。ここが肝で、
   * 自然の7 や 加算の5 のような「このラウンドはプログラムを無効にする」
   * カードはフェーズ2の途中で解決されるため、先に当ててしまうと間に合わない。
   *
   * どのプログラムが効いているかは board.programs に固定してある（ラウンド開始時の写し）。
   * 終了の3 でゾーンから消えても、このラウンドぶんは効果が残るのはそのため。
   */
  function applyPrograms(state, board, ctx) {
    if (board.programSuppressed) {
      ctx.log('このラウンドはプログラムの効果が無効', { phase: 2 });
      return;
    }
    SEATS.forEach(function (seat) {
      var pid = board.programs && board.programs[seat];
      if (!pid) return;
      if (pid === 'C046') {   // ADD
        board[seat].value += 2;
        ctx.log('ADD：' + seat.toUpperCase() + ' の数値を +2 → ' + board[seat].value, { seat: seat, phase: 2 });
      }
    });
  }

  /** プログラムをゾーンに出す。出したラウンドは効果が乗らない。 */
  async function deployProgram(seat, state, board, ctx, why) {
    var p = state.players[seat];
    if (p.zone) { ctx.log(why + '：' + seat.toUpperCase() + ' はすでに展開済み', { seat: seat }); return; }
    if (!p.hasProgram) { ctx.log(why + '：' + seat.toUpperCase() + ' はプログラムを持っていない', { seat: seat }); return; }
    var id = await ctx.revealProgram(seat);
    if (!id) return;
    p.zone = id;
    p.zoneRound = state.round;
    p.program = null;
    p.hasProgram = false;
    ctx.log(why + '：' + seat.toUpperCase() + ' が ' + CARDS[id].name + ' を展開', { seat: seat, phase: 2 });
  }

  /** 展開済みプログラムをトラッシュへ送る */
  function trashZone(seat, state, ctx, why) {
    var p = state.players[seat];
    if (!p.zone) return false;
    p.trash.push(p.zone);
    ctx.log(why + '：' + seat.toUpperCase() + ' の ' + CARDS[p.zone].name + ' をトラッシュ', { seat: seat, phase: 2 });
    p.zone = null;
    p.zoneRound = 0;
    return true;
  }

  /* ------------------------------------------------------------------ *
   * フェーズ3：勝敗判定
   * ------------------------------------------------------------------ */

  function phase3(state, board, ctx) {
    var v1 = board.p1.value, v2 = board.p2.value;
    var winner = v1 > v2 ? 'p1' : v2 > v1 ? 'p2' : 'draw';
    ctx.log('確定値 ' + v1 + ' vs ' + v2 + ' → ' + labelWinner(winner) + '（仮）', { phase: 3 });

    var groups = resolutionGroups(board);
    groups.forEach(function (grp) {
      grp.forEach(function (e) {
        var seat = e.seat, opp = other(seat);
        if (effectsBlocked(state, seat, e.id)) return;   // 水属性／天然の4
        if (e.id === 'C014') {
          winner = v1 < v2 ? 'p1' : v2 < v1 ? 'p2' : 'draw';
          ctx.log('交換の7：勝敗を反転 → ' + labelWinner(winner), { seat: seat, phase: 3 });
        } else if (e.id === 'C001') {
          if (board[opp].value === 9 || board[opp].value === 10) {
            winner = seat;
            ctx.log('刺客の1：相手の確定値が ' + board[opp].value + ' → 勝者を奪取', { seat: seat, phase: 3 });
          }
        } else if (e.id === 'C072') {   // 討伐の4（Ver.7.0）
          if (board[opp].value === 8) {
            winner = seat;
            ctx.log('討伐の4：相手の確定値が 8 → 勝利', { seat: seat, phase: 3 });
          }
        } else if (e.id === 'C070') {   // 反転の3（Ver.7.0）
          // 「最強の10」は色違い（Ver.6.0）も含む。擬態の4 は見た目が同じでも別のカードなので反応しない
          if (TT.tenKey(board[opp].cardId)) {
            winner = 'draw';
            board.pointSwap = true;
            ctx.log('反転の3：相手の 最強の10 に反応 → このラウンドは無効、ポイントを入れ替える', { seat: seat, phase: 3 });
          }
        } else if (e.id === 'X012') {   // 中心の0（Ver.8.0 カオス）
          // このラウンドをまるごと無効にして、両者のカードを手札に戻す。
          // 忠誠の6 と違って「次は出せない」縛りが無いので、続けて何回でも使える
          winner = 'draw';
          board.voidRound = true;
          board.returnToHand = true;
          ctx.log('中心の0：このラウンドの勝敗を無効にし、カードを手札に戻す', { seat: seat, phase: 3 });
        } else if (e.id === 'C035') {   // 恐怖の8
          if (board[opp].value === 10) {
            board.instantLoss = board.instantLoss || [];
            if (board.instantLoss.indexOf(seat) < 0) board.instantLoss.push(seat);
            ctx.log('恐怖の8：相手の確定値が 10 → ' + seat.toUpperCase() + ' はマッチに敗北', { seat: seat, phase: 3 });
          }
        }
      });
    });
    return winner;
  }

  function labelWinner(w) { return w === 'draw' ? '引き分け' : w.toUpperCase() + 'の勝ち'; }

  /* ------------------------------------------------------------------ *
   * フェーズ4：ポイント計算
   * ------------------------------------------------------------------ */

  function phase4(state, board, ctx, winner) {
    var pts = { p1: 0, p2: 0 };
    if (winner !== 'draw') pts[winner] = 1;

    var diff = Math.abs(board.p1.value - board.p2.value);
    var groups = resolutionGroups(board);

    groups.forEach(function (grp) {
      var snap = { p1: pts.p1, p2: pts.p2 };
      grp.forEach(function (e) {
        var seat = e.seat, opp = other(seat);
        if (effectsBlocked(state, seat, e.id)) return;   // 水属性／天然の4
        switch (e.id) {
          case 'C017': // 王者の9
            if (winner === opp) {
              pts[opp] = snap[opp] + 1;
              ctx.log('王者の9：敗北したため相手に +1', { seat: seat, phase: 4 });
            }
            break;
          case 'C009': // 均衡の5
            if (diff >= 3) {
              pts.p1 = 0; pts.p2 = 0;
              ctx.log('均衡の5：確定値の差が ' + diff + ' → 両者0ポイント', { seat: seat, phase: 4 });
            }
            break;
          case 'C010': // 二倍の5
            pts.p1 = snap.p1 * 2; pts.p2 = snap.p2 * 2;
            ctx.log('二倍の5：両者のポイントを2倍', { seat: seat, phase: 4 });
            break;
          case 'C003': // 勝利の2
            if (board[opp].value === 1) {
              pts[seat] = snap[seat] * 2;
              ctx.log('勝利の2：相手の確定値が1 → 自分のポイントを2倍', { seat: seat, phase: 4 });
            }
            break;
          case 'C028': // 等号の4
            if (winner === 'draw') {
              pts[seat] = snap[seat] + 2;
              ctx.log('等号の4：引き分けのため +2', { seat: seat, phase: 4 });
            }
            break;
          case 'C033': // 等分の7
            if (winner === 'draw') {
              pts.p1 = snap.p1 + 1; pts.p2 = snap.p2 + 1;
              ctx.log('等分の7：引き分けのため両者 +1', { seat: seat, phase: 4 });
            }
            break;
          case 'C068': // 裏切の2（Ver.7.0）— 交換の7 に勝ったら 2 ポイント
            if (winner === seat && board[opp].cardId === 'C014') {
              pts[seat] = snap[seat] + 1;
              ctx.log('裏切の2：交換の7 に勝った → ポイントを2ポイント得る', { seat: seat, phase: 4 });
            }
            break;
          case 'X004': // 破壊の0（Ver.8.0 カオス）— このラウンドの勝者が 4 ポイント
            // 出した本人とはかぎらない。相手が勝てば相手に入る諸刃のカード。
            // 引き分けには勝者がいないので、誰にも入らない。
            if (winner === 'draw') {
              ctx.log('破壊の0：引き分けなので不発', { seat: seat, phase: 4 });
            } else {
              pts[winner] = snap[winner] + 4;
              ctx.log('破壊の0：このラウンドの勝者（' + (winner === seat ? '自分' : '相手')
                + '）が 4 ポイント獲得', { seat: seat, phase: 4 });
            }
            break;
          case 'C047': // 奇跡の1 — 勝ったら相手のポイントを1減らす（Ver.4.0）
            // pts はこのラウンドの「増えた分」。相手のいまの合計から減らすので、
            // 合計が0を割らないよう、減らせる分だけ引く
            if (winner === seat) {
              var have = state.players[opp].points + pts[opp];
              if (have > 0) {
                pts[opp] -= 1;
                ctx.log('奇跡の1：勝利したので相手のポイントを1減らす', { seat: seat, phase: 4 });
              } else {
                ctx.log('奇跡の1：相手のポイントが0のため減らせない', { seat: seat, phase: 4 });
              }
            }
            break;
          default: break;
        }
      });
    });

    /* 中心の0（Ver.8.0 カオス）。このラウンドはまるごと無かったことにする。
       勝敗の反転でも入れ替えでもないので、増える分を全部 0 に戻すだけでよい。 */
    if (board.voidRound) {
      pts.p1 = 0; pts.p2 = 0;
      ctx.log('中心の0：このラウンドのポイントは入らない', { phase: 4 });
    }

    /* 鮫肌の4（Ver.8.0 カオス）。コインが裏だった人は、自分のポイントが 1 減る。
       持ちポイントが 0 を割らないよう、減らせる分だけ引く。 */
    if (board.pointPenalty) {
      SEATS.forEach(function (s) {
        var pen = board.pointPenalty[s] || 0;
        if (!pen) return;
        var have = state.players[s].points + pts[s];
        var cut = Math.min(pen, Math.max(0, have));
        if (cut > 0) {
          pts[s] -= cut;
          ctx.log('鮫肌の4：ポイントを −' + cut, { seat: s, phase: 4 });
        } else {
          ctx.log('鮫肌の4：ポイントが 0 なので減らせない', { seat: s, phase: 4 });
        }
      });
    }

    /* 反転の3（Ver.7.0）。このラウンドは無効にしたうえで、両者の持ちポイントを入れ替える。
       pts は「このラウンドで増える分」なので、差を足し引きすれば入れ替えになる。 */
    if (board.pointSwap) {
      var hasP1 = state.players.p1.points, hasP2 = state.players.p2.points;
      pts.p1 = hasP2 - hasP1;
      pts.p2 = hasP1 - hasP2;
      ctx.log('反転の3：ポイントを入れ替え（P1 ' + hasP1 + ' → ' + hasP2 +
              ' ／ P2 ' + hasP2 + ' → ' + hasP1 + '）', { phase: 4 });
    }
    return pts;
  }

  /* ------------------------------------------------------------------ *
   * ラウンド解決（仕様書 6.2 ステップ3〜4）
   * ------------------------------------------------------------------ */

  /**
   * plays: { p1: {cardId, handIndex}, p2: {...} }
   * 戻り値: { board, winner, points, voided:false }
   */
  /**
   * このラウンドに効いているプログラムを固定する（Ver.3.0）。
   * 展開したラウンドは効果が乗らない。逆に、このラウンドの途中で
   * 終了の3 や 完了の9 でゾーンから消えても、この写しは残る。
   */
  function snapshotPrograms(state, board) {
    board.programs = {};
    SEATS.forEach(function (seat) {
      var p = state.players[seat];
      board.programs[seat] = (p.zone && p.zoneRound < state.round) ? p.zone : null;
    });
    board.programSuppressed = false;
  }

  /**
   * 選択のN（Ver.8.0 カオス）。自分のトラッシュから1枚選び、そのカードに「なる」。
   * 数字も効果も、選んだカードのものをそのまま使う。
   *
   * 効果の解決順はカードの正体（数字とID）で決まるので、順番を組み立てる前に
   * ここで済ませる。トラッシュが0枚なら何も起きず、数字は 0 のまま。
   */
  async function morphStep(state, board, plays, ctx) {
    for (var i = 0; i < SEATS.length; i++) {
      var seat = SEATS[i];
      if (board[seat].cardId !== 'X007') continue;
      var pl = state.players[seat];
      if (pl.trash.length === 0) {
        ctx.log('選択のN：トラッシュが0枚のため、数字は 0 のまま', { seat: seat });
        continue;
      }
      var cands = normalizeCandidates(pl.trash);
      var pos = await ctx.requestChoice({
        key: 'X007:' + seat, kind: 'morphFromTrash',
        chooser: seat, ownerSeat: seat, zone: 'trash',
        candidates: cands, prompt: '自分のトラッシュから1枚選ぶ（その数字と効果になる）'
      });
      var pick = cands[clamp(pos, cands.length)];
      board[seat].morphedFrom = 'X007';
      board[seat].cardId = pick.cardId;
      board[seat].base = CARDS[pick.cardId].value;
      board[seat].value = CARDS[pick.cardId].value;
      ctx.log('選択のN：' + CARDS[pick.cardId].name + ' になった', { seat: seat });
    }
  }

  async function resolveRound(state, plays, opts) {
    var ctx = makeCtx(state, opts);
    var board = {};

    SEATS.forEach(function (seat) {
      var cid = plays[seat].cardId;
      board[seat] = { cardId: cid, base: CARDS[cid].value, value: CARDS[cid].value };
      // 革命の3（Ver.7.0）。前のラウンドに仕込んだぶんがここで効く。
      // base（もともとの数字）は書き換えないので、雷属性の「もともと 1〜4」はそのまま乗る
      var rev = state.players[seat].effects;
      if (rev && rev.revolution && (board[seat].base === 1 || board[seat].base === 2)) {
        board[seat].value = 10;
        ctx.log('革命の3：もともと ' + board[seat].base + ' のカードの数字が 10 になる', { seat: seat });
      }
    });
    // 選択のN（Ver.8.0 カオス）。効果の解決順はカードの正体で決まるので、
    // 順番を組み立てる前に正体を確定させる
    await morphStep(state, board, plays, ctx);

    snapshotPrograms(state, board);

    // 場に出す＝手札から離れる。以降の手札参照効果の対象外になる（仕様書 8章の注記）
    SEATS.forEach(function (seat) {
      var hand = state.players[seat].hand;
      var idx = plays[seat].handIndex;
      if (typeof idx !== 'number' || hand[idx] !== plays[seat].cardId) {
        idx = hand.indexOf(plays[seat].cardId);
      }
      if (idx >= 0) hand.splice(idx, 1);
    });

    ctx.log('公開：' + CARDS[board.p1.cardId].name + ' vs ' + CARDS[board.p2.cardId].name, { phase: 0 });

    await ctx.phase(1, board);
    await ctx.phase(2, board);
    await phase2(state, board, ctx);
    await ctx.phase(3, board);
    var winner = phase3(state, board, ctx);
    await ctx.phase(4, board);
    var points = phase4(state, board, ctx, winner);

    return {
      board: board, winner: winner, points: points,
      voided: false,
      voidRound: !!board.voidRound,            // 中心の0：このラウンドは無かったことに（Ver.8.0）
      sideEffects: board.sideEffects || null,  // moonの1・かなたの1（Ver.8.0）
      returnToHand: !!board.returnToHand,      // 忠誠の6：捨てずに手札へ戻す（Ver.4.2）
      toDeckBottom: { p1: !!board.p1.toDeckBottom, p2: !!board.p2.toDeckBottom },   // 返却の6（Ver.5.0）
      instantLoss: board.instantLoss || null   // 恐怖の8：マッチそのものの敗北
    };
  }

  /* ------------------------------------------------------------------ *
   * 終了判定（仕様書 6.3）
   * ------------------------------------------------------------------ */

  var MAX_ROUNDS = 30;
  var TARGET_POINTS = 4;

  function checkEndA(state) {
    var a = state.players.p1.points, b = state.players.p2.points;
    // 先取点はふつう 4。破滅の0（Ver.8.0 カオス）が出ると、その試合だけ 5 になる
    var goal = state.targetPoints || TARGET_POINTS;
    if (a >= goal && b >= goal) {
      return { over: true, winner: 'draw', reason: '両者が同時に' + goal + 'ポイントに到達' };
    }
    if (a >= goal) return { over: true, winner: 'p1', reason: goal + 'ポイント先取' };
    if (b >= goal) return { over: true, winner: 'p2', reason: goal + 'ポイント先取' };
    if (state.round >= MAX_ROUNDS) {
      var w = a > b ? 'p1' : b > a ? 'p2' : 'draw';
      return { over: true, winner: w, reason: '30ラウンドに到達' };
    }
    return { over: false };
  }

  function checkEndB(state) {
    var c1 = hasPlayable(state, 'p1'), c2 = hasPlayable(state, 'p2');
    if (!c1 && !c2) {
      var a = state.players.p1.points, b = state.players.p2.points;
      var w = a > b ? 'p1' : b > a ? 'p2' : 'draw';
      return { over: true, winner: w, reason: '両者とも出せるカードがない' };
    }
    if (!c1) return { over: true, winner: 'p2', reason: 'P1 に出せるカードがない' };
    if (!c2) return { over: true, winner: 'p1', reason: 'P2 に出せるカードがない' };
    return { over: false };
  }

  /**
   * ステップ7：ドロー。山札が0枚のプレイヤーはドローしない。
   * 二枚の2 / 制限の8 は、それを出したラウンドのこのドローに効く（Ver.2.0）。
   */
  async function drawStep(state, opts) {
    var ctx = makeCtx(state, opts);
    var drawn = {};
    for (var i = 0; i < SEATS.length; i++) {
      var seat = SEATS[i];
      var p = state.players[seat];
      var mod = p.drawMod || { bonus: 0, skip: false };
      drawn[seat] = [];
      if (mod.skip) continue;
      var want = 1 + (mod.bonus || 0) + (activeElement(p) === 'grass' ? 1 : 0);
      for (var k = 0; k < want; k++) {
        if (p.deckCount <= 0) break;
        var cid = await ctx.revealFromDeck(seat);
        p.deckCount -= 1;
        if (!cid) break;
        p.hand.push(cid);
        drawn[seat].push(cid);
      }
    }
    return drawn;
  }

  /* ------------------------------------------------------------------ *
   * デッキ構築の検証（仕様書 3.2）
   * ------------------------------------------------------------------ */

  /**
   * @param opts.allowRetired 配布終了パックのカードも通す。ルールそのものを
   *   検証するときだけ使う。プレイヤーのデッキには使わない（Ver.3.4）。
   */
  /**
   * @param opts.allowRetired 配布終了パックのカードも通す。ルールそのものを
   *   検証するときだけ使う。プレイヤーのデッキには使わない（Ver.3.4）。
   * @param opts.chaos カオスマッチのデッキとして見る（Ver.8.0）。
   *   カオス専用カードが入れられるようになり、「同じ数字2枚まで」が外れる。
   *   そのかわり「同じカードは2枚まで」で縛る。0 のカードが9種もあるので、
   *   数字で縛るとカオス専用カードがほとんど入らなくなるため。
   */
  function validateDeck(deck, owned, opts) {
    opts = opts || {};
    var chaos = !!opts.chaos;
    var errors = [];
    if (!Array.isArray(deck) || deck.length !== 10) {
      errors.push('デッキはちょうど10枚にしてください（現在 ' + (deck ? deck.length : 0) + ' 枚）');
    }
    var byValue = {}, byId = {}, missing = {}, programs = 0;
    (deck || []).forEach(function (id) {
      var c = CARDS[id];
      if (!c) { errors.push('不明なカード: ' + id); return; }
      // プログラムは数字を持たないので「同じ数字2枚まで」の勘定には入れない
      if (c.program) programs += 1;
      else byValue[c.value] = (byValue[c.value] || 0) + 1;
      byId[id] = (byId[id] || 0) + 1;
    });
    if (chaos) {
      Object.keys(byId).forEach(function (id) {
        if (byId[id] > 2) {
          errors.push(CARDS[id].name + ' が ' + byId[id] + ' 枚あります（同じカードは2枚まで）');
        }
      });
    } else {
      Object.keys(byValue).forEach(function (v) {
        if (byValue[v] > 2) errors.push('数字 ' + v + ' が ' + byValue[v] + ' 枚あります（上限2枚）');
      });
      var intruder = Object.keys(byId).filter(function (id) { return TT.isChaosCard(id); });
      if (intruder.length) {
        errors.push('カオス専用カードは、ふつうのデッキには入れられません（' +
          intruder.map(function (id) { return CARDS[id].name; }).join('・') + '）');
      }
    }
    // 最強の10 は色違い（Ver.6.0）も合わせて1枚まで。色を変えれば何枚でも、にはしない
    var tens = 0;
    Object.keys(byId).forEach(function (id) { if (TT.tenKey(id)) tens += byId[id]; });
    if (tens > 1) errors.push('最強の10 は色違いも合わせて1枚までです');
    if (programs > 1) errors.push('プログラムは1枚までです（現在 ' + programs + ' 枚）');
    if (!opts.allowRetired) {
      var gone = Object.keys(byId).filter(function (id) { return TT.isRetiredCard(id); });
      if (gone.length) {
        errors.push('配布を終了したカードはデッキに入れられません（' +
          gone.map(function (id) { return CARDS[id].name; }).join('・') + '）');
      }
    }
    if (owned) {
      Object.keys(byId).forEach(function (id) {
        // カオス専用カードは、持っていなくても誰でも使える（Ver.8.0）
        if (chaos && TT.isChaosCard(id)) return;
        var have = owned[id] || 0;
        if (byId[id] > have) missing[id] = byId[id] - have;
      });
      Object.keys(missing).forEach(function (id) {
        errors.push(CARDS[id].name + ' の所持数が足りません（あと ' + missing[id] + ' 枚）');
      });
    }
    return { ok: errors.length === 0, errors: errors };
  }

  /* ------------------------------------------------------------------ *
   * Elo（仕様書 10章）
   * ------------------------------------------------------------------ */

  function kFactor(rankedMatches) {
    if (rankedMatches < 20) return 48;
    if (rankedMatches < 100) return 32;
    return 24;
  }

  function eloUpdate(self, opponent, score, rankedMatches) {
    var e = 1 / (1 + Math.pow(10, (opponent - self) / 400));
    var k = kFactor(rankedMatches);
    return Math.round(self + k * (score - e));
  }

  /* ---------------- 初心者の保護（Ver.3.9、Ver.3.10 で 2000 に引き上げ） ----------------
   * レート 2000 までは、負けてもレートが下がらない。
   *
   *   ・2000 以下の人は、下がる結果になっても変わらない。
   *   ・2000 より上の人は下がるが、2000 より下には落ちない。
   *     （2010 の人が30下がって 1980 になると、守るはずの範囲で
   *       レートを失ったことになる。2000 を床として扱う）
   *   ・引き分けも守る。Elo では、格下との引き分けでもレートが下がる。
   *     「下がらない」という約束なので、負けに限らず下がる結果をすべて止める。
   *   ・上がる結果には手を加えない。勝った側の上がり幅もそのまま。
   */
  var RATING_PROTECT = 2000;

  function protectRating(before, after) {
    if (after >= before) return after;
    return Math.max(after, Math.min(before, RATING_PROTECT));
  }

  /* ---------------- ランク（Ver.2.2） ----------------
   *
   * レートの下限だけで決まる。ただしマスターだけは段位を持たず、
   * マスター内の順位がそのまま数字になる（30位なら「マスター30」）。
   * 順位はサーバー側のランキングを引かないと分からないので、
   * ここでは tier までを決め、数字は呼び出し側が渡す。
   */
  var RANKS = [
    { key: 'bronze5',   tier: 'bronze',   name: 'ブロンズ',     div: 5, min: 0 },
    { key: 'bronze4',   tier: 'bronze',   name: 'ブロンズ',     div: 4, min: 1530 },
    { key: 'bronze3',   tier: 'bronze',   name: 'ブロンズ',     div: 3, min: 1560 },
    { key: 'bronze2',   tier: 'bronze',   name: 'ブロンズ',     div: 2, min: 1590 },
    { key: 'bronze1',   tier: 'bronze',   name: 'ブロンズ',     div: 1, min: 1620 },
    { key: 'silver5',   tier: 'silver',   name: 'シルバー',     div: 5, min: 1650 },
    { key: 'silver4',   tier: 'silver',   name: 'シルバー',     div: 4, min: 1680 },
    { key: 'silver3',   tier: 'silver',   name: 'シルバー',     div: 3, min: 1710 },
    { key: 'silver2',   tier: 'silver',   name: 'シルバー',     div: 2, min: 1740 },
    { key: 'silver1',   tier: 'silver',   name: 'シルバー',     div: 1, min: 1770 },
    { key: 'division3', tier: 'division', name: 'ディビジョン', div: 3, min: 1800 },
    { key: 'division2', tier: 'division', name: 'ディビジョン', div: 2, min: 1850 },
    { key: 'division1', tier: 'division', name: 'ディビジョン', div: 1, min: 1900 },
    { key: 'gold3',     tier: 'gold',     name: 'ゴールド',     div: 3, min: 1950 },
    { key: 'gold2',     tier: 'gold',     name: 'ゴールド',     div: 2, min: 2000 },
    { key: 'gold1',     tier: 'gold',     name: 'ゴールド',     div: 1, min: 2050 },
    { key: 'master',    tier: 'master',   name: 'マスター',     div: null, min: 2100 }
  ];

  var TIER_MIN = { bronze: 0, silver: 1650, division: 1800, gold: 1950, master: 2100 };

  /** レートからランクを引く。next は次の段位（マスターなら null）。 */
  function rankOf(rating) {
    var r = typeof rating === 'number' ? rating : 0;
    var i = 0;
    for (var k = 0; k < RANKS.length; k++) if (r >= RANKS[k].min) i = k;
    var cur = RANKS[i];
    var next = RANKS[i + 1] || null;
    return {
      key: cur.key, tier: cur.tier, name: cur.name, div: cur.div,
      min: cur.min, next: next,
      toNext: next ? next.min - r : null
    };
  }

  /**
   * 表示名。マスターは順位を添える（「マスター30」）。
   * 順位が未取得のときは数字なしの「マスター」。
   */
  function rankLabel(rating, masterPosition) {
    var k = rankOf(rating);
    if (k.tier !== 'master') return k.name + k.div;
    return k.name + (masterPosition ? String(masterPosition) : '');
  }

  function isAtLeast(rating, tier) {
    return typeof rating === 'number' && rating >= TIER_MIN[tier];
  }

  /* ------------------------------------------------------------------ */

  TT.SEATS = SEATS;
  TT.other = other;
  TT.createPlayer = createPlayer;
  TT.createMatch = createMatch;
  TT.cloneState = cloneState;
  TT.canPlay = canPlay;
  TT.legalIndices = legalIndices;
  TT.hasPlayable = hasPlayable;
  TT.resolutionGroups = resolutionGroups;
  TT.normalizeCandidates = normalizeCandidates;
  TT.resolveRound = resolveRound;
  TT.checkEndA = checkEndA;
  TT.checkEndB = checkEndB;
  TT.drawStep = drawStep;
  TT.rotateEffects = rotateEffects;
  TT.splitProgram = splitProgram;
  TT.hasAnyProgram = hasAnyProgram;
  TT.blockReason = blockReason;
  TT.emptyEffects = emptyEffects;
  TT.validateDeck = validateDeck;
  TT.countPrograms = function (deck) {
    return (deck || []).filter(function (id) { return CARDS[id] && CARDS[id].program; }).length;
  };
  /** 相手から見えるカードID。擬態の4 は 最強の10 に化ける（Ver.3.0・表示のみ） */
  TT.displayIdFor = function (cardId, isOwnerView) {
    if (!isOwnerView && cardId === 'C040') return 'C019';
    return cardId;
  };
  /**
   * ラウンドの最後に、出した2枚を片づける（Ver.4.2）。ふつうはトラッシュへ、
   * 忠誠の6 が出たラウンドは持ち主の手札へ戻す。勝敗とポイントが決まった
   * 「あと」に戻すので、そのラウンドの効果（手札を捨てさせる 絶望の1 など）が
   * 戻ってきたカードを巻き込むことはない。
   */
  /**
   * 消去の5 の印が付いた属性を実際に消す（Ver.5.0）。
   * ラウンドのいちばん最後（ドローのあと）に呼ぶ。こうすると、消されたラウンドの
   * あいだは効果が残る（草属性ならそのラウンドのドローも2枚のまま）。
   */
  /**
   * 伝染病（Ver.8.0 カオス）。かかっている人は、毎ラウンド手札の1枚が
   * ランダムで「最弱の0」に変わる。ドローのあとに動かすので、
   * 引いたばかりのカードも対象になる。
   * どの1枚かは共有の乱数で決めるので、2台の端末で food が食い違わない。
   */
  TT.spreadPlague = async function (state, ctx) {
    var out = [];
    for (var i = 0; i < SEATS.length; i++) {
      var seat = SEATS[i];
      var p = state.players[seat];
      if (activeElement(p) !== 'plague') continue;
      if (!p.hand.length) continue;
      // すでに全部 最弱の0 なら、乱数を引かずに飛ばす（引く回数を両者でそろえるため）
      var targets = [];
      for (var k = 0; k < p.hand.length; k++) if (p.hand[k] !== WEAKEST_ZERO) targets.push(k);
      if (!targets.length) continue;
      var pos = await ctx.rng.next(targets.length);
      var idx = targets[clamp(pos, targets.length)];
      var was = p.hand[idx];
      p.hand[idx] = WEAKEST_ZERO;
      out.push({ seat: seat, was: was, index: idx });
    }
    return out;
  };

  TT.clearMarkedElements = function (state) {
    var changed = [];
    SEATS.forEach(function (s) {
      var p = state.players[s];
      if (p.elementClear) {
        if (p.element) changed.push({ seat: s, kind: null, was: p.element });
        p.element = null;
        p.elementClear = false;
      }
      // このラウンドにまとった属性は、ここで効き始める（次のラウンドから効く）
      if (p.elementPending) {
        changed.push({ seat: s, kind: p.elementPending, was: p.element });
        p.element = p.elementPending;
        p.elementPending = null;
      }
    });
    return changed;
  };
  TT.activeElement = activeElement;      // 画面の色分けでも使う
  TT.ELEMENTS = ELEMENTS;
  TT.FIRE_BONUS = FIRE_BONUS;

  TT.settlePlayedCards = function (state, plays, result) {
    var toDeck = [];
    SEATS.forEach(function (s) {
      var id = plays[s].cardId;
      // 返却の6（Ver.5.0）は山札の一番下へ。山札そのものは持ち主の端末にしか無いので、
      // 実際に戻すのは呼び出し側（match.js）に任せ、ここでは席だけ返す
      if (result && result.toDeckBottom && result.toDeckBottom[s]) { toDeck.push(s); return; }
      if (result && result.returnToHand) state.players[s].hand.push(id);
      else state.players[s].trash.push(id);
    });
    return toDeck;
  };
  TT.eloUpdate = eloUpdate;
  TT.protectRating = protectRating;
  TT.RATING_PROTECT = RATING_PROTECT;
  TT.RANKS = RANKS;
  TT.TIER_MIN = TIER_MIN;
  TT.rankOf = rankOf;
  TT.rankLabel = rankLabel;
  TT.isAtLeast = isAtLeast;
  TT.kFactor = kFactor;
  TT.MAX_ROUNDS = MAX_ROUNDS;
  TT.TARGET_POINTS = TARGET_POINTS;
  // カオス（Ver.8.0）
  TT.CHAOS_TARGET = CHAOS_TARGET;
  TT.TAP_MAX = TAP_MAX;
  TT.MOON_URL = MOON_URL;
  TT.KANATA_NAME = KANATA_NAME;
  TT.fmtValue = fmtValue;

})(typeof window !== 'undefined' ? window : globalThis);
