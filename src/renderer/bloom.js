'use strict';

/**
 * 文字数で咲く花（提案F）の計算
 *
 * 画面（renderer.js）と自動テストの両方から使えるように、
 * ここには「何輪咲くか」「どこに咲くか」の計算だけを置いている。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterBloom = api;
})(typeof self !== 'undefined' ? self : this, () => {
  // 設定で選べる区切り（0 は「咲かせない」）
  const BLOOM_STEPS = Object.freeze([0, 500, 1000, 2000, 5000]);
  // 画面に並べる花の数の上限（それ以上は数字で表示）
  const MAX_VISIBLE = 12;

  /** 文字数（空白を数えない）から、咲いている花の数を出す */
  function countBlooms(chars, every) {
    if (!BLOOM_STEPS.includes(every) || every === 0) return 0;
    const n = Number(chars);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.floor(n / every);
  }

  /**
   * 前に見た花の数と今の花の数から、新しく咲かせる花を決める。
   * 文字を消して減ったあとにまた書き足しても、一度お祝いした区切りではもう一度お祝いしない。
   * @returns {{ celebrate: boolean, best: number }}
   */
  function nextBloomState(best, count) {
    if (count > best) return { celebrate: true, best: count };
    return { celebrate: false, best };
  }

  // 花を置く場所（右下の角から、花束のように広がっていく順番）
  // x, y は花束の箱（160×130）の中の位置、r は花の大きさ、rot は向き
  const SLOTS = Object.freeze([
    { x: 118, y: 96, r: 20, rot: 8 },
    { x: 86, y: 104, r: 16, rot: -18 },
    { x: 132, y: 62, r: 15, rot: 30 },
    { x: 96, y: 72, r: 18, rot: -4 },
    { x: 58, y: 110, r: 13, rot: 40 },
    { x: 140, y: 30, r: 12, rot: -25 },
    { x: 66, y: 80, r: 14, rot: 15 },
    { x: 108, y: 40, r: 13, rot: 50 },
    { x: 34, y: 112, r: 11, rot: -35 },
    { x: 78, y: 50, r: 11, rot: 22 },
    { x: 42, y: 88, r: 10, rot: -10 },
    { x: 122, y: 12, r: 10, rot: 35 },
  ]);

  function bloomSlots(count) {
    return SLOTS.slice(0, Math.min(Math.max(0, count), MAX_VISIBLE));
  }

  return { BLOOM_STEPS, MAX_VISIBLE, countBlooms, nextBloomState, bloomSlots };
});
