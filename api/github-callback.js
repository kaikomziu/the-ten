// GitHub から戻ってきたところ。code をアクセストークンに換え、GitHub の ID を読んでセッションを作る
'use strict';
const L = require('./_lib');

function back(res, query, cookies) {
  res.statusCode = 302;
  res.setHeader('Set-Cookie', cookies);
  res.setHeader('Location', '/?' + query);
  res.end();
}

module.exports = async (req, res) => {
  const clearState = L.cookie('tt_gh_state', '', 0);
  try {
    const q = new URL(req.url, 'https://x').searchParams;
    if (q.get('error')) return back(res, 'gh=cancel', [clearState]);
    const state = L.parseCookies(req).tt_gh_state;
    if (!state || state !== q.get('state')) return back(res, 'gh=error&msg=' + encodeURIComponent('ログインの確認に失敗しました。もう一度お試しください。'), [clearState]);

    const tok = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: L.env('GH_CLIENT_ID'), client_secret: L.env('GH_CLIENT_SECRET'), code: q.get('code') })
    }).then((r) => r.json());
    if (!tok.access_token) throw new Error('GitHub から鍵を受け取れませんでした');

    const user = await fetch('https://api.github.com/user', {
      headers: { Authorization: 'Bearer ' + tok.access_token, 'User-Agent': 'the-ten-game', Accept: 'application/vnd.github+json' }
    }).then((r) => r.json());
    if (!user || typeof user.id !== 'number') throw new Error('GitHub のアカウントを読めませんでした');

    // アクセストークンは保存しない。ID と名前だけをセッションに入れる
    const session = L.makeSession({ id: user.id, login: String(user.login || '') }, L.env('TT_SESSION_SECRET'));
    back(res, 'gh=done', [clearState, L.cookie('tt_gh', session, L.SESSION_DAYS * 86400)]);
  } catch (e) {
    back(res, 'gh=error&msg=' + encodeURIComponent(e.message), [clearState]);
  }
};
