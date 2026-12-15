// THE TEN — GitHub ログイン用のサーバー機能の共通部品（Ver.8.1）
//
// Firebase の設定を変えずに GitHub ログインを足すため、ログインは自前で行い、
// 「GitHub アカウント → そのプレイヤーの復元コード」を Supabase に預かる。
// 復元コードは AES-256-GCM で暗号化してから保存する（鍵は Vercel の環境変数だけにある）。
// 表は直接読めず、合言葉（TT_SB_SECRET）を知るこのサーバーだけが関数経由で読み書きできる。
'use strict';
const crypto = require('crypto');

const SB_URL = 'https://kifnzvktwbomxthzvvgy.supabase.co';
const SB_KEY = 'sb_publishable_Ea_sHRg6wMwO9YkDTjgOog_stQT1mfq';   // 公開してよい鍵。権限は合言葉で守る
const SESSION_DAYS = 30;

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error('サーバーの設定がありません: ' + name);
  return v;
}

/* ---------- Cookie ---------- */
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookie(name, value, maxAgeSec) {
  return name + '=' + encodeURIComponent(value) + '; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAgeSec;
}

/* ---------- 署名つきセッション ---------- */
const b64u = (buf) => Buffer.from(buf).toString('base64url');
function sign(payload, secret) {
  const body = b64u(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + mac;
}
function verify(token, secret, now) {
  if (!token || token.indexOf('.') < 0) return null;
  const [body, mac] = token.split('.');
  const want = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(mac || ''), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < (now || Date.now())) return null;
    return p;
  } catch (e) { return null; }
}
function makeSession(user, secret, now) {
  return sign({ id: user.id, login: user.login, exp: (now || Date.now()) + SESSION_DAYS * 864e5 }, secret);
}
function readSession(req, name) {
  return verify(parseCookies(req)[name || 'tt_gh'], env('TT_SESSION_SECRET'));
}

/* ---------- パスワード（scrypt。ID とパスワードのアカウント用） ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return 's1.' + b64u(salt) + '.' + b64u(h);
}
function checkPassword(pw, stored) {
  const [v, salt, h] = String(stored).split('.');
  if (v !== 's1') return false;
  const want = Buffer.from(h, 'base64url');
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'base64url'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}

/* ---------- 暗号化（AES-256-GCM） ---------- */
function keyOf(hex) {
  const k = Buffer.from(hex, 'hex');
  if (k.length !== 32) throw new Error('TT_VAULT_KEY は 64 桁の16進数にしてください');
  return k;
}
function encrypt(text, hex) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(hex), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return 'v1.' + b64u(iv) + '.' + b64u(c.getAuthTag()) + '.' + b64u(enc);
}
function decrypt(blob, hex) {
  const [v, iv, tag, enc] = String(blob).split('.');
  if (v !== 'v1') throw new Error('知らない形式です');
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(hex), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}

/* ---------- 保存先（Supabase の関数） ---------- */
async function rpc(fn, args) {
  const r = await fetch(SB_URL + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ p_secret: env('TT_SB_SECRET') }, args))
  });
  const text = await r.text();
  if (!r.ok) throw new Error('保存先の失敗 ' + r.status + ': ' + text.slice(0, 200));
  return text ? JSON.parse(text) : null;
}

/* 復元コードは 16 文字の Crockford Base32（restore-code.js と同じ） */
const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{16}$/;

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

module.exports = {
  env, parseCookies, cookie, sign, verify, makeSession, readSession,
  hashPassword, checkPassword, encrypt, decrypt, rpc, json, CODE_RE, SESSION_DAYS
};
