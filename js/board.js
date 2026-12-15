/* THE TEN — 掲示板（Ver.3.10）
 *
 * 決まりごとだけを置く（通信も DOM も触らない）。
 *
 *   ・書き込みは200文字まで。空白だけの書き込みはできない。
 *   ・連投を防ぐため、次に書けるまで少し待つ（COOLDOWN_MS）。
 *   ・名前の横の二つ名は、書き込んだ時点のものを写して持つ（みんなのデッキと同じ）。
 *   ・名前は誰でも自由に付けられるので、名前では本人か分からない。
 *     書き込みの作者ID（authorUid）は規則で本人のものに限っているので、
 *     運営の印はIDから決める。これは他の人にはまねできない。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var BODY_MAX = 200;
  var COOLDOWN_MS = 15000;

  function validate(body) {
    var text = String(body || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return { ok: false, error: '書き込む内容を入れてください' };
    if (text.length > BODY_MAX) return { ok: false, error: BODY_MAX + '文字までです（いま ' + text.length + ' 文字）' };
    return { ok: true, text: text };
  }

  function makePost(o, now) {
    var v = validate(o.body);
    if (!v.ok) throw new Error(v.error);
    return {
      id: o.id,
      authorUid: o.authorUid,
      authorName: String(o.authorName || '').slice(0, 24) || '（名前なし）',
      authorTitle: o.authorTitle ? { id: o.authorTitle.id, text: o.authorTitle.text } : null,
      body: v.text,
      createdAt: now
    };
  }

  /** あと何ミリ秒待てば書けるか（0 ならすぐ書ける） */
  function waitMs(lastPostAt, now) {
    if (!lastPostAt) return 0;
    return Math.max(0, lastPostAt + COOLDOWN_MS - now);
  }

  /** 運営の書き込みか。名前ではなく、なりすませない作者IDで決める。 */
  function isStaff(post, adminUids) {
    return !!post && Array.isArray(adminUids) && adminUids.indexOf(post.authorUid) >= 0;
  }

  /* ---------------- スレッド（Ver.3.11） ----------------
   * Ver.3.10 までの書き込みは Firestore の board にそのまま置いてあり、
   * それを丸ごと「最初の会話」というスレッドとして扱う。書き込みを他の場所へ
   * 移すことはしない。規則で「本人しか自分名義の書き込みを作れない」ので、
   * 他人の書き込みを移し替える手段がそもそも無く、移さずに済む形にした。
   * 新しく立てたスレッドの書き込みは boardThreads/{id}/posts に置く。 */

  var FIRST_THREAD = { id: 'first', title: '最初の会話', builtin: true };
  var THREAD_TITLE_MAX = 30;
  var THREAD_COOLDOWN_MS = 60000;   // 立てすぎると一覧が埋まるので、書き込みより長くあける

  function validateThreadTitle(title) {
    var t = String(title || '').replace(/\s+/g, ' ').trim();
    if (!t) return { ok: false, error: 'スレッドの題名を入れてください' };
    if (t.length > THREAD_TITLE_MAX) return { ok: false, error: '題名は ' + THREAD_TITLE_MAX + ' 文字までです' };
    if (t === FIRST_THREAD.title) return { ok: false, error: 'その題名は使えません' };
    return { ok: true, title: t };
  }

  /** スレッドは「題名」と「最初の書き込み」で立てる。書き込みの無いスレッドは作らない。 */
  function makeThread(o, now) {
    var v = validateThreadTitle(o.title);
    if (!v.ok) throw new Error(v.error);
    return {
      id: o.id,
      title: v.title,
      authorUid: o.authorUid,
      authorName: String(o.authorName || '').slice(0, 24) || '（名前なし）',
      authorTitle: o.authorTitle ? { id: o.authorTitle.id, text: o.authorTitle.text } : null,
      createdAt: now,
      lastPostAt: now,
      postCount: 1
    };
  }

  /** 「最初の会話」をいちばん上に固定し、残りは最後に書き込まれた順 */
  function sortThreads(threads) {
    return threads.slice().sort(function (a, b) {
      if (a.builtin !== b.builtin) return a.builtin ? -1 : 1;
      return (b.lastPostAt || 0) - (a.lastPostAt || 0);
    });
  }

  /**
   * スレッドを消せるか。管理者はいつでも。立てた本人は、まだ誰も
   * 書き込んでいない（自分の最初の書き込みだけの）ときに限る。
   * 他の人が話している途中のスレッドを、立てた人の一存で消せないようにするため。
   */
  function canDeleteThread(thread, uid, isAdmin) {
    if (!thread || thread.builtin) return false;
    if (isAdmin) return true;
    return thread.authorUid === uid && (thread.postCount || 0) <= 1;
  }

  /** スレッドの中は会話として古い順に読む */
  function chronological(posts) {
    return posts.slice().sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
  }

  TT.Board = {
    BODY_MAX: BODY_MAX, COOLDOWN_MS: COOLDOWN_MS,
    validate: validate, makePost: makePost, waitMs: waitMs, isStaff: isStaff,
    FIRST_THREAD: FIRST_THREAD, THREAD_TITLE_MAX: THREAD_TITLE_MAX, THREAD_COOLDOWN_MS: THREAD_COOLDOWN_MS,
    validateThreadTitle: validateThreadTitle, makeThread: makeThread, sortThreads: sortThreads,
    canDeleteThread: canDeleteThread, chronological: chronological
  };

})(typeof window !== 'undefined' ? window : globalThis);
