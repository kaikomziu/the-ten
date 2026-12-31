/* THE TEN — 起動と画面遷移 */
(function (global) {
  'use strict';
  var TT = global.TT, UI = TT.UI;
  var $ = UI.$;

  var App = {
    runner: null,
    view: null,
    busy: false,

    now: function () { return TT.Online.enabled ? TT.Online.now() : Date.now(); },

    /* ---------------- 起動 ---------------- */

    async boot() {
      var msg = $('boot-msg');
      TT.Audio.init();
      var online = { ok: false };
      if (TT.Online.configured()) {
        msg.textContent = 'サーバーに接続しています';
        online = await TT.Online.init();
      }

      msg.textContent = 'プレイヤーデータを読み込んでいます';
      var backend = online.ok ? TT.Online.backend() : TT.LocalBackend;
      var res;
      try {
        res = await TT.Profile.init(backend);
      } catch (e) {
        // サーバー側の読み書きで転んでも、遊べなくなるよりはローカルで続ける。
        // 保存形式の不整合などはここに来る。
        if (backend === TT.LocalBackend) throw e;
        console.error('サーバーのデータを使えませんでした:', e);
        online = { ok: false, error: e.message };
        res = await TT.Profile.init(TT.LocalBackend);
        setTimeout(function () {
          UI.toast('サーバーのデータを読めなかったので、この端末に保存します');
        }, 800);
      }

      if (res.fresh) {
        // 最初のパックぶんのダイヤが入った状態で始まる（仕様書 2章）
        UI.toast('ようこそ。ダイヤ50個と、すぐ遊べるデッキ1つを持って始まります');
      }

      /* 起動時のお知らせ。2つ重なることがある（久しぶりに戻ってきた人は、
         第三弾の配布終了（Ver.3.4）と新パック記念（Ver.5.1）の両方に当たる）ので、
         順番に1つずつ出す。まとめて出すと、あとから出したものが前のものを消してしまう。 */
      var notices = [];
      /* Netlify 版からの引っ越し案内（Ver.8.1）。
         新しいアドレスでは前のデータが見えないので、はじめて開いた人にだけ
         復元コードで持ってこられることを知らせ、入力欄へ案内する。
         復元コードはオンライン専用なので、オンラインのときだけ出す。 */
      if (res.fresh && online.ok) {
        notices.push({
          title: 'Netlify 版で遊んでいた方へ',
          body: 'THE TEN は新しいアドレスに引っ越しました。前のサイトのデータは、復元コードでそのまま持ってこられます。',
          steps: [
            '前のサイト（the-ten-game.netlify.app）を開く',
            '「設定」→「復元コード」で、コードを発行する',
            'ここで「復元コードを入れる」を押して、そのコードを入れる'
          ],
          extra: 'はじめて遊ぶ方は「はじめて遊ぶ」を押してください。あとからでも「設定」でいつでも入れられます。',
          // 復元に進む人には、残りのお知らせ（記念ダイヤなど）は出さない。いまの仮のデータあてなので紛らわしい
          action: { label: '復元コードを入れる', run: function () { notices.length = 0; App.openRestoreInput(); } },
          closeLabel: 'はじめて遊ぶ'
        });
      }
      if (res.retiredNotice) {
        var n = res.retiredNotice;
        notices.push({
          title: 'お知らせ',
          body: '第三弾「プログラム時代」は製作者の都合により削除されました。' +
                'カードはそのままですが以降デッキには入れられません。' +
                'お詫びとして' + n.compensated + 'ダイヤ差し上げます。',
          // 本文はご指定の文面のまま残し、その後の変更（Ver.4.0 の再録）を添える
          extra: (n.removed > 0 ? 'デッキに入っていた ' + n.removed + ' 枚は外しました。' : '') +
                 '（Ver.4.0 追記）復元の2・擬態の4・破滅の6・偶数の8 は、新しい第三弾「ラッキー・ナンバー」に' +
                 '入ったので、また使えるようになりました。'
        });
      }
      if (res.seasonEnd) {
        var se = res.seasonEnd;
        var lines = [];
        if (se.played) lines.push('最高ランク ' + TT.rankLabel(se.peak) + ' の報酬 ◆' + se.endGift);
        (res.rankTitles || []).forEach(function (r) {
          if (r.season === se.prev) lines.push('二つ名「' + r.title.text + '」を受け取りました');
        });
        if (se.passDiamonds) lines.push('受け取り忘れたシーズンパスの報酬 ◆' + se.passDiamonds);
        lines.push('レート ' + se.ratingBefore + ' → ' + se.ratingAfter + '（1500 との差を半分にしました）');
        notices.push({
          title: 'シーズン ' + TT.Season.numberOf(se.prev) + ' が終わりました',
          body: 'シーズン ' + TT.Season.numberOf(se.next) + ' が始まりました！',
          steps: lines,
          extra: '所持ダイヤ ◆' + TT.Profile.data.diamonds
        });
      }
      // 二つ名が入る前（Ver.8.10 まで）にシーズンを締めた人へ、さかのぼって渡したとき（Ver.8.11）
      var late = (res.rankTitles || []).filter(function (r) { return !res.seasonEnd || r.season !== res.seasonEnd.prev; });
      if (late.length) {
        notices.push({
          title: 'シーズンの二つ名が届きました',
          body: '終わったシーズンの最高ランクに応じた二つ名です。設定の「二つ名」から付けられます。',
          steps: late.map(function (r) { return '二つ名「' + r.title.text + '」を受け取りました'; })
        });
      }
      // はじめての人には、チュートリアルを案内する（見たことがある端末には出さない）
      if (res.fresh && !TT.Tutorial.seen()) {
        notices.push({
          title: 'はじめての方へ',
          body: '遊び方を1ページずつ見られるチュートリアルがあります。1分ほどで読めます。',
          action: { label: 'チュートリアルを見る', run: function () { App.show('tutorial'); } },
          closeLabel: 'あとで'
        });
      }
      if (res.revengeGift) {
        notices.push({
          title: 'お知らせ',
          body: '新パック「逆襲の始まり」登場を記念してダイヤを' + res.revengeGift.amount +
                '個プレゼントいたします！これからもよろしくお願いします！',
          extra: '所持ダイヤ ◆' + TT.Profile.data.diamonds
        });
      }

      /* GitHub ログインから戻ってきたところ（Ver.8.1）。
         お知らせより先に片付ける（新しい端末で戻ってきた人に、引っ越し案内を出さない） */
      var qs = new URLSearchParams(location.search);
      [['gh', 'github'], ['kg', 'karuwaka']].forEach(function (pair) {
        var gh = qs.get(pair[0]), p = pair[1], label = App.SERVER_LOGINS[p];
        if (!gh) return;
        var ghMsg = qs.get('msg');
        history.replaceState(null, '', location.pathname);   // 読み込み直しで繰り返さない
        if (gh === 'done' && online.ok) { notices.length = 0; setTimeout(function () { App.finishGitHub(p); }, 300); }
        else if (gh === 'cancel') setTimeout(function () { UI.toast(label + ' ログインをやめました'); }, 600);
        else if (gh === 'error') setTimeout(function () { UI.toast(ghMsg || label + ' ログインに失敗しました'); }, 600);
      });

      (function showNext() {
        var next = notices.shift();
        if (!next) return;
        // 閉じたら次を出す。行き先のボタン（action.run）が先に動けるよう、ひと呼吸おく
        next.onClose = function () { setTimeout(showNext, 0); };
        setTimeout(function () { UI.notice(next); }, 400);
      })();

      $('conn-badge').textContent = online.ok ? 'オンライン' : 'ローカル';
      $('conn-badge').classList.toggle('on', !!online.ok);
      if (!online.ok && TT.Online.configured()) {
        console.warn('オンライン接続に失敗:', online.error);
      }

      if (online.ok) {
        TT.Online.startHeartbeat();   // 在席の記録（Ver.2.1）
        App.startInbox();             // 運営からのメッセージ（Ver.3.5）
        App.startPings();             // 大会の「準備完了」の知らせ（Ver.4.0）
        // 大会の賞品・払い戻しを、大会の画面を開かなくても受け取れるようにする（Ver.4.3）
        App.listTournaments().catch(function () {});
        // 終わったシーズンの順位の報酬（Ver.8.10）
        TT.Profile.claimSeasonPlace(function (k, r) { return TT.Online.countAbove(k, r); }).then(function (got) {
          if (!got || !got.badge) return;
          UI.notice({
            title: 'シーズン ' + TT.Season.numberOf(got.season) + ' は ' + got.position + ' 位でした！',
            body: '順位のバッジと ◆' + got.diamonds + ' を受け取りました。バッジは設定の「二つ名」から付けられます。',
            extra: '所持ダイヤ ◆' + TT.Profile.data.diamonds
          });
        }).catch(function () {});
        // 終わったボスバトルの報酬（Ver.7.6）
        App.claimBossRewards().catch(function () {});
        // 留守のあいだに売れていた代金を受け取る（Ver.3.5）
        App.marketCollect().then(function (r) {
          if (r.count) UI.toast('カードが ' + r.count + ' 枚売れて、◆' + r.total + ' を受け取りました');
        }).catch(function () {});
        // 未読バッジ用。プロフィールは読まないので1クエリで済む（Ver.2.2）
        TT.Online.listFriendLinks()
          .then(function (links) { UI.setFriendLinks(links); })
          .catch(function () {});
      }

      TT.Profile.onChange(function () {
        App.syncTop();
        // 設定を開いている間に二つ名が届いても、すぐ選べるようにする（不具合修正）
        if (App.screen === 'settings') UI.renderTitleSelect();
      });
      this.wire();
      this.syncTop();

      // バージョンと最新パック名はカード定義から入れる（手書きを残さない）
      $('brand-ver').textContent = TT.VERSION.replace(/^Ver\.\s*/, '');
      var active = TT.activePacks();
      var latest = active[active.length - 1];
      $('home-ver').textContent = TT.VERSION + '　' + latest.name;

      // ロード画面はすっと消す（Ver.8.1）。動きを減らす設定の人にはすぐ消す
      var boot = $('boot');
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) boot.hidden = true;
      else {
        boot.classList.add('leaving');
        setTimeout(function () { boot.hidden = true; }, 620);
      }
      $('topbar').hidden = false;
      $('main').hidden = false;
      this.show('home');
    },

    /** 設定の「復元コード」入力欄を開く（Ver.8.1 引っ越し案内から） */
    openRestoreInput() {
      this.show('settings');
      var box = $('restore-enter');
      if (!box) return;
      box.scrollIntoView({ block: 'center' });
      var input = $('restore-input');
      if (input) input.focus();
    },

    syncTop() {
      $('gem-count').textContent = TT.Profile.data.diamonds;
      var host = $('top-name');
      host.textContent = '';
      host.appendChild(UI.nameWithTitle(TT.Profile.data.name, TT.Profile.equippedTitle()));
    },

    /* ---------------- 画面遷移 ---------------- */

    show(name) {
      UI.stopPackTick();
      document.querySelectorAll('.screen').forEach(function (s) { s.hidden = true; });
      var target = $('screen-' + name);
      if (!target) return;
      target.hidden = false;
      this.screen = name;
      window.scrollTo(0, 0);
      // ホームへ戻る道を、どの画面でも上に出す（Ver.8.1）。対戦中は押し間違えないよう出さない
      $('home-back').hidden = name === 'home' || name === 'match' || name === 'matching';

      // ホームの登場演出は起動直後だけ。2回目からは短くして待たせない（Ver.8.1）
      if (name === 'home') { target.classList.toggle('quick', !!this.homeShown); this.homeShown = true; }
      if (name === 'home') UI.renderHome(App);
      if (name === 'deck') UI.renderDeck(App);
      if (name === 'tower') UI.renderTower(App);
      if (name === 'streak') UI.renderStreak();
      if (name === 'shop') UI.renderShop(App);
      if (name === 'market') UI.renderMarket(App);
      if (name === 'admin') UI.renderAdmin(App);
      if (name === 'shared') UI.renderShared(App);
      if (name === 'board') UI.renderBoard(App); else UI.leaveBoard();
      if (name === 'boss') UI.renderBoss(App);
      if (name === 'chaos') UI.renderChaos(App);              // Ver.8.0
      if (name === 'chaosdeck') UI.renderChaosDeck(App);      // Ver.8.0
      if (name === 'minigames') { UI.leaveMini(); UI.renderMinigames(App); }
      if (name === 'tournaments') UI.renderTournaments(App);
      if (name === 'tourney-new') UI.prepTournamentForm();
      // タイトル側の曲は対戦以外のすべての画面で流す（Ver.3.1）
      TT.Audio.play(name === 'match' ? 'battle' : 'title');
      if (name === 'collection') UI.renderCollection();
      if (name === 'pack') UI.renderPack(App);
      if (name === 'mission') UI.renderMissions(App);
      if (name === 'season') UI.renderSeason(App);       // Ver.8.7
      if (name === 'tutorial') TT.Tutorial.open(App);
      if (name === 'ranking') UI.renderRanking(App);
      if (name === 'friends') UI.renderFriends(App);
      if (name !== 'chat') UI.stopChat();   // チャットの購読は画面を離れたら止める
      if (name === 'rules') UI.renderRules();
      if (name === 'settings') UI.renderSettings();
    },

    /* ---------------- 入力の結線 ---------------- */

    wire() {
      var self = this;

      document.querySelectorAll('[data-go]').forEach(function (b) {
        b.addEventListener('click', function () {
          var go = b.dataset.go;
          if (go === 'cpu') return self.startCpu();
          if (go === 'boss') return self.show('boss');
          if (go === 'free' || go === 'ranked') return self.startOnline(go);
          if (go === 'friend') return self.showFriendForm();
          self.show(go);
        });
      });

      $('rank-reload').onclick = function () { UI.renderRanking(self, true); };

      /* フレンド */
      $('friend-reload').onclick = function () { UI.renderFriends(self, true); };

      $('friend-copy').onclick = async function () {
        var code = TT.Profile.data.friendCode;
        if (!code) return UI.toast('コードがまだ発行されていません');
        var text = TT.Online.formatCode(code);
        try {
          await navigator.clipboard.writeText(text);
          UI.toast('コピーしました：' + text);
        } catch (e) {
          // クリップボードが使えない環境（http や古い端末）でも詰まらせない
          UI.toast('コピーできないので手で控えてください：' + text);
        }
      };

      $('friend-add').onclick = async function () {
        if (self.busy) return;
        var input = $('friend-code-input');
        var raw = input.value;
        if (!raw.trim()) return UI.toast('フレンドコードを入れてください');
        self.busy = true;
        this.disabled = true;
        try {
          var r = await TT.Online.addFriendByCode(raw);
          input.value = '';
          UI.toast(r.already ? r.name + ' さんとはすでにフレンドです'
                             : r.name + ' さんをフレンドに追加しました');
          UI.invalidateFriends();
          UI.renderFriends(self, true);
        } catch (e) {
          UI.toast(e.message);
        } finally {
          self.busy = false;
          this.disabled = false;
        }
      };
      $('friend-code-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') $('friend-add').click();
      });

      /* チャット */
      $('chat-back').onclick = function () { self.show('friends'); };
      var sendChat = async function () {
        var box = $('chat-text');
        var peer = UI.currentChatPeer();
        var text = box.value.trim();
        if (!peer || !text) return;
        box.value = '';
        try {
          await TT.Online.sendMessage(peer.pairId, text);
        } catch (e) {
          box.value = text;   // 送れなかったら書いたものを戻す
          UI.toast('送信できませんでした');
        }
      };
      $('chat-send').onclick = sendChat;
      $('chat-text').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') sendChat();
      });

      $('brand-btn').onclick = function () { if (self.screen !== 'match') self.show('home'); };
      $('home-back').onclick = function () { self.show('home'); };
      $('top-name').onclick = function () { if (self.screen !== 'match') self.show('settings'); };

      /* デッキ */
      $('deck-auto').onclick = async function () {
        var d = TT.Profile.autoDeck();
        if (!d) return UI.toast('デッキを組めるだけのカードがありません');
        await TT.Profile.setDeck(d);
        UI.renderDeck(self);
        UI.toast('10枚に編成しました');
      };
      $('deck-clear').onclick = async function () {
        await TT.Profile.setDeck([]);
        UI.renderDeck(self);
      };

      /* カオスデッキ（Ver.8.0） */
      $('chaosdeck-auto').onclick = async function () {
        var cd = TT.Profile.autoChaosDeck();
        if (!cd) return UI.toast('デッキを組めるだけのカードがありません');
        await TT.Profile.setChaosDeck(cd);
        UI.renderChaosDeck(self);
        UI.toast('10枚に編成しました');
      };
      $('chaosdeck-clear').onclick = async function () {
        await TT.Profile.setChaosDeck([]);
        UI.renderChaosDeck(self);
      };

      /* パック */
      $('pack-open').onclick = async function () {
        if (self.busy) return;
        self.busy = true;
        var btn = this;
        btn.disabled = true;
        var chosen = document.querySelector('.pack-card.on');
        if (chosen) chosen.classList.add('opening');
        try {
          var r = await TT.Profile.openPack(self.now(), UI.selectedPack);
          setTimeout(function () { UI.showPackResult(r.cards); }, 300);
          // 経験値（Ver.3.12）。レベルが上がったときは、それを先に伝える
          var lvMsg = r.level && r.level.leveledUp
            ? '　レベルアップ！ Lv.' + r.level.levelAfter
            : '　EXP +' + TT.Level.GAIN.pack;
          UI.toast((r.usedDiamonds
            ? 'ダイヤ10個で「' + r.pack.name + '」を開封しました'
            : '「' + r.pack.name + '」を開封しました') + lvMsg);
          self.syncTop();
        } catch (e) {
          UI.toast(e.message);
        } finally {
          setTimeout(function () { if (chosen) chosen.classList.remove('opening'); }, 500);
          self.busy = false;
          UI.renderPack(self);
        }
      };

      /* ミッション */
      // チュートリアル
      $('tutorial-prev').onclick = function () { TT.Tutorial.go(self, -1); };
      $('tutorial-next').onclick = function () { TT.Tutorial.go(self, 1); };
      $('tutorial-home').onclick = function () { self.show('home'); };
      $('tutorial-play').onclick = function () { self.startCpu(); };
      // シーズンパス（Ver.8.7）
      $('season-claim-all').onclick = async function () {
        var got = await TT.Profile.claimPassAll();
        UI.toast(UI.gotText(got.diamonds, got.titles));
        self.syncTop();
        UI.renderSeason(self);
      };
      $('season-buy').onclick = async function () {
        var price = TT.Season.PASS.PREMIUM_PRICE;
        if (!confirm('ダイヤ ' + price + ' 個でプレミアムパスを買いますか？（このシーズンだけ有効です）')) return;
        try {
          await TT.Profile.buyPassPremium();
          UI.toast('プレミアムパスを買いました');
          self.syncTop();
          UI.renderSeason(self);
        } catch (e) { UI.toast(e.message || String(e)); }
      };
      $('mission-claim-all').onclick = async function () {
        var got = await TT.Profile.claimAll();
        UI.toast(UI.gotText(got.diamonds, got.titles));
        self.syncTop();
        UI.renderMissions(self);
      };

      /* ルール検証 */
      $('run-tests').onclick = async function () {
        var out = $('test-out');
        out.hidden = false;
        out.textContent = '実行中…\n';
        var lines = [];
        var r = await TT.runTests(function (ok, name, err) {
          lines.push((ok ? '  PASS  ' : '  FAIL  ') + name + (ok ? '' : '\n        ' + err));
          out.textContent = lines.join('\n');
        });
        out.textContent = lines.join('\n') + '\n\n' + r.pass + ' passed, ' + r.fail + ' failed';
      };

      /* 設定 */
      $('set-name').onchange = async function () {
        var v = this.value.trim().slice(0, 16);
        if (!v) { this.value = TT.Profile.data.name; return; }
        TT.Profile.data.name = v;
        await TT.Profile.commit();
        UI.toast('名前を変更しました');
      };
      $('set-level').onchange = function () { localStorage.setItem('theten:level', this.value); };
      $('set-volume').oninput = function () {
        localStorage.setItem('theten:volume', this.value);
        TT.Audio.setVolume(this.value / 100);
      };
      $('set-lang').onchange = function () { TT.I18n.setLang(this.value); };   // 英語対応（Ver.8.4）
      $('set-bgm').onchange = function () { TT.Audio.setEnabled(this.value === 'on'); };
      $('streak-go').onclick = function () { App.startStreak(); };
      $('online-refresh').onclick = function () { UI.refreshOnline(); };
      $('set-title').onchange = async function () {
        try {
          await TT.Profile.setTitle(this.value || null);
        } catch (e) {
          // 以前は失敗しても何も出ず、選んだ見た目のまま付いていなかった
          UI.toast('二つ名を付けられませんでした（' + e.message + '）');
        }
        UI.renderTitleSelect(true);
        self.syncTop();
      };
      $('tourney-new').onclick = function () { self.show('tourney-new'); };
      $('shop-market').onclick = function () { self.show('market'); };
      $('admin-open').onclick = function () { self.show('admin'); };
      $('shared-new').onclick = function () { UI.showPublishDeck(App); };
      $('board-input').oninput = function () { UI.updateBoardCount(); };
      $('board-send').onclick = async function () {
        var btn = this; btn.disabled = true;
        try {
          var t = UI.currentThread();
          await App.postBoard(t && t.id, $('board-input').value);
          $('board-input').value = ''; UI.updateBoardCount();
          UI.scrollBoardToEnd();
        } catch (e) { UI.toast(e.message); }
        btn.disabled = false;
      };
      $('board-back').onclick = function () { UI.renderBoard(App); };
      $('board-new-thread').onclick = function () { UI.showNewThread(App); };
      $('board-thread-del').onclick = async function () {
        var t = UI.currentThread();
        if (!t || !confirm('「' + t.title + '」を消します。中の書き込みも読めなくなります。よろしいですか？')) return;
        try { await App.removeThread(t.id); UI.toast('スレッドを消しました'); UI.renderBoard(App); }
        catch (e) { UI.toast(e.message); }
      };
      // Google・GitHub（Ver.8.1）
      ['google', 'github', 'karuwaka'].forEach(function (kind) {
        $('oauth-' + kind + '-login').onclick = async function () {
          if (App.SERVER_LOGINS[kind]) { App.startGitHubLogin(kind); return; }
          var btn = this; btn.disabled = true;
          try {
            var r = await App.loginWithOAuth(kind);
            if (r.linked) UI.toast(TT.OAuth.KINDS[kind].label + ' でログインしました。いまのデータはそのままです');
            else if (r.same) UI.toast('すでにそのデータで遊んでいます');
            else if (r.switched) UI.toast('切り替えました。読み込み直しています…');
          } catch (e) { UI.toast(e.message); }
          btn.disabled = false;
          UI.renderRestore(App);
        };
        $('oauth-' + kind + '-unlink').onclick = async function () {
          var label = TT.OAuth.KINDS[kind].label;
          if (!confirm(label + ' とのつながりを外しますか？\n外したあとは、' + label + ' のボタンではこのデータに戻れません。')) return;
          var btn = this; btn.disabled = true;
          try {
            if (App.SERVER_LOGINS[kind]) await App.githubLogout(kind); else await TT.Online.unlinkOAuth(kind);
            UI.toast(label + ' を外しました');
          }
          catch (e) { UI.toast(e.message); }
          btn.disabled = false;
          UI.renderRestore(App);
        };
      });
      // ID とパスワード（Ver.8.1）
      var acctBusy = function (on) { ['acct-login', 'acct-register'].forEach(function (x) { $(x).disabled = on; }); };
      $('acct-form').onsubmit = async function (ev) {
        ev.preventDefault(); acctBusy(true);
        try {
          var r = await App.accountLogin($('acct-id').value, $('acct-pw').value);
          if (r.same) UI.toast('ログインしました（' + r.id + '）');
          else if (r.cancelled) UI.toast('切り替えませんでした');
          $('acct-pw').value = '';
        } catch (e) { UI.toast(e.message); }
        acctBusy(false); UI.renderRestore(App);
      };
      $('acct-register').onclick = async function () {
        var pw = $('acct-pw').value;
        if (pw.length >= 8 && prompt('確認のため、もう一度パスワードを入れてください') !== pw) { UI.toast('パスワードが一致しませんでした'); return; }
        acctBusy(true);
        try {
          var id = await App.accountRegister($('acct-id').value, pw);
          $('acct-pw').value = '';
          UI.toast('ID「' + id + '」を作りました。いまのデータはそのままです');
        } catch (e) { UI.toast(e.message); }
        acctBusy(false); UI.renderRestore(App);
      };
      $('acct-logout').onclick = async function () {
        try { await App._acct({ action: 'logout' }); UI.toast('この端末でログアウトしました（データはそのままです）'); } catch (e) { UI.toast(e.message); }
        UI.renderRestore(App);
      };
      $('acct-delete').onclick = async function () {
        var pw = prompt('ID を消します。データと復元コードは残りますが、この ID ではログインできなくなります。\n消すならパスワードを入れてください');
        if (!pw) return;
        try { await App._acct({ action: 'delete', password: pw }); UI.toast('ID を消しました'); } catch (e) { UI.toast(e.message); }
        UI.renderRestore(App);
      };
      $('restore-issue').onclick = async function () {
        var btn = this; btn.disabled = true;
        try { await App.issueRestoreCode(); UI.renderRestore(App); UI.toast('発行しました。忘れずに控えてください'); }
        catch (e) { UI.toast(e.message); }
        btn.disabled = false;
      };
      $('restore-rotate').onclick = async function () {
        if (!confirm('作り直すと、いまのコードは使えなくなります。よろしいですか？')) return;
        var btn = this; btn.disabled = true;
        try { await App.rotateRestoreCode(); UI.renderRestore(App); UI.toast('新しいコードにしました。控え直してください'); }
        catch (e) { UI.toast(e.message); }
        btn.disabled = false;
      };
      $('restore-copy').onclick = async function () {
        var text = $('restore-code-text').textContent;
        try { await navigator.clipboard.writeText(text); UI.toast('コピーしました'); }
        catch (e) {
          // 書き込みが許されない環境では、選択状態にして手でコピーしてもらう
          var r = document.createRange(); r.selectNodeContents($('restore-code-text'));
          var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
          UI.toast('選択しました。コピーしてください');
        }
      };
      $('restore-go').onclick = async function () {
        var input = $('restore-input').value;
        // 形がおかしいものは、サーバーに問い合わせる前に断る（試行回数を無駄にしない）
        if (!TT.RestoreCode.normalize(input)) return UI.toast('復元コードの形が違います（16文字です）');
        if (!confirm('この端末は、入力したコードのデータで遊ぶようになります。いまこの端末にあるデータは使えなくなります。よろしいですか？')) return;
        var btn = this; btn.disabled = true;
        try {
          var r = await App.restoreFromCode(input);
          if (r.same) { UI.toast('すでにそのデータで遊んでいます'); btn.disabled = false; }
          else UI.toast('復元しました。読み込み直しています…');
        } catch (e) { UI.toast(e.message); btn.disabled = false; }
      };
      $('admin-back').onclick = function () { self.show('settings'); };
      $('admin-more').onclick = function () { UI.adminLoadMore(App); };
      $('admin-filter').oninput = function () { UI.adminDraw(App); };
      $('admin-id-go').onclick = async function () {
        try {
          var u = await TT.Online.adminGetUser($('admin-id').value);
          if (u) UI.adminShowUser(App, u); else UI.toast('そのIDのプレイヤーは見つかりませんでした');
        } catch (e) { UI.toast(e.message); }
      };
      $('market-back').onclick = function () { self.show('shop'); };
      $('mail-send').onclick = async function () {
        var btn = this;
        btn.disabled = true;
        try {
          await TT.Online.sendAdminMessage($('mail-to').value, $('mail-body').value);
          $('mail-body').value = '';
          UI.toast('メッセージを送りました');
        } catch (e) { UI.toast(e.message); }
        btn.disabled = false;
      };
      $('tn-cancel').onclick = function () { self.show('tournaments'); };
      $('tn-create').onclick = function () { App.createTournament(); };
      $('set-reset').onclick = function () {
        UI.sheet(function (sh, close) {
          sh.appendChild(UI.el('h3', null, '保存データを消しますか'));
          sh.appendChild(UI.el('p', 'muted', 'このブラウザに保存された所持カード・デッキ・戦績が消えます。元には戻せません。'));
          var act = UI.el('div', 'actions');
          var no = UI.el('button', 'ghost', 'やめる'); no.onclick = close;
          var yes = UI.el('button', 'primary', '消す');
          yes.onclick = function () {
            localStorage.removeItem('theten:profile');
            location.reload();
          };
          act.appendChild(no); act.appendChild(yes);
          sh.appendChild(act);
        });
      };

      /* 対戦 */
      $('matching-cancel').onclick = function () {
        TT.Online.cancelMatchmaking();
        self.show('home');
      };
      $('friend-go').onclick = function () {
        var w = $('friend-word').value.trim();
        if (!w) return UI.toast('あいことばを入れてください');
        self._friendSelectMs = (+$('friend-time').value || 30) * 1000;   // Ver.8.9
        self.startOnline('friend', w);
      };
    },

    /* ---------------- 対戦の開始 ---------------- */

    deckReady() {
      var v = TT.Profile.deckValidation();
      if (!v.ok) {
        UI.toast('先にデッキを10枚そろえてください');
        this.show('deck');
        return false;
      }
      return true;
    },

    async _startCpu() {
      if (!this.deckReady()) return;
      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: 'CPU',
        level: localStorage.getItem('theten:level') || 'normal'
      });
      await this.runMatch({ transport: transport, mySeat: mySeat, mode: 'cpu', opponentRating: null, again: function () { App.startCpu(); } });
    },

    /**
     * みんなのデッキと対戦（Ver.7.3）。
     * 投稿されたデッキをそのまま CPU に持たせて、ひとりで練習と同じように遊ぶ。
     * 勝敗・経験値・ミッションの扱いも練習と同じ（mode は 'cpu'）。
     */
    async _startSharedBattle(post) {
      if (!this.deckReady()) return;
      var cards = (post && post.cards) || [];
      if (cards.length !== 10) return UI.toast('このデッキは10枚そろっていないので対戦できません');
      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: post.authorName || 'プレイヤー',
        foeTitle: post.authorTitle || null,
        foeDeck: cards.slice(),
        level: localStorage.getItem('theten:level') || 'normal'
      });
      UI.toast('「' + post.title + '」と対戦します');
      await this.runMatch({
        transport: transport, mySeat: mySeat, mode: 'cpu', opponentRating: null,
        back: 'shared',
        again: function () { App.startSharedBattle(post); }
      });
    },

    /**
     * 終わったボスバトルの報酬を受け取る（Ver.7.6）。
     * 体力を1以上削っていれば、二つ名「ボスハンター」と、削ったぶんのダイヤ。
     * 起動時とボスの画面を開いたときに呼ぶ。何度呼んでも1回ぶんしか受け取れない。
     */
    async claimBossRewards() {
      var store = TT.BossStore.get();
      if (!store || !store.claimReward) return null;
      var now = this.now(), me = this.myUid(), got = null;
      for (var i = 0; i < TT.Boss.EVENTS.length; i++) {
        var ev = TT.Boss.EVENTS[i];
        var phase = TT.Boss.phaseOf(ev, now);
        if (phase === 'before') continue;            // まだ始まっていないものは読みにいかない
        try {
          // 期間が終わったときと、ボスが倒れたときの両方で受け取れる
          var state = phase === 'ended' ? null : await store.get(ev.id);
          if (!TT.Boss.isOver(ev, state, now)) continue;
          var row = await store.myRow(ev.id, me);
          if (TT.Boss.rewardState(ev, row, now, state) !== 'ready') continue;
          var res = await store.claimReward(ev.id, ev, me, now);
          if (!res || !res.diamonds) continue;
          // 先にダイヤを確定させる。「受け取った」印はもう立っているので、
          // このあとで転んでもダイヤだけは失わせない。
          TT.Profile.data.diamonds = (TT.Profile.data.diamonds || 0) + res.diamonds;
          await TT.Profile.commit();
          this.syncTop();
          var msgs = ['◆' + res.diamonds];
          var entry = res.titleId ? TT.Titles.normalize({ id: res.titleId }) : null;
          var isNew = entry && !TT.Profile.hasTitle(entry.id);
          if (isNew) {
            await TT.Profile.grantTitle(entry);
            msgs.push('二つ名「' + entry.text + '」');
          }
          got = { ev: ev, diamonds: res.diamonds };
          UI.notice({
            title: ev.name + ' おつかれさまでした！',
            chip: isNew ? entry : null,
            body: 'ボスの体力を ' + res.diamonds + ' 削りました。報酬として ' + msgs.join('と') + 'をお渡しします！',
            extra: '所持ダイヤ ◆' + TT.Profile.data.diamonds
          });
        } catch (e) { console.error(e); }
      }
      return got;
    },

    /* ---------------- ボスバトル（Ver.7.2） ---------------- */

    async _startBoss() {
      if (!this.deckReady()) return;
      var store = TT.BossStore.get();
      if (!store) return UI.toast('ボスバトルはオンライン接続が必要です');
      var now = this.now();
      var ev = TT.Boss.currentEvent(now);
      if (!ev) return UI.toast('いま開催中のボスバトルはありません');
      // 挑む直前に体力を見る。誰かがとどめを刺していたら、そこで止める
      var state = null;
      try { state = await store.get(ev.id); } catch (e) {}
      if (!TT.Boss.canChallenge(ev, state, now)) {
        UI.renderBoss(this);
        return UI.toast('ボスはもう倒されています');
      }
      this.bossEvent = ev;
      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: ev.name,
        foeDeck: TT.Boss.makeDeck(),          // 最強の10 ＋ 全パックからランダム9枚
        level: 'hard'                         // イベントのボスなので全力で来る
      });
      await this.runMatch({ transport: transport, mySeat: mySeat, mode: 'boss', opponentRating: null,
        again: function () { App.startBoss(); } });
    },

    /**
     * 勝ったらボスの体力を削る（Ver.7.4：5連勝目からは2）。
     * 負け・引き分けのときは連勝だけを 0 に戻す。
     */
    async recordBossResult(outcome) {
      var ev = this.bossEvent;
      this.bossEvent = null;
      if (!ev) return null;
      var store = TT.BossStore.get();
      if (!store) return null;
      var title = TT.Profile.equippedTitle();
      var who = {
        uid: this.myUid(), name: TT.Profile.data.name,
        title: title ? { id: title.id, text: title.text } : null
      };
      try {
        if (outcome === 'win') return await store.recordWin(ev.id, ev, who);
        await store.recordLoss(ev.id, who);       // 連勝が途切れる
        return null;
      } catch (e) { console.error(e); return null; }
    },

    /**
     * 連勝モード（Ver.3.1）。相手は毎回「十の輝き」から無作為に組んだ10枚で、
     * 強さは設定に関係なく「ふつう」固定。勝てば連勝が伸び、勝ち以外で 0 に戻る。
     */
    async _startStreak() {
      if (!this.deckReady()) return;
      var n = (TT.Profile.data.streakCurrent || 0) + 1;
      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: 'CPU（' + n + '人目）',
        level: 'normal',
        foeDeck: TT.ai.randomP1Deck()
      });
      await this.runMatch({
        transport: transport, mySeat: mySeat, mode: 'streak',
        opponentRating: null,
        again: function () { App.startStreak(); }
      });
    },

    /**
     * タワー（Ver.3.0）。相手のデッキは階ごとに決め打ちで、
     * 編成規則の検査を通さない。CPU の強さは設定に関係なく「ふつう」。
     */
    async _startTower(floor) {
      var f = TT.Tower.byFloor(floor);
      if (!f) return;
      if (!TT.Profile.towerUnlocked(floor)) return UI.toast('この階はまだ開いていません');
      if (!this.deckReady()) return;

      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: f.floor + 'F ' + f.name,
        level: 'normal',
        foeDeck: f.deck.slice()
      });
      await this.runMatch({
        transport: transport, mySeat: mySeat, mode: 'tower',
        towerFloor: floor, opponentRating: null,
        again: function () { App.startTower(floor); }
      });
    },

    /* ---------------- ミニゲーム（Ver.3.3） ---------------- */

    openMini(gameId) {
      this.show('mini');
      UI.renderMini(App, gameId, null);
    },

    /**
     * オンラインバトル。カード対戦の待ち行列をそのまま使って2人を組み、
     * 結果は match ドキュメントに書き合って見せ合う。
     *
     * 開始の合図は取らない。比べるのは各自の手元で測った所要時間なので、
     * 同時に始めなくても公平になる。端末の時計を合わせる処理が要らない。
     */
    async _startMiniBattle(gameId) {
      if (!TT.Online.ready) return UI.toast('オンライン接続が必要です');
      var self = this;
      this.show('matching');
      $('matching-title').textContent = TT.MiniGames.GAMES[gameId].name;
      $('matching-status').textContent = '対戦相手をさがしています';
      $('friend-form').hidden = true;

      var found = await TT.Online.findMatch({
        mode: 'mini-' + gameId,
        name: TT.Profile.data.name,
        rating: TT.Profile.data.rating,
        onStatus: function (st) {
          $('matching-status').textContent = '対戦相手をさがしています（' +
            Math.floor(st.elapsed / 1000) + '秒）';
        }
      });
      if (!found) return self.show('minigames');

      self.miniBattle = {
        game: gameId, matchId: found.matchId, seat: found.seat,
        opponentName: found.opponent.name, submitted: false
      };
      self.show('mini');
      UI.renderMini(App, gameId, { opponentName: found.opponent.name });
    },

    /** 自分の結果を書き、相手のぶんが揃うまで待つ */
    async submitMiniScore(score) {
      var b = this.miniBattle;
      if (!b || b.submitted) return;
      b.submitted = true;
      var ref = TT.Online.db.collection('matches').doc(b.matchId);
      var patch = {};
      patch['miniResults.' + b.seat] = score;
      try {
        await ref.update(patch);
      } catch (e) {
        UI.toast('結果を送れませんでした: ' + e.message);
        return;
      }
      UI.toast('相手の結果を待っています');

      var foeSeat = TT.other(b.seat);
      var theirs = null, self = this;
      // 相手が投げ出した場合に備えて、待ち続けないようにする
      for (var i = 0; i < 90; i++) {
        var snap = await ref.get();
        var r = snap.get('miniResults') || {};
        if (r[foeSeat] !== undefined && r[foeSeat] !== null) { theirs = r[foeSeat]; break; }
        await TT.sleep(1000);
      }

      var verdict = TT.MiniGames.compare(score, theirs);
      var outcome = verdict === 'draw' ? 'draw' : verdict === 'a' ? 'win' : 'lose';
      var rec = await TT.Profile.recordMiniBattle(b.game, score, outcome);
      this.miniBattle = null;
      UI.showMiniResult({
        outcome: outcome, mine: score, theirs: theirs,
        foeName: b.opponentName, newBest: rec.newBest,
        onAgain: function () { App.startMiniBattle(b.game); },
        onHome: function () { UI.leaveMini(); self.show('minigames'); }
      });
    },

    /* ---------------- カード売買（Ver.3.5） ---------------- */

    async marketList(cardId, rarity, price) {
      var store = TT.MarketStore.get();
      if (!store) throw new Error('カード売買にはオンライン接続が必要です');
      var r = TT.Market.list(TT.Profile.data, {
        id: TT.MarketStore.newId(), sellerUid: this.myUid(), sellerName: TT.Profile.data.name,
        cardId: cardId, rarity: rarity, price: price
      }, this.now());
      await store.create(r.listing, r.data);
      TT.Profile.applyMarket(r.data);
      await TT.Profile.commit();
      this.syncTop();
      return r.listing;
    },

    async marketBuy(id) {
      var store = TT.MarketStore.get();
      if (!store) throw new Error('カード売買にはオンライン接続が必要です');
      var buyer = { uid: this.myUid(), name: TT.Profile.data.name }, now = this.now();
      var res = await store.mutate(id, function (listing) {
        return TT.Market.buy(TT.Profile.data, listing, buyer, now);
      });
      TT.Profile.applyMarket(res.data);
      await TT.Profile.commit();
      this.syncTop();
      return res.listing;
    },

    async marketCancel(id) {
      var store = TT.MarketStore.get();
      if (!store) throw new Error('カード売買にはオンライン接続が必要です');
      var me = this.myUid();
      var res = await store.mutate(id, function (listing) {
        return TT.Market.cancel(TT.Profile.data, listing, me);
      });
      TT.Profile.applyMarket(res.data);
      await TT.Profile.commit();
      this.syncTop();
    },

    /**
     * 売れた代金を受け取る。1件ずつ別のトランザクションにして、
     * 2つのタブが同時に受け取っても同じ代金を二重に数えないようにする。
     */
    async marketCollect() {
      var store = TT.MarketStore.get();
      if (!store) return { total: 0, count: 0 };
      var me = this.myUid(), total = 0, count = 0;
      var due = (await store.mine(me)).filter(function (l) { return l.status === 'sold' && !l.paid; });
      for (var i = 0; i < due.length; i++) {
        var res = await store.mutate(due[i].id, function (cur) {
          var r = TT.Market.collect(TT.Profile.data, [cur], me);
          return { data: r.data, listing: r.paid[0] || cur, total: r.total };
        });
        if (res.total) { TT.Profile.applyMarket(res.data); total += res.total; count++; }
      }
      if (count) { await TT.Profile.commit(); this.syncTop(); }
      return { total: total, count: count };
    },

    /* ---------------- 大会の「準備完了」の知らせ（Ver.4.0） ---------------- */

    PING_FRESH_MS: 3 * 60 * 1000,   // これより古い知らせは出さない（相手はもう待っていないかもしれない）

    /** 知らせを出す直前にもう一度確かめる。対戦中に待たせている間に、その取組が済んでいることがある */
    async showPing(m) {
      var self = this;
      var done = function () { self.inboxOpen = false; self.inboxCurrent = null; self.flushInbox(); };
      this.inboxChecking = true;
      var t;
      try { t = await this.pingStillValid(m.ping); } finally { this.inboxChecking = false; }
      if (!t || this.screen === 'match' || !$('overlay').hidden) {
        if (t && (this.screen === 'match' || !$('overlay').hidden)) this.inboxQueue.unshift(m);   // まだ有効なら、あとで出す
        this.inboxOpen = false; this.inboxCurrent = null;
        return;
      }
      UI.notice({
        title: '大会の準備が完了しました',
        body: m.body,
        extra: '大会：' + m.tournamentName,
        action: { label: '大会へ', run: function () { App.openTournament(t.id); } },
        onClose: done
      });
    },

    /** 相手がオンラインのときだけ「準備が完了しました」を送る */
    async notifyReady(t, cur) {
      try {
        if (!(await TT.Online.isOnlineNow(cur.opponentUid))) return;
        await TT.Online.sendPing(cur.opponentUid, {
          type: 'tourneyReady', fromName: TT.Profile.data.name,
          tournamentId: t.id, tournamentName: t.name, matchId: cur.match.id
        });
      } catch (e) {}
    },

    startPings() {
      var self = this;
      this.pingSeen = {};
      TT.Online.watchPings(function (items) {
        items.forEach(function (p) {
          if (self.pingSeen[p.id]) return;
          self.pingSeen[p.id] = true;
          self.receivePing(p);
        });
      });
    },

    /**
     * 届いた知らせを確かめる。送り主が本当に「この大会でいま自分と当たる相手」か、
     * 新しい知らせかを見る。どちらかでも違えば出さない（知らせは誰でも送れる形なので、
     * ここで確かめないと、関係の無い人から偽の知らせを送れてしまう）。
     */
    async pingStillValid(p) {
      if (p.type !== 'tourneyReady') return null;
      if (!p.createdAt || this.now() - p.createdAt > this.PING_FRESH_MS) return null;
      var t = await TT.TournamentStore.get().get(p.tournamentId);
      if (!t) return null;
      var cur = TT.Tournament.matchFor(t, this.myUid());
      if (!cur || cur.opponentUid !== p.fromUid || cur.match.id !== p.matchId) return null;
      return t;
    },

    async receivePing(p) {
      TT.Online.deletePing(p.id);                 // 1回受け取ったら消す（溜めない）
      var t = await this.pingStillValid(p);
      if (!t) return;
      this.inboxQueue = this.inboxQueue || [];
      this.inboxQueue.push({ kind: 'ping', id: 'ping-' + p.id, ping: p,
        body: (p.fromName || '相手') + 'さんの大会の準備が完了しました！', tournamentName: t.name });
      this.flushInbox();
    },

    /* ---------------- 対戦の入口は同時に1つだけ（Ver.3.12 不具合修正） ----------------
     * 対戦を始める道（練習・連勝・タワー・オンライン・大会・ミニゲーム）は、
     * どれもここを通る。1つが相手探しか対戦の最中なら、ほかは始めない。
     * 鍵は、対戦の結果を記録し終えるまで持つ。
     *
     * これが無いと、2つ目の対戦が1つ目と同時に走り、同じ画面に描き合ったうえで
     * 両方が結果を記録する（勝敗・レート・ミッションが2回ずつ動く）。
     * 起きうる入口の例：大会の「準備完了」は大会を読み込んでから画面を切り替える
     * ので、その間にもう一度押すと2回目が走る。 */

    async oneMatch(fn) {
      if (this._matchBusy) { UI.toast('いま対戦の準備中です'); return; }
      this._matchBusy = true;
      try { return await fn.call(this); }
      finally { this._matchBusy = false; }
    },

    startCpu() { return this.oneMatch(function () { return this._startCpu(); }); },
    startBoss() { return this.oneMatch(function () { return this._startBoss(); }); },
    startSharedBattle(post) { return this.oneMatch(function () { return this._startSharedBattle(post); }); },

    /* ---------------- カオスマッチ（Ver.8.0） ----------------
     *
     * ふつうの対戦とは別の遊び。デッキもカードも別立てで、レートも動かない。
     * 公式サーバーでみんなが考えたカードを、そのまま使えるようにしたもの。
     */

    chaosDeckReady() {
      var v = TT.Profile.chaosDeckValid();
      if (!v.ok) {
        UI.toast('先にカオスデッキを10枚そろえてください');
        this.show('chaosdeck');
        return false;
      }
      return true;
    },

    async _startChaos(kind) {
      if (!this.chaosDeckReady()) return;
      var deck = TT.Profile.chaosDeckCards().slice();

      if (kind === 'online') {
        var store = TT.Online.ready;
        if (!store) return UI.toast('オンラインのカオスマッチには接続が必要です');
        return await this._startOnline('chaos', null, deck);
      }

      var mySeat = Math.random() < 0.5 ? 'p1' : 'p2';
      var transport = new TT.LocalTransport({
        mySeat: mySeat,
        myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),
        foeName: 'カオスCPU',
        foeDeck: TT.ai.buildChaosDeck(),
        level: 'hard'        // カオスは全力で来る
      });
      await this.runMatch({
        transport: transport, mySeat: mySeat, mode: 'chaos', opponentRating: null,
        deck: deck, back: 'chaos',
        again: function () { App.startChaos('cpu'); }
      });
    },
    startChaos(kind) { return this.oneMatch(function () { return this._startChaos(kind); }); },

    /** かなたの1：自分の名前が変えられた（Ver.8.0）。試合が終わってもそのまま */
    async renamedByChaos(newName) {
      if (!newName || TT.Profile.data.name === newName) return;
      TT.Profile.data.name = newName;
      await TT.Profile.commit();
      this.syncTop();
    },

    startStreak() { return this.oneMatch(function () { return this._startStreak(); }); },
    startTower(floor) { return this.oneMatch(function () { return this._startTower(floor); }); },
    startOnline(mode, word) { return this.oneMatch(function () { return this._startOnline(mode, word); }); },
    startMiniBattle(gameId) { return this.oneMatch(function () { return this._startMiniBattle(gameId); }); },
    readyTournament(id, matchId) { return this.oneMatch(function () { return this._readyTournament(id, matchId); }); },

    /* ---------------- 掲示板（Ver.3.10、Ver.3.11 でスレッド） ---------------- */

    boardAuthor() {
      return { authorUid: this.myUid(), authorName: TT.Profile.data.name, authorTitle: TT.Profile.equippedTitle() };
    },

    async postBoard(threadId, body) {
      var store = TT.BoardStore.get();
      if (!store) throw new Error('掲示板はオンライン接続が必要です');
      if (!threadId) throw new Error('スレッドを開いてから書き込んでください');
      var wait = TT.Board.waitMs(this.lastBoardPostAt, Date.now());
      if (wait > 0) throw new Error('連続では書き込めません。あと ' + Math.ceil(wait / 1000) + ' 秒待ってください');
      var post = TT.Board.makePost(Object.assign({ id: TT.BoardStore.newId(), body: body }, this.boardAuthor()), this.now());
      await store.post(threadId, post);
      this.lastBoardPostAt = Date.now();
      return post;
    },

    async removeBoardPost(threadId, id) {
      var store = TT.BoardStore.get();
      if (!store) throw new Error('掲示板はオンライン接続が必要です');
      await store.remove(threadId, id);
    },

    /** スレッドは題名と最初の書き込みで立てる（書き込みの無いスレッドは作らない） */
    async createThread(title, body) {
      var store = TT.BoardStore.get();
      if (!store) throw new Error('掲示板はオンライン接続が必要です');
      var wait = Math.max(0, (this.lastThreadAt || 0) + TT.Board.THREAD_COOLDOWN_MS - Date.now());
      if (wait > 0) throw new Error('スレッドは続けて立てられません。あと ' + Math.ceil(wait / 1000) + ' 秒待ってください');
      var now = this.now();
      var author = this.boardAuthor();
      var first = TT.Board.makePost(Object.assign({ id: TT.BoardStore.newId(), body: body }, author), now);
      var t = TT.Board.makeThread(Object.assign({ id: TT.BoardStore.newId(), title: title }, author), now);
      await store.createThread(t, first);
      this.lastThreadAt = Date.now();
      this.lastBoardPostAt = Date.now();
      return t;
    },

    async removeThread(threadId) {
      var store = TT.BoardStore.get();
      if (!store) throw new Error('掲示板はオンライン接続が必要です');
      await store.removeThread(threadId);
    },

    /* ---------------- 復元コード（Ver.3.8） ---------------- */

    /**
     * 発行したコードは、この端末にだけ控えておく（あとで見せ直すため）。
     * 持ち物（users）には絶対に書かない。持ち物はログインしている誰でも読めるので、
     * そこに置くと全員の復元コードが他人に読めてしまう。
     * どのアカウントのコードかも一緒に残し、切り替わった後に別人のコードを見せない。
     */
    savedRestoreCode() {
      try {
        var v = JSON.parse(localStorage.getItem('theten:restoreCode') || 'null');
        return v && v.uid === TT.Online.uid ? v.code : null;
      } catch (e) { return null; }
    },
    saveRestoreCode(uid, code) {
      try { localStorage.setItem('theten:restoreCode', JSON.stringify({ uid: uid, code: code })); } catch (e) {}
    },

    async issueRestoreCode() {
      var code = await TT.Online.issueRestoreCode();
      this.saveRestoreCode(TT.Online.uid, code);
      return code;
    },

    async rotateRestoreCode() {
      var old = this.savedRestoreCode();
      if (!old) throw new Error('この端末にはコードが控えられていないので、作り直せません。発行した端末で行ってください。');
      var next = await TT.Online.rotateRestoreCode(old);
      this.saveRestoreCode(TT.Online.uid, next);
      // GitHub に預けていたら、新しいコードに差し替える（古いコードはもう使えない）
      for (var sp in this.SERVER_LOGINS) {
        var gh = await this.githubStatus(sp);
        if (gh.loggedIn && gh.code === old) { try { await this._githubPut(next, sp); } catch (e) { UI.toast(e.message); } }
      }
      if (await this.accountStatus()) { try { await this._acct({ action: 'update', code: next }); } catch (e) { UI.toast(e.message); } }
      return next;
    },

    /**
     * コードでそのアカウントに入り、読み込み直す。読み込み直せば、
     * 起動の流れ（保存されたログインを使う）がそのまま復元したアカウントを読む。
     * 切り替えの途中でこの端末の古いデータが書き込まれても、書き先は古いアカウントで、
     * しかも規則で弾かれるので、復元したデータを上書きすることはない。
     */
    /**
     * Google・GitHub でログイン（Ver.8.1）。
     * まず、いまのアカウントに結びつける（データはそのまま）。その鍵が別のアカウントの
     * ものだったら、そちらに切り替えるかを聞き、切り替えたら読み込み直す（復元コードと同じ流れ）。
     */
    /* ---------------- GitHub ログイン（Ver.8.1） ----------------
     * Firebase の設定を変えずに作るため、ログインは自前のサーバー（api/github-*.js）で行い、
     * GitHub アカウントごとに「そのプレイヤーの復元コード」を暗号化して預けておく。
     *   ・預けたコードが無い → いまのアカウントのコードを（無ければ発行して）預ける
     *   ・預けたコードがある → それがいまのアカウントのものなら何もしない。
     *                           別のアカウントのものなら、切り替えるかを聞いて復元する
     */
    // 自前サーバーで扱うログイン方法（Ver.8.3 で かるわかGAMES を追加）
    SERVER_LOGINS: { github: 'GitHub', karuwaka: 'かるわかGAMES' },

    async githubStatus(p) {
      p = p || 'github';
      try {
        var r = await fetch('/api/' + p + '-vault', { cache: 'no-store', credentials: 'same-origin' });
        if (r.status === 401) return { loggedIn: false };
        if (!r.ok) return { loggedIn: false, error: true };
        var j = await r.json();
        return { loggedIn: true, login: j.login, code: j.code };
      } catch (e) { return { loggedIn: false, error: true }; }
    },

    async _githubPut(code, p) {
      var r = await fetch('/api/' + (p || 'github') + '-vault', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code })
      });
      if (!r.ok) throw new Error((await r.json().catch(function () { return {}; })).error || '預けられませんでした');
    },

    startGitHubLogin(p) {
      p = p || 'github';
      if (!TT.Online.ready) { UI.toast(this.SERVER_LOGINS[p] + ' ログインはオンライン接続時に使えます'); return; }
      location.href = '/api/' + p + '-start';
    },

    async finishGitHub(p) {
      p = p || 'github';
      var label = this.SERVER_LOGINS[p];
      try {
        var s = await this.githubStatus(p);
        if (!s.loggedIn) { UI.toast(label + ' ログインを確かめられませんでした。もう一度お試しください'); return; }
        var mine = this.savedRestoreCode();
        if (!s.code) {
          // はじめて：いまのアカウントを GitHub に結びつける
          var code = mine;
          if (!code) {
            if (TT.Online.isLinked()) {
              UI.toast('この端末に復元コードの控えが無いので結びつけられません。コードを発行した端末でログインしてください');
              return;
            }
            code = await this.issueRestoreCode();
          }
          await this._githubPut(code, p);
          UI.toast(label + '（' + s.login + '）でログインしました。いまのデータはそのままです');
        } else if (s.code === mine) {
          UI.toast(label + '（' + s.login + '）でログインしました');
        } else {
          var ok = confirm('この ' + label + ' アカウント（' + s.login + '）には、別の THE TEN のデータがつながっています。\n\n' +
            'そのデータに切り替えますか？\nいまこの端末で遊んでいるデータは使えなくなります。');
          if (!ok) { UI.toast('切り替えませんでした'); return; }
          UI.toast('切り替えています…');
          await this.restoreFromCode(s.code);
        }
      } catch (e) { UI.toast(e.message); }
      if (UI.renderRestore) UI.renderRestore(App);
    },

    /* ---------------- ID とパスワード（Ver.8.1） ----------------
     * 仕組みは GitHub と同じ（api/account.js）。ID とパスワードに復元コードを預ける。 */
    async _acct(body) {
      var r = await fetch('/api/account', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || '失敗しました（' + r.status + '）');
      return j;
    },
    async accountStatus() {
      try {
        var r = await fetch('/api/account', { cache: 'no-store', credentials: 'same-origin' });
        return r.ok ? (await r.json()).id : null;
      } catch (e) { return null; }
    },
    async accountRegister(id, password) {
      if (!TT.Online.ready) throw new Error('オンライン接続時に使えます');
      var code = this.savedRestoreCode();
      if (!code) {
        if (TT.Online.isLinked()) throw new Error('この端末に復元コードの控えが無いので作れません。コードを発行した端末で作ってください');
        code = await this.issueRestoreCode();
      }
      var j = await this._acct({ action: 'register', id: id, password: password, code: code });
      return j.id;
    },
    async accountLogin(id, password) {
      if (!TT.Online.ready) throw new Error('オンライン接続時に使えます');
      var j = await this._acct({ action: 'login', id: id, password: password });
      if (j.code === this.savedRestoreCode()) return { id: j.id, same: true };
      if (!confirm('ID「' + j.id + '」のデータに切り替えますか？\nいまこの端末で遊んでいるデータは使えなくなります。')) {
        await this._acct({ action: 'logout' });
        return { cancelled: true };
      }
      await this.restoreFromCode(j.code);
      return { id: j.id, switched: true };
    },

    async githubLogout(p) {
      var r = await fetch('/api/' + (p || 'github') + '-vault', {
        method: 'DELETE', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      if (!r.ok) throw new Error('外せませんでした');
    },

    async loginWithOAuth(kind) {
      var label = TT.OAuth.KINDS[kind].label;
      var r = await TT.Online.linkOAuth(kind);
      if (r.linked) return { linked: true };
      var ok = confirm('この ' + label + ' アカウントは、別の THE TEN のデータとつながっています。\n\n' +
        'そのデータに切り替えますか？\nいまこの端末で遊んでいるデータは使えなくなります。');
      if (!ok) return { cancelled: true };
      var before = TT.Online.uid;
      var s = await TT.Online.signInWithOAuthCredential(r.credential, kind);
      if (s.uid === before) return { same: true };
      location.reload();
      return { switched: true };
    },

    async restoreFromCode(input) {
      var before = TT.Online.uid;
      var r = await TT.Online.restoreWithCode(input);
      this.saveRestoreCode(r.uid, r.code);
      if (r.uid === before) return { same: true };
      location.reload();
      return { same: false };
    },

    /* ---------------- みんなのデッキ（Ver.3.7） ---------------- */

    async publishDeck(slot, title, description) {
      var store = TT.SharedDeckStore.get();
      if (!store) throw new Error('みんなのデッキにはオンライン接続が必要です');
      var post = TT.SharedDecks.makePost({
        id: TT.SharedDeckStore.newId(),
        authorUid: this.myUid(),
        authorName: TT.Profile.data.name,
        authorTitle: TT.Profile.equippedTitle(),
        title: title, description: description,
        cards: TT.Profile.data.decks[String(slot)] || []
      }, this.now());
      await store.publish(post);
      return post;
    },

    async toggleLike(id) {
      var store = TT.SharedDeckStore.get();
      if (!store) throw new Error('みんなのデッキにはオンライン接続が必要です');
      return await store.toggleLike(id, this.myUid());
    },

    /**
     * 選んだ枠に上書きする。setDeck を通すので、使用中の枠なら
     * data.deck との対応（Ver.3.4）もそのまま保たれる。
     */
    async copySharedDeck(post, slot) {
      if (slot < 0 || slot >= TT.Profile.data.deckSlots) throw new Error('そのデッキ枠はまだ使えません');
      await TT.Profile.setDeck(post.cards.slice(), slot);
    },

    async removeShared(id) {
      var store = TT.SharedDeckStore.get();
      if (!store) throw new Error('みんなのデッキにはオンライン接続が必要です');
      await store.remove(id);
    },

    /* ---------------- 管理者からのメッセージ（Ver.3.5） ---------------- */

    /**
     * 届いたメッセージをポップアップで見せる。対戦中は割り込まずに取っておき、
     * 対戦画面を離れたときにまとめて出す。閉じたものから既読にする。
     */
    startInbox() {
      var self = this;
      this.inboxQueue = [];
      this.inboxShown = {};
      TT.Online.watchInbox(function (items) {
        items.forEach(function (m) {
          // 二つ名の贈り物は、届いた時点で持ち物に加える（Ver.3.9）。お知らせは対戦中なら
          // 後回しになるが、二つ名そのものは待たせない。何度届いても1つにしかならない。
          if (m.title) self.receiveGift(m.title);
          if (self.inboxShown[m.id]) return;
          self.inboxShown[m.id] = true;
          self.inboxQueue.push(m);
        });
        self.flushInbox();
      });
      // 画面の移り方によらず、出せる状態になったら出す。条件を満たさなければ何もしない。
      setInterval(function () { self.flushInbox(); }, 4000);
    },

    /**
     * 届いた二つ名を加える。中身の id は信用せず、文言から贈り物として作り直す。
     * こうすると、どんな形で届いても金色の贈り物にしかならず、
     * ショップの公式の二つ名（t_...）をただで手に入れることはできない。
     */
    receiveGift(payload) {
      var gift = TT.Titles.makeGift(payload && payload.text, '運営からの贈り物');
      if (!gift || TT.Profile.hasTitle(gift.id)) return;
      TT.Profile.grantTitle(gift).then(function () { App.syncTop(); }).catch(function () {});
    },

    flushInbox() {
      var overlayUp = !$('overlay').hidden;
      // 開いたはずのお知らせが、OK 以外の形で閉じられていた。読んだとは
      // 限らないので既読にはせず、もう一度出せるよう列の先頭に戻す。
      // 知らせを出す前の確認（通信）の最中は、まだ画面に出ていないだけなので取り違えない
      if (this.inboxOpen && !overlayUp && !this.inboxChecking) {
        this.inboxOpen = false;
        if (this.inboxCurrent) this.inboxQueue.unshift(this.inboxCurrent);
      }
      // 対戦中と、ほかの表示（対戦結果など）が出ているあいだは割り込まない。
      // 割り込むと対戦結果を上書きして消してしまう。
      if (this.screen === 'match' || this.inboxOpen || overlayUp) return;
      var m = (this.inboxQueue || []).shift();
      if (!m) return;
      var self = this;
      this.inboxOpen = true;
      this.inboxCurrent = m;
      if (m.kind === 'ping') return this.showPing(m);
      UI.notice({
        title: m.title ? '運営から二つ名が届きました' : '運営からのメッセージ',
        chip: m.title ? TT.Titles.makeGift(m.title.text) : null,
        body: m.body,
        extra: m.fromName ? '— ' + m.fromName : null,
        onClose: function () {
          self.inboxOpen = false;
          self.inboxCurrent = null;
          TT.Online.markInboxRead(m.id).catch(function () {});
          self.flushInbox();
        }
      });
    },

    /* ---------------- 大会（Ver.3.2） ---------------- */

    myUid() { return TT.Online.uid || 'local'; },

    async listTournaments() {
      var all = await TT.TournamentStore.get().list();
      // 開始日時を過ぎていて組み合わせが無い大会は、誰かが開いたときに作る。
      // 専用のサーバー処理を持たないので、最初に見た人が抽選を引く役になる。
      var now = this.now();
      for (var i = 0; i < all.length; i++) {
        // 1つの大会で組み合わせ作りに失敗しても、一覧全体は出す（不具合修正）。
        // 以前は1つの失敗で「読み込めませんでした」となり、どの大会も見られなかった。
        // 失敗した大会は組み合わせ無しのまま並べ、次に開いたときにまた試す。
        try {
          all[i] = await this.ensureBracket(all[i], now);
          all[i] = await this.settleTournament(all[i]);
        } catch (e) {
          console.warn('組み合わせを作れませんでした: ' + all[i].id, e);
        }
      }
      return all;
    },

    async ensureBracket(t, now) {
      if (t.bracket || now < t.startAt) return t;
      if (t.entries.length < TT.Tournament.MIN_ENTRIES) return t;
      var store = TT.TournamentStore.get();
      return await store.update(t.id, function (cur) {
        if (cur.bracket) return cur;                  // 先に誰かが引いていたらそれに従う
        return TT.Tournament.buildBracket(cur);
      });
    },

    async openTournament(id) {
      var t = await TT.TournamentStore.get().get(id);
      if (!t) return UI.toast('その大会は見つかりませんでした');
      t = await this.ensureBracket(t, this.now());
      t = await this.settleTournament(t);
      this.current = t;
      this.show('tourney');
      UI.renderTournament(App, t);
    },

    /** 優勝していたら二つ名を渡す。何度開いても増えない。 */
    /**
     * 自分に関わる大会の後始末（Ver.4.3）。一覧や大会の画面を開くたびに呼ぶ。
     *   優勝していたら … 二つ名（以前から）・賞品のダイヤ・優勝の記録
     *   主催していたら … 主催の記録、不成立ならダイヤの払い戻し
     * どれも何度呼んでも1回ぶんしか起きない（二つ名は id、ダイヤは大会の「済んだ」印、
     * 記録は大会の id で重なりを弾く）。更新後の大会を返す。
     */
    async settleTournament(t) {
      var me = this.myUid(), now = this.now(), changed = false, msgs = [];
      if (t.ownerUid === me && TT.Profile.noteTournament('hosted', t.id)) changed = true;

      if (t.championUid && t.championUid === me) {
        if (TT.Profile.noteTournament('won', t.id)) changed = true;
        var entry = TT.Titles.makeCustom(t.prize.text, t.prize.note);
        if (entry && !TT.Profile.hasTitle(entry.id)) {
          await TT.Profile.grantTitle(entry);
          msgs.push('二つ名「' + entry.text + '」');
        }
      }

      var state = TT.Tournament.prizeState(t, now), res = null;
      try {
        if (state === 'claimable' && t.championUid === me) {
          res = await TT.TournamentStore.get().settle(t.id, function (cur) { return TT.Tournament.claimPrize(cur, me, now); });
          if (res && res.amount) msgs.push('賞品の ◆' + res.amount);
        } else if (state === 'refundable' && t.ownerUid === me) {
          res = await TT.TournamentStore.get().settle(t.id, function (cur) { return TT.Tournament.refundPrize(cur, me, now); });
          if (res && res.amount) UI.toast('「' + t.name + '」は不成立のため、預けた ◆' + res.amount + ' を払い戻しました');
        }
      } catch (e) { console.error(e); }
      if (res && res.amount) {
        TT.Profile.data.diamonds = (TT.Profile.data.diamonds || 0) + res.amount;
        t = res.t;
        changed = true;
      }

      if (changed) await TT.Profile.commit();
      if (msgs.length) UI.toast('「' + t.name + '」優勝！ ' + msgs.join('と') + 'を手に入れました');
      if (changed || msgs.length) this.syncTop();
      return t;
    },

    async createTournament() {
      var read = function (id) { return $(id).value; };
      var toMs = function (v) { return v ? new Date(v).getTime() : NaN; };
      var opts = {
        id: TT.TournamentStore.newId(),
        name: read('tn-name'),
        ownerUid: this.myUid(),
        ownerName: TT.Profile.data.name,
        ratingMin: Number(read('tn-min')),
        ratingMax: Number(read('tn-max')),
        prizeText: read('tn-prize'),
        prizeDiamonds: read('tn-dia').trim() === '' ? 0 : Number(read('tn-dia')),
        deckRule: read('tn-rule') || 'none',
        startAt: toMs(read('tn-start')),
        endAt: toMs(read('tn-end'))
      };
      var v = TT.Tournament.validate(opts, this.now());
      if (!v.ok) return UI.toast(v.errors[0]);
      // 賞品のダイヤ（Ver.4.3）は、開いた時点で主催者から預かる。持っている数までしか出せない
      var have = TT.Profile.data.diamonds || 0;
      if (opts.prizeDiamonds > have) return UI.toast('ダイヤが足りません（賞品 ◆' + opts.prizeDiamonds + '・所持 ◆' + have + '）');
      var t = TT.Tournament.create(opts, this.now());
      var btn = $('tn-create'); btn.disabled = true;
      try {
        await TT.TournamentStore.get().createWithEscrow(t, have - t.prizeDiamonds);
      } catch (e) {
        btn.disabled = false;
        return UI.toast('大会を開けませんでした（' + e.message + '）');
      }
      btn.disabled = false;
      TT.Profile.data.diamonds = have - t.prizeDiamonds;
      TT.Profile.noteTournament('hosted', t.id);            // ミッション「大会を主催しよう」
      await TT.Profile.commit();
      this.syncTop();
      UI.toast(t.prizeDiamonds ? '大会を開きました（賞品の ◆' + t.prizeDiamonds + ' を預かりました）' : '大会を開きました');
      await this.openTournament(t.id);
    },

    async joinTournament(id) {
      var me = this.myUid(), self = this, now = this.now();
      var title = TT.Profile.equippedTitle();
      try {
        await TT.TournamentStore.get().update(id, function (t) {
          var chk = TT.Tournament.canJoin(t, { uid: me, rating: TT.Profile.data.rating }, now);
          if (!chk.ok) throw new Error(chk.reason);
          t.entries.push({
            uid: me, name: TT.Profile.data.name, rating: TT.Profile.data.rating,
            title: title ? { id: title.id, text: title.text } : null
          });
          return t;
        });
        var joinedT = await TT.TournamentStore.get().get(id);
        var fit = TT.Tournament.deckAllowed(joinedT, TT.Profile.activeDeckCards());
        UI.toast(fit.ok ? '参加登録しました'
          : '参加登録しました。いまのデッキは「' + fit.rule.label + '」に合わないので、対戦までに組み直してください');
      } catch (e) { UI.toast(e.message); }
      await self.openTournament(id);
    },

    async leaveTournament(id) {
      var me = this.myUid(), now = this.now();
      try {
        await TT.TournamentStore.get().update(id, function (t) {
          if (now >= t.startAt) throw new Error('受付が終了しているので取り消せません');
          t.entries = t.entries.filter(function (e) { return e.uid !== me; });
          return t;
        });
        UI.toast('参加を取り消しました');
      } catch (e) { UI.toast(e.message); }
      await this.openTournament(id);
    },

    /**
     * 準備完了。両者が同じあいことばの部屋に入ったときだけ対戦が始まる、
     * というフレンドマッチの仕組みをそのまま使う。先に押した側は待ちになる。
     */
    async _readyTournament(id, matchId) {
      if (!TT.Online.ready) return UI.toast('対戦にはオンライン接続が必要です');
      var t = await TT.TournamentStore.get().get(id);
      if (!t) return UI.toast('その大会は見つかりませんでした');
      var cur = TT.Tournament.matchFor(t, this.myUid());
      if (!cur || cur.match.id !== matchId) return UI.toast('この取組はもう進んでいます');
      // デッキ制限（Ver.4.0）。対戦に使うのはいま選んでいるデッキなので、ここで確かめる
      var allow = TT.Tournament.deckAllowed(t, TT.Profile.activeDeckCards());
      if (!allow.ok) {
        return UI.toast('この大会は「' + allow.rule.label + '」です。デッキに使えないカードがあります：'
          + allow.bad.map(function (id) { return TT.CARDS[id].name; }).join('・'));
      }

      this.notifyReady(t, cur);                   // 相手がオンラインなら知らせる（Ver.4.0）。待たない
      this.pendingTourney = { id: id, matchId: matchId };
      await this._startOnline('friend', TT.Tournament.roomWord(t, matchId));
    },

    /** 大会の対戦が終わったら勝者を書き戻す */
    async reportTournament(won) {
      var p = this.pendingTourney;
      this.pendingTourney = null;
      if (!p) return;
      var me = this.myUid();
      if (!won) return;                       // 勝った側だけが書く。二重報告は弾かれる。
      try {
        await TT.TournamentStore.get().update(p.id, function (t) {
          return TT.Tournament.reportWinner(t, p.matchId, me);
        });
      } catch (e) { UI.toast('結果を送れませんでした: ' + e.message); }
    },

    showFriendForm() {
      if (!TT.Online.enabled) return UI.toast('オンライン機能は設定されていません');
      if (!this.deckReady()) return;
      this.show('matching');
      $('matching-title').textContent = 'フレンドマッチ';
      $('matching-status').textContent = '同じあいことばを入れた相手と対戦します';
      $('friend-form').hidden = false;
      document.querySelector('#screen-matching .spinner').hidden = true;
    },

    async _startOnline(mode, word, chaosDeck) {
      if (!TT.Online.enabled) return UI.toast('オンライン機能は設定されていません');
      // カオスマッチはカオスデッキで、それ以外はふつうのデッキで検査する（Ver.8.0）
      if (mode === 'chaos') { if (!chaosDeck) return; }
      else if (!this.deckReady()) return;

      this.show('matching');
      $('friend-form').hidden = true;
      document.querySelector('#screen-matching .spinner').hidden = false;
      $('matching-title').textContent =
        mode === 'ranked' ? 'ランクマッチ' : mode === 'friend' ? 'フレンドマッチ'
          : mode === 'chaos' ? 'カオスマッチ' : 'フリーマッチ';
      $('matching-status').textContent = '対戦相手を探しています';

      var found;
      try {
        found = await TT.Online.findMatch({
          mode: mode, word: word,
          // 制限時間はフレンドマッチだけ（大会は決まりどおり 30 秒）。Ver.8.9
          selectMs: mode === 'friend' && !this.pendingTourney ? this._friendSelectMs || null : null,
          name: TT.Profile.data.name,
          rating: TT.Profile.data.rating,
          onStatus: function (s) {
            var t = Math.floor(s.elapsed / 1000) + ' 秒経過';
            $('matching-status').textContent = s.window
              ? t + '（レート差 ±' + s.window + ' まで探索中）' : t;
          }
        });
      } catch (e) {
        UI.toast('マッチングに失敗しました: ' + e.message);
        return this.show('home');
      }
      if (!found) return this.show('home');

      var transport = new TT.OnlineTransport({
        matchId: found.matchId, seat: found.seat, selectMs: found.selectMs,
        opponent: found.opponent, myName: TT.Profile.data.name,
        myTitle: TT.Profile.equippedTitle(),       // 相手の二つ名は found.opponent.title に入っている
        myRating: TT.Profile.data.rating           // 相手のレートは found.opponent.rating
      });
      await this.runMatch({
        transport: transport, mySeat: found.seat, mode: mode, selectMs: found.selectMs,
        opponentRating: found.opponent.rating,
        deck: chaosDeck || null,
        back: mode === 'chaos' ? 'chaos' : undefined,
        again: mode === 'chaos'
          ? function () { App.startChaos('online'); }
          : function () { App.startOnline(mode, word); }
      });
    },

    async runMatch(o) {
      var view = new UI.MatchView({
        mySeat: o.mySeat, mode: o.mode,
        onQuit: function () { App.confirmQuit(); }
      });
      this.view = view;
      this.runner = new TT.MatchRunner({ transport: o.transport, mode: o.mode, ui: view.hooks(), selectMs: o.selectMs });
      if (o.selectMs && o.selectMs !== TT.SELECT_MS) view.log('制限時間 ' + Math.round(o.selectMs / 1000) + ' 秒');
      this.show('match');

      var result = null;
      try {
        result = await this.runner.start(o.deck || TT.Profile.activeDeckCards());
      } catch (e) {
        console.error(e);
        UI.toast('対戦中にエラーが発生しました');
      }
      this.runner = null;
      if (o.mode === 'ranked') UI.invalidateRanking();   // レートが動いたので取り直す
      await this.afterMatch(result, o);
    },

    confirmQuit() {
      var self = this;
      UI.sheet(function (sh, close) {
        sh.appendChild(UI.el('h3', null, '投了しますか'));
        sh.appendChild(UI.el('p', 'muted', 'このマッチは負けとして記録されます。'));
        var act = UI.el('div', 'actions');
        var no = UI.el('button', 'ghost', '続ける'); no.onclick = close;
        var yes = UI.el('button', 'primary', '投了する');
        yes.onclick = function () {
          close();
          if (self.runner) self.runner.abort('投了しました');
        };
        act.appendChild(no); act.appendChild(yes);
        sh.appendChild(act);
      });
    },

    async afterMatch(result, o) {
      var backScreen = o.back ? o.back
        : o.mode === 'tower' ? 'tower' : o.mode === 'streak' ? 'streak'
        : o.mode === 'boss' ? 'boss' : 'home';
      if (!result) { this.bossEvent = null; return this.show(backScreen); }
      var st = this.view && this.view.state;
      var outcome = result.winner === null ? 'lose'
        : result.winner === 'draw' ? 'draw'
        : result.winner === o.mySeat ? 'win' : 'lose';

      /* プレイヤーへの連勝（Ver.3.10）に数える対戦。相手を自分で選べない対戦だけにする。
         フレンドマッチは、相手にわざと負けてもらえば連勝をいくらでも作れる
         （10連勝で◆200、それがカード売買で換金できる）ので数えない。
         大会はフレンドマッチの仕組みで戦うが、相手は抽選で決まるので数える。 */
      var pvp = o.mode === 'free' || o.mode === 'ranked' || (o.mode === 'friend' && !!this.pendingTourney);

      /* カオスマッチ（Ver.8.0）は、勝敗もミッションも経験値もレートも動かさない。
         破壊の0 のように1ラウンドで4ポイント入るカードがあるので、
         ここを数えると勝利数も連勝も好きなだけ作れてしまう。
         ミニゲームと同じく「記録に残らない遊び」として切り離してある。 */
      var chaos = o.mode === 'chaos';
      // 経験値（Ver.3.12）。数え方は連勝と同じで、フレンドマッチは入らない。
      // この下の recordResult が保存するので、勝敗と同じ1回の保存にまとめて入る
      var expGain = chaos ? null : TT.Profile.gainExp(TT.Level.forMatch(o.mode, outcome, pvp));
      // シーズンパス（Ver.8.7）。経験値と同じく、下の recordResult の保存にまとめて入る
      var passGain = chaos ? null : TT.Profile.gainPassXp(TT.Season.xpFor(o.mode, outcome, pvp));
      // ボスバトル（Ver.7.2）。勝っていれば体力を1削る
      var boss = o.mode === 'boss' ? await this.recordBossResult(outcome) : null;
      var rec = chaos ? null : await TT.Profile.recordResult(
        outcome, o.mode === 'ranked' ? 'ranked' : 'other', o.opponentRating || 1500,
        {
          pvp: pvp,
          foePoints: st ? st.players[TT.other(o.mySeat)].points : null,
          deck: TT.Profile.activeDeckCards()
        });

      // マスター1位のミッションのため、レート変動後の順位を取っておく
      if (o.mode === 'ranked' && TT.Online.enabled
          && TT.isAtLeast(TT.Profile.data.rating, 'master')) {
        try {
          var pos = await TT.Online.myRank(TT.Profile.data.rating);
          if (pos) await TT.Profile.recordRankPosition(pos);
        } catch (e) {}
      }

      var score = '';
      if (st) {
        score = 'ポイント ' + st.players[o.mySeat].points + ' — ' + st.players[TT.other(o.mySeat)].points +
                '（' + st.round + 'ラウンド）';
      }

      /* --- 大会の結果を書き戻す（Ver.3.2） --- */
      var tourney = this.pendingTourney;
      if (tourney) {
        await this.reportTournament(outcome === 'win');
      }

      /* --- 連勝モードの記録（Ver.3.1） --- */
      var streak = null;
      if (o.mode === 'streak') {
        var st2 = await TT.Profile.recordStreak(outcome === 'win');
        streak = {
          reward: outcome === 'win'
            ? st2.current + ' 連勝中' + (st2.newBest ? '　自己最高を更新！' : '')
            : (st2.brokeAt > 0
                ? st2.brokeAt + ' 連勝でストップ。最高記録は ' + st2.best + ' 連勝です。'
                : '連勝は 0 のままです。'),
          onNext: outcome === 'win' ? function () { App.startStreak(); } : null,
          nextLabel: '次の相手へ',
          onAgain: outcome === 'win' ? null : o.again,
          againLabel: 'もう一度'
        };
      }

      /* --- タワーの進捗（Ver.3.0） --- */
      var tower = null;
      if (o.mode === 'tower') {
        var adv = outcome === 'win'
          ? await TT.Profile.clearTowerFloor(o.towerFloor)
          : { advanced: false, allClear: false };
        var nextFloor = o.towerFloor + 1;
        tower = {
          reward: outcome !== 'win' ? 'この階はいつでも挑み直せます。'
            : adv.allClear ? 'タワー制覇！　全 ' + TT.Tower.TOP_FLOOR + ' 階を登りきりました。'
            : adv.advanced ? nextFloor + 'F が開きました。'
            : 'この階はすでに突破済みです。',
          onNext: (outcome === 'win' && adv.advanced && !adv.allClear)
            ? function () { App.startTower(nextFloor); } : null,
          nextLabel: nextFloor + 'F へ進む',
          onAgain: (outcome === 'win' && adv.advanced && !adv.allClear) ? null : o.again,
          againLabel: outcome === 'win' ? 'もう一度挑む' : '再挑戦'
        };
      }

      UI.showResult({
        outcome: outcome,
        reason: result.reason || '',
        score: score,
        ratingDelta: o.mode === 'ranked' ? rec.ratingDelta : null,
        protectedLoss: o.mode === 'ranked' && rec.protectedLoss,
        exp: (expGain && expGain.amount) ? expGain : null,
        pass: passGain && passGain.gained ? passGain : null,
        note: chaos ? 'カオスマッチの結果は、勝敗にもミッションにも記録されません。' : null,
        boss: boss && boss.amount ? boss : null,
        ratingAfter: TT.Profile.data.rating,
        rankLabel: o.mode === 'ranked'
          ? TT.rankLabel(TT.Profile.data.rating, TT.Profile.data.bestMasterPosition) : null,
        reward: (tower || streak || {}).reward || null,
        onAgain: tourney ? null : (tower || streak) ? (tower || streak).onAgain : o.again,
        againLabel: (tower || streak || {}).againLabel || null,
        onNext: (tower || streak || {}).onNext || null,
        nextLabel: (tower || streak || {}).nextLabel || null,
        homeLabel: tourney ? '大会へ' : tower ? 'タワーへ' : streak ? '連勝モードへ'
          : backScreen === 'shared' ? 'みんなのデッキへ'
          : backScreen === 'boss' ? 'ボスバトルへ'
          : backScreen === 'chaos' ? 'カオスマッチへ' : 'ホームへ',
        onHome: function () {
          if (tourney) return App.openTournament(tourney.id);
          App.show(backScreen);
        }
      });
      if (tourney) this.openTournament(tourney.id); else this.show(backScreen);
    }
  };

  global.App = App;
  window.addEventListener('DOMContentLoaded', function () {
    App.boot().catch(function (e) {
      console.error(e);
      $('boot-msg').textContent = '起動に失敗しました: ' + e.message;
    });
  });

})(typeof window !== 'undefined' ? window : globalThis);
