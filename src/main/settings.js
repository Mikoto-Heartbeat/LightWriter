'use strict';

/**
 * 設定の読み書き（STEP6）
 *
 * 設定はパソコンの「アプリ用フォルダー」に settings.json として保存する。
 * 読みこむときも保存するときも、値が正しいかを必ずチェックする（安全のため）。
 */

const fs = require('fs');
const path = require('path');

const DEFAULTS = Object.freeze({
  // 'auto'  : 「。」を打ったら自動で候補を出す
  // 'manual': Ctrl+Enter（Mac は Cmd+Enter）を押したときだけ候補を出す
  triggerMode: 'auto',
  // 1 つの段に出す候補の数
  maxCandidates: 3,
  // エディターの文字の大きさ
  fontSize: 18,
});

/** 受け取った値をチェックし、おかしな値は初期値に戻す */
function sanitize(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    triggerMode: src.triggerMode === 'manual' ? 'manual' : 'auto',
    maxCandidates: clampInt(src.maxCandidates, 1, 6, DEFAULTS.maxCandidates),
    fontSize: clampInt(src.fontSize, 12, 32, DEFAULTS.fontSize),
  };
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.round(n), min), max);
}

function createSettingsStore(dir) {
  const file = path.join(dir, 'settings.json');

  function load() {
    try {
      return sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      return { ...DEFAULTS };
    }
  }

  function save(next) {
    const clean = sanitize(next);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(clean, null, 2), 'utf8');
    return clean;
  }

  return { load, save };
}

module.exports = { createSettingsStore, sanitize, DEFAULTS };
