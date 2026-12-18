'use strict';

// 提案E（夜空／明るい紙）と提案F（文字数で咲く花）のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitize } = require('../src/main/settings');
const { countBlooms, nextBloomState, bloomSlots, MAX_VISIBLE } = require('../src/renderer/bloom');

test('画面の色は「夜空」と「明るい紙」だけ選べる', () => {
  assert.equal(sanitize({}).theme, 'night');
  assert.equal(sanitize({ theme: 'paper' }).theme, 'paper');
  assert.equal(sanitize({ theme: '<script>' }).theme, 'night');
});

test('花の区切りは決められた数だけ選べる（0 は咲かせない）', () => {
  assert.equal(sanitize({}).bloomEvery, 1000);
  assert.equal(sanitize({ bloomEvery: '500' }).bloomEvery, 500);
  assert.equal(sanitize({ bloomEvery: 0 }).bloomEvery, 0);
  assert.equal(sanitize({ bloomEvery: 7 }).bloomEvery, 1000);
  assert.equal(sanitize({ bloomEvery: -1 }).bloomEvery, 1000);
});

test('文字数から咲く花の数を数える', () => {
  assert.equal(countBlooms(999, 1000), 0);
  assert.equal(countBlooms(1000, 1000), 1);
  assert.equal(countBlooms(2999, 1000), 2);
  assert.equal(countBlooms(1500, 500), 3);
  assert.equal(countBlooms(5000, 0), 0);
  assert.equal(countBlooms(5000, 123), 0);
  assert.equal(countBlooms(NaN, 1000), 0);
});

test('一度お祝いした区切りは、消して書き直してもお祝いしない', () => {
  let state = { best: 1 };
  state = nextBloomState(state.best, 2);
  assert.deepEqual(state, { celebrate: true, best: 2 });
  state = nextBloomState(state.best, 1); // 文字を消した
  assert.deepEqual(state, { celebrate: false, best: 2 });
  state = nextBloomState(state.best, 2); // また書き足した
  assert.deepEqual(state, { celebrate: false, best: 2 });
  state = nextBloomState(state.best, 3);
  assert.equal(state.celebrate, true);
});

test('花を置く場所は上限までで、はみ出さない', () => {
  assert.equal(bloomSlots(0).length, 0);
  assert.equal(bloomSlots(3).length, 3);
  assert.equal(bloomSlots(100).length, MAX_VISIBLE);
  for (const s of bloomSlots(MAX_VISIBLE)) {
    assert.ok(s.x - s.r >= 0 && s.x + s.r <= 160, `x=${s.x}`);
    assert.ok(s.y - s.r >= 0 && s.y + s.r <= 130, `y=${s.y}`);
  }
});
