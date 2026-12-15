// かるわかGAMES から戻ってきたところ（Ver.8.3）。code をトークンに換え、sub（変わらない ID）を読んでセッションを作る
'use strict';
const L = require('./_lib');

const TOKEN = 'https://kifnzvktwbomxthzvvgy.supabase.co/functions/v1/ka-oauth/token';
const USERINFO = 'https://kifnzvktwbomxthzvvgy.supabase.co/functions/v1/ka-oauth/userinfo';

function back(res, query, cookies) {
  res.statusCode = 302;
  res.setHeader('Set-Cookie', cookies);
  res.setHeader('Location', '/?' + query);
  res.end();
}

module.exports = async (req, res) => {
  const clear = [L.cookie('tt_kg_state', '', 0), L.cookie('tt_kg_pkce', '', 0)];
  try {
    const q = new URL(req.url, 'https://x').searchParams;
    if (q.get('error')) return back(res, 'kg=cancel', clear);
    const c = L.parseCookies(req);
    if (!c.tt_kg_state || c.tt_kg_state !== q.get('state') || !c.tt_kg_pkce) {
      return back(res, 'kg=error&msg=' + encodeURIComponent('ログインの確認に失敗しました。もう一度お試しください。'), clear);
    }
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: q.get('code') || '',
      redirect_uri: 'https://' + host + '/api/karuwaka-callback',
      client_id: L.env('KG_CLIENT_ID'),
      code_verifier: c.tt_kg_pkce
    });
    // 秘密のキーを使うアプリとして登録したときだけ送る（無くても PKCE で動く）
    // KG_SERCET_ID は、最初に Vercel へ登録したときの名前（つづり違い）。どちらでも読む
    const secret = process.env.KG_CLIENT_SECRET || process.env.KG_SERCET_ID;
    if (secret) form.set('client_secret', secret);
    const tok = await fetch(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString()
    }).then((r) => r.json());
    if (!tok.access_token) throw new Error('かるわかGAMES から鍵を受け取れませんでした' + (tok.error ? '（' + tok.error + '）' : ''));

    const u = await fetch(USERINFO, { headers: { Authorization: 'Bearer ' + tok.access_token } }).then((r) => r.json());
    if (!u || !u.sub) throw new Error('かるわかGAMES のアカウントを読めませんでした');

    // トークンは保存しない。sub と名前だけをセッションに入れる
    const name = String(u.name || u.preferred_username || '').slice(0, 40);
    const session = L.makeSession({ id: String(u.sub), login: name }, L.env('TT_SESSION_SECRET'));
    back(res, 'kg=done', clear.concat([L.cookie('tt_kg', session, L.SESSION_DAYS * 86400)]));
  } catch (e) {
    back(res, 'kg=error&msg=' + encodeURIComponent(e.message), clear);
  }
};
