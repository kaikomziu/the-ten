/* THE TEN — 画面 */
(function (global) {
  'use strict';
  var TT = global.TT;
  var UI = {};

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  /* ---------------- カードの絵 ---------------- */

  var artCache = Object.create(null);

  function setArt(node, url) {
    node.style.backgroundImage = 'url("' + encodeURI(url) + '")';
    node.classList.add('has-art');
  }

  function applyArt(node, cardId, rarity) {
    var cands = TT.imageCandidates(cardId, rarity);
    (function attempt(i) {
      if (i >= cands.length) return;                 // 画像がなければ文字だけの面を使う
      var url = cands[i];
      if (artCache[url] === false) return attempt(i + 1);
      if (artCache[url] === true) return setArt(node, url);
      var img = new Image();
      img.onload = function () { artCache[url] = true; setArt(node, url); };
      img.onerror = function () { artCache[url] = false; attempt(i + 1); };
      img.src = url;
    })(0);
  }

  function makeCard(cardId, opts) {
    opts = opts || {};
    // 擬態の4 は相手の手札にある間だけ「最強の10」として描く（Ver.3.0）。
    // 盤面に出て解決される段階では本当の姿を出す。
    var shown = opts.asOpponent ? TT.displayIdFor(cardId, false) : cardId;
    var c = TT.CARDS[shown];
    var node = document.createElement(opts.button ? 'button' : 'div');
    node.className = 'card' + (c.program ? ' program' : '');
    if (opts.button) node.type = 'button';
    if (opts.rarity) node.dataset.rarity = String(opts.rarity);
    node.title = c.name + (c.program ? '（プログラム）' : '（' + c.value + '）') + '\n' + c.text;
    // 印刷面のあるカードは HTML と CSS で描く（Ver.8.1）。画像を読まないので軽い
    var printed = TT.cardFace && TT.cardFace(c);
    if (printed) {
      node.classList.add('printed', 'pc-' + printed.color);
      var pf = el('div', 'pf');
      pf.appendChild(el('b', 'pf-name', c.name));
      var box = el('span', 'pf-box');
      box.appendChild(el('span', 'pf-num', printed.num || c.display || String(c.value)));
      pf.appendChild(box);
      pf.appendChild(el('span', 'pf-text', printed.text));
      node.appendChild(pf);
      return node;
    }
    var face = el('div', 'face');
    face.appendChild(el('span', 'num' + (c.display ? ' sym' : ''),
      c.program ? 'PRG' : (c.display || String(c.value))));
    face.appendChild(el('span', 'nm', c.name));
    node.appendChild(face);
    applyArt(node, shown, opts.rarity);
    return node;
  }

  function slotWrap(node) {
    var s = el('div', 'card-slot');
    s.appendChild(node);
    return s;
  }

  UI.makeCard = makeCard;
  UI.slotWrap = slotWrap;

  /* ---------------- 共通パーツ ---------------- */

  var toastTimer = null;
  UI.toast = function (msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2400);
  };

  UI.sheet = function (build, cls) {
    var ov = $('overlay'), sh = clear($('sheet'));
    sh.className = 'sheet' + (cls ? ' ' + cls : '');
    build(sh, function close() { ov.hidden = true; });
    ov.hidden = false;
  };
  UI.closeSheet = function () { $('overlay').hidden = true; };

  /** 対戦中の「いま何をすればいいか」の一行（Ver.8.1） */
  UI.matchHint = function (text) {
    var n = $('match-hint');
    if (!n) return;
    n.textContent = text || '';
    n.classList.toggle('on', !!text);
  };

  UI.pips = function (node, points) {
    clear(node);
    for (var i = 0; i < TT.TARGET_POINTS; i++) {
      var p = el('i');
      if (i < points) p.className = 'on';
      node.appendChild(p);
    }
  };

  UI.fmtDuration = function (ms) {
    if (ms <= 0) return '0分';
    var m = Math.ceil(ms / 60000);
    var h = Math.floor(m / 60);
    m = m % 60;
    return (h ? h + '時間' : '') + (m || !h ? m + '分' : '');
  };

  /* ================================================================== *
   * 対戦画面
   * ================================================================== */

  function MatchView(opts) {
    this.mySeat = opts.mySeat;
    this.foeSeat = TT.other(opts.mySeat);
    this.mode = opts.mode;
    this.onQuit = opts.onQuit || function () {};
    this.timer = null;
    this.state = null;
    var self = this;
    $('match-quit').onclick = function () { self.onQuit(); };
  }

  /** 画面が見えていないか（タブが裏・画面が消えている） */
  function pageHidden() { return typeof document !== 'undefined' && document.hidden; }

  /**
   * 演出の間。画面が見えていないあいだは待たずに進む（Ver.5.1 の不具合修正）。
   * 裏に回ったタブではタイマーが大きく間引かれる（数分たつと1分に1回まで落ちる）ので、
   * 見えない演出のために待つと対戦が進まず、相手からは手が来ないまま切断に見える。
   */
  MatchView.prototype.pace = function (ms) {
    if (pageHidden()) return Promise.resolve();
    return new Promise(function (r) { setTimeout(r, ms); });
  };

  /* ---------------- コイン（Ver.4.0） ----------------
   * 表は金、裏は鋼色で、面の字も「表」「裏」。色と字の両方で一目で分かるようにする。
   * 1回およそ0.46秒。回りながら少し跳ねて、結果の面で止まる。
   * 強運の3 のように続けて投げるときは同じコインを使い回し、表の数を数えて見せる。
   * 動きを減らす設定の人には、回さずに結果だけを出す。 */
  var reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COIN_MS = 460;

  /**
   * アニメーションの終わりを待つ。ただし待ちきりにはしない（Ver.5.1 の不具合修正）。
   *
   * ブラウザはタブが裏に回ったり画面が消えたりするとアニメーションを止める。
   * 止まったアニメーションの finished は、戻ってくるまで解決しない。対戦の解決は
   * この待ちの上に乗っているので、そのあいだラウンドが進まず「固まった」ように見え、
   * 相手からは手が来ないまま切断扱いになっていた。
   * 見た目の演出なので、間に合わなければ待つのをやめて先へ進める（結果は変わらない）。
   */
  function waitAnimation(anim, ms) {
    if (!anim || !anim.finished) return Promise.resolve();
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () { if (!done) { done = true; resolve(); } };
      var timer = setTimeout(finish, ms);
      anim.finished.then(function () { clearTimeout(timer); finish(); },
                         function () { clearTimeout(timer); finish(); });   // 途中で取り消されても進む
    });
  }

  MatchView.prototype.flipCoin = async function (seat, heads, info) {
    info = info || {};
    var which = seat === this.mySeat ? 'self' : 'foe';
    var clash = document.querySelector('#screen-match .clash');
    var slot = $(which === 'self' ? 'slot-self' : 'slot-foe');
    if (!clash || !slot) return;
    this.coins = this.coins || {};
    var c = this.coins[which];
    if (!c || info.nth === 1) {
      if (c) c.box.remove();
      var box = el('div', 'coin-fx ' + which);
      var coin = el('div', 'coin');
      coin.appendChild(el('div', 'coin-face heads', '表'));
      coin.appendChild(el('div', 'coin-face tails', '裏'));
      box.appendChild(coin);
      var label = el('div', 'coin-label', '');
      box.appendChild(label);
      clash.appendChild(box);
      c = this.coins[which] = { box: box, coin: coin, label: label, heads: 0 };
    }
    clearTimeout(c.timer);
    // 自分の札の真上に出す
    var cr = clash.getBoundingClientRect(), sr = slot.getBoundingClientRect();
    c.box.style.left = (sr.left - cr.left + sr.width / 2) + 'px';
    c.box.style.top = (sr.top - cr.top + sr.height * 0.36) + 'px';
    c.box.classList.remove('landed');

    var end = (heads ? 0 : 180) + 720;          // 2回転してから結果の面で止まる
    // 回るコインそのものには回転だけを付ける。透明度も一緒に動かすと、ブラウザが
    // コインを平らな1枚として描き直し、裏返っても表の面（左右反転）が見えてしまう
    // （裏が出たのに金色の「表」に見えていた不具合）。現れる動きは外側の箱で付ける。
    if (info.nth === 1) { c.box.classList.remove('appear'); void c.box.offsetWidth; c.box.classList.add('appear'); }
    if (reduceMotion || pageHidden() || !c.coin.animate) {
      c.coin.style.transform = 'rotateY(' + (heads ? 0 : 180) + 'deg)';
    } else {
      await waitAnimation(c.coin.animate([
        { transform: 'translateY(0) rotateY(0deg) scale(.7)' },
        { transform: 'translateY(-22px) rotateY(' + Math.round(end * 0.6) + 'deg) scale(1.1)', offset: 0.55 },
        { transform: 'translateY(0) rotateY(' + end + 'deg) scale(1)' }
      ], { duration: COIN_MS, easing: 'cubic-bezier(.25,.7,.3,1)', fill: 'forwards' }), COIN_MS + 600);
    }
    if (heads) c.heads += 1;
    c.box.classList.add('landed');
    c.box.classList.toggle('is-heads', heads);
    c.box.classList.toggle('is-tails', !heads);
    var card = info.card || '';
    c.label.textContent = (info.forced ? '幸運！ ' : '')
      + (/強運/.test(card) ? '表 ×' + c.heads : /豪運/.test(card) ? (heads ? '+3' : '−3') : (heads ? '表' : '裏'));
    await this.pace(reduceMotion ? 420 : 200);
    // 続けて投げなければ、少し置いてから片づける
    var self = this;
    c.timer = setTimeout(function () {
      c.box.classList.add('gone');
      setTimeout(function () { c.box.remove(); if (self.coins[which] === c) self.coins[which] = null; }, 250);
    }, 700);
  };

  /**
   * 擬態の4 の正体を明かす（Ver.4.0）。相手には「最強の10」に見えていたので、
   * 場に出た瞬間はまず「最強の10」として置き、揺らいでから「擬態の4」に変わる。
   */
  MatchView.prototype.revealMimic = async function (which) {
    this.putCard(which, 'C019', 10, 10);
    var slot = $(which === 'self' ? 'slot-self' : 'slot-foe');
    await this.pace(reduceMotion ? 250 : 480);
    slot.classList.add('mimic-glitch');
    await this.pace(reduceMotion ? 0 : 260);
    this.putCard(which, 'C040', 4, 4);
    slot.classList.remove('mimic-glitch');
    slot.classList.add('mimic-reveal');
    var tag = el('div', 'mimic-tag', '擬態！');
    slot.appendChild(tag);
    await this.pace(reduceMotion ? 250 : 520);
    slot.classList.remove('mimic-reveal');
  };

  MatchView.prototype.log = function (msg, meta) {
    var box = $('log');
    var cls = '';
    if (meta && meta.seat) cls = meta.seat === this.mySeat ? 'self' : 'foe';
    if (meta && meta.phase === 4) cls += ' hl';
    var line = el('div', cls.trim(), msg);
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  };

  MatchView.prototype.renderSides = function () {
    var st = this.state;
    var me = st.players[this.mySeat], foe = st.players[this.foeSeat];
    // 名前の横に二つ名（Ver.4.0）。色は出どころのとおり（水色・白・金）
    var sn = clear($('self-name')), fn = clear($('foe-name'));
    sn.appendChild(UI.nameWithTitle(me.name || 'あなた', me.title ? TT.Titles.normalize(me.title) : null));
    fn.appendChild(UI.nameWithTitle(foe.name || '相手', foe.title ? TT.Titles.normalize(foe.title) : null));
    // 属性（Ver.5.0）。まとっている側の背景を色づけ、名前の横に印を出す。
    // まとった当のラウンドはまだ効かないので、そのあいだは薄く「次から」と添える
    [['self', me, sn], ['foe', foe, fn]].forEach(function (row) {
      var box = document.querySelector('#screen-match .side.' + row[0]);
      var p = row[1];
      // いま効いている属性を優先して色を出す。まだ効いていない（このラウンドにまとった）
      // ものしか無いときは、薄い色で「次から」と添える
      var active = TT.activeElement(p);
      var kind = active || p.elementPending || null;
      ['fire', 'water', 'grass', 'thunder'].forEach(function (k) { box.classList.toggle('elem-' + k, kind === k); });
      box.classList.toggle('elem-pending', !active && !!p.elementPending);
      if (kind) {
        var label = TT.ELEMENTS[kind].label
          + (active ? (p.elementPending && p.elementPending !== active ? '（次から' + TT.ELEMENTS[p.elementPending].label + '）' : '')
                    : '（次から）');
        row[2].appendChild(el('span', 'elem-badge elem-' + kind, label));
      }
    });

    // ランクマッチでは、名前の横にレートとランクを出す（Ver.4.2）
    if (this.mode === 'ranked') {
      [[sn, me], [fn, foe]].forEach(function (pair) {
        if (typeof pair[1].rating !== 'number') return;
        var tag = el('span', 'side-rating');
        tag.appendChild(el('b', null, String(pair[1].rating)));
        tag.appendChild(el('small', null, TT.rankLabel(pair[1].rating)));
        pair[0].appendChild(tag);
      });
    }
    $('self-deck').textContent = me.deckCount;
    $('foe-deck').textContent = foe.deckCount;
    $('self-trash').textContent = me.trash.length;
    $('foe-trash').textContent = foe.trash.length;
    UI.pips($('self-pips'), me.points);
    UI.pips($('foe-pips'), foe.points);
    this.renderFoeHand();
    this.renderZones();
  };

  MatchView.prototype.renderFoeHand = function () {
    var box = clear($('foe-hand'));
    this.state.players[this.foeSeat].hand.forEach(function (id) {
      box.appendChild(slotWrap(makeCard(id, { asOpponent: true })));
    });
  };

  /** プログラムゾーン（Ver.3.0） */
  MatchView.prototype.renderZones = function () {
    var st = this.state, self = this;
    [[this.mySeat, 'self-prog', 'あなた'], [this.foeSeat, 'foe-prog', '相手']].forEach(function (row) {
      var p = st.players[row[0]];
      var box = clear($(row[1]));
      if (p.zone) {
        var active = p.zoneRound < st.round;
        var wrap = slotWrap(makeCard(p.zone));
        wrap.className += ' prog-slot' + (active ? '' : ' pending');
        box.appendChild(wrap);
        box.appendChild(el('span', 'prog-label', active ? 'プログラム作動中' : '次のラウンドから作動'));
      } else if (p.hasProgram) {
        // 中身は伏せたまま「持っている」ことだけ示す
        var back = el('div', 'card program back');
        back.appendChild(el('div', 'face', '?'));
        box.appendChild(slotWrap(back));
        box.appendChild(el('span', 'prog-label muted',
          row[0] === self.mySeat ? '未展開のプログラム' : '相手は未展開のプログラムを持つ'));
      }
    });
  };

  MatchView.prototype.renderSelfHand = function (o) {
    o = o || {};
    var st = this.state, seat = this.mySeat;
    var hand = st.players[seat].hand;
    var box = clear($('self-hand'));
    var legal = o.legal || [];
    // いま何をすればいいかを、場のすぐ上に言葉で出す（Ver.8.1）
    if (o.selectable) UI.matchHint(legal.length
      ? '手札から、出すカードを1枚えらんでください' + (legal.length < hand.length ? '（暗いカードはいま出せません）' : '')
      : '出せるカードがありません');
    hand.forEach(function (id, i) {
      var node = makeCard(id, { button: !!o.selectable });
      if (o.selectable) {
        var ok = legal.indexOf(i) >= 0;
        node.disabled = !ok;
        if (!ok) {
          // なぜ出せないかを明示する。Ver.2.0 の持ち越し制限は理由が分かりにくいため。
          var why = TT.blockReason(st, seat, id, hand.length) || '出せない';
          node.dataset.why = why.split('：').pop();
          node.title = why;
        }
        else node.onclick = function () {
          box.querySelectorAll('.card').forEach(function (c) { c.classList.remove('chosen'); });
          node.classList.add('chosen');
          UI.matchHint('出すカードを決めました');
          o.onPick(i);
        };
      }
      box.appendChild(slotWrap(node));
    });
  };

  /** 今のラウンドに掛かっている制限をログに出す（Ver.2.0） */
  MatchView.prototype.showRestrictions = function (st) {
    var self = this;
    TT.SEATS.forEach(function (s) {
      var e = st.players[s].effects;
      if (!e) return;
      var parts = [];
      if (e.minValue !== null) parts.push(e.minValue + ' 以上のみ');
      if (e.maxValue !== null) parts.push(e.maxValue + ' 以下のみ');
      if (e.bannedNumber !== null) parts.push('「' + e.bannedNumber + '」は封印');
      if (e.locked && e.locked.length) {
        parts.push(e.locked.map(function (id) { return TT.CARDS[id].name; }).join('、') + ' は使用不可');
      }
      if (parts.length) {
        self.log((s === self.mySeat ? 'あなた' : '相手') + 'に制限：' + parts.join(' / '), { seat: s });
      }
    });
  };

  MatchView.prototype.startTimer = function (deadline, onExpire) {
    var node = $('turn-timer'), self = this;
    clearInterval(this.timer);
    var tick = function () {
      var left = Math.max(0, deadline - Date.now());
      node.textContent = '残り ' + Math.ceil(left / 1000) + ' 秒';
      node.classList.toggle('urgent', left <= 5000);
      if (left <= 0) { clearInterval(self.timer); self.timer = null; node.textContent = '時間切れ'; onExpire(); }
    };
    tick();
    this.timer = setInterval(tick, 200);
  };

  MatchView.prototype.stopTimer = function (label) {
    clearInterval(this.timer); this.timer = null;
    var n = $('turn-timer');
    n.classList.remove('urgent');
    n.textContent = label || '';
  };

  MatchView.prototype.setLadder = function (n) {
    var items = $('ladder').children;
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', i + 1 === n);
      items[i].classList.toggle('done', i + 1 < n);
    }
  };

  MatchView.prototype.clearArena = function () {
    ['slot-foe', 'slot-self'].forEach(function (id) {
      var s = clear($(id));
      s.appendChild(el('div', 'slot-empty', id === 'slot-self' ? 'あなたのカード' : '相手のカード'));
    });
    UI.matchHint('');
    var v = clear($('verdict'));
    v.appendChild(el('span', 'verdict-vs', '対'));
    this.setLadder(0);
  };

  MatchView.prototype.putCard = function (which, cardId, value, base) {
    var host = clear($(which === 'self' ? 'slot-self' : 'slot-foe'));
    host.appendChild(makeCard(cardId));
    // 基本値と確定値の差がこのラウンドの見どころなので、
    // 変わったときは増減と元の数もその場に出す。
    var v = el('div', 'value');
    v.appendChild(el('span', 'v-num', String(value)));
    if (value !== base) {
      v.classList.add('changed');
      var d = value - base;
      v.appendChild(el('span', 'v-delta', (d > 0 ? '+' : '−') + Math.abs(d)));
    }
    v.appendChild(el('small', null, value === base ? '基本値' : '基本値 ' + base));
    host.appendChild(v);
  };

  /* ---- MatchRunner から呼ばれるフック ---- */

  MatchView.prototype.hooks = function () {
    var self = this;
    return {
      onMatchStart: function (st) {
        self.state = st;
        clear($('log'));
        self.clearArena();
        self.renderSides();
        self.renderSelfHand({});
      },

      onRoundStart: function (roundNo, st) {
        self.showRestrictions(st);
        self.state = st;
        $('round-label').textContent = 'ラウンド ' + roundNo;
        self.clearArena();
        self.renderSides();
        self.log('— ラウンド ' + roundNo + ' —');
      },

      onSelectCard: function (legal, deadline, st) {
        self.state = st;
        return new Promise(function (resolve) {
          var done = false;
          function finish(i) {
            if (done) return;
            done = true;
            self.stopTimer('相手を待っています');
            self.renderSelfHand({});
            resolve(i);
          }
          self.renderSelfHand({ selectable: true, legal: legal, onPick: finish });
          self.startTimer(deadline, function () {
            finish(legal[Math.floor(Math.random() * legal.length)]);
          });
        });
      },

      onReveal: async function (plays, st) {
        self.state = st;
        self.stopTimer('');
        var mine = plays[self.mySeat], foes = plays[self.foeSeat];
        self.putCard('self', mine.cardId, TT.CARDS[mine.cardId].value, TT.CARDS[mine.cardId].value);
        self.putCard('foe', foes.cardId, TT.CARDS[foes.cardId].value, TT.CARDS[foes.cardId].value);
        self.renderSelfHand({});
        self.renderFoeHand();
        // 擬態の4 は「最強の10」から正体を現す（Ver.4.0）。両者のを同時に明かす
        var mimics = [];
        if (mine.cardId === 'C040') mimics.push(self.revealMimic('self'));
        if (foes.cardId === 'C040') mimics.push(self.revealMimic('foe'));
        if (mimics.length) await Promise.all(mimics);
        await self.pace(450);
      },

      onCoin: function (seat, heads, info) { return self.flipCoin(seat, heads, info); },

      onPhase: async function (n, board, st) {
        self.setLadder(n);
        if (n === 3) {
          // フェーズ2が終わった時点の値が確定値
          self.putCard('self', board[self.mySeat].cardId, board[self.mySeat].value, board[self.mySeat].base);
          self.putCard('foe', board[self.foeSeat].cardId, board[self.foeSeat].value, board[self.foeSeat].base);
          await self.pace(500);
        } else if (n === 2) {
          await self.pace(280);
        } else if (n === 4) {
          await self.pace(320);
        }
      },

      onLog: function (msg, meta) { self.log(msg, meta); },

      onWaitChoice: function (req) {
        UI.sheet(function (sh) {
          sh.appendChild(el('h3', null, '相手が選んでいます'));
          sh.appendChild(el('p', 'muted', req.prompt));
        });
      },
      onWaitChoiceEnd: function () { UI.closeSheet(); },

      onChoice: function (req, deadline) {
        return UI.askChoice(req, deadline, self.state, self.mySeat);
      },

      onResolved: async function (result, st) {
        self.state = st;
        self.setLadder(5);
        var v = clear($('verdict'));
        var w = result.winner;
        var cls = w === 'draw' ? 'draw' : (w === self.mySeat ? 'self' : 'foe');
        v.appendChild(el('div', 'call ' + cls, w === 'draw' ? '引き分け' : (w === self.mySeat ? 'あなたの勝ち' : '相手の勝ち')));
        var gained = result.points[self.mySeat] ? '+' + result.points[self.mySeat] : (result.points[self.foeSeat] ? '相手 +' + result.points[self.foeSeat] : '');
        if (gained) v.appendChild(el('div', 'gain', gained + ' ポイント'));
        if (result.voided) v.appendChild(el('div', 'gain', 'このラウンドは無効'));
        self.renderSides();
        await self.pace(1000);
      },

      /* カオス（Ver.8.0）。相手が自分に向けて使ったカードの働きかけを、自分の端末で適用する。
         相手のデータは誰も書き換えられないので、狙われた側が自分で引き受ける形にしてある。 */
      onSideEffect: function (fx) {
        if (fx.type === 'openUrl') {
          self.log('moonの1：相手に YouTube を開かされた', { seat: fx.by });
          UI.notice({
            title: 'moonの1！',
            body: '相手が moonの1 を使いました。YouTube が開きます。',
            action: {
              label: '開く',
              run: function () { try { window.open(fx.url, '_blank', 'noopener'); } catch (e) {} }
            }
          });
        } else if (fx.type === 'rename') {
          self.log('かなたの1：名前が「' + fx.name + '」に変えられた', { seat: fx.by });
          UI.toast('かなたの1：あなたの名前は「' + fx.name + '」になりました');
          if (global.App && global.App.renamedByChaos) global.App.renamedByChaos(fx.name);
        }
      },

      onPeekDeck: function (seat, cards, count) {
        if (seat !== self.mySeat) return;          // 相手の透視は中身が見えない
        if (!cards) { self.log('相手が山札を確認した（中身は見えない）', { seat: seat }); return; }
        var names = cards.map(function (c) { return TT.CARDS[c].name; });
        self.log('透視の2：あなたの山札 ' + count + ' 枚 → ' + (names.join('、') || 'なし'), { seat: seat });
        UI.toast('山札の中身を対戦ログに出しました');
      },

      onDraw: async function (drawn, st) {
        self.state = st;
        TT.SEATS.forEach(function (s) {
          var got = drawn[s] || [];
          var who = s === self.mySeat ? 'あなた' : '相手';
          if (!got.length) self.log(who + 'はドローできなかった', { seat: s });
          // 相手が引いたカードは、相手の手札に見えているのと同じ姿で書く（Ver.4.1）。
          // 本当の名前を書くと、擬態の4 を引いたことが記録から分かってしまう
          else self.log(who + 'がドロー：' + got.map(function (c) {
            return TT.CARDS[s === self.mySeat ? c : TT.displayIdFor(c, false)].name;
          }).join('、'), { seat: s });
        });
        self.renderSides();
        self.renderSelfHand({});
        await self.pace(400);
      },

      onFinish: function (result) {
        self.stopTimer('');
        clearInterval(self.timer);
      }
    };
  };

  UI.MatchView = MatchView;

  /* ---------------- 効果の選択 ---------------- */

  UI.askChoice = function (req, deadline, st, mySeat) {
    return new Promise(function (resolve) {
      var done = false, timer = null;
      function finish(pos) {
        if (done) return;
        done = true;
        clearInterval(timer);
        UI.closeSheet();
        resolve(pos);
      }
      UI.sheet(function (sh) {
        sh.appendChild(el('h3', null, req.prompt));

        if (req.zone === 'tap') {
          // 連打の0（Ver.8.0 カオス）。スタートから1秒のあいだに押した回数を数える。
          // 返すのは候補の位置なので、「位置＝回数」になるように候補を並べてある。
          var max = req.candidates.length - 1;
          sh.appendChild(el('p', 'muted', 'スタートを押してから1秒間、たくさんタップ！（上限 ' + max + ' 回）'));
          var count = el('div', 'tap-count', '0');
          sh.appendChild(count);
          var pad = el('button', 'tap-pad', 'スタート');
          pad.type = 'button';
          var n = 0, started = false, closing = false;
          pad.onclick = function () {
            if (closing) return;
            if (!started) {
              started = true;
              pad.textContent = 'たたけ！';
              pad.classList.add('live');
              setTimeout(function () {
                closing = true;
                pad.classList.remove('live');
                pad.textContent = n + ' 回！';
                pad.disabled = true;
                setTimeout(function () { finish(Math.min(n, max)); }, 450);
              }, 1000);
              return;
            }
            n = Math.min(n + 1, max);
            count.textContent = String(n);
          };
          sh.appendChild(pad);
        } else if (req.zone === 'number') {
          // 封印の4：カードではなく数字を選ぶ
          sh.appendChild(el('p', 'muted', '選んだ数字は、次のラウンド相手が出せなくなる'));
          var nums = el('div', 'numpicks');
          req.candidates.forEach(function (c, i) {
            var b = el('button', 'numpick', String(c.number));
            b.onclick = function () { finish(i); };
            nums.appendChild(b);
          });
          sh.appendChild(nums);
        } else {
          var who = req.ownerSeat === mySeat ? '自分' : '相手';
          sh.appendChild(el('p', 'muted', who + 'の' + (req.zone === 'trash' ? 'トラッシュ' : '手札') + 'から選ぶ'));
          var picks = el('div', 'picks');
          // 相手の手札は、手札の表示と同じく化けた姿で見せる（Ver.4.1）。本当の姿で出すと、
          // 絶望の1 で選ぶたびに、どれが 擬態の4 かが分かってしまっていた
          var disguise = req.ownerSeat !== mySeat && req.zone !== 'trash';
          req.candidates.forEach(function (c, i) {
            var node = makeCard(c.cardId, { button: true, asOpponent: disguise });
            node.onclick = function () { finish(i); };
            picks.appendChild(slotWrap(node));
          });
          sh.appendChild(picks);
        }
        var left = el('p', 'muted');
        sh.appendChild(left);
        timer = setInterval(function () {
          var ms = Math.max(0, deadline - Date.now());
          left.textContent = '残り ' + Math.ceil(ms / 1000) + ' 秒（時間切れで自動選択）';
          if (ms <= 0) finish(null);
        }, 200);
      });
    });
  };

  /* ================================================================== *
   * ホーム
   * ================================================================== */

  UI.renderHome = function (ctx) {
    var d = TT.Profile.data;
    $('home-rating').textContent = d.rating;
    $('home-rules-state').textContent = '全' + TT.activeCardIds().length + '種';
    var rb = clear($('home-rank-badge'));
    rb.appendChild(UI.rankBadge(d.rating, d.bestMasterPosition));
    var v = TT.Profile.deckValidation();
    $('home-deck-state').textContent =
      (d.deckSlots > 1 ? 'デッキ' + (d.activeDeck + 1) + '　' : '') +
      (v.ok ? '10枚 編成済み' : '未完成');
    var pk = TT.Profile.packStatus(ctx.now());
    $('home-pack-state').textContent = pk.free ? '無料で開ける' : ('あと ' + UI.fmtDuration(pk.remainMs) + ' / ◆10');
    // 大きな2枚は「いま押すべきか」も見せる（Ver.3.7）。無料で開けるときは光らせ、
    // デッキが未完成のときは警告にする。未完成だとどの対戦も始められないため。
    $('core-pack').classList.toggle('ready', !!pk.free);
    $('core-deck').classList.toggle('warn', !v.ok);
    $('home-shared-state').textContent = TT.Online.ready ? '' : '接続が必要';
    $('home-board-state').textContent = TT.Online.ready ? '' : '接続が必要';
    if (UI.refreshBossTile) UI.refreshBossTile(TT.App || window.App);
    // カオスマッチ（Ver.8.0）
    var cv = TT.Profile.chaosDeckValid();
    $('home-chaos-state').textContent = cv.ok
      ? 'カオス' + (TT.Profile.data.activeChaosDeck + 1) + '　編成済み'
      : 'デッキ未完成';
    var activeIds = TT.activeCardIds();
    var owned = activeIds.filter(function (k) { return d.cards[k] > 0; }).length;
    $('home-collect-state').textContent = owned + ' / ' + activeIds.length + ' 種';
    var ms = TT.Profile.missionState();
    var claimable = ms.normal.concat(ms.daily).filter(function (x) { return x.claimable; }).length;
    $('home-mission-state').textContent = claimable ? claimable + '件 受け取れる' : '';
    $('home-mission-state').classList.toggle('hot', !!claimable);   // 受け取れるものがあるときだけ目立たせる
    if (d.season) {   // シーズンパス（Ver.8.7）
      var ps = TT.Profile.passState();
      $('home-season-state').textContent = ps.claimable ? ps.claimable + '件 受け取れる' : 'S' + ps.number + '　Lv.' + ps.level;
      $('home-season-state').classList.toggle('hot', !!ps.claimable);
    }
    $('home-record').textContent = d.wins + '勝' + d.losses + '敗' + (d.draws ? d.draws + '分' : '');
    var cleared = d.towerCleared || 0;
    $('home-tower-floor').textContent =
      cleared >= TT.Tower.TOP_FLOOR ? '制覇' : TT.Profile.towerFloor() + 'F';
    $('home-streak').textContent = (d.streakCurrent || 0) + '連勝';
    // レベル（Ver.3.12）。バーは「いまのレベルの中でどこまで来たか」
    var lp = TT.Level.progress(d.exp || 0);
    $('home-lv').textContent = String(lp.level);
    $('home-lv-fill').style.width = Math.round(lp.ratio * 100) + '%';
    $('home-lv-text').textContent = lp.into + ' / ' + lp.span + ' EXP　次まで ' + (lp.span - lp.into);   // 英語では型で訳す（i18n-en.js）
    // 人数は階の定義から数える。以前は「10人」と書いたままで、階を増やしても直っていなかった。
    $('home-tower-desc').textContent = TT.Tower.TOP_FLOOR + '人の挑戦者を倒して塔を登ろう！';
    var official = TT.Profile.ownedTitles().filter(function (t) { return t.official; }).length;
    $('home-shop-state').textContent = '二つ名 ' + official + ' / ' + TT.Titles.SHOP.length + ' 種';
    $('home-tourney-state').textContent = TT.TournamentStore.isShared() ? '' : 'この端末だけ';
    var rb = TT.Profile.miniRecord('renda').best;
    $('home-mini-state').textContent = rb == null ? '3種' : 'RENDA ' + TT.MiniGames.fmtMs(rb) + ' 秒';
    $('home-rank-state').textContent = TT.Online.enabled
      ? (d.rankedMatches ? 'レート ' + d.rating : '未参加')
      : 'オフライン';
    $('home-friend-state').textContent = TT.Online.enabled
      ? ((d.friendCount || 0) + ' 人' + (UI.unreadCount() ? '　新着' + UI.unreadCount() : ''))
      : 'オフライン';
    document.querySelectorAll('.mode.net').forEach(function (b) { b.disabled = !TT.Online.enabled; });
  };

  /**
   * いまプレイしている人数（Ver.3.4）。管理者だけ名前も出す。
   * 名前が読めるかどうかは rules が決めるので、ここで弾かれても落ちずに黙る。
   */
  /**
   * ログインしているフレンド（Ver.7.0）。管理者でなくても見られる。
   * 全員の名前は出さない（それは管理者だけ）。フレンドの名前と最終ログインは
   * もともとフレンド画面で読めるものなので、新しく見えるようになる情報は無い。
   */
  UI.refreshOnlineFriends = function () {
    var box = $('friends-online');
    if (!box) return;
    if (!TT.Online.ready) { box.hidden = true; return; }
    box.hidden = false;
    clear(box).appendChild(el('p', 'muted', '読み込んでいます…'));
    TT.Online.listOnlineFriends().then(function (list) {
      clear(box);
      box.appendChild(el('div', 'friends-online-head', 'ログインしているフレンド'));
      if (!list.length) {
        box.appendChild(el('p', 'muted', 'いまログインしているフレンドはいません。'));
        return;
      }
      list.forEach(function (f) {
        var row = el('div', 'friend-online-row');
        row.appendChild(el('span', 'dot on'));
        row.appendChild(el('span', 'friend-online-name', f.name));
        if (typeof f.rating === 'number') {
          row.appendChild(el('em', 'friend-online-rating', String(f.rating)));
        }
        box.appendChild(row);
      });
    }).catch(function () {
      clear(box).appendChild(el('p', 'muted', 'フレンドの状態を読み込めませんでした。'));
    });
  };

  UI.refreshOnline = function () {
    var count = $('online-count'), names = $('online-names');
    // 送信欄は管理者にだけ出す（Ver.3.5）。本当の関所は rules の側にある。
    $('admin-mail').hidden = !(TT.Online.ready && TT.Online.isAdmin());
    if (!TT.Online.ready) {
      count.textContent = 'オフライン';
      names.hidden = true;
      return;
    }
    count.textContent = '…';
    TT.Online.countOnline().then(function (n) {
      count.textContent = n + ' 人';
    }).catch(function () { count.textContent = '取得できませんでした'; });

    UI.refreshOnlineFriends();
    if (!TT.Online.isAdmin()) { names.hidden = true; return; }
    names.hidden = false;
    clear(names).appendChild(el('p', 'muted', '読み込んでいます…'));
    TT.Online.listOnlineNames().then(function (list) {
      clear(names);
      names.appendChild(el('div', 'online-names-head', '管理者だけに見えています'));
      if (!list.length) names.appendChild(el('p', 'muted', 'いまは誰もいません。'));
      list.forEach(function (p) {
        // 押すとその人が送り先に入る（Ver.3.5）
        var row = el('button', 'online-row' + (p.uid === TT.Online.uid ? ' me' : ''));
        row.type = 'button';
        row.title = 'この人にメッセージを送る';
        row.appendChild(el('span', null, p.name));
        row.appendChild(el('em', null, TT.Online.presenceLabel(p.lastSeenAt).text));
        row.onclick = function () {
          $('mail-to').value = p.uid;
          $('mail-body').focus();
        };
        names.appendChild(row);
      });
    }).catch(function (e) {
      clear(names).appendChild(el('p', 'muted',
        '名前を読めませんでした。firestore.rules の isAdmin() に自分のIDが入っているか確かめてください。'));
    });
  };

  /** ミッションの報酬の書き方。ダイヤなら ◆N、二つ名なら「文言」。 */
  UI.rewardLabel = function (def) {
    if (def.rewardTitle) {
      var t = TT.Titles.normalize({ id: def.rewardTitle });
      return '二つ名「' + (t ? t.text : '') + '」';
    }
    return '◆' + def.reward;
  };

  UI.gotText = function (diamonds, titles) {
    var parts = [];
    if (diamonds) parts.push('◆' + diamonds);
    (titles || []).forEach(function (t) { parts.push('二つ名「' + t.text + '」'); });
    return parts.length ? parts.join(' と ') + ' を受け取りました' : '受け取れるものがありません';
  };

  /** 読んでもらう必要のあるお知らせ。閉じるまで残る。 */
  UI.notice = function (o) {
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, o.title));
      // 二つ名の贈り物は、実物の見た目（金色）で見せる（Ver.3.9）
      if (o.chip) {
        var box = el('div', 'notice-chip');
        box.appendChild(UI.titleChip(o.chip));
        box.appendChild(el('span', 'muted', '設定から付け替えられます'));
        sh.appendChild(box);
      }
      sh.appendChild(el('p', 'notice-body', o.body));
      // 手順のあるお知らせ（Ver.8.1 引っ越し案内）
      if (o.steps) {
        var ol = el('ol', 'notice-steps');
        o.steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
        sh.appendChild(ol);
      }
      if (o.extra) sh.appendChild(el('p', 'muted', o.extra));
      var act = el('div', 'actions');
      // 行き先のあるお知らせ（Ver.4.0：大会の準備完了 → 大会へ）
      if (o.action) {
        var go = el('button', 'primary', o.action.label);
        go.onclick = function () { close(); if (o.onClose) o.onClose(); o.action.run(); };
        act.appendChild(go);
      }
      var ok = el('button', o.action ? 'ghost' : 'primary', o.closeLabel || (o.action ? '閉じる' : 'OK'));
      // 閉じたことを呼び出し側へ伝える（Ver.3.5）。受け取った側は既読にする。
      ok.onclick = function () { close(); if (o.onClose) o.onClose(); };
      act.appendChild(ok);
      sh.appendChild(act);
    });
  };

  /* ================================================================== *
   * 二つ名の選択（設定）
   * ================================================================== */

  var titleSelectSig = null;

  /**
   * 設定の二つ名の選択肢を、いまの持ち物から作る。
   *
   * 以前は設定を開いたときに1回作るだけだった。運営からの二つ名（Ver.3.9）は
   * どの画面にいても届くので、設定を開いたまま届くと選択肢に出ず、付けられなかった。
   * 届いたお知らせが「設定から付け替えられます」と案内するので、まさに設定画面で
   * 待っている人ほど困る。持ち物が変わるたびに作り直す（app.js の onChange）。
   *
   * 持ち物はミッションなどで頻繁に保存されるので、二つ名の中身か付けているものが
   * 変わったときだけ作り直す。開いている選択肢を不意に閉じないため。
   */
  UI.renderTitleSelect = function (force) {
    var sel = $('set-title');
    var owned = TT.Profile.ownedTitles();
    var sig = owned.map(function (t) { return t.id; }).join(',') + '|' + (TT.Profile.data.titleId || '');
    if (!force && sig === titleSelectSig) return;
    titleSelectSig = sig;
    clear(sel);
    sel.appendChild(el('option', null, '付けない')).value = '';
    owned.forEach(function (t) {
      var o = el('option', null, t.text + (t.official ? '' : t.gift ? '（運営）' : '（大会）'));
      o.value = t.id;
      sel.appendChild(o);
    });
    sel.value = TT.Profile.data.titleId || '';
    sel.disabled = owned.length === 0;
  };

  /* ================================================================== *
   * 復元コード（Ver.3.8）
   * ================================================================== */

  /* Google・GitHub でのログイン（Ver.8.1） */
  UI.renderOAuth = function () {
    var online = !!TT.Online.ready;
    var k = online ? TT.Online.linkedKinds() : {};
    // GitHub・かるわかGAMES は自前サーバー側の状態（Ver.8.1／8.3）。読めたら描き直す
    UI._srv = UI._srv || {}; UI._srvLoading = UI._srvLoading || {};
    Object.keys(App.SERVER_LOGINS).forEach(function (p) {
      k[p] = !!UI._srv[p];
      if (online && !UI._srvLoading[p]) {
        UI._srvLoading[p] = true;
        App.githubStatus(p).then(function (s) {
          var v = s.loggedIn ? s.login : null;
          UI._srvLoading[p] = false;
          if (v !== (UI._srv[p] || null)) { UI._srv[p] = v; UI.renderOAuth(); }
        });
      }
    });
    var en = TT.OAuth.ENABLED;
    var any = en.some(function (x) { return k[x]; });
    var names = en.map(function (x) { return TT.OAuth.KINDS[x].label; }).concat(['ID とパスワード']).join(' か ');   // 「 か 」は英語で " or "（i18n-en.js）
    $('oauth-lead').textContent = !online
      ? 'ログインはオンライン接続時に使えます。'
      : any
        ? 'ログイン済みです。ほかの端末でも同じボタンを押せば、このデータで遊べます。'
        : names + ' でログインしておくと、機種変更やデータが消えたときも、同じボタンを押すだけで元に戻せます。いまのデータはそのまま引き継がれます。';
    ['google', 'github', 'karuwaka'].forEach(function (kind) {
      // 使わない方法は行ごと隠す
      document.querySelector('.oauth-row[data-kind="' + kind + '"]').hidden = en.indexOf(kind) < 0;
      var on = !!k[kind];
      var st = $('oauth-' + kind + '-state');
      st.textContent = on ? (App.SERVER_LOGINS[kind] ? 'ログイン済み（' + UI._srv[kind] + '）' : 'ログイン済み') : '';
      st.classList.toggle('on', on);
      var login = $('oauth-' + kind + '-login');
      login.hidden = !online || on;
      login.disabled = !online;
      // GitHub は預けたコードを消すだけなので、データには戻れる（復元コードが残る）。いつでも外せる
      $('oauth-' + kind + '-unlink').hidden = !(online && on && (App.SERVER_LOGINS[kind] || TT.OAuth.canUnlink(TT.Online.auth.currentUser, kind)));
    });
  };

  UI.renderAccount = function () {
    var online = !!TT.Online.ready;
    var paint = function () {
      var id = UI._acct;
      $('acct-state').textContent = id ? 'ログイン済み（' + id + '）' : '';
      $('acct-state').classList.toggle('on', !!id);
      $('acct-form').hidden = !online || !!id;
      $('acct-logout').hidden = !online || !id;
      $('acct-delete').hidden = !online || !id;
    };
    paint();
    if (online) App.accountStatus().then(function (id) { if (id !== UI._acct) { UI._acct = id; paint(); } });
  };

  UI.renderRestore = function (ctx) {
    UI.renderOAuth();
    UI.renderAccount();
    var online = !!TT.Online.ready;
    var linked = online && TT.Online.isLinked();
    var saved = online ? ctx.savedRestoreCode() : null;
    var lead = !online
      ? '復元コードはオンライン接続時に使えます。'
      : !linked
        ? 'まだ発行していません。発行しておくと、データが消えたときや機種変更のときに、このコードで元に戻せます。'
        : saved
          ? '発行済みです。スクリーンショットやメモに控えておいてください。'
          : '発行済みです。この端末には表示できるコードが控えられていません（発行した端末か、控えたメモで確認してください）。';
    $('restore-lead').textContent = lead;
    $('restore-code').hidden = !saved;
    $('restore-warn').hidden = !saved;
    if (saved) $('restore-code-text').textContent = TT.RestoreCode.format(saved);
    $('restore-issue').hidden = !(online && !linked);
    $('restore-rotate').hidden = !(linked && saved);
    $('restore-enter').hidden = !online;
  };

  /* ================================================================== *
   * ボスバトル（Ver.7.2）
   * ================================================================== */

  UI.renderBoss = function (ctx) {
    var now = ctx.now();
    var ev = TT.Boss.currentEvent(now) || TT.Boss.EVENTS[TT.Boss.EVENTS.length - 1];
    var phase = TT.Boss.phaseOf(ev, now);
    $('boss-title').textContent = ev.name;
    $('boss-lead').textContent = ev.lead;
    var fmt = function (ms) {
      var d = new Date(ms);
      return (d.getMonth() + 1) + '/' + d.getDate();
    };
    $('boss-period').textContent = '開催期間 ' + fmt(ev.startAt) + ' 〜 ' + fmt(ev.endAt - 1)
      + (phase === 'open' ? '（開催中）' : phase === 'before' ? '（まだ始まっていません）' : '（終了しました）');

    var store = TT.BossStore.get();
    var acts = clear($('boss-actions'));
    var rank = clear($('boss-rank'));
    if (!store) {
      $('boss-hp-text').textContent = '—';
      $('boss-hp-fill').style.width = '0%';
      acts.appendChild(el('p', 'muted', 'ボスバトルはオンライン接続が必要です。みんなで1体のボスを削るイベントなので、オフラインでは挑めません。'));
      return;
    }
    acts.appendChild(el('p', 'muted', '読み込んでいます…'));
    Promise.all([store.get(ev.id), store.listDamage(ev.id)]).then(function (out) {
      var state = out[0], rows = out[1];
      var hp = TT.Boss.hpOf(ev, state);
      $('boss-hp-text').textContent = hp + ' / ' + ev.hpMax;
      $('boss-hp-fill').style.width = Math.round(100 * hp / ev.hpMax) + '%';
      $('boss-hp-box').classList.toggle('down', hp <= 0);

      clear(acts);
      var myRow = rows.filter(function (r) { return r.uid === ctx.myUid(); })[0];
      if (TT.Boss.isDefeated(ev, state)) {
        acts.appendChild(el('p', 'ok', 'ボスは倒されました！ご参加ありがとうございました。'));
      } else if (phase !== 'open') {
        acts.appendChild(el('p', 'muted', phase === 'before' ? 'まだ始まっていません。' : 'このイベントは終了しました。'));
      } else {
        var go = el('button', 'primary', 'ボスに挑む');
        go.type = 'button';
        go.onclick = function () { ctx.startBoss(); };
        acts.appendChild(go);
        acts.appendChild(el('p', 'muted', 'ボスのデッキは「最強の10」＋全パックからランダム9枚。勝つと体力を1削れます。'
          + TT.Boss.STREAK_BONUS_AT + '連勝目からは2ずつ削れます。'));
        // いまの自分の連勝ぐあい
        var meRow = myRow;
        var st = (meRow && meRow.streak) || 0;
        var streakLine = el('p', 'boss-streak' + (TT.Boss.bonusActive(meRow) ? ' hot' : ''));
        streakLine.textContent = st > 0
          ? 'いま ' + st + ' 連勝中' + (TT.Boss.bonusActive(meRow)
              ? '　次に勝つと ' + TT.Boss.BONUS_DAMAGE + ' 削れます！'
              : '　あと ' + (TT.Boss.STREAK_BONUS_AT - 1 - st) + ' 勝でボーナス')
          : 'あと ' + (TT.Boss.STREAK_BONUS_AT - 1) + ' 勝で連勝ボーナス（' + TT.Boss.BONUS_DAMAGE + 'ダメージ）';
        acts.appendChild(streakLine);
      }

      // 終わったあとの報酬（Ver.7.6）。まだ受け取っていなければここで渡す
      if (TT.Boss.isOver(ev, state, now)) {
        var rw = TT.Boss.rewardState(ev, myRow, now, state);
        var rewardName = (TT.Titles.normalize({ id: TT.Boss.REWARD_TITLE_ID }) || {}).text || '';
        if (rw === 'ready') {
          // 受け取れたときだけ描き直す。空振りで描き直すと堂々巡りになる
          ctx.claimBossRewards().then(function (got) {
            if (got) UI.renderBoss(ctx);
          }).catch(function () {});
        } else if (myRow && myRow.damage > 0) {
          acts.appendChild(el('p', 'ok',
            '報酬（◆' + myRow.damage + ' と 二つ名「' + rewardName + '」）は受け取り済みです。'));
        }
      }

      clear(rank);
      var sorted = TT.Boss.rankDamage(rows);
      if (!sorted.length) {
        rank.appendChild(el('p', 'muted', 'まだ誰もダメージを与えていません。最初の1撃をどうぞ。'));
        return;
      }
      var me = ctx.myUid();
      sorted.forEach(function (r, i) {
        var row = el('div', 'boss-rank-row' + (r.uid === me ? ' me' : '') + (i < 3 ? ' medal medal-' + (i + 1) : ''));
        row.appendChild(el('span', 'boss-rank-place', '#' + (i + 1)));
        row.appendChild(UI.nameWithTitle(r.name || 'プレイヤー', r.title ? TT.Titles.normalize(r.title) : null));
        row.appendChild(el('span', 'boss-rank-streak', '最大 ' + (r.bestStreak || 0) + ' 連勝'));
        row.appendChild(el('b', 'boss-rank-dmg', String(r.damage || 0)));
        rank.appendChild(row);
      });
    }).catch(function (e) {
      clear(acts).appendChild(el('p', 'muted', '読み込めませんでした（' + e.message + '）'));
    });
  };

  /** ホームのボスバトルの見え方（体力と開催の有無） */
  UI.refreshBossTile = function (ctx) {
    var tile = $('home-boss');
    if (!tile) return;
    var now = ctx.now();
    var ev = TT.Boss.currentEvent(now);
    if (!ev) {
      tile.hidden = true;        // 開催していない間は出さない
      return;
    }
    tile.hidden = false;
    $('home-boss-name').textContent = ev.name;
    var badge = $('home-boss-hp');
    var store = TT.BossStore.get();
    if (!store) { badge.textContent = 'オフライン'; return; }
    store.get(ev.id).then(function (state) {
      var hp = TT.Boss.hpOf(ev, state);
      badge.textContent = hp > 0 ? 'HP ' + hp : '撃破';
    }).catch(function () { badge.textContent = '—'; });
  };

  /* ================================================================== *
   * 掲示板（Ver.3.10）
   * ================================================================== */

  var boardUnsub = null;       // いま購読しているもの（スレッド一覧か、1つのスレッド）
  var boardThread = null;      // 開いているスレッド（null なら一覧）
  var boardFirstDraw = false;  // スレッドを開いて最初の描画か（いちばん下まで送る）

  /** 掲示板を離れるときに購読を止める。止めないと見ていない間も読み取りが続く。 */
  UI.leaveBoard = function () {
    if (boardUnsub) { boardUnsub(); boardUnsub = null; }
  };

  function boardMode(listMode) {
    $('thread-list').hidden = !listMode;
    $('board-list').hidden = listMode;
    $('board-form').hidden = listMode;
    $('board-back').hidden = listMode;
    $('board-new-thread').hidden = !listMode;
  }

  /** スレッド一覧（Ver.3.11） */
  UI.renderBoard = function (ctx) {
    UI.leaveBoard();
    boardThread = null;
    var store = TT.BoardStore.get();
    $('board-title').textContent = '掲示板';
    $('board-thread-del').hidden = true;
    boardMode(true);
    var list = clear($('thread-list'));
    if (!store) {
      $('board-new-thread').hidden = true;
      $('board-note').textContent = '';
      list.appendChild(el('p', 'muted', '掲示板はオンライン接続が必要です。みんなで書き込む場所なので、オフラインでは読み書きできません。'));
      return;
    }
    $('board-note').textContent = '話したいことごとにスレッドを立てられます。相手を傷つける書き込みは、運営が消すことがあります。';
    list.appendChild(el('p', 'muted', '読み込んでいます…'));

    // 「最初の会話」の数と最終書き込みは1回だけ読む（一覧のたびに全件は読まない）
    var first = Object.assign({}, TT.Board.FIRST_THREAD);
    var threads = [];
    var paint = function () { drawThreadList(ctx, TT.Board.sortThreads([first].concat(threads))); };
    store.firstStats().then(function (st) {
      first.postCount = st.postCount; first.lastPostAt = st.lastPostAt; paint();
    }).catch(function () { paint(); });
    boardUnsub = store.watchThreads(function (rows) { threads = rows; paint(); }, function (e) {
      clear($('thread-list')).appendChild(el('p', 'muted', '読み込めませんでした（' + e.message + '）'));
    });
  };

  function drawThreadList(ctx, threads) {
    var list = clear($('thread-list'));
    threads.forEach(function (t) {
      var row = el('button', 'thread-row' + (t.builtin ? ' pinned' : ''));
      row.type = 'button';
      var top = el('div', 'thread-top');
      if (t.builtin) top.appendChild(el('span', 'thread-pin', '固定'));
      top.appendChild(el('strong', 'thread-title', t.title));
      row.appendChild(top);
      var meta = el('div', 'thread-meta');
      if (!t.builtin) {
        meta.appendChild(UI.nameWithTitle(t.authorName || '—', t.authorTitle ? TT.Titles.normalize(t.authorTitle) : null));
      }
      meta.appendChild(el('span', 'thread-count', t.postCount == null ? '' : t.postCount + '件'));
      meta.appendChild(el('time', 'thread-time', t.lastPostAt ? '最終 ' + fmtBoardTime(t.lastPostAt) : 'まだ書き込みなし'));
      row.appendChild(meta);
      row.onclick = function () { UI.openThread(ctx, t); };
      list.appendChild(row);
    });
    if (threads.length === 1) {
      list.appendChild(el('p', 'muted', 'ほかのスレッドはまだありません。「スレッドを立てる」から立てられます。'));
    }
  }

  /** 1つのスレッドを開く */
  UI.openThread = function (ctx, t) {
    UI.leaveBoard();
    var store = TT.BoardStore.get();
    if (!store) return UI.renderBoard(ctx);
    boardThread = t;
    boardFirstDraw = true;
    $('board-title').textContent = t.title;
    $('board-note').textContent = t.builtin
      ? 'Ver.3.10 までの書き込みは、このスレッドにまとめてあります。'
      : '';
    boardMode(false);
    UI.updateBoardCount();
    UI.refreshThreadDelete(ctx);
    clear($('board-list')).appendChild(el('p', 'muted', '読み込んでいます…'));
    boardUnsub = store.watchPosts(t.id, function (posts) {
      drawBoard(ctx, posts);
    }, function (e) {
      clear($('board-list')).appendChild(el('p', 'muted', '読み込めませんでした（' + e.message + '）'));
    });
  };

  /** スレッドを消すボタン。消せる人にだけ出す（本当の関所は firestore.rules） */
  UI.refreshThreadDelete = function (ctx) {
    var t = boardThread;
    var amAdmin = !!(TT.Online.isAdmin && TT.Online.isAdmin());
    $('board-thread-del').hidden = !(t && TT.Board.canDeleteThread(t, ctx.myUid(), amAdmin));
  };

  UI.currentThread = function () { return boardThread; };

  UI.updateBoardCount = function () {
    var n = String($('board-input').value || '').length;
    var c = $('board-count');
    c.textContent = n + ' / ' + TT.Board.BODY_MAX;
    c.classList.toggle('over', n > TT.Board.BODY_MAX);
  };

  /** スレッドを立てるシート。題名と最初の書き込みの両方が要る */
  UI.showNewThread = function (ctx) {
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, 'スレッドを立てる'));
      var f1 = el('label', 'field');
      f1.appendChild(el('span', null, '題名（' + TT.Board.THREAD_TITLE_MAX + '文字まで）'));
      var ti = el('input'); ti.type = 'text'; ti.maxLength = TT.Board.THREAD_TITLE_MAX;
      ti.placeholder = '例：デッキの相談';
      f1.appendChild(ti); sh.appendChild(f1);
      var f2 = el('label', 'field');
      f2.appendChild(el('span', null, '最初の書き込み（' + TT.Board.BODY_MAX + '文字まで）'));
      var ta = el('textarea'); ta.rows = 3; ta.maxLength = TT.Board.BODY_MAX;
      f2.appendChild(ta); sh.appendChild(f2);
      var act = el('div', 'actions');
      var no = el('button', 'ghost', 'やめる'); no.onclick = close;
      var go = el('button', 'primary', '立てる');
      go.onclick = async function () {
        go.disabled = true;
        try {
          var t = await ctx.createThread(ti.value, ta.value);
          close();
          UI.toast('スレッドを立てました');
          UI.openThread(ctx, t);
        } catch (e) { UI.toast(e.message); go.disabled = false; }
      };
      act.appendChild(no); act.appendChild(go);
      sh.appendChild(act);
    });
  };

  function drawBoard(ctx, posts) {
    var list = $('board-list');
    // 読んでいる途中で他の人が書いても、下にいたときだけ付いていく（上を読んでいるなら動かさない）
    var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    clear(list);
    if (boardThread && !boardThread.builtin) {
      boardThread.postCount = posts.length < TT.BoardStore.PAGE ? posts.length : boardThread.postCount;
      UI.refreshThreadDelete(ctx);
    }
    if (!posts.length) {
      list.appendChild(el('p', 'muted', 'まだ書き込みはありません。最初のひとことをどうぞ。'));
      return;
    }
    var me = ctx.myUid();
    var admins = global.ADMIN_UIDS || [];
    var amAdmin = TT.Online.isAdmin && TT.Online.isAdmin();
    // スレッドの中は会話なので古い順（上から下へ）に読む
    TT.Board.chronological(posts).forEach(function (p) {
      var staff = TT.Board.isStaff(p, admins);
      var item = el('article', 'board-post' + (staff ? ' staff' : '') + (p.authorUid === me ? ' mine' : ''));
      var head = el('header', 'board-head');
      head.appendChild(UI.nameWithTitle(p.authorName, p.authorTitle ? TT.Titles.normalize(p.authorTitle) : null));
      // 運営の印は作者IDで決める。規則で本人のIDしか書けないので、名前を真似てもこれは付かない
      if (staff) head.appendChild(el('span', 'board-staff', '運営'));
      head.appendChild(el('time', 'board-time', fmtBoardTime(p.createdAt)));
      item.appendChild(head);
      item.appendChild(el('p', 'board-body', p.body));   // textContent で入るので、書き込みが HTML として動くことはない
      if (p.authorUid === me || amAdmin) {
        var del = el('button', 'board-del', p.authorUid === me ? '消す' : '消す（管理者）');
        del.type = 'button';
        del.onclick = async function () {
          if (!confirm('この書き込みを消します。よろしいですか？')) return;
          try { await ctx.removeBoardPost(boardThread.id, p.id); UI.toast('消しました'); }
          catch (e) { UI.toast(e.message); }
        };
        item.appendChild(del);
      }
      list.appendChild(item);
    });
    if (boardFirstDraw || nearBottom) list.scrollTop = list.scrollHeight;
    boardFirstDraw = false;
  }

  /** 自分が書き込んだあとは、いちばん下まで送る */
  UI.scrollBoardToEnd = function () { var l = $('board-list'); l.scrollTop = l.scrollHeight; };

  function fmtBoardTime(ms) {
    if (!ms) return '';
    var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ================================================================== *
   * みんなのデッキ（Ver.3.7）
   * ================================================================== */

  var sharedTab = 'new';

  function fmtDateTime(ms) {
    if (!ms) return '—';
    var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate())
      + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  UI.renderShared = function (ctx) {
    var store = TT.SharedDeckStore.get();
    var list = clear($('shared-list'));
    var tabs = clear($('shared-tabs'));
    $('shared-new').hidden = !store;
    if (!store) {
      $('shared-note').textContent = '';
      list.appendChild(el('p', 'muted', 'みんなのデッキはオンライン接続が必要です。ほかのプレイヤーと見せ合う機能なので、オフラインでは使えません。'));
      return;
    }
    $('shared-note').textContent = '気に入ったデッキは自分のデッキ枠にコピーできます。いいねは1人1回で、もう一度押すと取り消せます。';
    [['new', '新着'], ['likes', 'いいね順'], ['mine', '自分の投稿']].forEach(function (t) {
      var b = el('button', 'tab' + (sharedTab === t[0] ? ' on' : ''), t[1]);
      b.onclick = function () { sharedTab = t[0]; UI.renderShared(ctx); };
      tabs.appendChild(b);
    });
    list.appendChild(el('p', 'muted', '読み込んでいます…'));
    store.list(sharedTab, ctx.myUid()).then(function (posts) {
      var box = clear($('shared-list'));
      if (!posts.length) {
        box.appendChild(el('p', 'muted', sharedTab === 'mine'
          ? 'まだ公開していません。「デッキを公開する」から公開できます。'
          : 'まだ公開されたデッキはありません。最初の1つを公開してみましょう。'));
        return;
      }
      posts.forEach(function (p) { box.appendChild(sharedCard(ctx, p)); });
    }).catch(function (e) {
      clear($('shared-list')).appendChild(el('p', 'muted', '読み込めませんでした（' + e.message + '）'));
    });
  };

  function sharedCard(ctx, p) {
    var me = ctx.myUid();
    var card = el('article', 'shared-card');

    var head = el('header', 'shared-head');
    var who = el('div', 'shared-who');
    who.appendChild(UI.nameWithTitle(p.authorName || '—',
      p.authorTitle ? TT.Titles.normalize(p.authorTitle) : null));
    who.appendChild(el('time', 'shared-time', fmtDateTime(p.createdAt)));
    head.appendChild(who);
    card.appendChild(head);

    card.appendChild(el('h3', 'shared-title', p.title));
    if (p.description) card.appendChild(el('p', 'shared-desc', p.description));
    card.appendChild(towerStrip(p.cards));   // 札の小さな帯（タワーと同じ見せ方）

    var foot = el('footer', 'shared-foot');
    var liked = TT.SharedDecks.likedBy(p, me);
    var mine = p.authorUid === me;
    var like = el('button', 'like-btn' + (liked ? ' on' : ''));
    like.type = 'button';
    like.appendChild(el('span', 'like-mark', liked ? '♥' : '♡'));
    like.appendChild(el('span', 'like-label', 'いいね！'));
    like.appendChild(el('b', 'like-count', String(p.likeCount || 0)));
    if (mine) { like.disabled = true; like.title = '自分の投稿にはいいねできません'; }
    like.onclick = async function () {
      like.disabled = true;
      try {
        var next = await ctx.toggleLike(p.id);
        var nowLiked = TT.SharedDecks.likedBy(next, me);
        like.classList.toggle('on', nowLiked);
        like.querySelector('.like-mark').textContent = nowLiked ? '♥' : '♡';
        like.querySelector('.like-count').textContent = String(next.likeCount);
        p.likedBy = next.likedBy; p.likeCount = next.likeCount;
      } catch (e) { UI.toast(e.message); }
      like.disabled = mine;
    };
    foot.appendChild(like);

    // このデッキを持った CPU と対戦する（Ver.7.3）。持っていないカードがあっても遊べる
    var fight = el('button', 'ghost small fight-btn', 'このデッキと対戦');
    fight.type = 'button';
    fight.onclick = function () { ctx.startSharedBattle(p); };
    foot.appendChild(fight);

    var copy = el('button', 'primary small', '自分のデッキにコピー');
    copy.onclick = function () { UI.showCopyDeck(ctx, p); };
    foot.appendChild(copy);

    if (mine || (TT.Online.isAdmin && TT.Online.isAdmin())) {
      var del = el('button', 'ghost small danger', mine ? '取り下げる' : '削除（管理者）');
      del.onclick = async function () {
        if (!confirm('この投稿を消します。よろしいですか？')) return;
        try { await ctx.removeShared(p.id); UI.toast('消しました'); UI.renderShared(ctx); }
        catch (e) { UI.toast(e.message); }
      };
      foot.appendChild(del);
    }
    card.appendChild(foot);
    return card;
  }

  /** コピー先の枠を選ぶ。足りないカードがあれば、上書きする前に見せる。 */
  UI.showCopyDeck = function (ctx, p) {
    var d = TT.Profile.data;
    var plan = TT.SharedDecks.copyPlan(p.cards, d.cards);
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, '「' + p.title + '」をコピー'));
      sh.appendChild(el('p', 'muted', 'えらんだデッキ枠の中身を、このデッキで上書きします。元に戻せません。'));

      if (!plan.ok) {
        var warn = el('div', 'copy-warn');
        warn.appendChild(el('strong', null, '持っていないカードがあります'));
        warn.appendChild(el('p', null, 'コピーはできますが、そろうまでこのデッキでは対戦できません。'));
        var ul = el('ul');
        plan.missing.forEach(function (m) {
          ul.appendChild(el('li', null, m.name + '　あと ' + (m.need - m.have) + ' 枚（' + m.have + ' / ' + m.need + '）'));
        });
        warn.appendChild(ul);
        sh.appendChild(warn);
      }

      sh.appendChild(el('div', 'sub', 'コピー先のデッキ枠'));
      var picked = d.activeDeck;
      var slots = el('div', 'copy-slots');
      for (var i = 0; i < d.deckSlots; i++) {
        (function (i) {
          var cur = d.decks[String(i)] || [];
          var b = el('button', 'copy-slot' + (i === picked ? ' on' : ''));
          b.type = 'button';
          b.appendChild(el('strong', null, 'デッキ' + (i + 1) + (i === d.activeDeck ? '（使用中）' : '')));
          b.appendChild(el('span', null, cur.length ? cur.length + '枚 入っている → 上書き' : '空'));
          b.onclick = function () {
            picked = i;
            slots.querySelectorAll('.copy-slot').forEach(function (x) { x.classList.remove('on'); });
            b.classList.add('on');
          };
          slots.appendChild(b);
        })(i);
      }
      sh.appendChild(slots);

      var act = el('div', 'actions');
      var no = el('button', 'ghost', 'やめる'); no.onclick = close;
      var go = el('button', 'primary', '上書きしてコピー');
      go.onclick = async function () {
        go.disabled = true;
        try {
          await ctx.copySharedDeck(p, picked);
          close();
          UI.toast('デッキ' + (picked + 1) + ' にコピーしました' + (plan.ok ? '' : '（足りないカードがあります）'));
        } catch (e) { UI.toast(e.message); go.disabled = false; }
      };
      act.appendChild(no); act.appendChild(go);
      sh.appendChild(act);
    });
  };

  /** 公開フォーム。公開できるのは完成しているデッキ枠だけ。 */
  UI.showPublishDeck = function (ctx) {
    var d = TT.Profile.data;
    var ready = [];
    for (var i = 0; i < d.deckSlots; i++) {
      if (TT.SharedDecks.validatePost({ title: 'x', cards: d.decks[String(i)] || [] }).ok) ready.push(i);
    }
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, 'デッキを公開する'));
      if (!ready.length) {
        sh.appendChild(el('p', 'muted', '公開できるのは、規則を満たす10枚のデッキだけです。先にデッキ編成で完成させてください。'));
        var ok = el('button', 'primary', '閉じる'); ok.onclick = close;
        var a0 = el('div', 'actions'); a0.appendChild(ok); sh.appendChild(a0);
        return;
      }
      var picked = ready.indexOf(d.activeDeck) >= 0 ? d.activeDeck : ready[0];
      sh.appendChild(el('div', 'sub', '公開するデッキ'));
      var slots = el('div', 'copy-slots');
      var preview = el('div', 'publish-preview');
      function showPreview() { clear(preview).appendChild(towerStrip(d.decks[String(picked)])); }
      ready.forEach(function (i) {
        var b = el('button', 'copy-slot' + (i === picked ? ' on' : ''));
        b.type = 'button';
        b.appendChild(el('strong', null, 'デッキ' + (i + 1)));
        b.onclick = function () {
          picked = i; showPreview();
          slots.querySelectorAll('.copy-slot').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
        };
        slots.appendChild(b);
      });
      sh.appendChild(slots);
      showPreview();
      sh.appendChild(preview);

      var t = el('label', 'field');
      t.appendChild(el('span', null, 'タイトル（' + TT.SharedDecks.TITLE_MAX + '文字まで）'));
      var ti = el('input'); ti.type = 'text'; ti.maxLength = TT.SharedDecks.TITLE_MAX;
      ti.placeholder = '例：9と8で押しきる';
      t.appendChild(ti); sh.appendChild(t);

      var ds = el('label', 'field');
      ds.appendChild(el('span', null, '説明（' + TT.SharedDecks.DESC_MAX + '文字まで・なくてもよい）'));
      var ta = el('textarea'); ta.rows = 3; ta.maxLength = TT.SharedDecks.DESC_MAX;
      ta.placeholder = '使い方やねらいなど';
      ds.appendChild(ta); sh.appendChild(ds);

      var act = el('div', 'actions');
      var no = el('button', 'ghost', 'やめる'); no.onclick = close;
      var go = el('button', 'primary', '公開する');
      go.onclick = async function () {
        go.disabled = true;
        try {
          await ctx.publishDeck(picked, ti.value, ta.value);
          close();
          UI.toast('公開しました');
          sharedTab = 'mine';
          UI.renderShared(ctx);
        } catch (e) { UI.toast(e.message); go.disabled = false; }
      };
      act.appendChild(no); act.appendChild(go);
      sh.appendChild(act);
    }, 'wide');
  };

  /* ================================================================== *
   * 管理者：全プレイヤー（Ver.3.6）
   * ================================================================== */

  var adminRows = [], adminCursor = null, adminDone = false;

  function fmtSeen(ms) {
    if (!ms) return '—';
    var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  UI.renderAdmin = function (ctx) {
    var list = clear($('admin-list'));
    $('admin-more').hidden = true;
    // 画面の出し分けはここで。本当の関所は firestore.rules の isAdmin()。
    if (!TT.Online.ready || !TT.Online.isAdmin()) {
      list.appendChild(el('p', 'muted', 'この画面は管理者だけが使えます（オンライン接続が必要です）。'));
      return;
    }
    adminRows = []; adminCursor = null; adminDone = false;
    UI.adminLoadMore(ctx);
  };

  UI.adminLoadMore = function (ctx) {
    var list = $('admin-list');
    if (!adminRows.length) clear(list).appendChild(el('p', 'muted', '読み込んでいます…'));
    TT.Online.adminListUsers(adminCursor).then(function (page) {
      adminRows = adminRows.concat(page.rows);
      adminCursor = page.cursor;
      adminDone = page.done;
      UI.adminDraw(ctx);
    }).catch(function (e) {
      clear(list).appendChild(el('p', 'muted',
        '読み込めませんでした。firestore.rules を反映（デプロイ）したか確かめてください。（' + e.message + '）'));
    });
  };

  UI.adminDraw = function (ctx) {
    var list = clear($('admin-list'));
    var rows = TT.Admin.filter(adminRows, $('admin-filter').value);
    if (!rows.length) list.appendChild(el('p', 'muted', '該当するプレイヤーはいません。'));

    var head = el('div', 'admin-row admin-head');
    ['名前', '勝敗', 'カード', 'ダイヤ', 'レート', 'タワー'].forEach(function (h) {
      head.appendChild(el('span', null, h));
    });
    if (rows.length) list.appendChild(head);

    rows.forEach(function (r) {
      var row = el('button', 'admin-row');
      row.type = 'button';
      var who = el('span', 'admin-who');
      who.appendChild(UI.nameWithTitle(r.name, r.title));
      row.appendChild(who);
      row.appendChild(el('span', null, r.wins + '勝' + r.losses + '敗'));
      row.appendChild(el('span', null, r.cardsTotal + '枚'));
      row.appendChild(el('span', null, '◆' + r.diamonds));
      row.appendChild(el('span', null, r.rating == null ? '—' : String(r.rating)));
      row.appendChild(el('span', null, r.towerCleared + 'F'));
      row.onclick = function () { UI.adminShowUser(ctx, r); };
      list.appendChild(row);
    });
    $('admin-more').hidden = adminDone;
  };

  /** 1人ぶんの詳しい表示。フレンドは開いたときに読みに行く。 */
  UI.adminShowUser = function (ctx, r) {
    UI.sheet(function (sh, close) {
      var h = el('h3');
      h.appendChild(UI.nameWithTitle(r.name, r.title));
      sh.appendChild(h);
      sh.appendChild(el('p', 'muted admin-uid', 'ID：' + r.uid));

      var grid = el('div', 'admin-stats');
      [['勝敗', r.wins + '勝 ' + r.losses + '敗 ' + r.draws + '分'],
       ['所持カード', r.cardsTotal + '枚（' + r.cardsKinds + '種）'],
       ['所持ダイヤ', '◆' + r.diamonds],
       ['ランクマッチレート', r.rating == null ? 'ランク戦なし' : r.rating + '（' + r.rankedMatches + '戦）'],
       ['タワー制覇', r.towerCleared + 'F'],
       ['二つ名', r.title ? r.title.text : 'なし'],
       ['最後にオンライン', fmtSeen(r.lastSeenAt)]].forEach(function (p) {
        var d = el('div');
        d.appendChild(el('span', null, p[0]));
        d.appendChild(el('b', null, p[1]));
        grid.appendChild(d);
      });
      sh.appendChild(grid);

      sh.appendChild(el('div', 'sub', 'フレンド一覧'));
      var fl = el('div', 'admin-friends');
      fl.appendChild(el('p', 'muted', '読み込んでいます…'));
      sh.appendChild(fl);
      TT.Online.adminFriends(r.uid).then(function (friends) {
        clear(fl);
        if (!friends.length) return fl.appendChild(el('p', 'muted', 'フレンドはいません。'));
        friends.forEach(function (f) {
          var b = el('button', 'admin-friend');
          b.type = 'button';
          b.appendChild(el('span', null, f.name));
          b.appendChild(el('em', null, f.uid.slice(0, 8) + '…'));
          // フレンドの名前から、その人の詳しい表示へ飛べる
          b.onclick = function () {
            TT.Online.adminGetUser(f.uid).then(function (u) {
              if (u) UI.adminShowUser(ctx, u); else UI.toast('その人のデータはありません');
            });
          };
          fl.appendChild(b);
        });
      }).catch(function (e) {
        clear(fl).appendChild(el('p', 'muted', 'フレンドを読めませんでした（' + e.message + '）'));
      });

      // 二つ名を贈る（Ver.3.9）。贈った二つ名は金色で、相手が次に来たときに届く。
      sh.appendChild(el('div', 'sub', '二つ名を贈る'));
      var giftRow = el('div', 'gift-row');
      var gi = el('input');
      gi.type = 'text'; gi.maxLength = TT.Titles.MAX_LENGTH;
      gi.placeholder = TT.Titles.MAX_LENGTH + '文字まで';
      var preview = el('span', 'gift-preview');
      var showPreview = function () {
        clear(preview);
        var g = TT.Titles.makeGift(gi.value);
        if (g) preview.appendChild(UI.titleChip(g));
      };
      gi.oninput = showPreview;
      var giftBtn = el('button', 'primary small', '贈る');
      giftBtn.onclick = async function () {
        giftBtn.disabled = true;
        try {
          var g = await TT.Online.giftTitle(r.uid, gi.value);
          gi.value = ''; showPreview();
          UI.toast(r.name + ' さんに「' + g.text + '」を贈りました');
        } catch (e) { UI.toast(e.message); }
        giftBtn.disabled = false;
      };
      giftRow.appendChild(gi); giftRow.appendChild(preview); giftRow.appendChild(giftBtn);
      sh.appendChild(giftRow);

      // この人へのメッセージ（Ver.3.5 の送信をここからも使えるように）
      sh.appendChild(el('div', 'sub', 'メッセージを送る'));
      var ta = el('textarea');
      ta.rows = 2; ta.maxLength = 300; ta.placeholder = '300文字まで';
      sh.appendChild(ta);

      var act = el('div', 'actions');
      var no = el('button', 'ghost', '閉じる'); no.onclick = close;
      var send = el('button', 'primary', '送る');
      send.onclick = async function () {
        send.disabled = true;
        try { await TT.Online.sendAdminMessage(r.uid, ta.value); ta.value = ''; UI.toast(r.name + ' さんに送りました'); }
        catch (e) { UI.toast(e.message); }
        send.disabled = false;
      };
      act.appendChild(no); act.appendChild(send);
      sh.appendChild(act);
    }, 'wide');
  };

  /* ================================================================== *
   * カード売買（Ver.3.5）
   * ================================================================== */

  var marketTab = 'buy';
  var RARITY_LABEL = { 1: 'ノーマル', 2: 'ノーマル', 3: 'レア', 4: 'スーパーレア' };

  UI.renderMarket = function (ctx) {
    var store = TT.MarketStore.get();
    var body = clear($('market-body'));
    var tabs = clear($('market-tabs'));

    if (!store) {
      $('market-note').textContent = '';
      body.appendChild(el('p', 'muted',
        'カード売買にはオンライン接続が必要です。ほかのプレイヤーがいて初めて成り立つので、' +
        'オフラインでは出品も購入もできません。'));
      return;
    }
    $('market-note').textContent = '所持 ◆' + TT.Profile.data.diamonds +
      '。出品したカードは売れるか取り下げるまで預かります。売れた代金は次に開いたときに受け取れます。';

    [['buy', '買う'], ['sell', '売る'], ['mine', '自分の出品']].forEach(function (t) {
      var b = el('button', 'tab' + (marketTab === t[0] ? ' on' : ''), t[1]);
      b.onclick = function () { marketTab = t[0]; UI.renderMarket(ctx); };
      tabs.appendChild(b);
    });

    if (marketTab === 'sell') return renderSell(ctx, body);

    body.appendChild(el('p', 'muted', '読み込んでいます…'));
    var me = ctx.myUid();
    // 開いたついでに、売れていた代金を受け取っておく
    ctx.marketCollect().then(function (r) {
      if (r.count) UI.toast('カードが ' + r.count + ' 枚売れて、◆' + r.total + ' を受け取りました');
      return marketTab === 'buy' ? store.open() : store.mine(me);
    }).then(function (rows) {
      var box = clear($('market-body'));
      if (marketTab === 'buy') {
        rows = rows.filter(function (l) { return l.sellerUid !== me; });
        if (!rows.length) return box.appendChild(el('p', 'muted', 'いま出品されているカードはありません。'));
        var grid = el('div', 'market-grid');
        rows.forEach(function (l) { grid.appendChild(listingCell(ctx, l, 'buy')); });
        box.appendChild(grid);
      } else {
        if (!rows.length) return box.appendChild(el('p', 'muted', 'まだ出品していません。'));
        var list = el('div', 'market-grid');
        rows.forEach(function (l) { list.appendChild(listingCell(ctx, l, 'mine')); });
        box.appendChild(list);
      }
    }).catch(function (e) {
      clear($('market-body')).appendChild(el('p', 'muted', '読み込めませんでした: ' + e.message));
    });
  };

  var LISTING_STATE = { open: '出品中', sold: '売れた', cancelled: '取り下げ' };

  function listingCell(ctx, l, mode) {
    var cell = el('div', 'market-cell ' + l.status);
    cell.appendChild(makeCard(l.cardId, { rarity: l.rarity }));
    cell.appendChild(el('div', 'market-rar', RARITY_LABEL[l.rarity] || ''));
    cell.appendChild(el('div', 'market-price', '◆' + l.price));

    if (mode === 'buy') {
      cell.appendChild(el('div', 'market-who', l.sellerName || '—'));
      var btn = el('button', 'primary small', '買う');
      btn.disabled = TT.Profile.data.diamonds < l.price;
      if (btn.disabled) btn.title = 'ダイヤが足りません';
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          await ctx.marketBuy(l.id);
          UI.toast(TT.CARDS[l.cardId].name + ' を買いました');
        } catch (e) { UI.toast(e.message); }
        UI.renderMarket(ctx);
      };
      cell.appendChild(btn);
    } else {
      var st = l.status === 'sold' && l.paid ? '売れた（受取済）' : LISTING_STATE[l.status];
      cell.appendChild(el('div', 'market-state ' + l.status, st));
      if (l.status === 'open') {
        var cancel = el('button', 'ghost small', '取り下げる');
        cancel.onclick = async function () {
          cancel.disabled = true;
          try { await ctx.marketCancel(l.id); UI.toast('取り下げました。カードは手元に戻りました'); }
          catch (e) { UI.toast(e.message); }
          UI.renderMarket(ctx);
        };
        cell.appendChild(cancel);
      }
    }
    return cell;
  }

  /** 売れる余りのあるカードだけを並べる。デッキで使っている分は出さない。 */
  function renderSell(ctx, body) {
    var d = TT.Profile.data, rows = [];
    TT.CARD_LIST.forEach(function (c) {
      [4, 3, 1].forEach(function (r) {
        var n = TT.Market.sellable(d, c.id, r);
        if (n > 0) rows.push({ cardId: c.id, rarity: r, n: n });
      });
    });
    if (!rows.length) {
      body.appendChild(el('p', 'muted',
        '売れる余りのカードがありません。デッキで使っている分と、配布を終了したカードは売れません。'));
      return;
    }
    body.appendChild(el('p', 'muted', 'デッキで使っている分は並びません。どのデッキも崩れないように、余りだけを売れます。'));
    var grid = el('div', 'market-grid');
    rows.forEach(function (row) {
      var cell = el('div', 'market-cell');
      cell.appendChild(makeCard(row.cardId, { rarity: row.rarity }));
      cell.appendChild(el('div', 'market-rar', RARITY_LABEL[row.rarity]));
      cell.appendChild(el('div', 'market-who', '売れる余り ' + row.n + ' 枚'));
      var btn = el('button', 'primary small', '出品する');
      btn.onclick = function () { UI.showListForm(ctx, row); };
      cell.appendChild(btn);
      grid.appendChild(cell);
    });
    body.appendChild(grid);
  }

  UI.showListForm = function (ctx, row) {
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, TT.CARDS[row.cardId].name + '（' + RARITY_LABEL[row.rarity] + '）を出品'));
      var wrap = el('div', 'market-form-card');
      wrap.appendChild(makeCard(row.cardId, { rarity: row.rarity }));
      sh.appendChild(wrap);
      var f = el('label', 'field');
      f.appendChild(el('span', null, '値段（◆' + TT.Market.PRICE_MIN + '〜' + TT.Market.PRICE_MAX + '）'));
      var input = el('input');
      input.type = 'number'; input.min = TT.Market.PRICE_MIN; input.max = TT.Market.PRICE_MAX;
      input.step = '1'; input.value = '10';
      f.appendChild(input);
      sh.appendChild(f);
      sh.appendChild(el('p', 'muted', '出品するとカードは手元から預かります。取り下げればいつでも戻ります。'));
      var act = el('div', 'actions');
      var no = el('button', 'ghost', 'やめる'); no.onclick = close;
      var go = el('button', 'primary', '出品する');
      go.onclick = async function () {
        var price = Number(input.value);
        var bad = TT.Market.checkPrice(price);
        if (bad) return UI.toast(bad);
        go.disabled = true;
        try {
          await ctx.marketList(row.cardId, row.rarity, price);
          close();
          UI.toast('◆' + price + ' で出品しました');
          marketTab = 'mine';
          UI.renderMarket(ctx);
        } catch (e) { UI.toast(e.message); go.disabled = false; }
      };
      act.appendChild(no); act.appendChild(go);
      sh.appendChild(act);
    });
  };

  /* ================================================================== *
   * ミニゲーム（Ver.3.3）
   * ================================================================== */

  var COIN_URL = 'https://the-ten-coin.netlify.app';

  UI.renderMinigames = function (ctx) {
    var host = clear($('mini-list'));

    // 別サイトのゲーム。ここで遊べるふりはせず、外に出ることを明示する。
    var coin = el('a', 'mini-card');
    coin.href = COIN_URL;
    coin.target = '_blank';
    coin.rel = 'noopener noreferrer';
    coin.appendChild(el('div', 'mini-name', 'THE TEN COIN'));
    coin.appendChild(el('p', 'mini-lead', 'コインを集めるクリッカー。別のサイトで遊びます。'));
    coin.appendChild(el('span', 'mini-ext', '別サイトを開く'));
    host.appendChild(coin);

    ['renda', 'count'].forEach(function (id) {
      var g = TT.MiniGames.GAMES[id];
      var rec = TT.Profile.miniRecord(id);
      var card = el('button', 'mini-card');
      card.type = 'button';
      card.appendChild(el('div', 'mini-name', g.name));
      card.appendChild(el('p', 'mini-lead', g.lead));
      var meta = el('div', 'mini-meta');
      meta.appendChild(el('span', null, '自己記録 ' +
        (rec.best == null ? '—' : TT.MiniGames.fmtMs(rec.best) + ' 秒')));
      meta.appendChild(el('span', null, '対戦 ' + rec.wins + '勝' + rec.losses + '敗'));
      card.appendChild(meta);
      card.onclick = function () { ctx.openMini(id); };
      host.appendChild(card);
    });
  };

  /* ---- 遊ぶ画面 ----------------------------------------------------- *
   * 2つのゲームは進み方が同じなので、1つの流れで書いている。
   *   idle → （countdown）→ running → done
   * 違うのは「押したときに何をするか」と「終わりの判定」だけ。
   * ------------------------------------------------------------------ */

  var mini = null;   // いま遊んでいるゲームの状態

  function miniStop() {
    if (mini && mini.raf) cancelAnimationFrame(mini.raf);
    if (mini && mini.timer) clearInterval(mini.timer);
    if (mini) mini.raf = mini.timer = null;
  }
  UI.leaveMini = function () { miniStop(); mini = null; };

  UI.renderMini = function (ctx, gameId, battle) {
    miniStop();
    var g = TT.MiniGames.GAMES[gameId];
    mini = {
      game: gameId, phase: 'idle', taps: [], startAt: 0, score: null,
      battle: battle || null, raf: null, timer: null
    };
    draw(ctx, g);
  };

  function draw(ctx, g) {
    var host = clear($('mini-pane'));
    var rec = TT.Profile.miniRecord(g.id);

    // 見出しは「題名＋戻る」だけにする。narrow な枠だと説明まで入れると折り返す。
    var head = el('div', 'pane-head');
    head.appendChild(el('h2', null, g.name));
    var back = el('button', 'ghost small', '一覧へ');
    back.onclick = function () { UI.leaveMini(); ctx.show('minigames'); };
    head.appendChild(back);
    host.appendChild(head);
    host.appendChild(el('p', 'muted mini-rule', g.rule));

    if (mini.battle) {
      var bar = el('div', 'mini-battle-bar');
      bar.appendChild(el('span', null, 'オンラインバトル'));
      bar.appendChild(el('strong', null, mini.battle.opponentName || '相手'));
      host.appendChild(bar);
    }

    host.appendChild(buildStage(ctx, g));

    var foot = el('div', 'mini-records');
    foot.appendChild(rowStat('自己記録', rec.best == null ? '—' : TT.MiniGames.fmtMs(rec.best) + ' 秒'));
    foot.appendChild(rowStat('対戦成績', rec.wins + '勝 ' + rec.losses + '敗 ' + rec.draws + '分'));
    host.appendChild(foot);

    if (!mini.battle) {
      var online = el('button', 'ghost', 'オンラインバトルを探す');
      online.onclick = function () { ctx.startMiniBattle(g.id); };
      host.appendChild(online);
    }
  }

  function rowStat(label, value) {
    var d = el('div');
    d.appendChild(el('span', null, label));
    d.appendChild(el('b', null, value));
    return d;
  }

  function buildStage(ctx, g) {
    var stage = el('div', 'mini-stage');

    var read = el('div', 'mini-readout');
    var big = el('div', 'mini-big', '—');
    read.appendChild(big);
    read.appendChild(el('div', 'mini-sub', ''));
    stage.appendChild(read);

    var btn = el('button', 'mini-btn');
    btn.type = 'button';
    stage.appendChild(btn);

    var note = el('p', 'mini-note muted', '');
    stage.appendChild(note);

    var sub = read.querySelector('.mini-sub');

    function paint() {
      if (g.id === 'renda') {
        var n = mini.taps.length;
        if (mini.phase === 'done') {
          big.textContent = TT.MiniGames.fmtMs(mini.score);
          sub.textContent = '秒 ／ 10回';
        } else if (mini.phase === 'running') {
          big.textContent = TT.MiniGames.fmtMs(Date.now() - mini.startAt);
          sub.textContent = '残り ' + (TT.MiniGames.TAPS - n) + ' 回';
        } else {
          big.textContent = '10';
          sub.textContent = '回押す';
        }
        btn.textContent = mini.phase === 'done' ? 'もう一度' : 'RENDA';
        btn.className = 'mini-btn' + (mini.phase === 'running' ? ' hot' : '');
      } else {
        if (mini.phase === 'done') {
          big.textContent = TT.MiniGames.fmtMs(mini.elapsed);
          sub.textContent = '秒（10秒との差 ' + TT.MiniGames.fmtGap(mini.elapsed) + '）';
        } else if (mini.phase === 'running') {
          // 計測中に時間を見せない。これが見えるとゲームが成立しない。
          big.textContent = '- . - - -';
          sub.textContent = '計測中';
        } else {
          big.textContent = '10.000';
          sub.textContent = '秒を狙う';
        }
        btn.textContent = mini.phase === 'done' ? 'もう一度'
          : mini.phase === 'running' ? 'STOP' : 'START';
        btn.className = 'mini-btn' + (mini.phase === 'running' ? ' hot' : '');
      }
    }

    function finish(score, extra) {
      miniStop();
      mini.phase = 'done';
      mini.score = score;
      if (extra) mini.elapsed = extra;
      paint();
      if (mini.battle) ctx.submitMiniScore(score);
      else {
        TT.Profile.recordMiniPlay(g.id, score).then(function (r) {
          note.textContent = r.newBest ? '自己記録を更新しました。' : '';
          draw(ctx, g);
        });
      }
    }

    btn.onclick = function () {
      var now = Date.now();
      if (mini.phase === 'done') { UI.renderMini(ctx, g.id, mini.battle); return; }

      if (g.id === 'renda') {
        if (mini.phase === 'idle') {
          mini.phase = 'running'; mini.startAt = now; mini.taps = [now];
          var tick = function () { if (mini.phase === 'running') { paint(); mini.raf = requestAnimationFrame(tick); } };
          mini.raf = requestAnimationFrame(tick);
        } else {
          mini.taps.push(now);
        }
        if (mini.taps.length >= TT.MiniGames.TAPS) {
          finish(TT.MiniGames.rendaScore(mini.taps));
          return;
        }
        paint();
      } else {
        if (mini.phase === 'idle') {
          mini.phase = 'running'; mini.startAt = now;
          paint();
        } else {
          var elapsed = now - mini.startAt;
          finish(TT.MiniGames.countScore(elapsed), elapsed);
        }
      }
    };

    paint();
    return stage;
  }

  /** オンライン対戦の結果表示 */
  UI.showMiniResult = function (o) {
    UI.sheet(function (sh, close) {
      var head = el('div', 'result-head');
      var kind = o.outcome === 'win' ? 'win' : o.outcome === 'lose' ? 'lose' : 'draw';
      head.appendChild(el('div', 'big ' + kind,
        o.outcome === 'win' ? '勝利' : o.outcome === 'lose' ? '敗北' : '引き分け'));
      head.appendChild(el('div', 'why',
        'あなた ' + TT.MiniGames.fmtMs(o.mine) + ' 秒　／　' +
        (o.foeName || '相手') + ' ' + TT.MiniGames.fmtMs(o.theirs) + ' 秒'));
      sh.appendChild(head);
      if (o.newBest) sh.appendChild(el('p', 'muted', '自己記録を更新しました。'));
      var act = el('div', 'actions');
      var again = el('button', 'ghost', 'もう一度さがす');
      again.onclick = function () { close(); o.onAgain(); };
      var home = el('button', 'primary', '一覧へ');
      home.onclick = function () { close(); o.onHome(); };
      act.appendChild(again); act.appendChild(home);
      sh.appendChild(act);
    });
  };

  /* ================================================================== *
   * 二つ名とショップ（Ver.3.2）
   * ================================================================== */

  /** 二つ名の見た目。公式は水色、それ以外は白。色は出どころを表す。 */
  UI.titleChip = function (title) {
    if (!title) return null;
    var kind = title.official ? ' official' : title.gift ? ' gift' : '';
    // 順位のバッジ（Ver.8.10）。地をダイヤ・銀・銅などで塗る。id から決めるので写しても落ちない
    var place = title.place || (TT.Season && TT.Season.placeKindOf(title.id));
    if (place) kind = ' place place-' + place;
    // シーズンのランクの二つ名（Ver.8.11）。頭にランクの色の印を付ける
    var tier = TT.Season && TT.Season.rankTierOf(title.id);
    if (tier) kind = ' season-rank season-rank-' + tier;
    var chip = el('span', 'title-chip' + kind, title.text);
    if (title.note) chip.title = title.note;
    return chip;
  };

  /** 名前＋二つ名。二つ名が無ければ名前だけ返す。 */
  UI.nameWithTitle = function (name, title, cls) {
    var wrap = el('span', 'named' + (cls ? ' ' + cls : ''));
    var chip = UI.titleChip(title);
    if (chip) wrap.appendChild(chip);
    wrap.appendChild(el('span', 'named-name', name));
    return wrap;
  };

  UI.renderShop = function (ctx) {
    $('shop-gems').textContent = '所持 ◆' + TT.Profile.data.diamonds;
    var list = clear($('shop-list'));
    TT.Titles.SHOP.forEach(function (def) {
      var owned = TT.Profile.hasTitle(def.id);
      var row = el('div', 'shop-row' + (owned ? ' owned' : ''));
      var left = el('div', 'shop-left');
      left.appendChild(UI.titleChip(TT.Titles.normalize({ id: def.id })));
      left.appendChild(el('p', 'shop-note', def.note));
      row.appendChild(left);

      if (owned) {
        row.appendChild(el('span', 'shop-owned', '所持済み'));
      } else {
        var buy = el('button', 'primary small', '◆' + def.price + ' で買う');
        buy.disabled = TT.Profile.data.diamonds < def.price;
        buy.onclick = async function () {
          buy.disabled = true;
          try {
            var got = await TT.Profile.buyTitle(def.id);
            ctx.syncTop();
            UI.toast('「' + got.text + '」を手に入れました');
            UI.renderShop(ctx);
          } catch (e) {
            UI.toast(e.message);
            UI.renderShop(ctx);
          }
        };
        row.appendChild(buy);
      }
      list.appendChild(row);
    });
  };

  /* ================================================================== *
   * 大会（Ver.3.2）
   * ================================================================== */

  var tourneyTab = 'open';

  function fmtTime(ms) {
    var d = new Date(ms);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  UI.prepTournamentForm = function () {
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var local = function (ms) {
      var d = new Date(ms);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
        + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    };
    var now = Date.now();
    if (!$('tn-start').value) $('tn-start').value = local(now + 60 * 60 * 1000);
    if (!$('tn-end').value)   $('tn-end').value   = local(now + 25 * 60 * 60 * 1000);
    $('tn-dia-have').textContent = '　所持 ◆' + (TT.Profile.data.diamonds || 0);
    var rule = $('tn-rule');
    if (!rule.options.length) {
      TT.Tournament.DECK_RULES.forEach(function (r) {
        var o = el('option', null, r.label); o.value = r.id; rule.appendChild(o);
      });
    }
  };

  UI.renderTournaments = function (ctx) {
    $('tourney-scope').textContent = TT.TournamentStore.isShared()
      ? 'サーバー上の大会です。ほかの人が開いた大会にも参加できます。'
      : 'オフラインのため、大会はこのブラウザにだけ保存されます。対戦にはオンライン接続が必要です。';

    var tabs = clear($('tourney-tabs'));
    [['open', '募集中・開催中'], ['mine', '自分の大会'], ['done', '終了']].forEach(function (t) {
      var b = el('button', 'tab' + (tourneyTab === t[0] ? ' on' : ''), t[1]);
      b.onclick = function () { tourneyTab = t[0]; UI.renderTournaments(ctx); };
      tabs.appendChild(b);
    });

    var host = clear($('tourney-list'));
    host.appendChild(el('p', 'muted', '読み込んでいます…'));

    ctx.listTournaments().then(function (all) {
      var now = ctx.now();
      var me = ctx.myUid();
      var shown = all.filter(function (t) {
        var ph = TT.Tournament.phaseOf(t, now);
        if (tourneyTab === 'mine') return t.ownerUid === me || TT.Tournament.joined(t, me);
        if (tourneyTab === 'done') return ph === 'finished' || ph === 'void';
        return ph === 'recruiting' || ph === 'running';
      });

      var box = clear($('tourney-list'));
      if (!shown.length) {
        box.appendChild(el('p', 'muted', tourneyTab === 'open'
          ? 'いま開かれている大会はありません。「大会作成」から開けます。'
          : '該当する大会はありません。'));
        return;
      }
      shown.forEach(function (t) {
        var ph = TT.Tournament.phaseOf(t, now);
        var row = el('button', 'tourney-row ' + ph);
        row.type = 'button';
        var head = el('div', 'tourney-head');
        head.appendChild(el('strong', null, t.name));
        head.appendChild(el('span', 'tourney-phase ' + ph, TT.Tournament.PHASE_LABEL[ph]));
        if (TT.Tournament.joined(t, me)) head.appendChild(el('span', 'tourney-mine', '参加中'));
        row.appendChild(head);

        var meta = el('div', 'tourney-meta');
        meta.appendChild(el('span', null, '主催 ' + t.ownerName));
        meta.appendChild(el('span', null, 'レート ' + t.ratingMin + '〜' + t.ratingMax));
        var dr = TT.Tournament.deckRuleOf(t);
        if (dr.id !== 'none') meta.appendChild(el('span', 'tourney-rule', dr.label));
        meta.appendChild(el('span', null, t.entries.length + ' 人'));
        meta.appendChild(el('span', null, fmtTime(t.startAt) + ' 開始'));
        row.appendChild(meta);

        var prize = el('div', 'tourney-prize');
        prize.appendChild(el('span', 'muted', '賞品'));
        prize.appendChild(UI.titleChip(TT.Titles.makeCustom(t.prize.text, t.prize.note)));
        if (TT.Tournament.prizeDiamondsOf(t)) prize.appendChild(el('b', 'prize-dia', '＋◆' + t.prizeDiamonds));
        row.appendChild(prize);

        row.onclick = function () { ctx.openTournament(t.id); };
        box.appendChild(row);
      });
    }).catch(function (e) {
      clear($('tourney-list')).appendChild(el('p', 'muted', '読み込めませんでした: ' + e.message));
    });
  };

  UI.renderTournament = function (ctx, t) {
    var now = ctx.now(), me = ctx.myUid();
    var ph = TT.Tournament.phaseOf(t, now);
    var host = clear($('tourney-detail'));

    var head = el('div', 'pane-head');
    var h = el('div');
    h.appendChild(el('h2', null, t.name));
    h.appendChild(el('p', 'muted', '主催 ' + t.ownerName));
    head.appendChild(h);
    var back = el('button', 'ghost small', '大会一覧へ');
    back.onclick = function () { ctx.show('tournaments'); };
    head.appendChild(back);
    host.appendChild(head);

    var info = el('div', 'tourney-info');
    [['状態', TT.Tournament.PHASE_LABEL[ph]],
     ['レート制限', t.ratingMin + '〜' + t.ratingMax],
     ['デッキ制限', TT.Tournament.deckRuleOf(t).label],
     ['参加受付', fmtTime(t.startAt) + ' まで'],
     ['終了日時', fmtTime(t.endAt)],
     ['参加者', t.entries.length + ' 人']].forEach(function (p) {
      var d = el('div');
      d.appendChild(el('span', null, p[0]));
      d.appendChild(el('b', null, p[1]));
      info.appendChild(d);
    });
    host.appendChild(info);

    var prize = el('div', 'tourney-prize big');
    prize.appendChild(el('span', 'muted', '優勝者の賞品'));
    prize.appendChild(UI.titleChip(TT.Titles.makeCustom(t.prize.text, t.prize.note)));
    var pd = TT.Tournament.prizeDiamondsOf(t);
    if (pd) {
      prize.appendChild(el('b', 'prize-dia', '＋◆' + pd));
      var ps = TT.Tournament.prizeState(t, now);
      prize.appendChild(el('span', 'muted prize-state', {
        held: '（主催者が預けています）', claimable: '（優勝者が受け取れます）',
        refundable: '（不成立のため主催者に返ります）', claimed: '（優勝者が受け取りました）',
        refunded: '（主催者に払い戻しました）' }[ps] || ''));
    }
    host.appendChild(prize);

    /* ---- いまできること ---- */
    var act = el('div', 'tourney-actions');
    if (ph === 'recruiting') {
      if (TT.Tournament.joined(t, me)) {
        act.appendChild(el('p', 'muted', '参加登録しました。開始日時になると組み合わせが決まります。'));
        var leave = el('button', 'ghost small', '参加を取り消す');
        leave.onclick = function () { ctx.leaveTournament(t.id); };
        act.appendChild(leave);
      } else {
        var chk = TT.Tournament.canJoin(t, { uid: me, rating: TT.Profile.data.rating }, now);
        if (chk.ok) {
          var join = el('button', 'primary', '参加登録する');
          join.onclick = function () { ctx.joinTournament(t.id); };
          act.appendChild(join);
        } else {
          act.appendChild(el('p', 'muted', chk.reason));
        }
      }
    } else if (ph === 'running') {
      var cur = TT.Tournament.matchFor(t, me);
      if (cur) {
        var foe = t.entries.filter(function (e) { return e.uid === cur.opponentUid; })[0];
        act.appendChild(el('p', null,
          TT.Tournament.roundName(t, cur.round) + '：' + (foe ? foe.name : '相手') + ' と対戦します。'));
        var fitNow = TT.Tournament.deckAllowed(t, TT.Profile.activeDeckCards());
        if (!fitNow.ok) {
          act.appendChild(el('p', 'tourney-warn', 'いまのデッキは「' + fitNow.rule.label + '」に合いません（'
            + fitNow.bad.map(function (id) { return TT.CARDS[id].name; }).join('・') + '）。デッキ編成で組み直してください。'));
        }
        var ready = el('button', 'primary', '準備完了');
        ready.onclick = function () { ctx.readyTournament(t.id, cur.match.id); };
        act.appendChild(ready);
        act.appendChild(el('p', 'muted', '相手も準備完了を押すと対戦が始まります。'));
      } else if (TT.Tournament.isOut(t, me)) {
        act.appendChild(el('p', 'muted', '敗退しました。おつかれさまでした。'));
      } else if (TT.Tournament.joined(t, me)) {
        act.appendChild(el('p', 'muted', '次の相手が決まるのを待っています。'));
      } else {
        act.appendChild(el('p', 'muted', 'この大会には参加していません。'));
      }
    } else if (ph === 'finished') {
      var champ = t.entries.filter(function (e) { return e.uid === t.championUid; })[0];
      var line = el('p', 'tourney-champ');
      line.appendChild(el('span', null, '優勝　'));
      line.appendChild(el('strong', null, champ ? champ.name : '—'));
      act.appendChild(line);
      if (t.championUid === me) {
        act.appendChild(el('p', 'muted', '二つ名を受け取りました。設定から付け替えられます。'));
      }
    } else {
      act.appendChild(el('p', 'muted', t.entries.length < TT.Tournament.MIN_ENTRIES
        ? '参加者が ' + TT.Tournament.MIN_ENTRIES + ' 人に届かなかったため、不成立で終了しました。'
        : '終了日時までに決勝が終わらなかったため、優勝者なしで終了しました。'));
    }
    host.appendChild(act);

    /* ---- 参加者 / 組み合わせ ---- */
    if (!t.bracket || !t.bracket.rounds.length) {
      host.appendChild(el('div', 'sub', '参加者'));
      var ul = el('div', 'tourney-entries');
      t.entries.forEach(function (e) {
        var row = el('div', 'tourney-entry' + (e.uid === me ? ' me' : ''));
        row.appendChild(UI.nameWithTitle(e.name, e.title ? TT.Titles.normalize(e.title) : null));
        row.appendChild(el('em', null, String(e.rating)));
        ul.appendChild(row);
      });
      if (!t.entries.length) ul.appendChild(el('p', 'muted', 'まだ誰も登録していません。'));
      host.appendChild(ul);
    } else {
      host.appendChild(el('div', 'sub', '組み合わせ'));
      var nameOf = {};
      t.entries.forEach(function (e) { nameOf[e.uid] = e.name; });
      var grid = el('div', 'bracket');
      t.bracket.rounds.forEach(function (round, r) {
        var col = el('div', 'bracket-round');
        col.appendChild(el('div', 'bracket-label', TT.Tournament.roundName(t, r)));
        round.forEach(function (m) {
          var box = el('div', 'bracket-match');
          [m.a, m.b].forEach(function (uid) {
            var seat = el('div', 'bracket-seat');
            if (!uid) seat.className += ' empty';
            else if (m.winner === uid) seat.className += ' win';
            else if (m.winner) seat.className += ' lose';
            if (uid === me) seat.className += ' me';
            seat.textContent = uid ? (nameOf[uid] || '—') : (r === 0 ? '不戦勝' : '—');
            box.appendChild(seat);
          });
          col.appendChild(box);
        });
        grid.appendChild(col);
      });
      host.appendChild(grid);
    }
  };

  /* ================================================================== *
   * 連勝モード（Ver.3.1）
   * ================================================================== */

  UI.renderStreak = function () {
    var d = TT.Profile.data;
    $('streak-current').textContent = String(d.streakCurrent || 0);
    $('streak-best').textContent = String(d.streakBest || 0);
  };

  /* ================================================================== *
   * タワー（Ver.3.0）
   * ================================================================== */

  /** 階の状態。'clear'（突破済み）/ 'open'（いま挑める）/ 'locked'（未開放） */
  function towerStateOf(floor) {
    var cleared = TT.Profile.data.towerCleared || 0;
    if (floor <= cleared) return 'clear';
    if (floor === TT.Profile.towerFloor()) return 'open';
    return 'locked';
  }

  var TOWER_STATE_LABEL = { clear: '突破済み', open: '挑戦できる', locked: '未開放' };

  UI.renderTower = function (ctx) {
    var cleared = TT.Profile.data.towerCleared || 0;
    var top = TT.Tower.TOP_FLOOR;
    $('tower-progress').textContent = cleared >= top
      ? '全 ' + top + ' 階 制覇'
      : cleared + ' / ' + top + ' 階 突破';

    var list = clear($('tower-list'));
    TT.Tower.FLOORS.forEach(function (f) {
      var state = towerStateOf(f.floor);
      var li = el('li', 'tower-floor ' + state + (f.boss ? ' boss' : ''));

      var row = el('button', 'tower-row');
      row.type = 'button';
      row.appendChild(el('span', 'tower-no', f.floor + 'F'));

      var body = el('div', 'tower-body');
      var head = el('div', 'tower-head');
      head.appendChild(el('strong', null, f.name));
      head.appendChild(el('span', 'tower-state', TOWER_STATE_LABEL[state]));
      body.appendChild(head);
      body.appendChild(el('p', 'tower-intro', f.intro));
      body.appendChild(towerStrip(f.deck));
      row.appendChild(body);

      row.onclick = function () { UI.showTowerFloor(ctx, f); };
      li.appendChild(row);
      list.appendChild(li);
    });
  };

  /** 一覧に出す小さなデッキ帯。同じ数字でも別のカードなので、名前まで出す。 */
  function towerStrip(cards) {
    var strip = el('div', 'tower-deck');
    TT.Tower.deckSummary(cards).forEach(function (e) {
      var cell = el('div', 'tower-chip');
      var wrap = slotWrap(makeCard(e.cardId));
      if (e.count > 1) wrap.appendChild(el('span', 'tower-x', '×' + e.count));
      cell.appendChild(wrap);
      cell.appendChild(el('span', 'tower-chip-name', TT.CARDS[e.cardId].name));
      strip.appendChild(cell);
    });
    return strip;
  }

  UI.showTowerFloor = function (ctx, f) {
    var state = towerStateOf(f.floor);
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, f.floor + 'F　' + f.name));
      sh.appendChild(el('p', 'tower-quote', '「' + f.intro + '」'));

      sh.appendChild(el('h4', 'tower-sub', '相手のデッキ'));
      var grid = el('div', 'tower-sheet-deck');
      TT.Tower.deckSummary(f.deck).forEach(function (e) {
        var cell = el('div', 'cell');
        cell.appendChild(makeCard(e.cardId));
        cell.appendChild(el('div', 'tower-n', '×' + e.count));
        grid.appendChild(cell);
      });
      sh.appendChild(grid);

      var act = el('div', 'actions');
      if (state === 'locked') {
        sh.appendChild(el('p', 'muted', (f.floor - 1) + 'F を突破すると挑めます。'));
        var back = el('button', 'primary', '閉じる');
        back.onclick = close;
        act.appendChild(back);
      } else {
        var cancel = el('button', 'ghost', 'やめる');
        cancel.onclick = close;
        var go = el('button', 'primary', state === 'clear' ? 'もう一度挑む' : '挑む');
        go.onclick = function () { close(); ctx.startTower(f.floor); };
        act.appendChild(cancel);
        act.appendChild(go);
      }
      sh.appendChild(act);
    }, 'wide');
  };

  /* ================================================================== *
   * デッキ編成
   * ================================================================== */

  /**
   * デッキ編成での並び順（Ver.5.3）。数字の小さい順（0→10）に並べる。
   * 以前はカードID順（＝パックごとの登録順）だったので、同じ数字のカードが
   * 別のパックに散らばって見えていた。数字を持たないプログラムは最後に置く。
   */
  function byNumber(a, b) {
    var av = a.program ? 99 : a.value, bv = b.program ? 99 : b.value;
    if (av !== bv) return av - bv;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;   // 同じ数字どうしは登録順で安定させる
  }

  /**
   * 画面の位置を保ったまま作り直す（Ver.7.2 の不具合修正）。
   *
   * デッキ編成はカードを押すたびに一覧を作り直している。作り直しの途中で
   * いったん中身が空になると、ページの高さがその瞬間だけ縮み、ブラウザが
   * スクロール位置をいちばん上に詰めてしまう。作り直しが終わっても位置は
   * 戻らないので、スマホのように一覧が長い画面では、押すたびに上へ飛んでいた。
   * 作り直しの前後で位置を覚えて戻す。
   */
  function keepScroll(fn) {
    var y = global.scrollY || (document.documentElement || {}).scrollTop || 0;
    // 押したボタンは作り直しで消える。焦点が外れた拍子に先頭へ飛ぶ機種があるので、
    // 先に自分で外しておく（消えたあとに外れるより行儀がよい）
    var act = document.activeElement;
    if (act && act.blur && act !== document.body) { try { act.blur(); } catch (e) {} }
    fn();
    var restore = function () {
      var now = global.scrollY || (document.documentElement || {}).scrollTop || 0;
      if (Math.abs(now - y) > 1) global.scrollTo(0, y);
    };
    restore();                                       // 高さが縮んで詰められたぶん
    if (global.requestAnimationFrame) global.requestAnimationFrame(restore);
    setTimeout(restore, 60);                         // 焦点外れなど、あとから来るぶん
  }
  UI.keepScroll = keepScroll;

  /* ================================================================== *
   * カオスマッチ（Ver.8.0）
   * ================================================================== */

  UI.renderChaos = function (ctx) {
    var v = TT.Profile.chaosDeckValid();
    var deck = TT.Profile.chaosDeckCards();

    var line = clear($('chaos-deckline'));
    var slot = el('div', 'chaos-slotline');
    slot.appendChild(el('b', null, 'カオスデッキ ' + (TT.Profile.data.activeChaosDeck + 1)));
    slot.appendChild(el('span', v.ok ? 'ok' : 'ng',
      v.ok ? '編成済み（10 / 10）' : deck.length + ' / 10 枚'));
    line.appendChild(slot);
    var edit = el('button', 'ghost small', 'デッキを組む');
    edit.type = 'button';
    edit.onclick = function () { ctx.show('chaosdeck'); };
    line.appendChild(edit);

    var acts = clear($('chaos-actions'));
    if (!v.ok) {
      acts.appendChild(el('p', 'muted', 'カオスデッキを10枚そろえると挑めます。3つの枠は、はじめから全部使えます。'));
    } else {
      var cpu = el('button', 'primary', 'カオスCPUと対戦');
      cpu.type = 'button';
      cpu.onclick = function () { ctx.startChaos('cpu'); };
      acts.appendChild(cpu);
      var net = el('button', 'ghost', 'オンラインで対戦');
      net.type = 'button';
      net.disabled = !(TT.Online && TT.Online.ready);
      net.onclick = function () { ctx.startChaos('online'); };
      acts.appendChild(net);
      if (net.disabled) acts.appendChild(el('p', 'muted', 'オンライン対戦には接続が必要です。'));
    }
    acts.appendChild(el('p', 'muted',
      'カオスマッチの勝敗は、ミッションにもレートにも経験値にも入りません。'));

    var grid = clear($('chaos-cards'));
    TT.CHAOS_IDS.forEach(function (id) {
      var cell = el('div', 'cell');
      cell.appendChild(makeCard(id, {}));
      grid.appendChild(cell);
    });
  };

  UI.renderChaosDeck = function (ctx) {
    var d = TT.Profile.data;
    var deck = TT.Profile.chaosDeckCards();

    /* --- 枠（3つともはじめから使える） --- */
    var slots = clear($('chaosdeck-slots'));
    for (var si = 0; si < 3; si++) {
      (function (i) {
        var cards = (d.chaosDecks || {})[String(i)] || [];
        var ok = TT.Profile.chaosDeckValid(i).ok;
        var b = el('button', 'slot' + (i === d.activeChaosDeck ? ' on' : ''));
        b.appendChild(el('span', 'slot-no', 'カオス ' + (i + 1)));
        b.appendChild(el('span', 'slot-state' + (ok ? ' ok' : ''),
          cards.length + ' / 10' + (ok ? '　編成済み' : '')));
        b.onclick = async function () {
          await TT.Profile.selectChaosDeck(i);
          keepScroll(function () { UI.renderChaosDeck(ctx); });
        };
        slots.appendChild(b);
      })(si);
    }

    var cur = clear($('chaosdeck-current'));
    var shown = deck.map(function (id, i) { return { id: id, at: i }; })
      .sort(function (x, y) { return byNumber(TT.CARDS[x.id], TT.CARDS[y.id]) || x.at - y.at; });
    for (var i = 0; i < 10; i++) {
      if (shown[i]) {
        (function (sl) {
          var node = makeCard(sl.id, { button: true });
          node.onclick = function () {
            deck.splice(sl.at, 1); TT.Profile.commit();
            keepScroll(function () { UI.renderChaosDeck(ctx); });
          };
          cur.appendChild(slotWrap(node));
        })(shown[i]);
      } else {
        cur.appendChild(el('div', 'empty'));
      }
    }

    var v = TT.validateDeck(deck, d.cards, { chaos: true });
    var st = clear($('chaosdeck-status'));
    if (v.ok) st.appendChild(el('p', 'ok', 'このデッキでカオスマッチに挑めます。'));
    else {
      st.appendChild(el('p', 'ng', deck.length + ' / 10 枚。'));
      var ul = el('ul');
      v.errors.forEach(function (e) { ul.appendChild(el('li', null, e)); });
      st.appendChild(ul);
    }
    st.appendChild(el('p', 'muted',
      'カオスデッキの決まり：10枚ちょうど／同じカードは2枚まで／最強の10 は色違い合わせて1枚まで。'
      + '数字の重なりは自由です（0 のカードが多いので、ふつうの「同じ数字2枚まで」は外してあります）。'));

    var used = {};
    deck.forEach(function (id) { used[id] = (used[id] || 0) + 1; });
    var tensInDeck = deck.filter(function (id) { return TT.tenKey(id); }).length;

    var pool = clear($('chaosdeck-pool'));
    TT.Profile.chaosPool().forEach(function (id) {
      var c = TT.CARDS[id];
      var chaosCard = TT.isChaosCard(id);
      var have = chaosCard ? 2 : (d.cards[id] || 0);     // カオス専用は常に2枚ぶん使える
      var left = have - (used[id] || 0);
      var tenFull = !!TT.tenKey(id) && tensInDeck >= 1;
      var blocked = left <= 0 || (used[id] || 0) >= 2 || tenFull || deck.length >= 10;

      var cell = el('div', 'cell' + (blocked ? ' exhausted' : '') + (chaosCard ? ' chaos-cell' : ''));
      var node = makeCard(id, { button: true, rarity: chaosCard ? 0 : bestRarity(id) });
      node.disabled = blocked;
      node.onclick = function () {
        deck.push(id); TT.Profile.commit();
        keepScroll(function () { UI.renderChaosDeck(ctx); });
      };
      cell.appendChild(node);
      cell.appendChild(el('span', 'own', chaosCard ? 'カオス' : (left + '/' + have)));
      pool.appendChild(cell);
    });
  };

  UI.renderDeck = function (ctx) {
    var d = TT.Profile.data;
    var deck = TT.Profile.activeDeckCards();

    /* --- デッキ枠（Ver.2.0） --- */
    var slots = clear($('deck-slots'));
    for (var si = 0; si < TT.Profile.deckSlotMax(); si++) {
      (function (i) {
        if (i < d.deckSlots) {
          var v = TT.Profile.deckValidation(i);
          var b = el('button', 'slot' + (i === d.activeDeck ? ' on' : ''));
          b.appendChild(el('span', 'slot-no', 'デッキ ' + (i + 1)));
          b.appendChild(el('span', 'slot-state' + (v.ok ? ' ok' : ''),
            (function () {
              var cards = d.decks[String(i)];
              var pg = TT.countPrograms(cards);
              return cards.length + ' / 10' + (pg ? '（うちPRG' + pg + '）' : '')
                   + (v.ok ? '　編成済み' : '');
            })()));
          b.onclick = async function () {
            await TT.Profile.selectDeck(i);
            keepScroll(function () { UI.renderDeck(ctx); });
          };
          slots.appendChild(b);
        } else if (i === d.deckSlots) {
          var cost = TT.Profile.deckSlotCost();
          var lock = el('button', 'slot locked');
          lock.appendChild(el('span', 'slot-no', 'デッキ ' + (i + 1)));
          lock.appendChild(el('span', 'slot-state', '◆' + cost + ' で解放'));
          lock.disabled = d.diamonds < cost;
          lock.onclick = async function () {
            try {
              await TT.Profile.unlockDeckSlot();
              UI.toast('デッキ枠を解放しました');
              keepScroll(function () { UI.renderDeck(ctx); });
            } catch (e) { UI.toast(e.message); }
          };
          slots.appendChild(lock);
        } else {
          var soon = el('div', 'slot locked dim');
          soon.appendChild(el('span', 'slot-no', 'デッキ ' + (i + 1)));
          soon.appendChild(el('span', 'slot-state', '前の枠を解放すると開く'));
          slots.appendChild(soon);
        }
      })(si);
    }

    var cur = clear($('deck-current'));
    // 並べ替えるのは見た目だけ。外すときは、並べ替える前の位置を使う
    var shown = deck.map(function (id, i) { return { id: id, at: i }; })
      .sort(function (x, y) { return byNumber(TT.CARDS[x.id], TT.CARDS[y.id]) || x.at - y.at; });
    for (var i = 0; i < 10; i++) {
      if (shown[i]) {
        (function (slot) {
          var node = makeCard(slot.id, { button: true });
          node.onclick = function () {
            deck.splice(slot.at, 1); TT.Profile.commit();
            keepScroll(function () { UI.renderDeck(ctx); });
          };
          cur.appendChild(slotWrap(node));
        })(shown[i]);
      } else {
        cur.appendChild(el('div', 'empty'));
      }
    }

    var v = TT.validateDeck(deck, d.cards);
    var st = clear($('deck-status'));
    if (v.ok) st.appendChild(el('p', 'ok', 'このデッキで対戦できます。'));
    else {
      st.appendChild(el('p', 'ng', deck.length + ' / 10 枚。あと少しです。'));
      var ul = el('ul');
      v.errors.forEach(function (e) { ul.appendChild(el('li', null, e)); });
      st.appendChild(ul);
    }

    var used = {};
    deck.forEach(function (id) { used[id] = (used[id] || 0) + 1; });
    var byVal = {};
    deck.forEach(function (id) {
      var c = TT.CARDS[id];
      if (c.program) return;   // プログラムは数字の勘定に入れない
      byVal[c.value] = (byVal[c.value] || 0) + 1;
    });

    var tensInDeck = deck.filter(function (id) { return TT.tenKey(id); }).length;
    var pool = clear($('deck-pool'));
    var hiddenRetired = 0;
    TT.CARD_LIST.slice().sort(byNumber).forEach(function (c) {
      var have = d.cards[c.id] || 0;
      if (!have) return;
      if (TT.isRetiredCard(c.id)) { hiddenRetired++; return; }   // Ver.3.4
      var left = have - (used[c.id] || 0);
      // プログラムは数字を持たないので、別枠で1枚までを見る（Ver.3.0）
      var valueFull = c.program ? TT.countPrograms(deck) >= 1 : (byVal[c.value] || 0) >= 2;
      // 最強の10 は色違いも合わせて1枚まで（Ver.6.0）
      var tenFull = !!TT.tenKey(c.id) && tensInDeck >= 1;
      var blocked = left <= 0 || valueFull || tenFull || deck.length >= 10;

      var cell = el('div', 'cell' + (blocked ? ' exhausted' : ''));
      var node = makeCard(c.id, { button: true, rarity: bestRarity(c.id) });
      node.disabled = blocked;
      node.onclick = function () {
        deck.push(c.id); TT.Profile.commit();
        keepScroll(function () { UI.renderDeck(ctx); });
      };
      cell.appendChild(node);
      // 「入れられる残り / 持っている数」を言葉で（Ver.8.1）
      var own = el('span', 'own', 'あと' + left + '枚');
      own.title = '持っている ' + have + ' 枚のうち、デッキに入れられる残り';
      cell.appendChild(own);
      pool.appendChild(cell);
    });

    if (!pool.children.length) {
      pool.appendChild(el('p', 'muted', 'まだカードを持っていません。パックを開けてみてください。'));
    }
    if (hiddenRetired) {
      pool.appendChild(el('p', 'muted retired-note',
        '配布を終えた「プログラム時代」のカード（' + hiddenRetired + '種）は、デッキに入れられません。'));
    }
  };

  function bestRarity(cardId) {
    var r = TT.Profile.data.cardsByRarity[cardId];
    // 売って 0 になったレア度はキーだけ残る（Ver.3.5）。数が無いものは数えない。
    var keys = r ? Object.keys(r).filter(function (k) { return r[k] > 0; }) : [];
    if (!keys.length) return 0;
    return Math.max.apply(null, keys.map(Number));
  }
  UI.bestRarity = bestRarity;

  /* ================================================================== *
   * カード鑑賞
   * ================================================================== */

  UI.collectionPack = null;

  UI.renderCollection = function () {
    var d = TT.Profile.data;
    // 配布を終えたパック（第三弾）は見せない（Ver.3.12）。持ち物からは消していない。
    // 以前に第三弾の欄を開いていても、配布中の最初のパックに戻す
    var packs = TT.activePacks();
    if (!UI.collectionPack || !packs.some(function (p) { return p.id === UI.collectionPack; })) {
      UI.collectionPack = packs[0].id;
    }

    var tabs = clear($('collection-tabs'));
    packs.forEach(function (pk) {
      var have = pk.cards.filter(function (id) { return d.cards[id]; }).length;
      var b = el('button', 'tab' + (pk.id === UI.collectionPack ? ' on' : ''));
      b.appendChild(el('span', null, pk.name));
      b.appendChild(el('em', null, have + '/' + pk.cards.length));
      b.onclick = function () { UI.collectionPack = pk.id; UI.renderCollection(); };
      tabs.appendChild(b);
    });

    var grid = clear($('collection-grid'));
    var owned = 0;
    // そのパックから引けるカードを出す（Ver.6.0）。スーパーパックのように、ほかのパックの
    // カードを含むパックがあるので、「カードの所属」ではなく「パックの中身」で選ぶ
    TT.PACK_BY_ID[UI.collectionPack].cards.map(function (id) { return TT.CARDS[id]; }).forEach(function (c) {
      var have = d.cards[c.id] || 0;
      if (have) owned++;
      var rar = bestRarity(c.id);
      var cell = el('div', 'cell' + (have ? '' : ' locked'));
      var node = makeCard(c.id, { button: true, rarity: rar || 0 });
      node.onclick = function () { UI.showCardDetail(c.id, have, rar); };
      cell.appendChild(node);
      cell.appendChild(el('div', 'rar', have ? TT.stars(rar || 1) : '　'));
      cell.appendChild(el('div', 'nm', have ? c.name + ' ×' + have : '???'));
      grid.appendChild(cell);
    });
    var active = TT.activeCardIds();
    var all = active.filter(function (id) { return d.cards[id]; }).length;
    $('collection-count').textContent =
      'このパック ' + owned + ' / ' + TT.PACK_BY_ID[UI.collectionPack].cards.length +
      ' ／ 全体 ' + all + ' / ' + active.length +
      ' ／ 通算 ' + d.totalCardsObtained + ' 枚獲得';
  };

  UI.showCardDetail = function (cardId, have, rar) {
    var c = TT.CARDS[cardId];
    UI.sheet(function (sh, close) {
      sh.appendChild(el('h3', null, c.name));
      var meta = el('p', 'muted',
        (c.program ? 'プログラム' : '基本値 ' + c.value)
        + ' ／ ' + (c.phase ? 'フェーズ' + c.phase + 'で発動' : c.program ? 'ゾーンにある間ずっと発動' : '効果なし'));
      sh.appendChild(meta);
      var wrap = el('div', 'picks');
      wrap.appendChild(slotWrap(makeCard(cardId, { rarity: rar || 0 })));
      sh.appendChild(wrap);
      sh.appendChild(el('p', null, have ? c.text : 'まだ持っていません。'));
      if (have) {
        var byR = TT.Profile.data.cardsByRarity[cardId] || {};
        var line = Object.keys(byR).sort().map(function (k) { return TT.stars(Number(k)) + ' ×' + byR[k]; }).join('　');
        sh.appendChild(el('p', 'muted', line));
      }
      var act = el('div', 'actions');
      var b = el('button', 'primary', '閉じる'); b.onclick = close;
      act.appendChild(b); sh.appendChild(act);
    });
  };

  /* ================================================================== *
   * パック
   * ================================================================== */

  var packTick = null;

  UI.selectedPack = null;

  UI.renderPack = function (ctx) {
    if (!UI.selectedPack || (TT.PACK_BY_ID[UI.selectedPack] || {}).retired) {
      var last = TT.PACK_BY_ID[TT.Profile.data.lastPackId];
      UI.selectedPack = last && !last.retired ? last.id : TT.activePacks()[0].id;
    }

    $('pack-lead').textContent = '1パック3枚。12時間ごとに無料、それより早く開けたいときはダイヤ10個。'
      + (TT.activePacks().length > 1 ? '無料枠は' + TT.activePacks().length + '種で共通です。' : '');

    var picker = clear($('pack-picker'));
    TT.activePacks().forEach(function (pk) {
      var b = el('button', 'pack-card' + (pk.id === UI.selectedPack ? ' on' : ''));
      b.appendChild(el('span', 'pack-label', pk.label));
      b.appendChild(el('span', 'pack-name', pk.name));
      b.appendChild(el('span', 'pack-lead', pk.lead));
      b.onclick = function () {
        UI.selectedPack = pk.id;
        clear($('pack-result'));
        UI.renderPack(ctx);
      };
      picker.appendChild(b);
    });

    var refresh = function () {
      var st = TT.Profile.packStatus(ctx.now());
      $('pack-state').textContent = st.free
        ? '無料で開封できます'
        : '次の無料開封まで ' + UI.fmtDuration(st.remainMs) + '（今すぐなら ◆' + st.cost + '）';
      var pk = TT.PACK_BY_ID[UI.selectedPack];
      var btn = $('pack-open');
      btn.textContent = (st.free ? '' : '◆' + st.cost + ' で') + '「' + pk.name + '」を開封する';
      btn.disabled = !st.free && !st.canPay;
    };
    refresh();
    clearInterval(packTick);
    packTick = setInterval(refresh, 30000);
  };
  UI.stopPackTick = function () { clearInterval(packTick); };

  UI.showPackResult = function (cards) {
    var box = clear($('pack-result'));
    cards.forEach(function (g, i) {
      var cell = el('div', 'cell');
      var node = makeCard(g.cardId, { rarity: g.rarity });
      node.classList.add('reveal');
      node.style.animationDelay = (i * 0.18) + 's';
      cell.appendChild(node);
      cell.appendChild(el('div', 'tag', TT.stars(g.rarity)));
      if (g.isNew) cell.appendChild(el('div', 'new', 'NEW'));
      box.appendChild(cell);
    });
  };

  /* ================================================================== *
   * ミッション
   * ================================================================== */

  UI.renderMissions = function (ctx) {
    var ms = TT.Profile.missionState();
    var left = ms.resetAt - ctx.now();
    $('mission-reset').textContent = '更新まで ' + UI.fmtDuration(left);

    function row(x) {
      var r = el('div', 'mission' + (x.claimed ? ' done' : ''));
      var body = el('div');
      body.appendChild(el('div', null, x.def.label));
      var bar = el('div', 'bar');
      var fill = el('i');
      fill.style.width = Math.round(100 * x.current / x.goal) + '%';
      bar.appendChild(fill);
      body.appendChild(bar);
      body.appendChild(el('div', 'prog', x.current + ' / ' + x.goal));
      r.appendChild(body);

      if (x.claimed) r.appendChild(el('span', 'rw', '受取済'));
      else if (x.claimable) {
        var b = el('button', 'primary small', UI.rewardLabel(x.def) + ' 受け取る');
        b.onclick = async function () {
          var got = await TT.Profile.claimMission(x.def.id);
          UI.toast(UI.gotText(got.diamonds, got.title ? [got.title] : []));
          ctx.syncTop();
          UI.renderMissions(ctx);
        };
        r.appendChild(b);
      } else {
        var rw = el('span', 'rw');
        if (x.def.rewardTitle) {
          rw.appendChild(UI.titleChip(TT.Titles.normalize({ id: x.def.rewardTitle })));
        } else {
          rw.textContent = '◆' + x.def.reward;
        }
        r.appendChild(rw);
      }
      return r;
    }

    var dbox = clear($('mission-daily'));
    ms.daily.forEach(function (x) { dbox.appendChild(row(x)); });
    var nbox = clear($('mission-normal'));
    ms.normal.forEach(function (x) { nbox.appendChild(row(x)); });

    var any = ms.normal.concat(ms.daily).some(function (x) { return x.claimable; });
    $('mission-claim-all').disabled = !any;
  };

  /* ================================================================== *
   * シーズンパス（Ver.8.7）
   * ================================================================== */

  UI.renderSeason = function (ctx) {
    var S = TT.Season, d = TT.Profile.data, st = TT.Profile.passState();
    $('season-title').textContent = 'シーズン ' + st.number;
    var left = st.endsAt - ctx.now();
    var days = Math.floor(left / 86400000);
    $('season-ends').textContent = 'シーズン終了まで ' + (days >= 2 ? days + '日' : UI.fmtDuration(left));

    // ランクの状況
    var rk = clear($('season-rank'));
    rk.appendChild(el('div', 'season-rank-main',
      TT.rankLabel(d.rating, d.bestMasterPosition) + '　レート ' + d.rating));
    rk.appendChild(el('div', 'muted', (d.seasonMatches || 0)
      ? 'このシーズン ' + (d.seasonWins || 0) + '勝 ' + (d.seasonLosses || 0) + '敗'
        + (d.seasonDraws ? ' ' + d.seasonDraws + '分' : '') + '　最高 ' + TT.rankLabel(d.seasonPeak || d.rating)
      : 'このシーズンはまだランクマッチをしていません。'));

    // パスの進み具合
    $('season-level').textContent = 'Lv.' + st.level + ' / ' + S.PASS.LEVELS;
    $('season-xp').textContent = st.maxed ? '　最大' : '　次まで ' + (S.PASS.XP_PER_LEVEL - st.xpInLevel);
    $('season-bar-fill').style.width = (st.maxed ? 100 : Math.round(100 * st.xpInLevel / S.PASS.XP_PER_LEVEL)) + '%';
    var buy = $('season-buy');
    buy.textContent = st.premium ? 'プレミアム 購入済み' : 'プレミアムを買う ◆' + S.PASS.PREMIUM_PRICE;
    buy.disabled = st.premium;
    $('season-claim-all').disabled = !st.claimable;

    function cell(track, x) {
      var c = el('div', 'season-cell ' + track + (x.claimed ? ' done' : x.claimable ? ' ready' : '')
        + (track === 'premium' && !st.premium ? ' locked' : ''));
      if (x.reward.title) c.appendChild(UI.titleChip(TT.Titles.normalize({ id: x.reward.title })));
      c.appendChild(el('span', null, '◆' + x.reward.diamonds));
      if (x.claimed) c.appendChild(el('em', null, '受取済'));
      return c;
    }
    var grid = clear($('season-grid'));
    var head = el('div', 'season-row head');
    head.appendChild(el('span', null, 'Lv'));
    head.appendChild(el('span', null, '無料'));
    head.appendChild(el('span', null, 'プレミアム'));
    grid.appendChild(head);
    st.rows.forEach(function (r) {
      var row = el('div', 'season-row' + (r.reached ? ' reached' : ''));
      row.appendChild(el('span', 'season-lv', String(r.level)));
      row.appendChild(cell('free', r.free));
      row.appendChild(cell('premium', r.premium));
      grid.appendChild(row);
    });

    // これまでのシーズン
    var hist = clear($('season-history'));
    var hs = (d.seasonHistory || []).slice().reverse();
    if (!hs.length) hist.appendChild(el('p', 'muted', 'まだありません。'));
    hs.forEach(function (h) {
      hist.appendChild(el('div', 'season-hist-row',
        'シーズン ' + S.numberOf(h.season) + '　最高 ' + TT.rankLabel(h.peak) + '　最終レート ' + h.rating
        + (h.place ? '　' + h.place + '位' : '')
        + '　' + h.wins + '勝 ' + h.losses + '敗'));
    });
  };

  /* ================================================================== *
   * ルール
   * ================================================================== */

  UI.renderRules = function () {
    var box = $('rules-list');
    if (box.children.length) return;
    // 配布中のパックだけ（Ver.3.12）。第三弾のカードはもうどの対戦にも出てこない
    // 同じカードは1回だけ出す。スーパーパック（Ver.6.0）は、ほかのパックのカードと
    // 最強の10 の色違いでできているので、効果の一覧としては新しく書くことが無い。
    // そこで中身の案内だけを出す（効果はそれぞれの弾の欄にある）。
    var listed = {};
    TT.activePacks().forEach(function (pk) {
      var fresh = pk.cards.filter(function (id) {
        var c = TT.CARDS[id];
        var key = c.name + '／' + c.text;     // 色違いは同じ1件として扱う
        if (listed[key]) return false;
        listed[key] = true;
        return true;
      });
      var head = el('h3', 'sub', pk.label + '　' + pk.name);
      head.appendChild(el('em', null, pk.cards.length + '種'));
      box.appendChild(head);
      if (!fresh.length) {
        box.appendChild(el('p', 'muted', '強いカードだけを集めたパックです。中身は '
          + pk.cards.map(function (id) {
              var c = TT.CARDS[id];
              return c.name + (c.variant ? '（' + c.variant + '）' : '');
            }).join('・')
          + '。効果はそれぞれの弾の欄と同じです。'));
        return;
      }
      fresh.forEach(function (id) {
        var c = TT.CARDS[id];
        var row = el('div', 'rule-row');
        row.appendChild(el('div', 'n' + (c.program ? ' prg' : ''), c.program ? 'PRG' : String(c.value)));
        var body = el('div');
        var h = el('div', 'nm', c.name);
        if (c.phase) h.appendChild(el('span', 'ph', 'フェーズ' + c.phase));
        body.appendChild(h);
        body.appendChild(el('div', 'tx', c.text));
        row.appendChild(body);
        box.appendChild(row);
      });
    });
  };

  /* ================================================================== *
   * 設定
   * ================================================================== */

  /* ================================================================== *
   * ランキング
   * ================================================================== */

  var rankCache = null;

  /** ランクバッジ（Ver.2.2）。マスターは順位を添える。 */
  UI.rankBadge = function (rating, masterPosition) {
    var k = TT.rankOf(rating);
    var b = el('span', 'rankbadge ' + k.tier);
    b.appendChild(el('span', 'rankbadge-name', k.name));
    var num = k.tier === 'master' ? (masterPosition ? String(masterPosition) : '—') : String(k.div);
    b.appendChild(el('span', 'rankbadge-div', num));
    return b;
  };

  UI.renderRanking = function (ctx, force) {
    var list = $('rank-list'), note = $('rank-note'), self = $('rank-self');
    var me = TT.Profile.data;

    if (!TT.Online.enabled) {
      list.innerHTML = '';
      self.hidden = true;
      note.textContent = 'ランキングはオンラインに接続しているときだけ見られます。'
        + 'Firebase の設定を入れると、全プレイヤーのレートが並びます。';
      return;
    }

    if (rankCache && !force) { paintRanking(rankCache, me); return; }

    list.innerHTML = '';
    self.hidden = true;
    note.textContent = '読み込み中';

    TT.Online.fetchRanking(100).then(async function (rows) {
      var mine = null;
      for (var i = 0; i < rows.length; i++) if (rows[i].uid === TT.Online.uid) mine = i + 1;
      var inSeason = typeof me[TT.Season.field(me.season)] === 'number';
      if (mine === null && inSeason) mine = await TT.Online.myRank(me.rating);
      if (mine) TT.Profile.recordRankPosition(mine).catch(function () {});
      rankCache = { rows: rows, myRank: mine, at: Date.now() };
      paintRanking(rankCache, me);
    }).catch(function (e) {
      note.textContent = '読み込めませんでした（' + (e.message || e) + '）';
    });
  };

  function paintRanking(cache, me) {
    var list = $('rank-list'), note = $('rank-note'), selfBox = $('rank-self');
    var rows = cache.rows;
    list.innerHTML = '';

    selfBox.hidden = true;
    selfBox.innerHTML = '';

    if (!rows.length) {
      note.textContent = 'まだ誰もランクマッチを終えていません。最初の一人になりましょう。';
      return;
    }
    note.textContent = 'シーズン ' + TT.Season.numberOf(me.season) + '　上位 ' + rows.length + ' 人 / '
      + UI.fmtClock(cache.at) + ' 時点';

    rows.forEach(function (r, i) {
      list.appendChild(rankRow(i + 1, r, r.uid === TT.Online.uid));
    });

    if (rows.some(function (r) { return r.uid === TT.Online.uid; })) return;

    // 上位に載っていないときの自分の扱い
    selfBox.hidden = false;
    if (typeof me[TT.Season.field(me.season)] !== 'number') {
      selfBox.appendChild(UI.el('p', 'muted',
        'このシーズンにランクマッチを1回でも終えると、ここに載ります。'));
      return;
    }
    selfBox.appendChild(rankRow(cache.myRank, {
      name: me.name, rating: me.rating, wins: me.seasonWins || 0, losses: me.seasonLosses || 0,
      draws: me.seasonDraws || 0, ranked: me.rankedMatches,
      title: TT.Profile.equippedTitle()     // 上位に載らない自分の行にも二つ名を出す
    }, true));
  }

  function rankRow(place, r, isMe) {
    // 上位3人は名前を金・銀・銅で出す（Ver.5.3）。自分がその順位のときも同じ色になる
    var medal = place >= 1 && place <= 3 ? ' medal medal-' + place : '';
    var li = UI.el('li', 'rank-row' + (isMe ? ' me' : '') + (place && place <= 3 ? ' top' : '') + medal);
    li.appendChild(UI.el('span', 'rank-place', place ? '#' + place : '—'));

    var who = UI.el('span', 'rank-who');
    // 名前の横に二つ名（Ver.3.11）。色は出どころのとおり（水色・白・金）
    var nameLine = UI.el('strong', 'rank-name');
    nameLine.appendChild(UI.nameWithTitle(r.name, r.title || null));
    // 運営の人には金の「運営」バッジ（Ver.8.10）。名前ではなく、なりすませない uid で決める
    if ((global.ADMIN_UIDS || []).indexOf(r.uid) >= 0) nameLine.appendChild(UI.el('span', 'staff-badge', '運営'));
    who.appendChild(nameLine);
    var sub = r.ranked
      ? r.wins + '勝 ' + r.losses + '敗' + (r.draws ? ' ' + r.draws + '分' : '')
      : 'ランクマッチ未参加';
    who.appendChild(UI.el('em', 'muted', sub));
    li.appendChild(who);

    li.appendChild(UI.el('span', 'rank-rating', String(r.rating)));
    return li;
  }

  UI.fmtClock = function (ms) {
    var d = new Date(ms);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  };

  /** 対戦後などにキャッシュを捨てる */
  UI.invalidateRanking = function () { rankCache = null; };

  /* ================================================================== *
   * フレンド / チャット（Ver.2.1）
   * ================================================================== */

  var friendCache = null;
  var chatUnsub = null;
  var chatPeer = null;

  UI.renderFriends = function (ctx, force) {
    var list = $('friend-list'), note = $('friend-note');

    if (!TT.Online.enabled) {
      clear(list);
      $('friend-mycode').textContent = '————';
      note.textContent = 'フレンド機能はオンラインに接続しているときだけ使えます。';
      $('friend-add').disabled = true;
      $('friend-copy').disabled = true;
      return;
    }
    $('friend-add').disabled = false;
    $('friend-copy').disabled = false;

    TT.Online.ensureFriendCode().then(function (code) {
      $('friend-mycode').textContent = TT.Online.formatCode(code);
    }).catch(function (e) {
      $('friend-mycode').textContent = '発行できません';
      note.textContent = e.message;
    });

    if (friendCache && !force) { paintFriends(ctx, friendCache); return; }

    clear(list);
    note.textContent = '読み込み中';
    TT.Online.listFriends().then(function (rows) {
      friendCache = rows;
      UI.setFriendLinks(rows);
      paintFriends(ctx, rows);
    }).catch(function (e) {
      note.textContent = '読み込めませんでした（' + (e.message || e) + '）';
    });
  };

  function paintFriends(ctx, rows) {
    var list = clear($('friend-list')), note = $('friend-note');
    if (!rows.length) {
      note.textContent = 'まだフレンドがいません。相手のコードを入れて追加してみましょう。';
      return;
    }
    var onlineNow = rows.filter(function (r) {
      return TT.Online.presenceLabel(r.lastSeenAt).online;
    }).length;
    note.textContent = rows.length + ' 人' + (onlineNow ? '（' + onlineNow + ' 人がオンライン）' : '');

    rows.forEach(function (r) {
      var p = TT.Online.presenceLabel(r.lastSeenAt);
      var row = el('div', 'friend-row');

      row.appendChild(el('span', 'dot' + (p.online ? ' on' : '')));

      var who = el('div', 'friend-who');
      var line = el('div', 'friend-name');
      line.appendChild(el('strong', null, r.name));
      if (r.rating !== null) line.appendChild(UI.rankBadge(r.rating));
      if (TT.Profile.chatUnread(r)) line.appendChild(el('span', 'unread', '新着'));
      who.appendChild(line);
      who.appendChild(el('em', 'muted',
        (r.rating !== null ? 'レート ' + r.rating + '　' : '') + p.text));
      row.appendChild(who);

      var chat = el('button', 'ghost small' + (TT.Profile.chatUnread(r) ? ' hot' : ''), 'チャット');
      chat.onclick = function () { UI.openChat(ctx, r); };
      row.appendChild(chat);

      var del = el('button', 'ghost small danger', '解除');
      del.onclick = async function () {
        if (!global.confirm(r.name + ' さんとのフレンドを解除しますか？')) return;
        try {
          await TT.Online.removeFriend(r.pairId);
          friendCache = null;
          UI.toast('解除しました');
          UI.renderFriends(ctx, true);
        } catch (e) { UI.toast(e.message); }
      };
      row.appendChild(del);

      list.appendChild(row);
    });
  }

  UI.invalidateFriends = function () { friendCache = null; };

  /* 未読の件数。起動直後は軽いほう（関係の文書だけ）で数える。 */
  var friendLinks = [];

  UI.setFriendLinks = function (links) {
    friendLinks = links || [];
    UI.refreshFriendBadge();
  };

  UI.unreadCount = function () {
    return friendLinks.filter(function (l) { return TT.Profile.chatUnread(l); }).length;
  };

  UI.refreshFriendBadge = function () {
    var badge = $('home-friend-state');
    if (!badge || !TT.Online.enabled) return;
    var n = UI.unreadCount();
    badge.textContent = (TT.Profile.data.friendCount || 0) + ' 人' + (n ? '　新着' + n : '');
    badge.classList.toggle('hot', n > 0);
  };

  UI.openChat = function (ctx, friend) {
    chatPeer = friend;
    ctx.show('chat');
    $('chat-title').textContent = friend.name;
    var p = TT.Online.presenceLabel(friend.lastSeenAt);
    $('chat-presence').textContent = p.online ? 'オンライン' : '最終ログイン ' + p.text;
    var log = clear($('chat-log'));
    log.appendChild(el('p', 'muted', '読み込み中'));

    UI.stopChat();
    chatUnsub = TT.Online.watchMessages(friend.pairId, function (rows) {
      paintChat(rows);
      // 開いている間に届いたぶんも既読にする
      var last = rows.length ? rows[rows.length - 1].at : 0;
      if (last) {
        TT.Profile.markChatRead(friend.pairId, last).catch(function () {});
        friend.lastMessageAt = Math.min(friend.lastMessageAt || 0, last);
      }
      UI.refreshFriendBadge();
    });
  };

  UI.stopChat = function () {
    if (chatUnsub) { chatUnsub(); chatUnsub = null; }
  };

  UI.currentChatPeer = function () { return chatPeer; };

  function paintChat(rows) {
    var log = clear($('chat-log'));
    if (!rows.length) {
      log.appendChild(el('p', 'muted', 'まだメッセージはありません。'));
      return;
    }
    rows.forEach(function (m) {
      var mine = m.from === TT.Online.uid;
      var b = el('div', 'bubble ' + (mine ? 'mine' : 'theirs'));
      b.appendChild(el('span', 'bubble-text', m.text));
      b.appendChild(el('span', 'bubble-time', UI.fmtClock(m.at)));
      log.appendChild(b);
    });
    log.scrollTop = log.scrollHeight;
  }

  UI.renderSettings = function () {
    // 収録数はカード定義から組み立てる。パックを足しても書き換えずに済む。
    $('version-note').textContent = 'THE TEN ' + TT.VERSION + ' ／ 収録パック：'
      + TT.activePacks().map(function (p) { return p.name + '（' + p.cards.length + '種）'; }).join('・');

    var d = TT.Profile.data;
    $('set-name').value = d.name;
    $('set-level').value = localStorage.getItem('theten:level') || 'normal';
    $('set-bgm').value = TT.Audio.isEnabled() ? 'on' : 'off';
    $('set-lang').value = TT.I18n.lang;
    UI.renderRestore(App);

    UI.refreshOnline();

    var uidLine = $('my-uid');
    if (TT.Online.ready && TT.Online.uid) {
      uidLine.hidden = false;
      uidLine.textContent = 'プレイヤーID：' + TT.Online.uid;
    } else {
      uidLine.hidden = true;
    }

    UI.renderTitleSelect(true);
    $('set-volume').value = localStorage.getItem('theten:volume') || '60';
    var box = clear($('set-stats'));
    [['レート', d.rating], ['ランク戦数', d.rankedMatches], ['勝利', d.wins], ['敗北', d.losses],
     ['引き分け', d.draws], ['通算獲得枚数', d.totalCardsObtained],
     ['最高連勝', d.streakBest || 0], ['タワー突破', (d.towerCleared || 0) + 'F'],
     ['対人の最高連勝', d.pvpStreakBest || 0], ['対人の連勝中', d.pvpStreakCurrent || 0],
     ['レベル', 'Lv.' + TT.Level.levelOf(d.exp || 0)], ['経験値', (d.exp || 0) + ' EXP']].forEach(function (p) {
      var r = el('div');
      r.appendChild(el('span', null, p[0]));
      r.appendChild(el('b', null, String(p[1])));
      box.appendChild(r);
    });
  };

  /* ================================================================== *
   * 結果表示
   * ================================================================== */

  UI.showResult = function (o) {
    UI.sheet(function (sh, close) {
      var head = el('div', 'result-head');
      var kind = o.outcome === 'win' ? 'win' : o.outcome === 'lose' ? 'lose' : 'draw';
      head.appendChild(el('div', 'big ' + kind, o.outcome === 'win' ? '勝利' : o.outcome === 'lose' ? '敗北' : '引き分け'));
      head.appendChild(el('div', 'why', o.reason || ''));
      head.appendChild(el('div', 'why', o.score || ''));
      if (o.note) head.appendChild(el('div', 'why muted', o.note));   // カオスマッチの断り書き（Ver.8.0）
      sh.appendChild(head);
      if (o.ratingDelta !== undefined && o.ratingDelta !== null) {
        var r = el('div', 'result-rating');
        r.appendChild(document.createTextNode('レート ' + o.ratingAfter + ' '));
        var dlt = el('span', o.ratingDelta >= 0 ? 'up' : 'down',
          (o.ratingDelta >= 0 ? '+' : '') + o.ratingDelta);
        r.appendChild(dlt);
        if (o.rankLabel) {
          r.appendChild(document.createTextNode('　'));
          r.appendChild(el('span', 'result-rank', o.rankLabel));
        }
        sh.appendChild(r);
        // 守られて下がらなかったときは、なぜ ±0 なのかを添える（Ver.3.9）
        if (o.protectedLoss) {
          sh.appendChild(el('p', 'muted result-protect',
            'レート ' + TT.RATING_PROTECT + ' までは、負けてもレートが下がりません。'));
        }
      }
      // 経験値とレベルアップ（Ver.3.12）
      if (o.exp) {
        var ex = el('p', 'result-exp' + (o.exp.leveledUp ? ' up' : ''));
        ex.appendChild(el('span', 'result-exp-gain', 'EXP +' + o.exp.amount));
        ex.appendChild(el('span', null, o.exp.leveledUp
          ? 'レベルアップ！ Lv.' + o.exp.levelBefore + ' → Lv.' + o.exp.levelAfter
          : 'Lv.' + o.exp.levelAfter));
        sh.appendChild(ex);
      }
      // シーズンパス（Ver.8.7）
      if (o.pass) {
        var maxed = o.pass.after >= TT.Season.PASS.LEVELS;
        var pp = el('p', 'result-exp' + (o.pass.up ? ' up' : ''));
        pp.appendChild(el('span', 'result-exp-gain', 'パス +' + o.pass.gained));
        pp.appendChild(el('span', null, o.pass.up
          ? 'シーズンパス Lv.' + o.pass.before + ' → Lv.' + o.pass.after
          : 'シーズンパス Lv.' + o.pass.after + (maxed ? '（最大）' : '')));
        sh.appendChild(pp);
      }
      // ボスバトル（Ver.7.2）
      if (o.boss) {
        var bs = el('p', 'result-boss');
        bs.appendChild(el('span', 'result-boss-hit', 'ボスに ' + o.boss.amount + ' ダメージ！'
          + (o.boss.amount >= TT.Boss.BONUS_DAMAGE ? '（' + o.boss.streak + '連勝ボーナス）' : '')));
        bs.appendChild(el('span', null, '残り体力 ' + o.boss.hp + '　累計 ' + o.boss.myDamage
          + '　' + o.boss.streak + '連勝中'));
        sh.appendChild(bs);
      }
      if (o.reward) sh.appendChild(el('p', 'muted', o.reward));
      var act = el('div', 'actions');
      if (o.onAgain) {
        var again = el('button', 'ghost', o.againLabel || 'もう一度');
        again.onclick = function () { close(); o.onAgain(); };
        act.appendChild(again);
      }
      var home = el('button', o.onNext ? 'ghost' : 'primary', o.homeLabel || 'ホームへ');
      home.onclick = function () { close(); o.onHome(); };
      act.appendChild(home);
      if (o.onNext) {
        var next = el('button', 'primary', o.nextLabel || '次へ');
        next.onclick = function () { close(); o.onNext(); };
        act.appendChild(next);
      }
      sh.appendChild(act);
    });
  };

  UI.$ = $;
  UI.el = el;
  UI.clear = clear;
  TT.UI = UI;

})(typeof window !== 'undefined' ? window : globalThis);
