/* Node からルールエンジンのテストを実行する。
 * 使い方: node tools/run-tests.mjs  （プロジェクト直下で）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ブラウザの localStorage のかわり。保存まで含めて確かめられるようにする。
globalThis.localStorage = (() => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => m.clear()
  };
})();

for (const f of ['cards.js', 'rng.js', 'engine.js', 'titles.js', 'tournament.js', 'minigames.js', 'market.js', 'admin.js', 'shared-decks.js', 'restore-code.js', 'oauth.js', 'board.js', 'level.js', 'season.js', 'ai.js', 'boss.js', 'boss-store.js', 'profile.js', 'tests.js']) {
  const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
  (0, eval)(src);
}

const GREEN = '\x1b[32m', RED = '\x1b[31m', DIM = '\x1b[2m', OFF = '\x1b[0m';
const res = await globalThis.TT.runTests((ok, name, err) => {
  console.log(`${ok ? GREEN + '  PASS' : RED + '  FAIL'}${OFF}  ${name}`);
  if (!ok) console.log(`${DIM}        ${err}${OFF}`);
});
console.log(`\n${res.fail === 0 ? GREEN : RED}${res.pass} passed, ${res.fail} failed${OFF}`);
process.exit(res.fail === 0 ? 0 : 1);
