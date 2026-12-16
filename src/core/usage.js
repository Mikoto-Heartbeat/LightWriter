'use strict';

/**
 * 使用済みの表現を見つける（調整段階 STEP5）
 *
 * 「今の文章の中に、そのまま入っている表現」を使用済みとみなす。
 * 文章から消したり書きかえたりすれば、自動で「未使用」に戻る。
 * 記録を別に保存しないので、作品（文章）ごとに自然に分かれる。
 *
 * @param {string} fullText 文章全体
 * @param {{ records: Array<{ id: string, text: string }> }} db
 * @returns {Set<string>} 使用済みの表現の id
 */
function findUsedIds(fullText, db) {
  const used = new Set();
  if (typeof fullText !== 'string' || fullText.length === 0) return used;
  for (const r of db.records) {
    if (fullText.includes(r.text)) used.add(r.id);
  }
  return used;
}

module.exports = { findUsedIds };
