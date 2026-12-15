/* THE TEN — 大会（Ver.3.2）
 *
 * ここは決まりごとだけを置く場所。読み書きも通信もしない純粋な関数なので、
 * 組み合わせの正しさを検証で確かめられる。保存は TournamentStore、
 * 画面は ui.js、対戦の橋渡しは app.js が受け持つ。
 *
 * 決めたこと（仕様に書かれていなかったところ）
 *   ・参加締切は「開始日時」。そこまでに登録した人だけで組み合わせを作る。
 *   ・人数が2の冪でないときは不戦勝で埋める。抽選は登録順を崩してから行う。
 *   ・「終了日時」は締め切り。勝ち残りが1人になっていれば優勝、
 *     決着していなければ優勝者なしで終了する。中断した大会が
 *     いつまでも賞品を抱えたまま残らないようにするため。
 *   ・参加者が1人以下なら大会は不成立。1人だけの優勝は賞品の意味が無い。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var NAME_MAX = 24;
  var MIN_ENTRIES = 2;

  /* ---------------- デッキ制限（Ver.4.0） ----------------
   * 大会を開くときに選ぶ。組み合わせの規則（10枚・同じ数字2枚まで など）に加えて、
   * この制限も満たすデッキでなければ、その大会では戦えない。
   * 以前の大会（制限の欄が無い）は「制限なし」として扱う。 */
  var DECK_RULES = [
    { id: 'none', label: '制限なし',                      ok: function () { return true; } },
    { id: 'p1',   label: '第1弾「十の輝き」のみ',          ok: function (c) { return c.pack === 'P1'; } },
    { id: 'p2',   label: '第2弾「伝説の始まり」のみ',      ok: function (c) { return c.pack === 'P2'; } },
    { id: 'p4',   label: '第3弾「ラッキー・ナンバー」のみ', ok: function (c) { return c.pack === 'P4'; } },
    { id: 'no10', label: '「最強の10」禁止',               ok: function (c) { return c.id !== 'C019'; } },
    { id: 'lt9',  label: '9以上禁止',                      ok: function (c) { return c.value < 9; } },
    { id: 'lt8',  label: '8以上禁止',                      ok: function (c) { return c.value < 8; } },
    { id: 'lt7',  label: '7以上禁止',                      ok: function (c) { return c.value < 7; } }
  ];
  var DECK_RULE_BY_ID = {};
  DECK_RULES.forEach(function (r) { DECK_RULE_BY_ID[r.id] = r; });

  function deckRuleOf(t) { return DECK_RULE_BY_ID[(t && t.deckRule) || 'none'] || DECK_RULE_BY_ID.none; }

  /** そのデッキでこの大会に出られるか。出られないカードを重ねずに返す。 */
  function deckAllowed(t, deck) {
    var rule = deckRuleOf(t), bad = [];
    (deck || []).forEach(function (id) {
      var c = TT.CARDS[id];
      if (c && !rule.ok(c) && bad.indexOf(id) < 0) bad.push(id);
    });
    return { ok: bad.length === 0, rule: rule, bad: bad };
  }

  /* ---------------- 賞品のダイヤ（Ver.4.3） ----------------
   * 主催者は、自分のダイヤを賞品に足せる。ダイヤは大会を開いた時点で
   * 主催者の手元から預かる（あとから使ってしまって、優勝者に渡せない、が起きない）。
   * 預かったダイヤの行き先は2つだけ。
   *   優勝者が受け取る …… 優勝者が決まったら（1回だけ）
   *   主催者に払い戻す …… 大会が不成立になったら（1回だけ）
   * どちらも「済んだ」印を立て、二重に受け取れないようにする。
   * 関数は引数を書き換えない（Firestore のトランザクションはやり直しうるため）。 */
  var PRIZE_DIAMONDS_MAX = 9999;

  function prizeDiamondsOf(t) { return (t && t.prizeDiamonds) || 0; }

  /** 'none' 賞品のダイヤ無し / 'held' 預かり中 / 'claimable' 優勝者が受け取れる /
   *  'refundable' 主催者に払い戻せる / 'claimed' 受け取り済み / 'refunded' 払い戻し済み */
  function prizeState(t, now) {
    if (prizeDiamondsOf(t) <= 0) return 'none';
    if (t.prizeClaimed) return 'claimed';
    if (t.prizeRefunded) return 'refunded';
    var ph = phaseOf(t, now);
    if (ph === 'finished') return 'claimable';
    if (ph === 'void') return 'refundable';
    return 'held';
  }

  /** 優勝者が受け取る。受け取れないときは amount 0 で、大会はそのまま返す。 */
  function claimPrize(t, uid, now) {
    var c = JSON.parse(JSON.stringify(t));
    if (prizeState(c, now) !== 'claimable' || c.championUid !== uid) return { t: c, amount: 0 };
    c.prizeClaimed = true;
    c.prizeClaimedBy = uid;
    return { t: c, amount: prizeDiamondsOf(c) };
  }

  /** 不成立になった大会の預かりを、主催者に返す */
  function refundPrize(t, uid, now) {
    var c = JSON.parse(JSON.stringify(t));
    if (prizeState(c, now) !== 'refundable' || c.ownerUid !== uid) return { t: c, amount: 0 };
    c.prizeRefunded = true;
    return { t: c, amount: prizeDiamondsOf(c) };
  }

  /* ------------------------------------------------------------------ *
   * 作成
   * ------------------------------------------------------------------ */

  function validate(o, now) {
    var errors = [];
    var name = String(o.name || '').trim();
    if (!name) errors.push('大会名を入れてください');
    if (name.length > NAME_MAX) errors.push('大会名は ' + NAME_MAX + ' 文字までです');

    var prize = String(o.prizeText || '').trim();
    if (!prize) errors.push('優勝者に与える二つ名を入れてください');
    if (prize.length > TT.Titles.MAX_LENGTH) {
      errors.push('二つ名は ' + TT.Titles.MAX_LENGTH + ' 文字までです');
    }

    var lo = Number(o.ratingMin), hi = Number(o.ratingMax);
    if (!isFinite(lo) || !isFinite(hi)) errors.push('レート制限は数字で入れてください');
    else if (lo > hi) errors.push('レート制限の下限が上限を超えています');

    if (o.deckRule && !DECK_RULE_BY_ID[o.deckRule]) errors.push('デッキ制限の選び方が正しくありません');

    // 賞品のダイヤ（Ver.4.3）。0 は「ダイヤは出さない」。持っている数を超えないかは、
    // 持ち物を知っている呼び出し側（app.js）が確かめる
    var d = o.prizeDiamonds === undefined || o.prizeDiamonds === '' ? 0 : Number(o.prizeDiamonds);
    if (!isFinite(d) || Math.floor(d) !== d || d < 0) errors.push('賞品のダイヤは 0 以上の整数で入れてください');
    else if (d > PRIZE_DIAMONDS_MAX) errors.push('賞品のダイヤは ' + PRIZE_DIAMONDS_MAX + ' 個までです');

    var s = Number(o.startAt), e = Number(o.endAt);
    if (!isFinite(s) || !isFinite(e)) errors.push('開始日時と終了日時を入れてください');
    else {
      if (s <= now) errors.push('開始日時は今より後にしてください');
      if (e <= s) errors.push('終了日時は開始日時より後にしてください');
    }
    return { ok: errors.length === 0, errors: errors };
  }

  function create(o, now) {
    var v = validate(o, now);
    if (!v.ok) throw new Error(v.errors.join(' / '));
    return {
      id: o.id,
      name: String(o.name).trim(),
      ownerUid: o.ownerUid,
      ownerName: o.ownerName,
      ratingMin: Number(o.ratingMin),
      ratingMax: Number(o.ratingMax),
      prize: { text: String(o.prizeText).trim(), note: String(o.name).trim() + ' 優勝' },
      startAt: Number(o.startAt),
      endAt: Number(o.endAt),
      deckRule: o.deckRule || 'none',     // デッキ制限（Ver.4.0）
      prizeDiamonds: Number(o.prizeDiamonds) || 0,   // 賞品のダイヤ（Ver.4.3）。開いた時点で主催者から預かる
      prizeClaimed: false,
      prizeRefunded: false,
      createdAt: now,
      entries: [],
      bracket: null,
      championUid: null
    };
  }

  /* ------------------------------------------------------------------ *
   * 状態
   * ------------------------------------------------------------------ */

  /** 'recruiting' 参加受付中 / 'running' 対戦中 / 'finished' 優勝者あり / 'void' 不成立 */
  function phaseOf(t, now) {
    if (t.championUid) return 'finished';
    if (now < t.startAt) return 'recruiting';
    if (t.entries.length < MIN_ENTRIES) return 'void';
    if (now >= t.endAt) return 'void';
    return 'running';
  }

  var PHASE_LABEL = {
    recruiting: '参加受付中',
    running: '対戦中',
    finished: '終了',
    void: '不成立'
  };

  function canJoin(t, player, now) {
    if (now >= t.startAt) return { ok: false, reason: '参加の受付は終了しています' };
    if (t.entries.some(function (e) { return e.uid === player.uid; })) {
      return { ok: false, reason: 'すでに参加登録しています' };
    }
    var r = player.rating;
    if (r < t.ratingMin || r > t.ratingMax) {
      return { ok: false, reason: 'レート制限（' + t.ratingMin + '〜' + t.ratingMax + '）の外です' };
    }
    return { ok: true };
  }

  function joined(t, uid) {
    return t.entries.some(function (e) { return e.uid === uid; });
  }

  /* ------------------------------------------------------------------ *
   * 組み合わせ
   * ------------------------------------------------------------------ */

  /**
   * 参加者を無作為に並べ替えて山を作る。
   * 人数が2の冪でないぶんは空席（不戦勝）で埋める。
   * @param {function():number} rand 0〜1 の乱数。検証では固定のものを渡す。
   */
  function buildBracket(t, rand) {
    rand = rand || Math.random;
    var uids = t.entries.map(function (e) { return e.uid; });
    for (var i = uids.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = uids[i]; uids[i] = uids[j]; uids[j] = tmp;
    }

    if (uids.length < MIN_ENTRIES) { t.bracket = { rounds: [] }; return t; }

    var size = 1;
    while (size < uids.length) size *= 2;
    var seats = uids.slice();
    while (seats.length < size) seats.push(null);

    var rounds = [], count = size / 2, r = 0;
    while (count >= 1) {
      var round = [];
      for (var m = 0; m < count; m++) {
        round.push({ id: 'r' + r + 'm' + m, a: null, b: null, winner: null });
      }
      rounds.push(round);
      if (count === 1) break;
      count /= 2; r++;
    }

    /* 1回戦は端から向かい合わせに詰める。空席は必ず後ろに寄っているので、
       こうすると空席どうしの取組が生まれない（隣どうしで詰めると、
       例えば5人のときに「空席 対 空席」ができて山がひとつ死ぬ）。 */
    for (var k = 0; k < rounds[0].length; k++) {
      rounds[0][k].a = seats[k];
      rounds[0][k].b = seats[size - 1 - k];
    }

    t.bracket = { rounds: rounds };
    settle(t);
    return t;
  }

  /**
   * 決まっている勝敗を上の回戦へ反映する。
   * 空席による不戦勝を拾うのは1回戦だけ。2回戦より上の空きは
   * 「まだ相手が決まっていない」であって不戦勝ではない。
   */
  function settle(t) {
    if (!t.bracket) return t;
    var rounds = t.bracket.rounds;
    for (var r = 0; r < rounds.length; r++) {
      /* eslint-disable no-loop-func */
      (function (r) {
        rounds[r].forEach(function (mt, i) {
          if (!mt.winner && r === 0) {
            if (mt.a && !mt.b) mt.winner = mt.a;
            else if (!mt.a && mt.b) mt.winner = mt.b;
          }
          if (mt.winner && rounds[r + 1]) {
            var parent = rounds[r + 1][Math.floor(i / 2)];
            parent[i % 2 === 0 ? 'a' : 'b'] = mt.winner;
          }
        });
      })(r);
    }
    var last = rounds[rounds.length - 1];
    if (last && last[0] && last[0].winner) t.championUid = last[0].winner;
    return t;
  }

  /** 勝者を記録する。すでに決まっている取組は動かさない。 */
  function reportWinner(t, matchId, winnerUid) {
    if (!t.bracket) throw new Error('まだ組み合わせができていません');
    var found = null;
    t.bracket.rounds.forEach(function (round) {
      round.forEach(function (m) { if (m.id === matchId) found = m; });
    });
    if (!found) throw new Error('その取組はありません');
    if (found.winner) return t;                       // 二重報告は黙って無視する
    if (found.a !== winnerUid && found.b !== winnerUid) {
      throw new Error('その取組の対戦者ではありません');
    }
    found.winner = winnerUid;
    return settle(t);
  }

  /** いまその人が戦うべき取組。無ければ null。 */
  function matchFor(t, uid) {
    if (!t.bracket) return null;
    var rounds = t.bracket.rounds;
    for (var r = 0; r < rounds.length; r++) {
      for (var i = 0; i < rounds[r].length; i++) {
        var m = rounds[r][i];
        if (m.winner) continue;
        if (!m.a || !m.b) continue;                   // 相手待ち
        if (m.a === uid || m.b === uid) {
          return { round: r, match: m, opponentUid: m.a === uid ? m.b : m.a };
        }
      }
    }
    return null;
  }

  /** その人が敗退しているか */
  function isOut(t, uid) {
    if (!t.bracket) return false;
    var out = false;
    t.bracket.rounds.forEach(function (round) {
      round.forEach(function (m) {
        if (m.winner && (m.a === uid || m.b === uid) && m.winner !== uid) out = true;
      });
    });
    return out;
  }

  /** 準備完了のときに使うあいことば。両者が同じ文字列に辿り着く必要がある。 */
  function roomWord(t, matchId) {
    return 'tourney-' + t.id + '-' + matchId;
  }

  function roundName(t, r) {
    var total = t.bracket ? t.bracket.rounds.length : 0;
    var fromEnd = total - r;
    if (fromEnd === 1) return '決勝';
    if (fromEnd === 2) return '準決勝';
    if (fromEnd === 3) return '準々決勝';
    return (r + 1) + '回戦';
  }

  /* ------------------------------------------------------------------ *
   * 保存の形（不具合修正）
   * ------------------------------------------------------------------ *
   * 組み合わせは rounds[回戦][取組] という「配列の中の配列」で持っている。
   * Firestore はこれを保存できない（Nested arrays are not supported）。
   * 作成時は組み合わせが無いので保存でき、開始日時を過ぎて組み合わせを
   * 作った瞬間に失敗していた。しかも一覧は大会を1つずつ処理するので、
   * 1つの大会の失敗で一覧全体が読めなくなっていた。
   *
   * 決まりごとの側は rounds[r][m] のまま扱い、保存するときだけ
   * 各回戦を { matches: [...] } で包む（配列を持つ「物」なら保存できる）。
   * 読むときは包みを外す。以前の形（配列の中の配列）で保存された
   * このブラウザの大会も、そのまま読めるようにしてある。
   */
  function toStored(t) {
    if (!t) return t;
    var c = JSON.parse(JSON.stringify(t));
    if (c.bracket && Array.isArray(c.bracket.rounds)) {
      c.bracket.rounds = c.bracket.rounds.map(function (r) {
        return { matches: Array.isArray(r) ? r : (r && r.matches) || [] };
      });
    }
    return c;
  }

  function fromStored(doc) {
    if (!doc) return doc;
    var t = JSON.parse(JSON.stringify(doc));
    if (t.bracket && Array.isArray(t.bracket.rounds)) {
      t.bracket.rounds = t.bracket.rounds.map(function (r) {
        if (Array.isArray(r)) return r;                            // 以前の形
        return r && Array.isArray(r.matches) ? r.matches : [];    // 包んだ形
      });
    }
    return t;
  }

  TT.Tournament = {
    PRIZE_DIAMONDS_MAX: PRIZE_DIAMONDS_MAX,
    prizeDiamondsOf: prizeDiamondsOf,
    prizeState: prizeState,
    claimPrize: claimPrize,
    refundPrize: refundPrize,
    DECK_RULES: DECK_RULES,
    deckRuleOf: deckRuleOf,
    deckAllowed: deckAllowed,
    NAME_MAX: NAME_MAX,
    MIN_ENTRIES: MIN_ENTRIES,
    PHASE_LABEL: PHASE_LABEL,
    validate: validate,
    create: create,
    phaseOf: phaseOf,
    canJoin: canJoin,
    joined: joined,
    buildBracket: buildBracket,
    settle: settle,
    reportWinner: reportWinner,
    matchFor: matchFor,
    isOut: isOut,
    roomWord: roomWord,
    roundName: roundName,
    toStored: toStored,
    fromStored: fromStored
  };

})(typeof window !== 'undefined' ? window : globalThis);
