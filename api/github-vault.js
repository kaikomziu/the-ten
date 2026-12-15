// ログイン中の GitHub アカウントに預けた復元コードの出し入れ
//   GET    … { login, code }（預けていなければ code は null）。未ログインは 401
//   POST   … { code } を預ける（上書き）
//   DELETE … 預けたコードを消し、ログインも解く
'use strict';
const L = require('./_lib');

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}

module.exports = async (req, res) => {
  try {
    const s = L.readSession(req);
    if (!s) return L.json(res, 401, { error: 'GitHub でログインしていません' });

    if (req.method === 'GET') {
      const enc = await L.rpc('tt_gh_get', { p_github_id: s.id });
      return L.json(res, 200, { login: s.login, code: enc ? L.decrypt(enc, L.env('TT_VAULT_KEY')) : null });
    }
    // 書き換えは JSON で送られたものだけ受ける（ほかのサイトからのフォーム送信を弾く）
    if (req.method === 'POST') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return L.json(res, 415, { error: 'JSON で送ってください' });
      const body = await readBody(req);
      const code = String(body.code || '');
      if (!L.CODE_RE.test(code)) return L.json(res, 400, { error: '復元コードの形が違います' });
      await L.rpc('tt_gh_put', { p_github_id: s.id, p_login: s.login, p_enc: L.encrypt(code, L.env('TT_VAULT_KEY')) });
      return L.json(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return L.json(res, 415, { error: 'JSON で送ってください' });
      await L.rpc('tt_gh_del', { p_github_id: s.id });
      res.setHeader('Set-Cookie', L.cookie('tt_gh', '', 0));
      return L.json(res, 200, { ok: true });
    }
    res.setHeader('Allow', 'GET, POST, DELETE');
    return L.json(res, 405, { error: 'その方法では使えません' });
  } catch (e) {
    return L.json(res, 500, { error: e.message });
  }
};
