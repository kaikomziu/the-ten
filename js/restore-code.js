/* THE TEN — 復元コード（Ver.3.8）
 *
 * 仕組み：復元コードは「このアカウントの鍵」。発行すると、いまの匿名アカウントに
 * コードから作ったメールアドレスとパスワードを結びつける（Firebase の
 * linkWithCredential）。別の端末でコードを入れると、その鍵で同じアカウントに入る。
 *
 * データを写すのではなく同じアカウントに入り直すので、
 *   ・いつ復元しても最新のデータが戻る（古い控えで巻き戻らない）
 *   ・同じ持ち物が2つに増えない（カード売買で増殖に使えない）
 *   ・ランキングに同じ人が2人並ばない
 *
 * ここはコードの形・入力の読み取り・ログインの判断・失敗の言い換えだけを置く。
 * auth は外から渡すので、偽物を渡して検証できる。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  // Crockford Base32。人が書き写す符号のための文字集合で、I・L・O・U を使わない。
  // 読むときは O を 0、I と L を 1 とみなすので、見間違えても通る。
  var ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var LENGTH = 16;           // 16文字 × 5bit = 80bit。総当たりでは当たらない。
  var ID_LENGTH = 8;         // 前半8文字はアカウントの識別に使う
  // メールは送らない。.invalid は「実在しない」ことが決まっている予約ドメイン（RFC 2606）。
  var DOMAIN = 'restore.the-ten.invalid';

  /** 暗号用の乱数で作る。rand(n) は 0〜255 の数を n 個返す関数（検証では固定値を渡す）。 */
  function generate(rand) {
    rand = rand || cryptoBytes;
    var out = '', bytes = rand(LENGTH);
    for (var i = 0; i < LENGTH; i++) out += ALPHABET[bytes[i] & 31];   // 256 は 32 で割り切れるので偏らない
    return out;
  }

  function cryptoBytes(n) {
    var a = new Uint8Array(n);
    (global.crypto || global.msCrypto).getRandomValues(a);
    return Array.prototype.slice.call(a);
  }

  /**
   * 入力を正規の16文字に直す。直せなければ null。
   * 全角・小文字・ハイフン・空白を許し、見間違えやすい文字を読み替える。
   */
  function normalize(input) {
    var s = String(input || '');
    if (s.normalize) s = s.normalize('NFKC');          // 全角 → 半角
    // 区切りに使われうるダッシュ類をまとめて外す。日本語入力は「-」を打っても
    // ー（長音）・－（全角）・−（U+2212：Mac の全角英数モード）などになり、
    // NFKC でも「−」は半角にならない。書き写したコードが弾かれないようにする。
    s = s.toUpperCase().replace(/[\s\-_\u2010-\u2015\u2043\u2212\u30FC\uFE63\uFF0D\uFF70]/g, '');
    s = s.replace(/O/g, '0').replace(/[IL]/g, '1');
    if (s.length !== LENGTH) return null;
    for (var i = 0; i < s.length; i++) if (ALPHABET.indexOf(s[i]) < 0) return null;
    return s;
  }

  /** 見せるときは4文字ずつ区切る */
  function format(code) {
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  /** コードから、結びつけるメールとパスワードを作る。同じコードからは必ず同じものができる。 */
  function credentials(code) {
    return {
      email: code.slice(0, ID_LENGTH).toLowerCase() + '@' + DOMAIN,
      password: code
    };
  }

  /** 作り直し。前半（アカウントの識別）はそのままに、後半だけ新しくする。 */
  function regenerate(code, rand) {
    var fresh = generate(rand);
    return code.slice(0, ID_LENGTH) + fresh.slice(ID_LENGTH);
  }

  /* ------------------------------------------------------------------ *
   * ログインの流れ（auth は Firebase の auth か、検証用の偽物）
   * ------------------------------------------------------------------ */

  /**
   * 起動時に使うアカウントを決める。保存されたログインがあればそれを使い、
   * 無いときだけ匿名で新しく入る。
   *
   * 以前は毎回 signInAnonymously() を呼んでいた。匿名アカウントのうちは
   * それで同じアカウントが返るが、復元コードを結びつけたアカウント
   * （匿名ではなくなる）でそれを呼ぶと、新しい空のアカウントに入れ替わってしまう。
   * 読み込み直すたびにデータが消えるので、必ず先に保存済みのログインを待つ。
   */
  async function resolveUser(auth) {
    var existing = await new Promise(function (resolve) {
      var off = auth.onAuthStateChanged(function (u) { off(); resolve(u); });
    });
    if (existing) return existing;
    var cred = await auth.signInAnonymously();
    return cred.user;
  }

  /** いまのアカウントに復元コードを結びつける。前半が他人と重なったら作り直して試す。 */
  async function issue(auth, rand, provider) {
    var user = auth.currentUser;
    if (!user) throw new Error('ログインしていません');
    for (var attempt = 0; attempt < 3; attempt++) {
      var code = generate(rand);
      var c = credentials(code);
      try {
        await user.linkWithCredential(provider.credential(c.email, c.password));
        return code;
      } catch (e) {
        // 80bit のうち前半40bitが他人と重なるのは極めてまれ。起きたら引き直す。
        if (e && (e.code === 'auth/email-already-in-use' || e.code === 'auth/credential-already-in-use')) continue;
        throw new Error(explain(e));
      }
    }
    throw new Error('復元コードを作れませんでした。もう一度お試しください。');
  }

  /** コードでそのアカウントに入る。成功したらいまの端末はそのアカウントになる。 */
  async function restore(auth, input) {
    var code = normalize(input);
    if (!code) throw new Error('復元コードの形が違います（16文字です）');
    var c = credentials(code);
    try {
      var cred = await auth.signInWithEmailAndPassword(c.email, c.password);
      return { uid: cred.user.uid, code: code };
    } catch (e) {
      throw new Error(explain(e));
    }
  }

  /** コードの作り直し。古いコードで本人確認し直してから、パスワードだけ差し替える。 */
  async function rotate(auth, oldCode, provider, rand) {
    var user = auth.currentUser;
    if (!user) throw new Error('ログインしていません');
    var next = regenerate(oldCode, rand);
    var oldC = credentials(oldCode);
    try {
      await user.reauthenticateWithCredential(provider.credential(oldC.email, oldC.password));
      await user.updatePassword(credentials(next).password);
      return next;
    } catch (e) {
      throw new Error(explain(e));
    }
  }

  /** Firebase の失敗を、遊ぶ人に分かる言葉にする */
  function explain(e) {
    var code = e && e.code;
    switch (code) {
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-credential':
      case 'auth/invalid-login-credentials':
        return '復元コードが違います。もう一度確かめてください。';
      case 'auth/too-many-requests':
        return '試した回数が多すぎます。しばらく待ってからお試しください。';
      case 'auth/network-request-failed':
        return '通信できませんでした。電波の良いところでお試しください。';
      case 'auth/provider-already-linked':
        return 'このアカウントには、もう復元コードがあります。';
      case 'auth/requires-recent-login':
        return '安全のため、この操作にはもう一度ログインが必要です。';
      case 'auth/operation-not-allowed':
        // 遊ぶ人ではなく運営側の設定の問題。そう分かるように書く。
        return '復元コードの機能がサーバーで有効になっていません（運営の設定：Firebase の「メール/パスワード」ログインを有効にしてください）。';
      case 'auth/password-does-not-meet-requirements':
        return '復元コードの仕組みに問題があります（運営へ：Firebase のパスワードの条件を既定に戻してください）。';
      case 'auth/invalid-email':
        return '復元コードの仕組みに問題があります（運営へ：メールの形式が受け付けられませんでした）。';
      default:
        return '失敗しました（' + (code || (e && e.message) || '不明なエラー') + '）';
    }
  }

  TT.RestoreCode = {
    ALPHABET: ALPHABET, LENGTH: LENGTH, DOMAIN: DOMAIN,
    generate: generate, normalize: normalize, format: format,
    credentials: credentials, regenerate: regenerate,
    resolveUser: resolveUser, issue: issue, restore: restore, rotate: rotate, explain: explain
  };

})(typeof window !== 'undefined' ? window : globalThis);
