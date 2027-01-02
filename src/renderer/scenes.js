'use strict';

/**
 * 本文の中に、場面の区切り（細い線と小さな花）と、読者の感情の色の帯を描く
 * 見せるだけで、原稿の文字は 1 文字も変えない。ものさしの層に重ねるので、本文と一緒にスクロールする。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterScenes = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const BLEND = 90; // 色が入れ替わる長さの半分（px）

  /**
   * 色の帯の「どの高さで、どの感情か」。場面の中は同じ色で、境目の前後だけなめらかに変わる
   * @param {number[]} edges 場面の上の端と、最後の場面の下の端（場面の数 + 1 個）
   * @param {number[]} scores 場面ごとの感情 -1（冷たい）〜 1（暖かい）
   * @returns {{ at: number, score: number }[]}
   */
  function bandStops(edges, scores) {
    const stops = [];
    scores.forEach((score, i) => {
      const half = (edges[i + 1] - edges[i]) / 2;
      const blend = Math.min(BLEND, half); // 短い場面でも、真ん中ではその場面の色になる
      stops.push({ at: i === 0 ? edges[0] : edges[i] + blend, score });
      stops.push({ at: i === scores.length - 1 ? edges[i + 1] : edges[i + 1] - blend, score });
    });
    return stops;
  }

  /** 真ん中の色に、暖かい色か冷たい色を、強さのぶんだけ混ぜる */
  const colorOf = (score) => `color-mix(in oklab, var(--feel-${score < 0 ? 'cold' : 'warm'}) ${Math.round(Math.abs(score) * 100)}%, var(--feel-calm))`;

  /** @param {HTMLElement} layer ものさしの層 */
  function createScenes(layer, ruler) {
    const holder = document.createElement('div');
    holder.className = 'scene-layer';
    layer.append(holder);

    /**
     * @param {{ n: number, at: number, blank: boolean }[]} breaks 場面が変わる所
     * @param {{ at: number, score: number }[]} bands 読者の感情。空なら帯を出さない
     */
    function draw({ breaks, bands }, textLength, lineHeight) {
      const topOf = ({ at, blank }) => ruler.lineTop(at, lineHeight) + (blank ? lineHeight / 2 : 0);
      const nodes = breaks.map((place) => {
        const line = document.createElement('div');
        line.className = place.blank ? 'scene-break' : 'scene-break tight'; // 空行がなければ、花を小さくして行の間に入れる
        line.style.top = `${topOf(place)}px`;
        line.append(document.createElement('i')); // 小さな花
        return line;
      });
      if (bands.length > 0) {
        const edges = [0, ...bands.slice(1).map(topOf), ruler.lineTop(textLength, lineHeight) + lineHeight];
        const stops = bandStops(edges, bands.map((band) => band.score));
        const band = document.createElement('div');
        band.className = 'feel-band';
        band.style.height = `${edges[edges.length - 1]}px`;
        band.style.backgroundImage = `linear-gradient(${stops.map((s) => `${colorOf(s.score)} ${s.at}px`).join(', ')})`;
        nodes.push(band);
      }
      holder.replaceChildren(...nodes);
    }

    return { draw };
  }

  return { bandStops, createScenes };
});
