'use strict';

/**
 * 読者の感情の起伏の目安
 * 本文にある言葉だけを手がかりに、暖かい（喜び、安らぎ、愛しさ）か、冷たい（不安、怖さ、怒り、悲しみ、痛み）かを数える。
 * 正解ではなく目安。手がかりがないときは無理に決めず、真ん中（ふつう）にする。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterFeelings = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const WARM = [
    '笑', 'ほほえ', '喜[びぶんば]', '嬉し', 'うれし', '楽し', '歓声', '憧れ', 'ときめ', '胸が高鳴', '抱きし', '恋し', '愛し', '愛お', 'いとおし', '好きだ', '大好き',
    '[温暖]か', 'あたたか', 'ぬくも', '温もり', '優し', 'やさし', '安堵', '安心', '安らぎ', '安らか', '穏やか', 'ほっと', '(?<!不)幸せ', '懐かし', 'なつかし', 'ありがと', '感謝', '救われ', '希望', '輝', '和ら',
  ];
  const COLD = [
    '泣', '涙', '悲し', 'かなし', '哀し', '寂し', '淋し', 'さびし', 'さみし', '孤独', '独りぼっち', 'ひとりぼっち', '一人きり', '独りきり', '失[っいうくわ]', '(?<!必)死[ぬんな]', '(?<!必)死に', '逝', '亡く', '別れ', '諦め', 'あきらめ',
    '絶望', '後悔', '悔や', '悔し', '暗い', '暗闇', '闇', '疲れ', '溜め?息', 'ため息', '俯', 'うつむ', '虚し', 'むなし', '空っぽ', '苦し', '辛[いくか]', 'つら[いくか]', '痛[いくかみむ]', '凍え', '冷た', '届かな', '戻れな', '無力', '弱さ', '惨め', 'みじめ',
    '不安', '心細', '不幸', '怖', 'こわ[いくか]', '恐[いくかれろ]', '怯え', '震え', '悲鳴', '叫', '怒', '憎', '睨', '苛立', 'いらだ', '殴', '襲', '危な', '焦[りっる]', '逃げ', '息を[呑のむ飲]',
  ];
  const CUE = new RegExp(`(${WARM.join('|')})|(${COLD.join('|')})`, 'g');
  /** 「怖くない」「泣かなかった」のように、すぐあとで打ち消している */
  const DENIED = /^[ぁ-ん]{0,3}?(?:ない|なか[っろ]|なく[てはも、。])/;

  /**
   * @param {string} text ひとつの場面
   * @param {string[]} names 登場人物の名前（「笑子」の「笑」などを数えないため）
   * @returns {{ score: number, words: string[] }} score は -1（冷たい）〜 1（暖かい）
   */
  function feelingOf(text, names = []) {
    const plain = names.reduce((rest, name) => (name ? rest.split(name).join('＿') : rest), text);
    let warm = 0;
    let cold = 0;
    const words = new Set();
    for (const match of plain.matchAll(CUE)) {
      if (DENIED.test(plain.slice(match.index + match[0].length, match.index + match[0].length + 8))) continue;
      if (match[1]) warm++;
      else cold++;
      words.add(match[0]);
    }
    return { score: (warm - cold) / (warm + cold + 1), words: [...words] };
  }

  return { feelingOf };
});
