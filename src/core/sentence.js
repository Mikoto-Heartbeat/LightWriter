'use strict';

/**
 * 文の取り出し（STEP2）
 *
 * エディターの「カーソルより前の文章」を受け取り、
 * いちばん最後の一文と、その文が文章のどこにあるか（開始位置・終了位置）を返す。
 */

// 文の終わりとみなす記号
const TERMINATORS = ['。', '！', '？', '!', '?'];
// 文の終わり記号のあとに続いてもよい閉じかっこ
const CLOSERS = ['」', '』', '）', ')', '”'];
// 文の頭につく開きかっこ（置き換えの範囲には含めない）
const OPENERS = ['「', '『', '（', '(', '“'];
// 文の始まりの区切りになる記号（改行・前の文の終わり）
const BOUNDARIES = ['\n', ...TERMINATORS];

/**
 * 文章の末尾が「。」などで終わっているか（閉じかっこは無視して判定）
 * @param {string} text
 * @returns {boolean}
 */
function endsWithTerminator(text) {
  let i = text.length - 1;
  while (i >= 0 && CLOSERS.includes(text[i])) i -= 1;
  return i >= 0 && TERMINATORS.includes(text[i]);
}

/**
 * カーソルより前の文章から、最後の一文を取り出す
 * @param {string} textBeforeCursor
 * @returns {{ sentence: string, start: number, end: number } | null}
 *   start/end は textBeforeCursor の中での位置（end は含まない）。
 *   文のまわりのかっこ（「」など）は範囲に含めないので、置き換えてもかっこは残る。
 */
function extractLastSentence(textBeforeCursor) {
  if (typeof textBeforeCursor !== 'string' || textBeforeCursor.length === 0) {
    return null;
  }

  // 末尾の閉じかっこは範囲から外す
  let end = textBeforeCursor.length;
  while (end > 0 && CLOSERS.includes(textBeforeCursor[end - 1])) end -= 1;

  // 終わり記号を飛ばして、本文の最後の位置を探す
  let i = end - 1;
  while (i >= 0 && TERMINATORS.includes(textBeforeCursor[i])) i -= 1;

  // そこから前へさかのぼり、前の文の終わり・改行を見つける
  let start = i;
  while (start >= 0 && !BOUNDARIES.includes(textBeforeCursor[start])) start -= 1;
  start += 1;

  // 前の文の閉じかっこ・先頭の空白（全角も）・開きかっこは新しい文に含めない
  while (
    start < end &&
    (CLOSERS.includes(textBeforeCursor[start]) ||
      OPENERS.includes(textBeforeCursor[start]) ||
      /\s/.test(textBeforeCursor[start]))
  ) {
    start += 1;
  }

  // 終わり記号より前に本文が 1 文字もなければ、文とはみなさない
  if (start > i) return null;

  const sentence = textBeforeCursor.slice(start, end);

  return { sentence, start, end };
}

/**
 * カーソルが会話文（「」『』）の中、または会話文を閉じたすぐあとにあるか
 * 閉じ忘れがあっても次の段落まで影響しないように、今の段落だけを見る
 * @param {string} textBeforeCursor
 */
function isInDialogue(textBeforeCursor) {
  const paragraph = String(textBeforeCursor).split('\n').pop().replace(/[」』）)”]+$/, '');
  let depth = 0;
  for (const ch of paragraph) {
    if (ch === '「' || ch === '『') depth += 1;
    else if ((ch === '」' || ch === '』') && depth > 0) depth -= 1;
  }
  return depth > 0;
}

module.exports = { extractLastSentence, isInDialogue, endsWithTerminator, TERMINATORS };
