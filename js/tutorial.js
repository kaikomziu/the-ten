/* THE TEN — チュートリアル
 *
 * はじめての人が、1ページずつめくって遊び方を覚える画面。
 * 本物のカードの絵（UI.makeCard）と、数字だけの小さな図で見せる。
 * 最後のページから、そのまま CPU と練習の対戦を始められる。
 *
 * 見終わったかどうかは localStorage の theten:tutorial に残す（はじめての案内を出すかどうかに使う）。
 */
(function (global) {
  'use strict';
  var TT = global.TT = global.TT || {};
  var KEY = 'theten:tutorial';

  /* ページの中身。fig は図を作る関数（無ければ文だけ） */
  var PAGES = [
    {
      title: 'THE TEN へようこそ',
      lines: [
        '2人で同時にカードを1枚ずつ出し合う、<b>数字の勝負</b>のカードゲームです。',
        'ラウンドに勝つと1ポイント。<b>先に4ポイント</b>取ったほうの勝ちです。'
      ],
      fig: function (el) {
        var row = el('div', 'tut-pips');
        for (var i = 0; i < 4; i++) row.appendChild(el('i', 'on'));
        var box = el('div', 'tut-fig');
        box.appendChild(row);
        box.appendChild(el('div', 'tut-cap', '4ポイントで勝ち'));
        return box;
      }
    },
    {
      title: 'はじめの準備',
      lines: [
        'デッキは<b>10枚</b>。対戦が始まると、そこから<b>5枚</b>が手札になります。',
        'ラウンドが終わるたびに、山札から<b>1枚</b>引いて手札に足します。'
      ],
      fig: function (el) {
        var box = el('div', 'tut-fig tut-flow');
        box.appendChild(stack(el, 'デッキ', '10枚'));
        box.appendChild(el('span', 'tut-arrow', '→'));
        box.appendChild(stack(el, '手札', '5枚'));
        box.appendChild(el('span', 'tut-arrow', '＋'));
        box.appendChild(stack(el, '毎ラウンド', '1枚引く'));
        return box;
      }
    },
    {
      title: '1ラウンドの流れ',
      lines: [
        '① 手札から出すカードを1枚えらぶ（相手には見えません）。',
        '② 2人そろったら、同時に表にする。',
        '③ <b>数字の大きいほう</b>が1ポイント。同じ数字なら引き分けです。'
      ],
      fig: function (el) {
        var box = el('div', 'tut-fig tut-flow');
        box.appendChild(num(el, '4', 'あなた'));
        box.appendChild(el('span', 'tut-vs', 'vs'));
        box.appendChild(num(el, '7', '相手', true));
        box.appendChild(el('div', 'tut-cap tut-wide', '7 のほうが大きいので、相手が1ポイント'));
        return box;
      }
    },
    {
      title: 'カードの効果',
      lines: [
        'ほとんどのカードには<b>効果</b>があり、数字を変えたり、ポイントを増やしたりします。',
        '効果で変わったあとの数字（<b>確定値</b>）で勝負します。',
        'たとえば「切削の4」は、相手のカードの数字を −3 します。'
      ],
      fig: function (el) {
        var box = el('div', 'tut-fig tut-flow');
        box.appendChild(card('C008'));
        box.appendChild(el('span', 'tut-vs', 'vs'));
        box.appendChild(num(el, '6 → 3', '相手の6'));
        box.appendChild(el('div', 'tut-cap tut-wide', '6 が 3 になり、4 のほうが大きくなる'));
        return box;
      }
    },
    {
      title: '大きければ勝ち、とは限らない',
      lines: [
        '「交換の7」は、そのラウンドだけ<b>小さいほうが勝ち</b>になります。',
        'いちばん強い「最強の10」でも、出しどころをまちがえると負けることがあります。',
        'カードの効果は、カードに書いてあるほか、ホームの「ルール確認」でいつでも読めます。'
      ],
      fig: function (el) {
        var box = el('div', 'tut-fig tut-flow');
        box.appendChild(card('C014'));
        box.appendChild(card('C019'));
        return box;
      }
    },
    {
      title: '出せないカード',
      lines: [
        '相手の効果で、次のラウンドに出せる数字がしばられることがあります。',
        'いま出せないカードは<b>暗く</b>なり、出せない理由がカードの下に小さく出ます。',
        '出せるカードが1枚もなくなったら負けなので、手札の残り方にも気をつけましょう。'
      ],
      fig: function (el) {
        var box = el('div', 'tut-fig tut-flow');
        box.appendChild(card('C027'));
        box.appendChild(el('div', 'tut-cap tut-wide', '「封印の4」は、えらんだ数字を次のラウンドに出せなくする'));
        return box;
      }
    },
    {
      title: '考える時間',
      lines: [
        'カードをえらぶ時間は、ふつう<b>30秒</b>です。時間切れになると、出せるカードから自動で出ます。',
        'フレンドマッチでは、制限時間を自分たちで決められます。'
      ]
    },
    {
      title: 'カードを集めて、デッキを組む',
      lines: [
        '「パック開封」でカードが手に入ります。12時間ごとに1回無料です。',
        '「デッキ編成」で10枚のデッキを組みます。<b>同じカードは2枚まで、同じ数字も2枚まで</b>です。',
        'はじめは、すぐ遊べるデッキが1つ入っています。'
      ]
    },
    {
      title: 'いろいろな遊び方',
      lines: [
        '<b>CPU と練習</b>：まずはここで慣れましょう。',
        '<b>タワー</b>・<b>CPU連勝モード</b>：CPU と連戦して上を目指す。',
        '<b>ランクマッチ</b>：レートを上げてランキングへ。1か月ごとのシーズン制です。',
        '<b>フレンドマッチ</b>：同じあいことばを入れた友だちと対戦。'
      ]
    },
    {
      title: '操作',
      lines: [
        'カードは<b>タップ</b>か<b>クリック</b>で出せます。',
        'キーボードなら 1〜9 で手札の左から n 枚目、矢印キーと Enter でも動かせます。',
        'ゲームパッドは、十字キーで選んで A で決定、B で戻ります。'
      ]
    },
    {
      title: 'さあ、遊んでみよう！',
      lines: [
        'まずは CPU と練習してみましょう。CPU との対戦では、負けてもレートは下がりません。',
        'このチュートリアルは、ホームの「チュートリアル」からいつでも見直せます。'
      ],
      last: true
    }
  ];

  function stack(el, label, n) {
    var s = el('div', 'tut-stack');
    s.appendChild(el('strong', null, n));
    s.appendChild(el('span', null, label));
    return s;
  }
  function num(el, n, label, win) {
    var s = el('div', 'tut-num' + (win ? ' win' : ''));
    s.appendChild(el('strong', null, n));
    s.appendChild(el('span', null, label));
    return s;
  }
  function card(id) {
    var c = TT.UI.makeCard(id, {});
    c.classList.add('tut-card');
    return c;
  }

  var page = 0;

  function render(ctx) {
    var UI = TT.UI, el = UI.el;
    var p = PAGES[page];
    var box = document.getElementById('tutorial-body');
    box.innerHTML = '';
    box.appendChild(el('div', 'tut-step', (page + 1) + ' / ' + PAGES.length));
    box.appendChild(el('h3', 'tut-title', p.title));
    if (p.fig) box.appendChild(p.fig(el));
    // <b> を含む文は、文字の置き換え（i18n）が文の途中で切れてしまうので、入れる前に丸ごと訳し、
    // あとから訳し直されないよう data-i18n-skip を付ける
    var text = el('div', 'tut-text');
    text.setAttribute('data-i18n-skip', '');
    var en = TT.I18n && TT.I18n.lang === 'en';
    p.lines.forEach(function (l) {
      var para = document.createElement('p');
      para.innerHTML = en ? TT.I18n.t(l) : l;   // 文はこのファイルに書いた固定の文だけ（入力は入らない）
      text.appendChild(para);
    });
    box.appendChild(text);

    var dots = document.getElementById('tutorial-dots');
    dots.innerHTML = '';
    PAGES.forEach(function (_, i) {
      var d = el('button', 'tut-dot' + (i === page ? ' on' : ''));
      d.type = 'button';
      d.setAttribute('aria-label', (i + 1) + ' ページ');
      d.onclick = function () { page = i; render(ctx); };
      dots.appendChild(d);
    });

    var prev = document.getElementById('tutorial-prev');
    var next = document.getElementById('tutorial-next');
    prev.disabled = page === 0;
    next.hidden = !!p.last;
    document.getElementById('tutorial-end').hidden = !p.last;
    if (p.last) markSeen();
  }

  function markSeen() { try { localStorage.setItem(KEY, '1'); } catch (e) {} }
  function seen() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; } }

  TT.Tutorial = {
    PAGES: PAGES,
    seen: seen,
    markSeen: markSeen,
    open: function (ctx) { page = 0; render(ctx); },
    go: function (ctx, d) { page = Math.max(0, Math.min(PAGES.length - 1, page + d)); render(ctx); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
