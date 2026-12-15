/* オンライン対戦の結合テスト
 *
 * Firestore を最小限だけ再現したモックの上で、2つの OnlineTransport を
 * 実際に対戦させる。ネットワーク不要。
 *
 * 肝は set(..., {merge:true}) のフィールドマスク規則を本物どおりにしていること。
 * merge はデータの「葉」からマスクを作るので、空マップ {} は葉そのものとして
 * マスクに入り、既存のマップを丸ごと消す。ここを正しく真似ないと
 * 「相手のコミットが消える」種類の不具合がテストを通り抜ける。
 *
 *   node tools/online-sim.mjs [対戦数]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const g = globalThis;
g.window = g;

/* ---------------- Firestore モック ---------------- */

function leafPaths(obj, prefix, out) {
  const keys = Object.keys(obj);
  if (prefix && keys.length === 0) { out.push(prefix); return out; }
  for (const k of keys) {
    const p = prefix ? prefix + '.' + k : k;
    const v = obj[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) leafPaths(v, p, out);
    else out.push(p);
  }
  return out;
}
const getAt = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function setAt(o, p, v) {
  const ks = p.split('.');
  let cur = o;
  for (let i = 0; i < ks.length - 1; i++) {
    if (typeof cur[ks[i]] !== 'object' || cur[ks[i]] === null) cur[ks[i]] = {};
    cur = cur[ks[i]];
  }
  cur[ks[ks.length - 1]] = v;
}
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

class Store {
  constructor() { this.docs = new Map(); this.ver = new Map(); this.watchers = new Map(); this.writes = 0; }
  read(p) { return this.docs.has(p) ? clone(this.docs.get(p)) : undefined; }
  version(p) { return this.ver.get(p) || 0; }
  commit(p, data) {
    this.docs.set(p, data);
    this.ver.set(p, this.version(p) + 1);
    this.writes++;
    const ws = this.watchers.get(p);
    if (ws) for (const cb of [...ws]) queueMicrotask(() => cb(clone(data)));
  }
  applySet(p, data, opts) {
    if (!opts || !opts.merge) { this.commit(p, clone(data)); return; }
    const cur = this.read(p) || {};
    for (const fp of leafPaths(data, '', [])) setAt(cur, fp, clone(getAt(data, fp)));
    this.commit(p, cur);
  }
  applyUpdate(p, data) {
    if (!this.docs.has(p)) throw new Error('NOT_FOUND: ' + p);
    const cur = this.read(p);
    for (const k of Object.keys(data)) setAt(cur, k, clone(data[k]));
    this.commit(p, cur);
  }
  watch(p, cb) {
    if (!this.watchers.has(p)) this.watchers.set(p, new Set());
    this.watchers.get(p).add(cb);
    queueMicrotask(() => cb(this.read(p)));
    return () => this.watchers.get(p).delete(cb);
  }
}

function snapshot(pathStr, data) {
  return { exists: data !== undefined, id: pathStr.split('/').pop(), data: () => data,
           get: (f) => (data === undefined ? undefined : getAt(data, f)) };
}

class DocRef {
  constructor(store, p, latency) { this.store = store; this.path = p; this.latency = latency; }
  get id() { return this.path.split('/').pop(); }
  collection(name) { return new ColRef(this.store, this.path + '/' + name, this.latency); }
  async set(data, opts) { await this.latency(); this.store.applySet(this.path, data, opts); }
  async update(data) { await this.latency(); this.store.applyUpdate(this.path, data); }
  async get() { await this.latency(); return snapshot(this.path, this.store.read(this.path)); }
  onSnapshot(cb) { return this.store.watch(this.path, (d) => cb(snapshot(this.path, d))); }
}
class ColRef {
  constructor(store, p, latency) { this.store = store; this.path = p; this.latency = latency; }
  doc(id) { return new DocRef(this.store, this.path + '/' + (id || 'auto' + Math.random().toString(36).slice(2)), this.latency); }
}

function makeDb(store, latencyMs) {
  const latency = () => new Promise((r) => setTimeout(r, Math.random() * latencyMs));
  return {
    collection: (n) => new ColRef(store, n, latency),
    async runTransaction(fn) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const reads = new Map(); const writes = [];
        const tx = {
          async get(ref) { await latency(); reads.set(ref.path, store.version(ref.path)); return snapshot(ref.path, store.read(ref.path)); },
          set(ref, data, opts) { writes.push(['set', ref.path, data, opts]); },
          update(ref, data) { writes.push(['update', ref.path, data]); }
        };
        const out = await fn(tx);
        let stale = false;
        for (const [p, v] of reads) if (store.version(p) !== v) stale = true;
        if (stale) { await latency(); continue; }
        for (const w of writes) {
          if (w[0] === 'set') store.applySet(w[1], w[2], w[3]); else store.applyUpdate(w[1], w[2]);
        }
        return out;
      }
      throw new Error('transaction failed');
    }
  };
}

