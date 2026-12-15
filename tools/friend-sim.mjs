/* フレンド機能の結合テスト（Ver.2.1）
 *
 * Firestore を最小限だけ再現したモックの上で、2〜3人ぶんの
 * 登録・一覧・チャット・在席を実際に動かす。ネットワーク不要。
 *
 *   node tools/friend-sim.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const g = globalThis;
g.window = g;

/* ---------------- Firestore モック（クエリ対応） ---------------- */

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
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

const docs = new Map();
const ver = new Map();
const watchers = new Map();

function commit(p, data) {
  if (data === null) docs.delete(p); else docs.set(p, data);
  ver.set(p, (ver.get(p) || 0) + 1);
  for (const [prefix, set] of watchers) {
    if (p === prefix || p.startsWith(prefix + '/')) {
      for (const cb of [...set]) queueMicrotask(cb);
    }
  }
}
const read = (p) => (docs.has(p) ? clone(docs.get(p)) : undefined);

function snapshot(p, data) {
  return {
    exists: data !== undefined, id: p.split('/').pop(), ref: { path: p },
    data: () => data, get: (f) => (data === undefined ? undefined : getAt(data, f))
  };
}

class DocRef {
  constructor(p) { this.path = p; }
  get id() { return this.path.split('/').pop(); }
  collection(n) { return new ColRef(this.path + '/' + n); }
  async set(data, opts) {
    if (!opts || !opts.merge) { commit(this.path, clone(data)); return; }
    const cur = read(this.path) || {};
    for (const fp of leafPaths(data, '', [])) setAt(cur, fp, clone(getAt(data, fp)));
    commit(this.path, cur);
  }
  async update(data) {
    if (!docs.has(this.path)) throw new Error('NOT_FOUND ' + this.path);
    const cur = read(this.path);
    for (const k of Object.keys(data)) setAt(cur, k, clone(data[k]));
    commit(this.path, cur);
  }
  async delete() { commit(this.path, null); }
  async get() { return snapshot(this.path, read(this.path)); }
}

class Query {
  constructor(prefix, filters = [], order = null, lim = 0) {
    this.prefix = prefix; this.filters = filters; this.order = order; this.lim = lim;
  }
  where(field, op, value) { return new Query(this.prefix, [...this.filters, [field, op, value]], this.order, this.lim); }
  orderBy(field, dir = 'asc') { return new Query(this.prefix, this.filters, [field, dir], this.lim); }
  limit(n) { return new Query(this.prefix, this.filters, this.order, n); }
  rows() {
    let out = [];
    for (const [p, d] of docs) {
      if (!p.startsWith(this.prefix + '/')) continue;
      if (p.slice(this.prefix.length + 1).includes('/')) continue;   // 直下のみ
      out.push([p, clone(d)]);
    }
    for (const [f, op, v] of this.filters) {
      out = out.filter(([, d]) => {
        const x = getAt(d, f);
        if (op === 'array-contains') return Array.isArray(x) && x.includes(v);
        if (op === '==') return x === v;
        if (op === '>') return typeof x === 'number' && x > v;
        return true;
      });
    }
    if (this.order) {
      const [f, dir] = this.order;
      out = out.filter(([, d]) => getAt(d, f) !== undefined);
      // Firestore は orderBy の同値を文書IDで決着させるので、それに合わせる
      const cmp = (a, b) => {
        const x = getAt(a[1], f), y = getAt(b[1], f);
        if (x !== y) return x > y ? 1 : -1;
        return a[0] > b[0] ? 1 : a[0] < b[0] ? -1 : 0;
      };
      out.sort((a, b) => cmp(a, b) * (dir === 'desc' ? -1 : 1));
    }
    if (this.lim) out = out.slice(0, this.lim);
    return out;
  }
  async get() {
    const rows = this.rows();
    return { size: rows.length, forEach: (cb) => rows.forEach(([p, d]) => cb(snapshot(p, d))) };
  }
  onSnapshot(cb) {
    const fire = () => { this.get().then(cb); };
    if (!watchers.has(this.prefix)) watchers.set(this.prefix, new Set());
    watchers.get(this.prefix).add(fire);
    queueMicrotask(fire);
    return () => watchers.get(this.prefix).delete(fire);
  }
}

