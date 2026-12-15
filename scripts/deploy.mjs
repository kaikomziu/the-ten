// THE TEN — 配置用フォルダを組み立てて Vercel に出す（Ver.8.10）
//
// 公開中の版と、テスター版（/beta/）を1回の配置で一緒に出す。
//
//   ルート（/）    … git のタグ「published」が指す版。みんなが遊ぶ版
//   /beta/        … いま手元にある版（まだ公開していない変更も入る）。パスワードを通った人だけ
//   /api/         … いま手元にある版のサーバー機能（テスター版の入口 api/beta.js もここ）
//
// 使い方
//   node scripts/deploy.mjs            組み立てだけ（.deploy/ にできる。確かめる用）
//   node scripts/deploy.mjs --beta     テスター版だけ新しくして出す（公開中の版は変えない）
//   node scripts/deploy.mjs --release  いまの版を公開する（タグ published を今のコミットへ動かしてから出す）
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT = path.join(ROOT, '.deploy');
const args = new Set(process.argv.slice(2));
const sh = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, stdio: 'pipe', ...opts }).toString().trim();

// 配置に入れないもの（.vercelignore と同じ考え方）
const SKIP = new Set(['.git', '.vercel', '.deploy', '.cert', '.claude', 'scripts', 'tools', 'node_modules',
  'README.md', 'MIGRATION.md', 'firestore.rules', 'quiz.txt', '.gitignore', '.vercelignore', 'api', 'vercel.json']);

if (args.has('--release')) {
  if (sh('git status --porcelain')) throw new Error('コミットしていない変更があります。先にコミットしてください');
  sh('git tag -f published HEAD');
  console.log('タグ published を ' + sh('git rev-parse --short HEAD') + ' に動かしました');
}

// 1) 片づけ
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 2) 公開中の版（タグ published）を取り出す
const tmp = path.join(OUT, '_published');
fs.mkdirSync(tmp);
execSync('git archive published | tar -x -C "' + tmp.replace(/\\/g, '/') + '"', { cwd: ROOT, shell: 'bash' });
for (const name of fs.readdirSync(tmp)) {
  if (SKIP.has(name)) continue;
  fs.cpSync(path.join(tmp, name), path.join(OUT, name), { recursive: true });
}
fs.rmSync(tmp, { recursive: true, force: true });

// 3) テスター版（いまの手元）を _beta/ へ
const BETA = path.join(OUT, '_beta');
fs.mkdirSync(BETA);
for (const name of fs.readdirSync(ROOT)) {
  if (SKIP.has(name) || name.startsWith('.')) continue;
  fs.cpSync(path.join(ROOT, name), path.join(BETA, name), { recursive: true });
}
// 目印の帯と、検索に載せない印を入れる
const ver = (fs.readFileSync(path.join(ROOT, 'js/cards.js'), 'utf8').match(/TT\.VERSION = '([^']+)'/) || [])[1] || '';
const idx = path.join(BETA, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="robots" content="noindex">');
html = html.replace('</body>',
  '<div data-i18n-skip style="position:fixed;left:8px;bottom:8px;z-index:9999;background:#f5c451;color:#111;'
  + 'font:600 12px/1.4 system-ui,sans-serif;padding:4px 10px;border-radius:999px;opacity:.9">'
  + 'テスター版 / Tester ' + ver + '　<a href="/beta/__logout" style="color:#111">出る</a></div>\n</body>');
fs.writeFileSync(idx, html);

// 4) サーバー機能はいまの手元のもの
fs.cpSync(path.join(ROOT, 'api'), path.join(OUT, 'api'), { recursive: true });

// 5) 道すじ。_beta/ は直接は開けない。/beta/ はすべて入口の関数を通す
fs.writeFileSync(path.join(OUT, 'vercel.json'), JSON.stringify({
  functions: { 'api/beta.js': { includeFiles: '_beta/**' } },
  routes: [
    { src: '/_beta(?:/.*)?', status: 404, dest: '/404' },
    { src: '/beta', status: 308, headers: { Location: '/beta/' } },
    { src: '/beta/(.*)', dest: '/api/beta?p=$1' },
    { handle: 'filesystem' }
  ]
}, null, 2));

// 6) Vercel のプロジェクトのつながり
fs.cpSync(path.join(ROOT, '.vercel'), path.join(OUT, '.vercel'), { recursive: true });

const pub = sh('git rev-parse --short published');
console.log('組み立てました: 公開中 ' + pub + ' ／ テスター版 ' + ver + '（' + sh('git rev-parse --short HEAD') + (sh('git status --porcelain') ? '＋未コミット' : '') + '）');

// 7) 出す
if (args.has('--beta') || args.has('--release')) {
  execSync('npx -y vercel@latest deploy --prod --yes --scope karuwaka-games', {
    cwd: OUT, stdio: 'inherit',
    env: { ...process.env, NODE_OPTIONS: '--require "' + path.join(ROOT, 'scripts/ascii-hostname.cjs').replace(/\\/g, '/') + '"' }
  });
}
