'use strict';

/**
 * 登場人物の名前（依頼2）
 *
 * 「千秋」の「秋」や「美月」の「月」で季節や夜の候補が出ないように、
 * 作品ごとに登録した名前をテーマ探しから外す。ここでは入力された名前を整える。
 */

const MAX_NAMES = 200;
const MAX_NAME_LENGTH = 20;

/** 読点・カンマ・空白・改行・中黒で区切り、「山田 千秋」は「山田」と「千秋」の 2 つとして覚える */
function cleanNames(input) {
  const list = Array.isArray(input) ? input : [input];
  const names = list
    .filter((item) => typeof item === 'string')
    .flatMap((item) => item.normalize('NFC').split(/[、,，・\s]+/))
    .filter((name) => name && name.length <= MAX_NAME_LENGTH);
  return [...new Set(names)].slice(0, MAX_NAMES);
}

module.exports = { cleanNames };