/* ---------------- 読み込み ---------------- */

for (const f of ['cards.js', 'rng.js', 'engine.js', 'ai.js', 'match.js']) {
  new Function(fs.readFileSync(path.join(root, 'js', f), 'utf8')).call(g);
}
// online.js は firebase グローバルを参照するので最小限を用意する
g.firebase = { apps: [], firestore: { FieldValue: { serverTimestamp: () => Date.now() } } };
new Function(fs.readFileSync(path.join(root, 'js', 'online.js'), 'utf8')).call(g);
const TT = g.TT;
// 待ち時間の上限を縮める（online.js は呼び出し時に TT.SELECT_MS を読む）
TT.SELECT_MS = 250;

/* ---------------- 対戦を回す ---------------- */

const DECKS = [
  ['C019', 'C017', 'C018', 'C016', 'C015', 'C014', 'C013', 'C010', 'C008', 'C007'],
  ['C019', 'C017', 'C014', 'C013', 'C010', 'C009', 'C008', 'C005', 'C003', 'C001'],
  // 第二弾。打撃の3 は相手の山札を公開させるので、同期経路の検査になる
  ['C019', 'C035', 'C036', 'C033', 'C034', 'C031', 'C032', 'C029', 'C030', 'C028'],
  ['C025', 'C025', 'C024', 'C024', 'C027', 'C027', 'C021', 'C021', 'C034', 'C034'],
  // 第三弾 プログラム時代
  ['C046', 'C037', 'C045', 'C043', 'C039', 'C019', 'C017', 'C013', 'C041', 'C011'],
  ['C046', 'C041', 'C044', 'C042', 'C038', 'C019', 'C017', 'C015', 'C013', 'C040']
];

async function playOne(matchId, store, latencyMs, seed) {
  const db = makeDb(store, latencyMs);
  const mk = (seat, uid, foeUid) => {
    TT.Online.db = db; TT.Online.uid = uid;
    return new TT.OnlineTransport({
      matchId, seat, myName: uid, opponent: { uid: foeUid, name: foeUid, rating: 1500 }
    });
  };
  const t1 = mk('p1', 'uidA', 'uidB');
  const t2 = mk('p2', 'uidB', 'uidA');

  const runners = [];
  const run = (t, seat, deck) => {
    const r = new TT.MatchRunner({
    transport: t, mode: 'online',
    ui: {
      onSelectCard: async (legal, dl, st) => {
        const ix = await TT.ai.chooseCard(st, seat, 'normal');
        return legal.includes(ix) ? ix : legal[0];
      },
      onChoice: async (req) => TT.ai.chooseEffect(req),
      onLog: () => {}
    }
    });
    runners.push(r);
    return r.start(deck);
  };

  const pick = (n) => DECKS[n % DECKS.length];
  const results = await Promise.all([run(t1, 'p1', pick(seed)), run(t2, 'p2', pick(seed + 1))]);
  return results.map((res, i) => ({
    result: res,
    points: { p1: runners[i].state.players.p1.points, p2: runners[i].state.players.p2.points },
    rounds: runners[i].state.round
  }));
}

const N = Number(process.argv[2] || 20);
const latency = 12;
let ok = 0; const problems = [];

for (let i = 0; i < N; i++) {
  const store = new Store();
  let res;
  try {
    res = await Promise.race([
      playOne('m' + i, store, latency, i),
      new Promise((_, rej) => setTimeout(() => rej(new Error('進行が止まりました')), 15000))
    ]);
  } catch (e) { problems.push(`#${i} ${e.message}`); continue; }

  const [a, b] = res;
  const fouled = [a, b].some((r) => r.result.reason && /切断|不正|提出/.test(r.result.reason));
  if (fouled) { problems.push(`#${i} 反則扱いで終了: p1=${a.result.reason} / p2=${b.result.reason}`); continue; }
  if (a.result.winner !== b.result.winner) { problems.push(`#${i} 勝者が食い違う: ${a.result.winner} vs ${b.result.winner}`); continue; }
  if (a.points.p1 !== b.points.p1 || a.points.p2 !== b.points.p2) {
    problems.push(`#${i} ポイントが食い違う: ${JSON.stringify(a.points)} vs ${JSON.stringify(b.points)}`); continue;
  }
  if (a.rounds !== b.rounds) { problems.push(`#${i} ラウンド数が食い違う: ${a.rounds} vs ${b.rounds}`); continue; }
  ok++;
}

console.log(`${ok}/${N} 一致`);
if (problems.length) {
  console.log('\n不一致:');
  for (const p of problems.slice(0, 12)) console.log('  ' + p);
  process.exit(1);
}
console.log('両クライアントの認識は全マッチで一致しました。');