class ColRef extends Query {
  constructor(p) { super(p); }
  doc(id) { return new DocRef(this.prefix + '/' + (id || 'a' + (docs.size + 1) + Math.random().toString(36).slice(2, 6))); }
}

const db = {
  collection: (n) => new ColRef(n),
  async runTransaction(fn) {
    for (let a = 0; a < 8; a++) {
      const reads = new Map(); const writes = [];
      const tx = {
        async get(ref) { reads.set(ref.path, ver.get(ref.path) || 0); return snapshot(ref.path, read(ref.path)); },
        set(ref, data, opts) { writes.push(['set', ref, data, opts]); },
        update(ref, data) { writes.push(['update', ref, data]); }
      };
      const out = await fn(tx);
      let stale = false;
      for (const [p, v] of reads) if ((ver.get(p) || 0) !== v) stale = true;
      if (stale) continue;
      for (const w of writes) {
        if (w[0] === 'set') await w[1].set(w[2], w[3]); else await w[1].update(w[2]);
      }
      return out;
    }
    throw new Error('transaction failed');
  }
};

/* ---------------- 読み込み ---------------- */

for (const f of ['cards.js', 'rng.js', 'engine.js', 'ai.js', 'match.js']) {
  new Function(fs.readFileSync(path.join(root, 'js', f), 'utf8')).call(g);
}
g.firebase = { apps: [], firestore: { FieldValue: { serverTimestamp: () => Date.now() } } };
new Function(fs.readFileSync(path.join(root, 'js', 'online.js'), 'utf8')).call(g);
const TT = g.TT;

// 未読判定は Profile 側の実装をそのまま使う
new Function(fs.readFileSync(path.join(root, 'js', 'profile.js'), 'utf8')).call(
  Object.assign(g, { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } })
);
const realProfile = TT.Profile;

TT.Online.db = db;
TT.Online.enabled = true;
TT.Online.clockOffset = 0;

/* ---------------- 3人のプレイヤー ---------------- */

const users = {
  a: { uid: 'uidAAA', name: 'アオイ', profile: {} },
  b: { uid: 'uidBBB', name: 'ボブ', profile: {} },
  c: { uid: 'uidCCC', name: 'カレン', profile: {} }
};
for (const u of Object.values(users)) {
  u.profile = { name: u.name, friendCode: null, friendCount: 0 };
  db.collection('users').doc(u.uid).set({ name: u.name, rating: 1500, lastSeenAt: 0 }, { merge: true });
}

// Online は単一プレイヤー前提なので、操作のたびに「誰として動くか」を差し替える
function as(key) {
  const u = users[key];
  TT.Online.uid = u.uid;
  if (!u.stub) {
    u.stub = {
      data: u.profile,
      async commit() {},
      chatUnread: realProfile.chatUnread,
      markChatRead: realProfile.markChatRead
    };
  }
  TT.Profile = u.stub;
  return u;
}

let pass = 0, fail = 0;
function check(label, cond, extra) {
  if (cond) { pass++; console.log(`  \x1b[32mOK\x1b[0m   ${label}`); }
  else { fail++; console.log(`  \x1b[31mNG\x1b[0m   ${label}${extra ? '  ' + extra : ''}`); }
}

/* ---------------- 本番 ---------------- */

console.log('\nフレンドコードの発行');
as('a'); const codeA = await TT.Online.ensureFriendCode();
as('b'); const codeB = await TT.Online.ensureFriendCode();
as('c'); const codeC = await TT.Online.ensureFriendCode();
check('3人とも8文字のコードを得た', [codeA, codeB, codeC].every((c) => c.length === 8));
check('コードが互いに異なる', new Set([codeA, codeB, codeC]).size === 3);
as('a');
check('2回目の発行でも同じコードが返る', (await TT.Online.ensureFriendCode()) === codeA);

console.log('\nフレンド登録');
as('b');
const r1 = await TT.Online.addFriendByCode(TT.Online.formatCode(codeA));
check('Bが「A3K9-MNPQ」形式のコードでAを追加できた', r1.name === 'アオイ' && !r1.already);
const r2 = await TT.Online.addFriendByCode(codeA.toLowerCase());
check('同じ相手を再登録しても重複しない', r2.already === true);
as('a');
const r3 = await TT.Online.addFriendByCode(codeB);
check('逆向きに登録しても同じ関係とみなされる', r3.already === true);

