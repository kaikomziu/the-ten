// THE TEN — 自分で決めた ID とパスワードのアカウント（Ver.8.1）
//
// GitHub ログインと同じく、データは Firebase のアカウントのまま。
// ID とパスワードに「そのプレイヤーの復元コード」を結びつけて預かる。
//   GET                         … ログイン中なら { id }。そうでなければ 401
//   POST { action:'register', id, password, code } … 作る（いまの復元コードを預ける）
//   POST { action:'login', id, password }          … 確かめて { id, code } を返す
//   POST { action:'update', code }                 … 預けたコードの差し替え（ログイン中）
//   POST { action:'logout' }                       … この端末のログインだけ解く
//   POST { action:'delete', password }             … アカウントを消す（データと復元コードは残る）
'use strict';
const L = require('./_lib');

const ID_RE = /^[a-z0-9_]{3,20}$/;
const COOKIE = 'tt_acct';

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}
const normId = (v) => String(v || '').trim().toLowerCase();
function setSession(res, id) {
  res.setHeader('Set-Cookie', L.cookie(COOKIE, L.makeSession({ id: id, login: id }, L.env('TT_SESSION_SECRET')), L.SESSION_DAYS * 86400));
}

module.exports = async (req, res) => {
  try {
    const key = L.env('TT_VAULT_KEY');
    if (req.method === 'GET') {
      const s = L.readSession(req, COOKIE);
      return s ? L.json(res, 200, { id: s.id }) : L.json(res, 401, { error: 'ログインしていません' });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return L.json(res, 405, { error: 'その方法では使えません' }); }
    // JSON で送られたものだけ受ける（ほかのサイトからのフォーム送信を弾く）
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return L.json(res, 415, { error: 'JSON で送ってください' });
    const b = await readBody(req);

    if (b.action === 'register') {
      const id = normId(b.id), pw = String(b.password || ''), code = String(b.code || '');
      if (!ID_RE.test(id)) return L.json(res, 400, { error: 'ID は半角の英小文字・数字・_ で3〜20文字にしてください' });
      if (pw.length < 8 || pw.length > 100) return L.json(res, 400, { error: 'パスワードは8文字以上にしてください' });
      if (!L.CODE_RE.test(code)) return L.json(res, 400, { error: '復元コードの形が違います' });
      const ok = await L.rpc('tt_acct_create', { p_id: id, p_hash: L.hashPassword(pw), p_enc: L.encrypt(code, key) });
      if (!ok) return L.json(res, 409, { error: 'その ID はもう使われています' });
      setSession(res, id);
      return L.json(res, 200, { id: id });
    }

    if (b.action === 'login') {
      const id = normId(b.id), pw = String(b.password || '');
      const bad = () => L.json(res, 401, { error: 'ID かパスワードが違います' });
      if (!ID_RE.test(id) || !pw) return bad();
      const row = await L.rpc('tt_acct_get', { p_id: id });
      if (!row) return bad();
      if (row.locked) return L.json(res, 429, { error: '失敗が続いたので、15分ほど待ってからお試しください' });
      if (!L.checkPassword(pw, row.pw_hash)) { await L.rpc('tt_acct_fail', { p_id: id }); return bad(); }
      await L.rpc('tt_acct_ok', { p_id: id });
      setSession(res, id);
      return L.json(res, 200, { id: id, code: L.decrypt(row.enc, key) });
    }

    const s = L.readSession(req, COOKIE);
    if (b.action === 'logout') { res.setHeader('Set-Cookie', L.cookie(COOKIE, '', 0)); return L.json(res, 200, { ok: true }); }
    if (!s) return L.json(res, 401, { error: 'ログインしていません' });

    if (b.action === 'update') {
      const code = String(b.code || '');
      if (!L.CODE_RE.test(code)) return L.json(res, 400, { error: '復元コードの形が違います' });
      await L.rpc('tt_acct_set_enc', { p_id: s.id, p_enc: L.encrypt(code, key) });
      return L.json(res, 200, { ok: true });
    }
    if (b.action === 'delete') {
      const row = await L.rpc('tt_acct_get', { p_id: s.id });
      if (!row || !L.checkPassword(String(b.password || ''), row.pw_hash)) return L.json(res, 401, { error: 'パスワードが違います' });
      await L.rpc('tt_acct_del', { p_id: s.id });
      res.setHeader('Set-Cookie', L.cookie(COOKIE, '', 0));
      return L.json(res, 200, { ok: true });
    }
    return L.json(res, 400, { error: '知らない操作です' });
  } catch (e) {
    return L.json(res, 500, { error: e.message });
  }
};
