/* THE TEN — カード売買（Ver.3.5）
 *
 * 決まりごとだけを置く。読み書きも通信もしない純粋な関数で、引数を書き換えない。
 * 書き換えないのは、Firestore のトランザクションが同じ処理を何度でもやり直しうるため。
 * 引数を直接いじると、やり直しのたびに二重に引かれていく。
 *
 * 守っていること
 *   ・カードは必ず1回だけ動く。出品した時点で売り手の手元から預かる（預かり方式）。
 *     預けずに「売れたら引く」にすると、同じ1枚を何人にでも売れてしまう。
 *   ・ダイヤは増えも減りもしない。買い手が払った額が、そのまま売り手に入る。
 *   ・売り手の代金は、売り手が自分で受け取る。買い手の端末は売り手の持ち物を
 *     書き換えられない（各自が自分の持ち物だけを書く作りのため）。そこで
 *     出品に「売れた・未受取」を残し、売り手が次に開いたときに回収する。
 *   ・どのデッキも壊さない。売れるのは「どのデッキ枠にも必要ない余り」だけ。
 *   ・売買で動いたカードは「獲得」に数えない。数えると、2人で1枚を
 *     行き来させるだけでカード獲得ミッションを稼げてしまう。
 */
(function (global) {
  'use strict';
  var TT = global.TT;

  var PRICE_MIN = 1;
  var PRICE_MAX = 9999;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  /**
   * 持ち物からカードを1枚取り除く（獲得数の記録には触れない）。
   * 0 になってもキーは消さずに 0 を書く。持ち物の保存は Firestore の
   * merge で行っていて、merge は入れ子の項目を消さない。キーを消すと
   * 「消した」ことがサーバーに伝わらず、売ったカードが読み込み直すと戻ってくる。
   */
  function takeCard(d, cardId, rarity) {
    d.cards[cardId] = Math.max(0, (d.cards[cardId] || 0) - 1);
    var r = d.cardsByRarity[cardId] || (d.cardsByRarity[cardId] = {});
    r[rarity] = Math.max(0, (r[rarity] || 0) - 1);
  }

  /** 持ち物にカードを1枚加える（獲得数・デイリーの記録には触れない） */
  function giveCard(d, cardId, rarity) {
    d.cards[cardId] = (d.cards[cardId] || 0) + 1;
    var r = d.cardsByRarity[cardId] || (d.cardsByRarity[cardId] = {});
    r[rarity] = (r[rarity] || 0) + 1;
  }

  /** いずれかのデッキ枠でそのカードを最も多く使っている枚数 */
  function maxInDecks(d, cardId) {
    var most = 0;
    Object.keys(d.decks || {}).forEach(function (k) {
      var deck = d.decks[k];
      if (!Array.isArray(deck)) return;
      var n = deck.filter(function (id) { return id === cardId; }).length;
      if (n > most) most = n;
    });
    return most;
  }

  /**
   * そのレア度で売りに出せる枚数。
   * デッキは枠ごとに独立して同じ持ち物から組むので、守るべきは
   * 「最も多く使っている1枠」の枚数。それを残した余りだけが売れる。
   */
  function sellable(d, cardId, rarity) {
    if (!TT.CARDS[cardId] || TT.isRetiredCard(cardId)) return 0;
    var atRarity = ((d.cardsByRarity || {})[cardId] || {})[rarity] || 0;
    var spare = ((d.cards || {})[cardId] || 0) - maxInDecks(d, cardId);
    return Math.max(0, Math.min(atRarity, spare));
  }

  function checkPrice(price) {
    if (typeof price !== 'number' || !isFinite(price) || Math.floor(price) !== price) {
      return '値段は整数で入れてください';
    }
    if (price < PRICE_MIN || price > PRICE_MAX) {
      return '値段は ◆' + PRICE_MIN + '〜◆' + PRICE_MAX + ' の範囲で入れてください';
    }
    return null;
  }

  /** 出品する。カードはこの時点で売り手の手元から預かる。 */
  function list(data, o, now) {
    if (TT.isRetiredCard(o.cardId)) throw new Error('配布を終了したカードは出品できません');
    var bad = checkPrice(o.price);
    if (bad) throw new Error(bad);
    if (sellable(data, o.cardId, o.rarity) < 1) {
      throw new Error('出品できる余りがありません（デッキで使っている分は売れません）');
    }
    var d = clone(data);
    takeCard(d, o.cardId, o.rarity);
    return {
      data: d,
      listing: {
        id: o.id, sellerUid: o.sellerUid, sellerName: o.sellerName,
        cardId: o.cardId, rarity: o.rarity, price: o.price,
        status: 'open', createdAt: now,
        buyerUid: null, buyerName: null, soldAt: null, paid: false
      }
    };
  }

  /** 取り下げる。預けていたカードを売り手に返す。 */
  function cancel(data, listing, uid) {
    if (listing.sellerUid !== uid) throw new Error('自分の出品ではありません');
    if (listing.status !== 'open') throw new Error('この出品はもう取り下げられません');
    var d = clone(data), l = clone(listing);
    giveCard(d, l.cardId, l.rarity);
    l.status = 'cancelled';
    return { data: d, listing: l };
  }

  /** 買う。代金は出品に「未受取」として残り、売り手が後で回収する。 */
  function buy(data, listing, buyer, now) {
    if (listing.status !== 'open') throw new Error('この出品はもう売れてしまいました');
    if (listing.sellerUid === buyer.uid) throw new Error('自分の出品は買えません');
    if ((data.diamonds || 0) < listing.price) throw new Error('ダイヤが足りません');
    var d = clone(data), l = clone(listing);
    d.diamonds -= l.price;
    giveCard(d, l.cardId, l.rarity);
    l.status = 'sold';
    l.buyerUid = buyer.uid;
    l.buyerName = buyer.name;
    l.soldAt = now;
    return { data: d, listing: l };
  }

  /** 売れた代金を受け取る。受け取り済みは二度と数えない。 */
  function collect(data, listings, uid) {
    var d = clone(data), out = [], total = 0;
    listings.forEach(function (listing) {
      if (listing.sellerUid !== uid || listing.status !== 'sold' || listing.paid) return;
      var l = clone(listing);
      l.paid = true;
      d.diamonds = (d.diamonds || 0) + l.price;
      total += l.price;
      out.push(l);
    });
    return { data: d, paid: out, total: total };
  }

  TT.Market = {
    PRICE_MIN: PRICE_MIN,
    PRICE_MAX: PRICE_MAX,
    sellable: sellable,
    checkPrice: checkPrice,
    list: list,
    cancel: cancel,
    buy: buy,
    collect: collect
  };

})(typeof window !== 'undefined' ? window : globalThis);
