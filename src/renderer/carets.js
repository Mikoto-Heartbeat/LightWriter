'use strict';

/** 作品ごとのカーソルの場所（依頼3）。{ 作品の番号: 文章の先頭からの文字数 } の形で覚える */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterCarets = api;
})(typeof self !== 'undefined' ? self : this, () => {
  function loadCarets(raw) {
    const carets = Object.create(null);
    let src = null;
    try {
      src = JSON.parse(raw);
    } catch { /* こわれていたら、はじめから覚え直す */ }
    if (!src || typeof src !== 'object' || Array.isArray(src)) return carets;
    for (const [id, position] of Object.entries(src)) {
      if (Number.isInteger(position) && position >= 0) carets[id] = position;
    }
    return carets;
  }

  function setCaret(carets, id, position) {
    return Object.assign(Object.create(null), carets, { [id]: position });
  }

  return { loadCarets, setCaret };
});
