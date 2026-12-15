/* THE TEN — キーボードとゲームパッドでの操作（Ver.8.9）
 *
 * マウスやタッチと同じボタンを押すだけにしてあり、遊びの中身には触らない。
 *
 * キーボード
 *   ←↑↓→   となりのボタンへ（画面の位置で一番近いもの）
 *   Enter / スペース   選んでいるボタンを押す
 *   Esc     開いている小窓を閉じる。無ければ前の画面（ホーム）へ
 *   1〜9    対戦中：手札の左から n 枚目を出す ／ 小窓：n 番目の候補を選ぶ
 *
 * ゲームパッド（標準の並びのもの。Xbox・PlayStation・Switch Pro など）
 *   十字キー・左スティック = 矢印   A（下のボタン）= 決定   B（右のボタン）= 戻る
 *   LB / RB = 前のボタン・次のボタン
 */
(function (global) {
  'use strict';
  var TT = global.TT = global.TT || {};
  var doc = global.document;
  if (!doc) return;

  var FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function visible(el) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  /** いま操作できる範囲。小窓が開いていればその中だけ */
  function scope() {
    var ov = doc.getElementById('overlay');
    if (ov && !ov.hidden) return ov;
    return doc.querySelector('.screen:not([hidden])') ? doc.body : doc.body;
  }

  function candidates() {
    var root = scope();
    var list = Array.prototype.slice.call(root.querySelectorAll(FOCUSABLE)).filter(visible);
    // 小窓が無いときは、隠れた画面の中のものを除く
    return list.filter(function (el) { return !el.closest('[hidden]'); });
  }

  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /** 向き（dx, dy）に一番近いボタンへ動く */
  function move(dx, dy) {
    var list = candidates();
    if (!list.length) return;
    var cur = doc.activeElement;
    if (!cur || list.indexOf(cur) < 0) { focus(list[0]); return; }
    var c = center(cur), best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === cur) return;
      var p = center(el), vx = p.x - c.x, vy = p.y - c.y;
      var along = vx * dx + vy * dy;                 // 進む向きの距離
      if (along <= 1) return;
      var across = Math.abs(vx * dy - vy * dx);      // 横ずれ
      var score = along + across * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (best) focus(best);
  }

  /** 並び順で前後に動く（LB / RB） */
  function step(n) {
    var list = candidates();
    if (!list.length) return;
    var i = list.indexOf(doc.activeElement);
    focus(list[(i + n + list.length) % list.length] || list[0]);
  }

  function focus(el) {
    doc.body.classList.add('kb-nav');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function press() {
    var el = doc.activeElement;
    if (!el || el === doc.body) { var l = candidates(); if (l[0]) focus(l[0]); return; }
    if (el.tagName === 'SELECT' || el.tagName === 'INPUT') return;   // 入力欄はそのまま
    el.click();
  }

  function back() {
    var ov = doc.getElementById('overlay');
    if (ov && !ov.hidden) {
      // 小窓の「閉じる」「やめる」にあたるボタンを押す。待っている処理がちゃんと終わるように、
      // 小窓を直接隠すことはしない。対戦中の選択（時間切れで自動選択）には無いので閉じない
      var btns = Array.prototype.slice.call(ov.querySelectorAll('button')).filter(visible);
      var close = btns.filter(function (b) {
        return /^(閉じる|やめる|キャンセル|いいえ|あとで|OK|Close|Cancel|No|Later)$/i.test(b.textContent.trim());
      }).pop();
      if (close) close.click();
      return;
    }
    var hb = doc.getElementById('home-back');
    if (hb && !hb.hidden) hb.click();
  }

  /** 数字キー：小窓の候補か、対戦中の手札 */
  function pickNumber(n) {
    var ov = doc.getElementById('overlay');
    var list;
    if (ov && !ov.hidden) {
      list = ov.querySelectorAll('.picks .card, .numpicks .numpick');
    } else {
      var match = doc.getElementById('screen-match');
      if (!match || match.hidden) return false;
      list = doc.querySelectorAll('#self-hand .card');
    }
    var el = list[n - 1];
    if (!el || el.disabled) return !!el;
    el.click();
    return true;
  }

  function typing(e) {
    var t = e.target;
    return t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(button|checkbox|radio|submit)$/i.test(t.type)) || t.isContentEditable);
  }

  doc.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { back(); e.preventDefault(); return; }
    if (typing(e)) return;
    var k = e.key;
    if (/^[1-9]$/.test(k)) { if (pickNumber(+k)) e.preventDefault(); return; }
    if (doc.activeElement && doc.activeElement.tagName === 'SELECT') return;   // 選択欄の上下はそのまま
    if (k === 'ArrowLeft')  { move(-1, 0); e.preventDefault(); }
    else if (k === 'ArrowRight') { move(1, 0); e.preventDefault(); }
    else if (k === 'ArrowUp')    { move(0, -1); e.preventDefault(); }
    else if (k === 'ArrowDown')  { move(0, 1); e.preventDefault(); }
  });
  // マウスやタッチを使ったら、フォーカスの枠を消す
  doc.addEventListener('pointerdown', function () { doc.body.classList.remove('kb-nav'); }, true);
  doc.addEventListener('keydown', function (e) { if (e.key === 'Tab') doc.body.classList.add('kb-nav'); });

  /* ---------------- ゲームパッド ----------------
   * ボタンが押された瞬間だけを拾う。押しっぱなしの矢印は少し待ってから繰り返す。 */
  var prev = {}, repeatAt = {};
  var REPEAT_FIRST = 380, REPEAT_NEXT = 140, DEAD = 0.55;

  function padActions(gp) {
    var b = function (i) { return !!(gp.buttons[i] && gp.buttons[i].pressed); };
    var ax = gp.axes || [];
    return {
      up: b(12) || (ax[1] || 0) < -DEAD,
      down: b(13) || (ax[1] || 0) > DEAD,
      left: b(14) || (ax[0] || 0) < -DEAD,
      right: b(15) || (ax[0] || 0) > DEAD,
      ok: b(0), back: b(1), prev: b(4), next: b(5)
    };
  }

  var ACT = {
    up: function () { move(0, -1); }, down: function () { move(0, 1); },
    left: function () { move(-1, 0); }, right: function () { move(1, 0); },
    ok: press, back: back, prev: function () { step(-1); }, next: function () { step(1); }
  };
  var REPEATS = { up: 1, down: 1, left: 1, right: 1 };

  function poll() {
    var pads = global.navigator.getGamepads ? global.navigator.getGamepads() : [];
    var now = Date.now(), any = {};
    for (var i = 0; i < pads.length; i++) {
      var gp = pads[i];
      if (!gp || !gp.connected) continue;
      var a = padActions(gp);
      Object.keys(a).forEach(function (k) { if (a[k]) any[k] = true; });
    }
    Object.keys(ACT).forEach(function (k) {
      if (any[k] && !prev[k]) { ACT[k](); repeatAt[k] = now + REPEAT_FIRST; }
      else if (any[k] && REPEATS[k] && now >= repeatAt[k]) { ACT[k](); repeatAt[k] = now + REPEAT_NEXT; }
      prev[k] = !!any[k];
    });
    if (polling) setTimeout(poll, 30);   // 画面が裏でも止まらないように rAF ではなく時計で回す
  }

  var polling = false;
  global.addEventListener('gamepadconnected', function () {
    if (polling) return;
    polling = true;
    setTimeout(poll, 30);
    if (TT.UI && TT.UI.toast) TT.UI.toast('ゲームパッドをつなぎました（A で決定・B で戻る）');
  });

  TT.Input = { move: move, press: press, back: back, pickNumber: pickNumber };
})(typeof window !== 'undefined' ? window : globalThis);
