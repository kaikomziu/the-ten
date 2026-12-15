/* THE TEN — 英語対応（Ver.8.4）
 *
 * ゲームの中身は日本語のまま動かす。カード名で効果を判定している所や、
 * サーバーに保存しているデータ（デッキ・称号・大会など）を言語で変えると壊れるので、
 * 「画面に出す直前」で文字を置き換える。
 *
 *   ・ページの文字（テキストノード）と、placeholder・title・aria-label を見張り、
 *     日本語が入ったものを辞書（i18n-en.js）で英語にする。
 *   ・alert／confirm／prompt の文言も同じ辞書で置き換える。
 *   ・置き換えの順番：まるごと一致 → 型（数字入りの文など） → 用語（カード名など）の部分置換。
 *   ・プレイヤーが書いた文（名前・デッキ名・掲示板など）は、data-i18n-skip を付けた所では触らない。
 *
 * 言語は設定画面で選ぶ。初めては端末の言語（日本語なら日本語、それ以外は英語）。
 */
(function (global) {
  'use strict';
  var TT = global.TT = global.TT || {};
  var KEY = 'theten:lang';
  var JP = /[\u3040-\u30ff\u3400-\u9fff\uff01-\uff60]/;

  function initialLang() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'ja' || v === 'en') return v;
    } catch (e) {}
    var nav = (global.navigator && (navigator.language || '')) || '';
    return /^ja\b/i.test(nav) ? 'ja' : 'en';
  }

  var lang = initialLang();
  var D = { exact: {}, patterns: [], terms: [] };   // i18n-en.js が中身を入れる
  var termRe = null;
  var cache = new Map();

  /** 辞書を足す（i18n-en.js から呼ぶ）。何度でも足せる */
  function add(dict) {
    if (dict.exact) Object.keys(dict.exact).forEach(function (k) {
      D.exact[norm(k)] = dict.exact[k];
      // まるごとの文も、ほかの文に埋め込まれていれば部分で置き換えられるようにする（カードの説明つきの title など）
      if (k.length >= 2 && dict.exact[k]) D.terms.push([k, dict.exact[k]]);
    });
    if (dict.patterns) dict.patterns.forEach(function (p) { D.patterns.push(p); });
    if (dict.terms) Object.keys(dict.terms).forEach(function (k) { D.terms.push([k, dict.terms[k]]); });
    // 用語は長いものから当てる（「最強の10」より先に「最強の10（赤）」）
    D.terms.sort(function (a, b) { return b[0].length - a[0].length; });
    termLookup = null;
    termRe = D.terms.length ? new RegExp(D.terms.map(function (t) { return t[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|'), 'g') : null;
    cache.clear();
  }
  var termMap = function () { var m = {}; D.terms.forEach(function (t) { if (!(t[0] in m)) m[t[0]] = t[1]; }); return m; };
  var termLookup = null;

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  /** 1つの文を訳す。訳せない所は日本語のまま残す */
  function tr(s) {
    if (lang !== 'en' || s == null) return s;
    s = String(s);
    if (!JP.test(s)) return s;
    if (cache.has(s)) return cache.get(s);
    var lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
    var core = norm(s), out = null;
    if (Object.prototype.hasOwnProperty.call(D.exact, core)) out = D.exact[core];
    if (out == null) {
      for (var i = 0; i < D.patterns.length; i++) {
        var p = D.patterns[i], m = core.match(p[0]);
        if (m) {
          out = typeof p[1] === 'function'
            ? p[1].apply(null, m.map(function (x, j) { return j ? tr(x) : x; }))
            : p[1].replace(/\$(\d)/g, function (_, n) { return m[n] == null ? '' : tr(m[n]); });
          break;
        }
      }
    }
    if (out == null && termRe) {
      if (!termLookup) termLookup = termMap();
      var cand = core.replace(termRe, function (w) { return termLookup[w]; });
      // 訳しきれなかった文は、まぜこぜにせず元のまま出す。プレイヤーが書いた文（名前・デッキの説明・掲示板）は
      // ここで元のまま残る。ただし "…" の中（デッキ名などの埋め込み）に日本語が残るだけなら訳を使う
      if (!JP.test(cand.replace(/"[^"]*"/g, ''))) out = cand;
    }
    if (out == null) out = core;
    out = lead + out + trail;
    if (cache.size > 5000) cache.clear();
    cache.set(s, out);
    return out;
  }

  /* ---------------- ページの見張り ---------------- */
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  function skipped(el, forAttr) {
    for (var n = el; n && n.nodeType === 1; n = n.parentNode) {
      if (n.hasAttribute('data-i18n-skip')) return true;
      var t = n.tagName;
      // 入力欄の中身（プレイヤーが打った文）は訳さない。placeholder などの属性は訳す
      if (t === 'SCRIPT' || t === 'STYLE' || (!forAttr && t === 'TEXTAREA')) return true;
    }
    return false;
  }
  function doText(node) {
    var v = node.data;
    if (!JP.test(v) || skipped(node.parentNode)) return;
    var t = tr(v);
    if (t !== v) node.data = t;
  }
  function doEl(el) {
    if (skipped(el, true)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = el.getAttribute(ATTRS[i]);
      if (a && JP.test(a)) { var t = tr(a); if (t !== a) el.setAttribute(ATTRS[i], t); }
    }
    // ボタンの input（value）は数少ないので個別に
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && JP.test(el.value)) el.value = tr(el.value);
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doEl(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  }

  var observer = null;
  function start() {
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle('lang-en', lang === 'en');
    if (lang !== 'en') return;
    document.title = tr(document.title);
    walk(document.body);
    observer = new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doEl(m.target);
        else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // alert / confirm / prompt も訳す
  ['alert', 'confirm', 'prompt'].forEach(function (k) {
    var orig = global[k];
    if (typeof orig !== 'function') return;
    global[k] = function (msg) {
      var args = [].slice.call(arguments);
      args[0] = tr(msg);
      return orig.apply(global, args);
    };
  });

  TT.I18n = {
    get lang() { return lang; },
    add: add,
    t: tr,
    /** 言語を変えて読み込み直す（見張りの付け外しより確実） */
    setLang: function (v) {
      if (v !== 'ja' && v !== 'en') return;
      try { localStorage.setItem(KEY, v); } catch (e) {}
      if (v !== lang) location.reload();
    },
    start: start
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof window !== 'undefined' ? window : globalThis);
