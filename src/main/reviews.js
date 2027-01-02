'use strict';

/**
 * 物語の見直しの記録（印と返事）を、作品ごとに保存する
 *
 * 原稿の .txt には何も書きこまず、アプリ用フォルダーの reviews/作品の番号.json に置く。
 */

const nodeFs = require('fs');
const path = require('path');
const { cleanReview } = require('../renderer/review-state');
const { writeAtomic } = require('./atomic');

const ID_RE = /^[0-9a-f-]{36}$/;
const MAX_LENGTH = 20_000_000;

/** @param {{ dataDir: string, hasWork: (id: string) => boolean }} options hasWork：その番号の作品が本当にあるか */
function createReviewStore({ dataDir, hasWork, now = Date.now, fs = nodeFs }) {
  function fileOf(id) {
    if (typeof id !== 'string' || !ID_RE.test(id) || !hasWork(id)) throw new Error('その作品の見直しの記録はありません');
    return path.join(dataDir, 'reviews', `${id}.json`);
  }

  /** @returns {{ review: object, broken: boolean }} broken：こわれていたので、脇によけて空から始める */
  function load(id) {
    const file = fileOf(id);
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { review: cleanReview(null), broken: false };
      throw err;
    }
    try {
      return { review: cleanReview(JSON.parse(raw)), broken: false };
    } catch {
      fs.renameSync(file, `${file}.broken-${now()}`);
      return { review: cleanReview(null), broken: true };
    }
  }

  function save(id, json) {
    const file = fileOf(id);
    if (typeof json !== 'string' || json.length > MAX_LENGTH) throw new Error('見直しの記録が大きすぎます');
    writeAtomic(file, JSON.stringify(cleanReview(JSON.parse(json))), fs);
  }

  return { load, save };
}

module.exports = { createReviewStore };
