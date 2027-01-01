'use strict';

/**
 * 探す・置き換えるの計算（依頼3）
 * 記号も特別あつかいせず、入力された文字をそのまま探す。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterSearch = api;
})(typeof self !== 'undefined' ? self : this, () => {
  /** 見つかった場所（文章の先頭から数えた位置）を小さい順に返す */
  function findAll(text, query) {
    const found = [];
    if (!query) return found;
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) found.push(at);
    return found;
  }

  /** from から後ろで、いちばん近いものの番号。なければ最初に戻る */
  function nearestMatch(matches, from) {
    if (matches.length === 0) return -1;
    const index = matches.findIndex((at) => at >= from);
    return index >= 0 ? index : 0;
  }

  /** 次（1）や前（-1）の番号。端まで行ったら反対の端に回る */
  function stepMatch(count, index, step) {
    return count === 0 ? -1 : (index + step + count) % count;
  }

  /** すべて置き換えるときの「書きかえる範囲」と「新しい文章」。1 回の「元に戻す」で戻せるように 1 つにまとめる */
  function replaceMatches(text, matches, query, replacement) {
    if (matches.length === 0) return null;
    const start = matches[0];
    const end = matches[matches.length - 1] + query.length;
    let out = '';
    let at = start;
    for (const match of matches) {
      out += text.slice(at, match) + replacement;
      at = match + query.length;
    }
    return { start, end, replacement: out };
  }

  return { findAll, nearestMatch, stepMatch, replaceMatches };
});
