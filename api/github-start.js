// GitHub のログイン画面へ送る。なりすまし防止の state を Cookie に置いて、戻ってきたときに照らし合わせる
'use strict';
const crypto = require('crypto');
const L = require('./_lib');

module.exports = (req, res) => {
  try {
    const state = crypto.randomBytes(16).toString('hex');
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const redirect = 'https://' + host + '/api/github-callback';
    const url = 'https://github.com/login/oauth/authorize?' + new URLSearchParams({
      client_id: L.env('GH_CLIENT_ID'), redirect_uri: redirect, state: state, allow_signup: 'true'
      // scope は付けない：公開されている名前と ID だけ読めれば足りる
    });
    res.setHeader('Set-Cookie', L.cookie('tt_gh_state', state, 600));
    res.statusCode = 302;
    res.setHeader('Location', url);
    res.end();
  } catch (e) {
    res.statusCode = 302;
    res.setHeader('Location', '/?gh=error&msg=' + encodeURIComponent(e.message));
    res.end();
  }
};
