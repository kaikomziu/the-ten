// かるわかGAMES のログイン画面へ送る（Ver.8.3）。
// state（なりすまし防止）と code_verifier（PKCE）を Cookie に置き、戻ってきたときに使う。
'use strict';
const crypto = require('crypto');
const L = require('./_lib');

const AUTHORIZE = 'https://kaikomziu.github.io/game-links/authorize.html';

module.exports = (req, res) => {
  try {
    const state = crypto.randomBytes(16).toString('hex');
    const verifier = crypto.randomBytes(48).toString('base64url');          // 64文字
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const url = AUTHORIZE + '?' + new URLSearchParams({
      response_type: 'code',
      client_id: L.env('KG_CLIENT_ID'),
      redirect_uri: 'https://' + host + '/api/karuwaka-callback',
      scope: 'profile',
      state: state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });
    res.setHeader('Set-Cookie', [L.cookie('tt_kg_state', state, 600), L.cookie('tt_kg_pkce', verifier, 600)]);
    res.statusCode = 302;
    res.setHeader('Location', url);
    res.end();
  } catch (e) {
    res.statusCode = 302;
    res.setHeader('Location', '/?kg=error&msg=' + encodeURIComponent(e.message));
    res.end();
  }
};
