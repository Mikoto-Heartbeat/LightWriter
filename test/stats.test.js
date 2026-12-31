'use strict';

// 提案G：書いた文字数の記録のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/renderer/stats');

test('日の名前は、その日の年月日になる', () => {
  assert.equal(S.dayKey(new Date(2026, 11, 18, 23, 59)), '2026-12-18');
  assert.equal(S.dayKey(new Date(2027, 0, 1, 0, 0)), '2027-01-01');
});

test('はじめて使うとき、すでに書いてある文章は合計に入り、今日は 0 から始まる', () => {
  let st = S.loadStats(null, 5000);
  st = S.recordChars(st, '2026-12-18', 5000);
  assert.equal(S.todayChars(st, '2026-12-18'), 0);
  assert.equal(S.totalChars(st), 5000);
});

test('今日書いた分は「その日の差」で数え、消して書き直しても二重に数えない', () => {
  let st = S.loadStats(null, 100);
  st = S.recordChars(st, '2026-12-18', 100);
  st = S.recordChars(st, '2026-12-18', 400); // 300 字書いた
  assert.equal(S.todayChars(st, '2026-12-18'), 300);
  st = S.recordChars(st, '2026-12-18', 250); // 150 字消した
  st = S.recordChars(st, '2026-12-18', 400); // また書いた
  assert.equal(S.todayChars(st, '2026-12-18'), 300);
  st = S.recordChars(st, '2026-12-18', 50); // 書きはじめより減った
  assert.equal(S.todayChars(st, '2026-12-18'), 0);
});

test('日をまたぐと、今日は 0 から。合計は毎日の分を足す', () => {
  let st = S.loadStats(null, 0);
  st = S.recordChars(st, '2026-12-18', 0);
  st = S.recordChars(st, '2026-12-18', 1200);
  st = S.recordChars(st, '2026-12-19', 1200);
  st = S.recordChars(st, '2026-12-19', 2000);
  assert.equal(S.todayChars(st, '2026-12-19'), 800);
  assert.equal(S.totalChars(st), 2000);
  assert.equal(S.writingDays(st), 2);
});

test('保存した記録を読み直せる。こわれた記録やおかしな値は捨てる', () => {
  let st = S.loadStats(null, 10);
  st = S.recordChars(st, '2026-12-18', 60);
  const again = S.loadStats(JSON.stringify(st), 60);
  assert.deepEqual(again, st);
  assert.deepEqual(S.loadStats('{こわれた', 7), { version: 1, archived: 7, days: {} });
  const bad = S.loadStats({ version: 1, archived: -5, days: { '<b>': { net: 9 }, '2026-12-18': { start: 'x', net: -3 } } }, 0);
  assert.deepEqual(bad, { version: 1, archived: 0, days: { '2026-12-18': { start: 0, net: 0 } } });
});

test('とても古い日は合計にまとめて、記録がふくらみすぎない', () => {
  let st = S.loadStats(null, 0);
  let chars = 0;
  const day0 = new Date(2025, 0, 1);
  for (let i = 0; i < S.KEEP_DAYS + 10; i++) {
    const key = S.dayKey(new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + i));
    st = S.recordChars(st, key, chars);
    chars += 10;
    st = S.recordChars(st, key, chars);
  }
  assert.equal(Object.keys(st.days).length, S.KEEP_DAYS);
  assert.equal(S.totalChars(st), chars);
});

test('最近 7 日分を古い順に並べる（書いていない日は 0）', () => {
  let st = S.loadStats(null, 0);
  st = S.recordChars(st, '2026-12-16', 0);
  st = S.recordChars(st, '2026-12-16', 300);
  const days = S.recentDays(st, new Date(2026, 11, 18), 7);
  assert.equal(days.length, 7);
  assert.equal(days[0].key, '2026-12-12');
  assert.equal(days[6].key, '2026-12-18');
  assert.equal(days[4].chars, 300);
  assert.equal(days[6].chars, 0);
});

test('作品を切り替えても、今日の記録と合計は減らない（読み直しても同じ）', () => {
  const { loadStats, recordChars, rebaseChars, todayChars, totalChars } = require('../src/renderer/stats');
  const day = '2027-01-01';
  let s = recordChars(loadStats(null, 1000), day, 1000);
  s = recordChars(s, day, 1500); // 1 つめの作品で 500 字
  s = rebaseChars(s, day, 0); // 空の作品へ
  assert.equal(todayChars(s, day), 500);
  s = loadStats(JSON.stringify(s), 0);
  s = recordChars(s, day, 20);
  assert.equal(todayChars(s, day), 520);
  s = rebaseChars(s, day, 1500); // 元の作品へ戻る
  assert.equal(todayChars(s, day), 520);
  assert.equal(totalChars(s), 1520);
});
