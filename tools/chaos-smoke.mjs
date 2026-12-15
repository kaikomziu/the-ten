/* カオスマッチ（Ver.8.0）を UI なしで通し、17種がどれも事故を起こさないか確かめる。
 * 使い方: node tools/chaos-smoke.mjs [試行回数]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['cards.js', 'rng.js', 'engine.js', 'ai.js', 'match.js']) {
  (0, eval)(fs.readFileSync(path.join(root, 'js', f), 'utf8'));
}
const TT = globalThis.TT;

const trials = Number(process.argv[2] || 200);
const tally = { win: 0, lose: 0, draw: 0 };
const reasons = {};
const seen = {};            // どのカードが実際に場に出たか
let rounds = 0, choices = 0, taps = 0, sideFx = 0, renames = 0, t0 = Date.now();

for (let i = 0; i < trials; i++) {
  const mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
  const myDeck = TT.ai.buildChaosDeck();
  const transport = new TT.LocalTransport({
    mySeat, myName: 'あなた', foeName: 'カオスCPU',
    level: ['easy', 'normal', 'hard'][i % 3],
    foeDeck: TT.ai.buildChaosDeck(),
    thinkMs: 0
  });

  const runner = new TT.MatchRunner({
    transport, mode: 'chaos',
    ui: {
      onSelectCard: async (legal, deadline, st) => {
        const idx = await TT.ai.chooseCard(st, mySeat, 'normal');
        return legal.includes(idx) ? idx : legal[0];
      },
      onChoice: async (req) => {
        choices++;
        if (req.zone === 'tap') { taps++; return Math.floor(Math.random() * 31); }
        return TT.ai.chooseEffect(req);
      },
      onSideEffect: (fx) => { sideFx++; if (fx.type === 'rename') renames++; },
      onLog: (m) => {
        // どのカオスカードが実際に働いたかを拾う
        for (const id of TT.CHAOS_IDS) {
          const n = TT.CARDS[id].name;
          if (typeof m === 'string' && m.indexOf(n) >= 0) seen[id] = (seen[id] || 0) + 1;
        }
      }
    }
  });

  const result = await runner.start(myDeck);
  const st = runner.state;
  rounds += st.round;
  reasons[result.reason] = (reasons[result.reason] || 0) + 1;
  if (result.winner === 'draw') tally.draw++;
  else if (result.winner === mySeat) tally.win++;
  else tally.lose++;

  /* --- 不変条件 --- */
  for (const s of TT.SEATS) {
    const p = st.players[s];
    if (p.deck && p.deck.length !== p.deckCount) {
      throw new Error(`山札の枚数が食い違う: ${s} 実${p.deck.length} / 記録${p.deckCount}（${result.reason}）`);
    }
    if (p.points < 0) throw new Error('ポイントが負になった: ' + p.points);
    if (!p.effects || !p.nextEffects) throw new Error('持ち越し効果の状態が壊れている');
    for (const id of p.hand.concat(p.trash, p.deck || [])) {
      if (!TT.CARDS[id]) throw new Error('知らないカードが混ざった: ' + id);
    }
  }
  if (st.round > TT.MAX_ROUNDS) throw new Error('ラウンド上限を超えた');
  const goal = st.targetPoints;
  if (goal !== 4 && goal !== 5) throw new Error('先取点がおかしい: ' + goal);
  // おふとんの1 を使った側が勝っていないこと
  if (result.winner && result.winner !== 'draw' && st.players[result.winner].forceDraw) {
    throw new Error('おふとんの1 を使った側が勝ってしまった');
  }
}

console.log(`${trials} マッチ完走 / ${Date.now() - t0}ms`);
console.log(`  勝敗: ${tally.win}勝 ${tally.lose}敗 ${tally.draw}分`);
console.log(`  平均ラウンド数: ${(rounds / trials).toFixed(1)}　選択 ${choices}回（うち連打 ${taps}回）　相手への働きかけ ${sideFx}回（改名 ${renames}回）`);
console.log('  決着理由:');
Object.entries(reasons).sort((a, b) => b[1] - a[1])
  .forEach(([r, n]) => console.log(`   ${String(n).padStart(5)}  ${r}`));
const never = TT.CHAOS_IDS.filter(id => !seen[id]);
console.log(`  実際に働いたカード: ${TT.CHAOS_IDS.length - never.length} / ${TT.CHAOS_IDS.length}`);
if (never.length) console.log('   一度も働かなかった: ' + never.map(i => TT.CARDS[i].name).join('、'));
