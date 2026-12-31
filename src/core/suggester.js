'use strict';

/**
 * 候補づくり
 *
 * 読み取った結果をもとに、表現データベースから
 *   - replacements（差し替え）: 同じテーマ・同じカテゴリーの表現
 *   - additions（要素の追加）  : 同じテーマで「別のカテゴリー」の表現
 *     例）雨の「音」を書いた → 雨の「匂い」「肌ざわり」を足す提案
 * を選び出す。
 *
 * page を 1 つ進めると、別の表現に入れ替わる（Ctrl+R の入れ替え）。
 * 同じ文・同じ page なら、いつも同じ候補になる。
 */

const { analyze } = require('./analyzer');

const DEFAULT_MAX = 3;

// 「要素の追加」で優先して提案するカテゴリーの順番
// 書き手が見落としやすい五感（匂い・肌ざわり）を先に出す
const ADDITION_ORDER = ['嗅覚', '触覚', '視覚', '聴覚', '味覚', '感情', '情景'];

/**
 * @param {string} sentence 判定する一文
 * @param {object} db loadDatabase() で読みこんだデータベース
 * @param {{
 *   maxReplacements?: number,
 *   maxAdditions?: number,
 *   page?: number,              // 入れ替えた回数
 *   exclude?: Set<string>,      // 出さない表現の id（使用済み）
 *   genre?: string,             // 今書いているジャンル。その印がある表現を先に出す
 *   names?: string[],           // 登場人物の名前。テーマ探しから外す
 * }} [options]
 */
function suggest(sentence, db, options = {}) {
  const maxReplacements = clampCount(options.maxReplacements);
  const maxAdditions = clampCount(options.maxAdditions);
  const page = Number.isInteger(options.page) && options.page > 0 ? options.page : 0;
  const exclude = options.exclude instanceof Set ? options.exclude : new Set();
  const analysis = analyze(sentence, db, { names: options.names });

  const result = { analysis, replacements: [], additions: [], canShuffle: false };
  if (analysis.topics.length === 0) return result;

  const mainTopic = analysis.topics[0].topic;
  const category = analysis.category;
  const original = normalize(sentence);
  const genre = typeof options.genre === 'string' ? options.genre : '';
  // 使用済みを外し、今のジャンルの印がある表現を前に並べる（ほかの表現も後ろに残る）
  const available = (topic, c) => preferGenre(db.find(topic, c).filter((r) => !exclude.has(r.id)), genre);

  // 差し替え：同じテーマ・同じカテゴリー（書いた文とまったく同じもの・使用済みは除く）
  const replacePool = available(mainTopic, category).filter((r) => normalize(r.text) !== original);
  result.replacements = rotate(replacePool, page * maxReplacements, maxReplacements);
  if (replacePool.length > maxReplacements) result.canShuffle = true;

  // 要素の追加：同じテーマで、ほかのカテゴリーから 1 件ずつ順番に選ぶ
  const others = [
    ...ADDITION_ORDER.filter((c) => db.categories.includes(c)),
    ...db.categories.filter((c) => !ADDITION_ORDER.includes(c)),
  ].filter((c) => c !== category);

  const additions = [];
  for (const c of others) {
    if (additions.length >= maxAdditions) break;
    const pool = available(mainTopic, c);
    if (pool.length === 0) continue;
    if (pool.length > 1) result.canShuffle = true;
    additions.push(pool[page % pool.length]);
  }

  // 2 つめのテーマがあれば、そこからも 1 件まぜる（例：雨＋悲しみ）
  if (analysis.topics.length > 1 && additions.length > 1) {
    const secondTopic = analysis.topics[1].topic;
    const pool = available(secondTopic, category).length > 0
      ? available(secondTopic, category)
      : available(secondTopic);
    if (pool.length > 0) {
      if (pool.length > 1) result.canShuffle = true;
      additions[additions.length - 1] = pool[page % pool.length];
    }
  }
  result.additions = additions;

  return result;
}

/** ジャンルの印がある表現を前に、ない表現を後ろに並べかえる（それぞれの中の順番は変えない） */
function preferGenre(list, genre) {
  if (!genre) return list;
  const match = list.filter((r) => Array.isArray(r.genres) && r.genres.includes(genre));
  const rest = list.filter((r) => !(Array.isArray(r.genres) && r.genres.includes(genre)));
  return [...match, ...rest];
}

/** 配列を start の位置からぐるっと回して count 件取り出す（重複はしない） */
function rotate(list, start, count) {
  if (list.length === 0) return [];
  const n = Math.min(count, list.length);
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(list[(start + i) % list.length]);
  return out;
}

function clampCount(value) {
  const n = Number.isInteger(value) ? value : DEFAULT_MAX;
  return Math.min(Math.max(n, 1), 10);
}

function normalize(text) {
  return String(text).replace(/\s/g, '');
}

module.exports = { suggest };
