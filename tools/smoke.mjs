/* MatchRunner + LocalTransport + AI を UI なしで通し、一通り動くか確かめる。
 * 使い方: node tools/smoke.mjs [試行回数]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['cards.js', 'rng.js', 'engine.js', 'ai.js', 'match.js']) {
  (0, eval)(fs.readFileSync(path.join(root, 'js', f), 'utf8'));
}
const TT = globalThis.TT;

const DECKS = [
  ['C019', 'C017', 'C018', 'C016', 'C015', 'C014', 'C013', 'C010', 'C008', 'C007'],
  ['C019', 'C017', 'C014', 'C013', 'C010', 'C009', 'C008', 'C005', 'C003', 'C001'],
  ['C019', 'C018', 'C016', 'C014', 'C012', 'C011', 'C010', 'C008', 'C004', 'C002'],
  ['C019', 'C017', 'C015', 'C014', 'C011', 'C009', 'C007', 'C006', 'C004', 'C001'],
  // 第二弾 伝説の始まり
  ['C019', 'C035', 'C036', 'C033', 'C034', 'C031', 'C032', 'C029', 'C030', 'C028'],
  ['C019', 'C017', 'C035', 'C015', 'C033', 'C014', 'C031', 'C011', 'C029', 'C010'],
  ['C019', 'C018', 'C035', 'C016', 'C034', 'C012', 'C030', 'C026', 'C022', 'C021'],
  ['C020', 'C021', 'C022', 'C023', 'C024', 'C025', 'C026', 'C027', 'C028', 'C029'],
  ['C032', 'C032', 'C031', 'C031', 'C036', 'C036', 'C023', 'C023', 'C026', 'C026'],
  // 第三弾 プログラム時代
  ['C046', 'C037', 'C045', 'C043', 'C039', 'C019', 'C017', 'C013', 'C041', 'C011'],
  ['C046', 'C041', 'C044', 'C042', 'C038', 'C019', 'C017', 'C015', 'C013', 'C040']
];

const trials = Number(process.argv[2] || 40);
const tally = { win: 0, lose: 0, draw: 0 };
const reasons = {};
let rounds = 0, choices = 0, t0 = Date.now();

for (let i = 0; i < trials; i++) {
  const mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
  const myDeck = DECKS[i % DECKS.length];
  const transport = new TT.LocalTransport({
    mySeat, myName: 'あなた', foeName: 'CPU',
    level: ['easy', 'normal', 'hard'][i % 3],
    foeDeck: DECKS[(i + 1) % DECKS.length],
    thinkMs: 0
  });

  const runner = new TT.MatchRunner({
    transport, mode: 'cpu',
    ui: {
      // 人間側も AI に代行させる
      onSelectCard: async (legal, deadline, st) => {
        const idx = await TT.ai.chooseCard(st, mySeat, 'normal');
        return legal.includes(idx) ? idx : legal[0];
      },
      onChoice: async (req) => { choices++; return TT.ai.chooseEffect(req); },
      onLog: () => {}
    }
  });

  const result = await runner.start(myDeck);
  const st = runner.state;
  rounds += st.round;
  reasons[result.reason] = (reasons[result.reason] || 0) + 1;

  if (result.winner === 'draw') tally.draw++;
  else if (result.winner === mySeat) tally.win++;
  else tally.lose++;

  // 不変条件の確認
  for (const s of TT.SEATS) {
    const p = st.players[s];
    if (p.deck.length !== p.deckCount) throw new Error('山札の枚数が食い違う');
    // 終了判定A（ステップ5）で決着した場合、場に出た1枚はステップ6に進まず
    // トラッシュに置かれないまま終わる。仕様どおりなので 9 枚も正とする。
    // プログラムはゾーンか手持ちにあり、山札にはいない（Ver.3.0）
    const prog = (p.zone ? 1 : 0) + (p.hasProgram ? 1 : 0);
    const total = p.hand.length + p.deck.length + p.trash.length + prog;
    const endedAtA = /4ポイント先取|30ラウンド|同時に4ポイント|恐怖の8/.test(result.reason || '');
    // 忠誠の6 が出たラウンドは場のカードが手札に戻っているので10枚のまま
    const want = endedAtA && !st.lastRoundNullified ? 9 : 10;
    if (total !== want) throw new Error(`カード総数が合わない: ${s} = ${total}（期待 ${want} / ${result.reason}）`);
    if (p.points > 10) throw new Error('ポイントが異常: ' + p.points);
    // 持ち越し制限が消え残っていないか
    if (!p.effects || !p.nextEffects) throw new Error('持ち越し効果の状態が壊れている');
  }
  if (st.round > TT.MAX_ROUNDS) throw new Error('ラウンド上限を超えた');
}

console.log(`${trials} マッチ完走 / ${Date.now() - t0}ms`);
console.log(`  勝敗(先手側視点): ${tally.win}勝 ${tally.lose}敗 ${tally.draw}分`);
console.log(`  平均ラウンド数: ${(rounds / trials).toFixed(1)}  効果選択の発生: ${choices}回`);
console.log('  決着理由:');
for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${v.toString().padStart(3)}  ${k}`);
}
