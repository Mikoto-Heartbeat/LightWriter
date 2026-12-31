'use strict';

/**
 * 設定の読み書き（STEP6）
 *
 * 設定はパソコンの「アプリ用フォルダー」に settings.json として保存する。
 * 読みこむときも保存するときも、値が正しいかを必ずチェックする（安全のため）。
 */

const fs = require('fs');
const path = require('path');
const { BLOOM_STEPS } = require('../renderer/bloom');

const DEFAULTS = Object.freeze({
  // 'auto'  : 「。」を打ったら自動で候補を出す
  // 'manual': Ctrl+Enter（Mac は Cmd+Enter）を押したときだけ候補を出す
  triggerMode: 'auto',
  // 会話文（「」の中）でも、自動で候補を出すか
  suggestInDialogue: false,
  // 1 つの段に出す候補の数
  maxCandidates: 3,
  // エディターの文字の大きさ
  fontSize: 18,
  // 候補を入れ替えるキー。Mod は Windows の Ctrl、Mac の Cmd のこと
  reshuffleKey: 'Mod+R',
  // 今書いているジャンル。'' なら指定なし
  genre: '',
  // 画面の色：'night'（夜空）／ 'paper'（明るい紙）
  theme: 'night',
  // 何文字ごとに花が咲くか。0 なら咲かせない
  bloomEvery: 1000,
});

const THEMES = ['night', 'paper'];

const GENRES = ['ファンタジー', '人間ドラマ', 'サスペンス', 'ホラー', '鬱'];

// 入れ替えキーとして使ってよい形：[Mod+][Alt+][Shift+]英数字1文字
// 文字の入力とぶつからないよう、Mod か Alt のどちらかは必ず必要
const KEY_PATTERN = /^(Mod\+)?(Alt\+)?(Shift\+)?[A-Z0-9]$/;
// コピーや元に戻すなど、ふだんの編集で使うキーは選べないようにする
// Mod+S は「ファイルに保存」に使う
const RESERVED_KEYS = new Set(['Mod+A', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+S']);

function isValidShortcut(value) {
  return (
    typeof value === 'string' &&
    KEY_PATTERN.test(value) &&
    (value.startsWith('Mod+') || value.includes('Alt+')) &&
    !RESERVED_KEYS.has(value)
  );
}

/** 受け取った値をチェックし、おかしな値は初期値に戻す */
function sanitize(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    triggerMode: src.triggerMode === 'manual' ? 'manual' : 'auto',
    suggestInDialogue: src.suggestInDialogue === true,
    maxCandidates: clampInt(src.maxCandidates, 1, 6, DEFAULTS.maxCandidates),
    fontSize: clampInt(src.fontSize, 12, 32, DEFAULTS.fontSize),
    reshuffleKey: isValidShortcut(src.reshuffleKey) ? src.reshuffleKey : DEFAULTS.reshuffleKey,
    genre: GENRES.includes(src.genre) ? src.genre : '',
    theme: THEMES.includes(src.theme) ? src.theme : DEFAULTS.theme,
    bloomEvery: BLOOM_STEPS.includes(Number(src.bloomEvery)) ? Number(src.bloomEvery) : DEFAULTS.bloomEvery,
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

module.exports = { createSettingsStore, sanitize, isValidShortcut, DEFAULTS, GENRES, THEMES };
