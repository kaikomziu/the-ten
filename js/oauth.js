/* THE TEN — Google・GitHub でのログイン（Ver.8.1）
 *
 * 復元コード（restore-code.js）と同じ考え方で、データを写すのではなく
 * 「いまのアカウントに、Google や GitHub の鍵を結びつける」。
 *
 *   1. まず、いまのアカウント（匿名でもよい）に linkWithPopup で結びつける。
 *      成功すれば、この端末のデータはそのまま残り、ほかの端末からも同じ鍵で入れる。
 *   2. その Google／GitHub が、すでに別の THE TEN アカウントに結びついていたら
 *      （credential-already-in-use）、そのアカウントに切り替えるかを聞いて入り直す。
 *      ＝ 別の端末で連携していた人が、新しい端末でボタンを押せば元のデータに戻れる。
 *
 * 通信しない部分（名前・失敗の言葉）はここに置き、Firebase への橋渡しは online.js。
 */
(function (global) {
  'use strict';
  var TT = global.TT = global.TT || {};

  var KINDS = {
    google: { id: 'google.com', label: 'Google' },
    github: { id: 'github.com', label: 'GitHub' },
    karuwaka: { id: 'karuwaka', label: 'かるわかGAMES' }   // 自前サーバー（Ver.8.3）
  };

  /** providerData から、結びついているログイン方法の一覧を作る */
  function linkedKinds(user) {
    var ids = (user && user.providerData || []).map(function (p) { return p && p.providerId; });
    return {
      google: ids.indexOf('google.com') >= 0,
      github: ids.indexOf('github.com') >= 0,
      code: ids.indexOf('password') >= 0          // 復元コード（メール/パスワード）
    };
  }

  /** 外すと戻れなくなるか。ほかの方法が1つも残らないなら外させない */
  function canUnlink(user, kind) {
    var k = linkedKinds(user);
    var rest = ['google', 'github', 'code'].filter(function (x) { return x !== kind && k[x]; });
    return k[kind] && rest.length > 0;
  }

  /** Firebase の失敗を、遊ぶ人に分かる言葉にする */
  function explain(e, kind) {
    var label = (KINDS[kind] || {}).label || 'ログイン';
    switch (e && e.code) {
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
      case 'auth/user-cancelled':
        return 'キャンセルしました';
      case 'auth/popup-blocked':
        return 'ログイン用の小窓が開けませんでした。ブラウザの「ポップアップをブロック」を外してお試しください。';
      case 'auth/provider-already-linked':
        return 'このアカウントには、もう ' + label + ' がつながっています。';
      case 'auth/account-exists-with-different-credential':
      case 'auth/email-already-in-use':
        return 'その ' + label + ' のメールアドレスは、別のログイン方法で使われています。先にそちらでログインしてください。';
      case 'auth/network-request-failed':
        return '通信できませんでした。電波の良いところでお試しください。';
      case 'auth/too-many-requests':
        return '試した回数が多すぎます。しばらく待ってからお試しください。';
      case 'auth/operation-not-allowed':
        return label + ' ログインがサーバーで有効になっていません（運営へ：Firebase の Authentication で ' + label + ' を有効にしてください）。';
      case 'auth/unauthorized-domain':
        return 'このサイトのアドレスがログインを許可されていません（運営へ：Firebase の「承認済みドメイン」に ' + (global.location ? global.location.hostname : 'このドメイン') + ' を足してください）。';
      case 'auth/requires-recent-login':
        return '安全のため、もう一度ログインしてからお試しください。';
      default:
        return '失敗しました（' + ((e && (e.code || e.message)) || '不明なエラー') + '）';
    }
  }

  /* いま画面に出すログイン方法。Google は仕組みだけ残し、使うときにここへ足す */
  var ENABLED = ['karuwaka', 'github'];

  TT.OAuth = { KINDS: KINDS, ENABLED: ENABLED, linkedKinds: linkedKinds, canUnlink: canUnlink, explain: explain };
})(typeof window !== 'undefined' ? window : globalThis);
