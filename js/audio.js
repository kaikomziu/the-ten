/* THE TEN — BGM（Ver.3.1）
 *
 * タイトル側とバトル側の2曲を、画面に合わせて鳴らし分けて繰り返す。
 *
 * 気をつけている点は3つ。
 *   1. ブラウザは操作があるまで音を鳴らさない。起動直後の play() は必ず失敗するので、
 *      最初のクリック／キー入力まで「鳴らしたい曲」を覚えておいて、そこで鳴らす。
 *   2. 曲の切り替えは短く重ねる。ぶつ切りだと画面遷移のたびに耳が痛い。
 *   3. 音量と on/off は端末に残す。音が出っぱなしで消せないのがいちばん困る。
 *   4. 別のタブやアプリに移ったら止め、戻ったら同じところから続ける（Ver.8.1）。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var TRACKS = {
    title:  'assets/audio/title',
    battle: 'assets/audio/battle'
  };
  // m4a を先に置く。対応していない環境だけ ogg に落ちる。
  var TYPES = [['.m4a', 'audio/mp4'], ['.ogg', 'audio/ogg']];

  var FADE_MS = 280;

  var els = {};        // key -> HTMLAudioElement
  var fades = {};      // key -> interval id
  var current = null;  // いま鳴らしたい曲
  var unlocked = false;
  var enabled = true;
  var volume = 0.6;

  function el(key) {
    if (els[key]) return els[key];
    var a = document.createElement('audio');
    a.loop = true;
    a.preload = 'auto';
    a.volume = 0;
    TYPES.forEach(function (t) {
      var s = document.createElement('source');
      s.src = TRACKS[key] + t[0];
      s.type = t[1];
      a.appendChild(s);
    });
    document.body.appendChild(a);
    els[key] = a;
    return a;
  }

  /** 音量を目標値まで少しずつ動かす。0 まで下げ切ったら止める。 */
  function fade(key, to, onDone) {
    var a = el(key);
    clearInterval(fades[key]);
    var from = a.volume;
    var steps = Math.max(1, Math.round(FADE_MS / 20));
    var i = 0;
    fades[key] = setInterval(function () {
      i++;
      a.volume = Math.min(1, Math.max(0, from + (to - from) * (i / steps)));
      if (i >= steps) {
        clearInterval(fades[key]);
        if (onDone) onDone(a);
      }
    }, 20);
  }

  /** 鳴らしてよい状態か。画面が隠れている間（別のタブ・最小化・スマホでホームに戻った）は鳴らさない */
  function audible() { return enabled && unlocked && !document.hidden; }

  function apply() {
    Object.keys(els).forEach(function (key) {
      if (key === current && audible()) return;
      if (els[key].paused) return;
      fade(key, 0, function (a) { a.pause(); });
    });

    if (!current || !audible()) return;
    var a = el(current);
    if (a.paused) {
      a.volume = 0;
      var p = a.play();
      // 操作前だと拒否される。そのときは次の操作を待つだけでよい。
      if (p && p.catch) p.catch(function () { unlocked = false; });
    }
    fade(current, volume);
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    apply();
  }

  var Audio = {
    init: function () {
      var v = localStorage.getItem('theten:volume');
      if (v !== null) volume = Math.min(1, Math.max(0, Number(v) / 100));
      enabled = localStorage.getItem('theten:bgm') !== 'off';
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
        document.addEventListener(ev, unlock, { once: true, passive: true });
      });
      // 別のタブに移ったら止める。隠れたタブではタイマーが間引かれてフェードが終わらないので、すぐ止める。
      // 戻ったら apply() が続きから鳴らし直す（pause なので再生位置は残っている）。
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          Object.keys(els).forEach(function (key) {
            clearInterval(fades[key]);
            els[key].pause();
            els[key].volume = 0;
          });
        } else {
          apply();
        }
      });
    },

    /** 'title' | 'battle' | null */
    play: function (key) {
      if (current === key) return;
      current = key && TRACKS[key] ? key : null;
      apply();
    },

    setEnabled: function (on) {
      enabled = !!on;
      localStorage.setItem('theten:bgm', enabled ? 'on' : 'off');
      apply();
    },

    setVolume: function (v) {
      volume = Math.min(1, Math.max(0, v));
      if (current && audible() && !el(current).paused) {
        clearInterval(fades[current]);
        el(current).volume = volume;
      }
    },

    isEnabled: function () { return enabled; },
    getVolume: function () { return volume; }
  };

  TT.Audio = Audio;

})(typeof window !== 'undefined' ? window : globalThis);