try { await TT.Online.addFriendByCode(codeA); check('自分のコードは拒否される', false); }
catch (e) { check('自分のコードは拒否される', e.message === '自分のコードです'); }
try { await TT.Online.addFriendByCode('ZZZZZZZZ'); check('存在しないコードは拒否される', false); }
catch (e) { check('存在しないコードは拒否される', /見つかりません/.test(e.message)); }
try { await TT.Online.addFriendByCode('ABC'); check('桁数が違うと拒否される', false); }
catch (e) { check('桁数が違うと拒否される', /8文字/.test(e.message)); }

console.log('\n一覧と在席');
const now = Date.now();
await db.collection('users').doc(users.a.uid).set({ lastSeenAt: now - 30 * 1000 }, { merge: true });
await db.collection('users').doc(users.c.uid).set({ lastSeenAt: now - 5 * 3600 * 1000 }, { merge: true });
as('c'); await TT.Online.addFriendByCode(codeB);

as('b');
const list = await TT.Online.listFriends();
check('Bのフレンドは2人', list.length === 2, JSON.stringify(list.map((x) => x.name)));
check('最後にオンラインだった順に並ぶ', list[0].name === 'アオイ');
check('Aはオンライン扱い', TT.Online.presenceLabel(list[0].lastSeenAt).online === true);
check('Cは「5時間前」', TT.Online.presenceLabel(list[1].lastSeenAt).text === '5時間前');
check('ミッション用の人数が更新される', users.b.profile.friendCount === 2);
check('相手のレートも取れている', list[0].rating === 1500);

console.log('\nチャット');
const pid = TT.Online.pairId(users.a.uid, users.b.uid);
let seen = [];
as('a');
const unsub = TT.Online.watchMessages(pid, (rows) => { seen = rows; });
as('b'); await TT.Online.sendMessage(pid, 'こんばんは！');
as('a'); await TT.Online.sendMessage(pid, 'やろうか');
as('b'); await TT.Online.sendMessage(pid, '   ');
await new Promise((r) => setTimeout(r, 30));
check('空白だけのメッセージは送られない', seen.length === 2, `${seen.length}件`);
check('古い順に並ぶ', seen[0].text === 'こんばんは！' && seen[1].text === 'やろうか');
check('差出人が記録される', seen[0].from === users.b.uid && seen[1].from === users.a.uid);

as('b'); await TT.Online.sendMessage(pid, 'あ'.repeat(200));
await new Promise((r) => setTimeout(r, 30));
check('長すぎるメッセージは120文字に切られる', seen[2].text.length === 120, `${seen[2].text.length}文字`);
unsub();

console.log('\n未読の印（Ver.2.2）');
as('a');
let linksA = await TT.Online.listFriendLinks();
const linkAB = linksA.find((l) => l.pairId === pid);
check('最後のメッセージが関係の文書に写っている', linkAB.lastMessageAt > 0 && linkAB.lastMessageFrom === users.b.uid);
check('相手からの新着は未読', TT.Profile.chatUnread(linkAB) === true);
await TT.Profile.markChatRead(pid, linkAB.lastMessageAt);
check('既読にすると消える', TT.Profile.chatUnread(linkAB) === false);

as('b'); await TT.Online.sendMessage(pid, 'まだ起きてる？');
as('a');
linksA = await TT.Online.listFriendLinks();
check('新しく届くとまた未読になる', TT.Profile.chatUnread(linksA.find((l) => l.pairId === pid)) === true);

as('a'); await TT.Online.sendMessage(pid, 'おはよう');
linksA = await TT.Online.listFriendLinks();
check('自分が送ったぶんは未読にならない', TT.Profile.chatUnread(linksA.find((l) => l.pairId === pid)) === false);

as('b');
const listB = await TT.Online.listFriends();
check('未読のある相手が一覧の先頭に来る', listB[0].name === 'アオイ', listB.map((x) => x.name).join(','));

console.log('\nフレンド解除');
as('b');
await TT.Online.removeFriend(pid);
const after = await TT.Online.listFriends();
check('解除するとBの一覧から消える', after.length === 1 && after[0].name === 'カレン');
as('a');
const aAfter = await TT.Online.listFriends();
check('相手側の一覧からも消える', aAfter.length === 0);

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
