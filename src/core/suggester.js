'use strict';

/**
 * 候補づくり（STEP4 → STEP5 へ渡すデータ）
 *
 * 読み取った結果をもとに、表現データベースから
 *   - replacements（言い換え）: 同じテーマ・同じカテゴリーの表現
 *   - additions（要素の追加）  : 同じテーマで「別のカテゴリー」の表現
 *     例）雨の「音」を書いた → 雨の「匂い」「肌ざわり」を足す提案
 * を選び出す。
 */

const { analyze } = require('./analyzer');

const DEFAULT_MAX = 3;

// 「要素の追加」で優先して提案するカテゴリーの順番
// 書き手が見落としやすい五感（匂い・肌ざわり）を先に出す
const ADDITION_ORDER = ['嗅覚', '触覚', '視覚', '聴覚', '味覚', '感情', '情景'];

/**
 * @param {string} sentence 判定する一文
 * @param {object} db loadDatabase() で読みこんだデータベース
 * @param {{ maxReplacements?: number, maxAdditions?: number }} [options]
 */
function suggest(sentence, db, options = {}) {
  const maxReplacements = clampCount(options.maxReplacements);
  const maxAdditions = clampCount(options.maxAdditions);
  const analysis = analyze(sentence, db);

  const result = { analysis, replacements: [], additions: [] };
  if (analysis.topics.length === 0) return result;

  const mainTopic = analysis.topics[0].topic;
  const category = analysis.category;
  const original = normalize(sentence);

  // 言い換え：同じテーマ・同じカテゴリー（書いた文とまったく同じものは除く）
  result.replacements = db
    .find(mainTopic, category)
    .filter((r) => normalize(r.text) !== original)
    .slice(0, maxReplacements);

  // 要素の追加：同じテーマで、ほかのカテゴリーから 1 件ずつ順番に選ぶ
  const others = [
    ...ADDITION_ORDER.filter((c) => db.categories.includes(c)),
    ...db.categories.filter((c) => !ADDITION_ORDER.includes(c)),
  ].filter((c) => c !== category);
  const additions = [];
  for (const c of others) {
    if (additions.length >= maxAdditions) break;
    const first = db.find(mainTopic, c)[0];
    if (first) additions.push(first);
  }

  // 2 つめのテーマがあれば、そこからも 1 件まぜる（例：雨＋悲しみ）
  if (analysis.topics.length > 1 && additions.length > 1) {
    const second = db.find(analysis.topics[1].topic, category)[0] || db.find(analysis.topics[1].topic)[0];
    if (second) additions[additions.length - 1] = second;
  }
  result.additions = additions;

  return result;
}

function clampCount(value) {
  const n = Number.isInteger(value) ? value : DEFAULT_MAX;
  return Math.min(Math.max(n, 1), 10);
}

function normalize(text) {
  return String(text).replace(/\s/g, '');
}

module.exports = { suggest };
