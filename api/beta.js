// THE TEN — テスター版（/beta/）の入口（Ver.8.10）
//
// まだ公開していない版を、パスワードを知っている人だけが遊べるようにする。
// 中身は配置用のフォルダ _beta/ に入っていて、そのままでは外から開けない（vercel.json で 404）。
// この関数がパスワードを確かめ、通った人にだけ _beta/ のファイルを返す。
//
// パスワードそのものはどこにも置かない。scrypt（塩つき）で変換した値だけを持ち、
// 入力を同じように変換して比べる。合っていれば署名つきの Cookie（7日）を渡す。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseCookies, checkPassword, env } = require('./_lib');

// テスター版のパスワードを scrypt（N=16384, 32バイト）で変換したもの。元には戻せない
const BETA_HASH = 's1.xEFRkshrG46lIjMvRFJSAg.vx_QkeJpc7UehdkBIv84mLDKAg-lTLx8IOg2ihcdLXs';
const COOKIE = 'tt_beta';
const DAYS = 7;
const ROOT = path.join(process.cwd(), '_beta');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json'
};

function mac(body) { return crypto.createHmac('sha256', env('TT_SESSION_SECRET')).update('beta:' + body).digest('base64url'); }
function makeToken(now) { const exp = String(now + DAYS * 864e5); return exp + '.' + mac(exp); }
function okToken(t, now) {
  if (!t || t.indexOf('.') < 0) return false;
  const [exp, m] = t.split('.');
  const a = Buffer.from(m || ''), b = Buffer.from(mac(exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b) && +exp > now;
}

function page(res, status, msg) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end('<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex"><title>THE TEN テスター版</title><style>'
    + 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05080f;color:#e6edf8;font:16px/1.7 system-ui,sans-serif}'
    + 'form{background:#101a2c;border:1px solid rgba(146,176,225,.15);border-radius:14px;padding:28px;width:min(360px,90vw)}'
    + 'h1{font-size:20px;margin:0 0 4px}p{color:#9fb0cc;font-size:14px;margin:0 0 16px}'
    + 'input,button{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border-radius:8px;border:1px solid rgba(146,176,225,.3);background:#0a111f;color:#e6edf8}'
    + 'button{margin-top:10px;background:#3b82f6;border:0;cursor:pointer;font-weight:600}.err{color:#ff7b7b}a{color:#f5c451}</style></head><body>'
    + '<form method="post" action="/beta/__login"><h1>THE TEN テスター版</h1>'
    + '<p>まだ公開していない版です。パスワードを知っている人だけが遊べます。<br>Unreleased tester build. Password required.</p>'
    + (msg ? '<p class="err">' + msg + '</p>' : '')
    + '<input type="password" name="password" placeholder="パスワード / Password" autocomplete="current-password" autofocus required>'
    + '<button type="submit">入る / Enter</button><p style="margin:14px 0 0"><a href="/">← 公開中の版へ</a></p></form></body></html>');
}

function readBody(req) {
  return new Promise((resolve) => {
    if (typeof req.body === 'string') return resolve(req.body);
    if (req.body && typeof req.body === 'object') return resolve(new URLSearchParams(req.body).toString());
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 4096) req.destroy(); });
    req.on('end', () => resolve(s));
  });
}

// 総当たりを遅らせる（同じ関数の中だけの簡単なもの）
const fails = new Map();

module.exports = async function (req, res) {
  const now = Date.now();
  const url = new URL(req.url, 'http://x');
  // /beta/xxx は vercel.json で /api/beta?p=xxx に送られてくる
  let p = url.searchParams.get('p') || '';
  try { p = decodeURIComponent(p); } catch (e) { /* そのまま */ }

  if (p === '__login') {
    if (req.method !== 'POST') { res.statusCode = 302; res.setHeader('Location', '/beta/'); return res.end(); }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
    const f = fails.get(ip) || { n: 0, until: 0 };
    if (f.until > now) return page(res, 429, '何回も違ったので、少し待ってからお試しください。');
    const pw = new URLSearchParams(await readBody(req)).get('password') || '';
    if (!pw || pw.length > 200 || !checkPassword(pw, BETA_HASH)) {
      f.n += 1;
      if (f.n >= 5) { f.until = now + 5 * 60e3; f.n = 0; }
      fails.set(ip, f);
      return page(res, 401, 'パスワードが違います / Wrong password');
    }
    fails.delete(ip);
    res.statusCode = 302;
    res.setHeader('Set-Cookie', COOKIE + '=' + makeToken(now) + '; Path=/beta; HttpOnly; Secure; SameSite=Lax; Max-Age=' + DAYS * 86400);
    res.setHeader('Location', '/beta/');
    return res.end();
  }

  if (p === '__logout') {
    res.statusCode = 302;
    res.setHeader('Set-Cookie', COOKIE + '=; Path=/beta; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    res.setHeader('Location', '/beta/');
    return res.end();
  }

  if (!okToken(parseCookies(req)[COOKIE], now)) return page(res, 401, '');

  // ファイルを返す。_beta/ の外には出ない
  if (!p || p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.statusCode = 400; return res.end('bad path'); }
  let data;
  try { data = fs.readFileSync(file); } catch (e) { res.statusCode = 404; return res.end('not found'); }
  const ext = path.extname(file).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Cache-Control', ext === '.html' || ext === '.js' || ext === '.css' ? 'no-store' : 'private, max-age=3600');
  return res.end(data);
};
