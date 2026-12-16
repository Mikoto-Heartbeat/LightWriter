'use strict';

/**
 * 表現データベース（STEP3）
 *
 * data/expressions.json を読みこみ、扱いやすい形に整える。
 * JSON はテーマ（topic）ごとにまとめて書いてあるので、
 * ここで 1 件ずつの「表現レコード」に平らにならす。
 *
 * レコードの形:
 *   { id: '雨-聴覚-1', topic: '雨', category: '聴覚', text: '雨粒が屋根を叩く音が…。' }
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_PATH = path.join(__dirname, '..', '..', 'data', 'expressions.json');

/**
 * JSON の中身をチェックして、表現データベースを組み立てる
 * @param {object} raw JSON.parse した中身
 */
function buildDatabase(raw) {
  if (!raw || !Array.isArray(raw.categories) || !Array.isArray(raw.topics)) {
    throw new Error('表現データベースの形式が正しくありません');
  }

  const categories = raw.categories.filter((c) => typeof c === 'string');
  const topics = [];
  const records = [];

  for (const t of raw.topics) {
    if (!t || typeof t.topic !== 'string' || !Array.isArray(t.keywords)) continue;

    const keywords = t.keywords.filter((k) => typeof k === 'string' && k.length > 0);
    const defaultCategory = categories.includes(t.defaultCategory) ? t.defaultCategory : categories[0];
    topics.push({ topic: t.topic, keywords, defaultCategory });

    const expressions = t.expressions || {};
    for (const category of categories) {
      const list = Array.isArray(expressions[category]) ? expressions[category] : [];
      list.forEach((text, index) => {
        if (typeof text !== 'string' || text.length === 0) return;
        records.push({ id: `${t.topic}-${category}-${index + 1}`, topic: t.topic, category, text });
      });
    }
  }

  return {
    categories,
    topics,
    records,
    /** テーマとカテゴリーで表現をしぼりこむ */
    find(topic, category) {
      return records.filter((r) => r.topic === topic && (category === undefined || r.category === category));
    },
  };
}

/**
 * ファイルから表現データベースを読みこむ
 * @param {string} [filePath]
 */
function loadDatabase(filePath = DEFAULT_PATH) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return buildDatabase(raw);
}

module.exports = { loadDatabase, buildDatabase, DEFAULT_PATH };
