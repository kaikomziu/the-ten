/* THE TEN — ハッシュ / コミットメント / 決定論的乱数（仕様書 12.3・12.5） */
(function (global) {
  'use strict';

  var subtle = (global.crypto && global.crypto.subtle) || null;

  function toHex(buf) {
    var out = '';
    var v = new Uint8Array(buf);
    for (var i = 0; i < v.length; i++) out += v[i].toString(16).padStart(2, '0');
    return out;
  }

  async function sha256Hex(str) {
    if (!subtle) throw new Error('Web Crypto が利用できません。https か localhost で開いてください。');
    var data = new TextEncoder().encode(str);
    return toHex(await subtle.digest('SHA-256', data));
  }

  /** 32バイトの nonce を16進文字列で生成する（仕様書 12.3 手順2） */
  function randomNonce() {
    var v = new Uint8Array(32);
    global.crypto.getRandomValues(v);
    return toHex(v);
  }

  /** commit = SHA-256(matchId + ":" + roundNo + ":" + uid + ":" + cardId + ":" + nonce) */
  function commitHash(matchId, roundNo, uid, cardId, nonce) {
    return sha256Hex([matchId, roundNo, uid, cardId, nonce].join(':'));
  }

  /**
   * 決定論的乱数（仕様書 12.5）
   * seed = SHA-256(nonce_p1 + nonce_p2 + roundNo)
   * r_i  = SHA-256(seed + ":" + i) の先頭4バイトを符号なし32bit整数として解釈
   */
  function DetRng(seedHex) {
    this.seed = seedHex;
    this.i = 0;
  }
  DetRng.prototype.next = async function (candidateCount) {
    if (candidateCount <= 0) return 0;
    var h = await sha256Hex(this.seed + ':' + this.i);
    this.i += 1;
    var v = parseInt(h.slice(0, 8), 16) >>> 0;
    return v % candidateCount;
  };

  async function makeDetRng(nonceP1, nonceP2, roundNo) {
    var seed = await sha256Hex(String(nonceP1) + String(nonceP2) + String(roundNo));
    return new DetRng(seed);
  }

  /** Fisher–Yates。自分の山札のシャッフルにのみ使う（仕様書 12.6） */
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  global.TT = global.TT || {};
  global.TT.sha256Hex = sha256Hex;
  global.TT.randomNonce = randomNonce;
  global.TT.commitHash = commitHash;
  global.TT.DetRng = DetRng;
  global.TT.makeDetRng = makeDetRng;
  global.TT.shuffle = shuffle;

})(typeof window !== 'undefined' ? window : globalThis);
