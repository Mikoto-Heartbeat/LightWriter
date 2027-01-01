'use strict';

/**
 * ものさし（依頼3）
 *
 * 本文と同じ文字組みの、文字が見えない層。改行ごとに 1 つの箱に分けて文章を写し、
 * 「カーソルのある折り返し行」がどの高さにあるかを測る。
 * 書きかわった行の箱だけを直すので、10 万字の原稿でも重くならない。
 * 探した言葉に色を付ける場所としても使う。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterRuler = api;
})(typeof self !== 'undefined' ? self : this, () => {
  /** 前と後ろの同じ行を除いて、書きかわった所だけを返す */
  function changedLines(before, after) {
    const max = Math.min(before.length, after.length);
    let from = 0;
    while (from < max && before[from] === after[from]) from++;
    let tail = 0;
    while (tail < max - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
    return { from, removed: before.length - tail - from, added: after.slice(from, after.length - tail) };
  }

  function createRuler(element) {
    let lines = [];
    let boxes = [];

    function makeBox(line) {
      const box = document.createElement('div');
      // 空の行にも高さがいるので、幅のない文字を置く
      box.append(document.createTextNode(line === '' ? '\u200b' : line));
      return box;
    }

    function update(text) {
      const next = text.split('\n');
      const { from, removed, added } = changedLines(lines, next);
      if (removed > 0 || added.length > 0) {
        for (const box of boxes.slice(from, from + removed)) box.remove();
        const fresh = added.map(makeBox);
        const following = boxes.slice(from + removed);
        element.insertBefore(fragmentOf(fresh), following[0] || null);
        boxes = [...boxes.slice(0, from), ...fresh, ...following];
      }
      lines = next;
    }

    function fragmentOf(nodes) {
      const fragment = document.createDocumentFragment();
      fragment.append(...nodes);
      return fragment;
    }

    /** 文章の先頭から数えた位置を、「何番めの箱の、何文字め」に直す */
    function locate(offset) {
      let rest = offset;
      let index = 0;
      while (index < lines.length - 1 && rest > lines[index].length) {
        rest -= lines[index].length + 1;
        index++;
      }
      return { index, column: Math.min(rest, lines[index].length) };
    }

    /** その位置がある折り返し行の上の端（最初の行を 0 とする） */
    function lineTop(offset, lineHeight) {
      const { index, column } = locate(offset);
      const box = boxes[index];
      const top = box.offsetTop - boxes[0].offsetTop;
      const { length } = lines[index];
      if (length === 0) return top;
      // カーソルのすぐ右の文字（行の最後なら、すぐ左の文字）で、どの折り返し行かを決める
      const range = document.createRange();
      const start = column < length ? column : length - 1;
      range.setStart(box.firstChild, start);
      range.setEnd(box.firstChild, start + 1);
      const rects = range.getClientRects();
      if (rects.length === 0) return top;
      const rect = rects[rects.length - 1];
      const middle = (rect.top + rect.bottom) / 2 - box.getBoundingClientRect().top;
      return top + Math.max(0, Math.floor(middle / lineHeight)) * lineHeight;
    }

    /** lineTop の逆：その高さに見えている文字の位置 */
    function offsetAt(top, lineHeight) {
      let low = 0;
      let high = lines.reduce((sum, line) => sum + line.length + 1, -1);
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (lineTop(middle, lineHeight) <= top) low = middle;
        else high = middle - 1;
      }
      return low;
    }

    /** 改行をまたがない、短い言葉の範囲（色を付けるために使う） */
    function rangesOf(starts, length) {
      const ranges = [];
      let index = 0;
      let lineStart = 0;
      for (const start of starts) { // starts は小さい順
        while (index < lines.length - 1 && start > lineStart + lines[index].length) {
          lineStart += lines[index].length + 1;
          index++;
        }
        const column = start - lineStart;
        if (column + length > lines[index].length) continue;
        const range = document.createRange();
        range.setStart(boxes[index].firstChild, column);
        range.setEnd(boxes[index].firstChild, column + length);
        ranges.push(range);
      }
      return ranges;
    }

    /** 改行をまたいでもよい範囲 { a, b }（印の線を引くために使う） */
    function rangesBetween(places) {
      const starts = [];
      let at = 0;
      for (const line of lines) {
        starts.push(at);
        at += line.length + 1;
      }
      const pointAt = (offset) => {
        let low = 0;
        let high = starts.length - 1;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (starts[middle] <= offset) low = middle;
          else high = middle - 1;
        }
        return [boxes[low].firstChild, Math.min(offset - starts[low], lines[low].length)];
      };
      return places.map(({ a, b }) => {
        const range = document.createRange();
        range.setStart(...pointAt(a));
        range.setEnd(...pointAt(b));
        return range;
      });
    }

    return { update, lineTop, offsetAt, rangesOf, rangesBetween };
  }

  return { changedLines, createRuler };
});
