'use strict';

// 依頼3「長い原稿の中で迷わないようにする」のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { changedLines } = require('../src/renderer/ruler');
const { findAll, nearestMatch, stepMatch, replaceMatches } = require('../src/renderer/search');
const { loadCarets, setCaret } = require('../src/renderer/carets');
const { createWindowStateStore, fitToDisplays, DEFAULT_SIZE } = require('../src/main/window-state');
const { buildMenuTemplate } = require('../src/main/menu');

// ---------- 行の位置を測る ----------
test('書きかわった行だけを見つける', () => {
  assert.deepEqual(changedLines(['a', 'b', 'c'], ['a', 'x', 'c']), { from: 1, removed: 1, added: ['x'] });
  assert.deepEqual(changedLines(['a', 'b'], ['a', 'b', 'c']), { from: 2, removed: 0, added: ['c'] });
  assert.deepEqual(changedLines(['a', 'a'], ['a']), { from: 1, removed: 1, added: [] });
  assert.deepEqual(changedLines(['a'], ['a']), { from: 1, removed: 0, added: [] });
  assert.deepEqual(changedLines([], ['']), { from: 0, removed: 0, added: [''] });
});

// ---------- 探す・置き換える ----------
test('探す：見つかった場所を、重ならないように全部返す', () => {
  assert.deepEqual(findAll('美咲と美咲。', '美咲'), [0, 3]);
  assert.deepEqual(findAll('ああああ', 'ああ'), [0, 2]);
  assert.deepEqual(findAll('a.c abc', 'a.c'), [0]); // 記号もそのままの文字として探す
  assert.deepEqual(findAll('文章', ''), []);
});

test('探す：カーソルから近い次の場所に行き、端まで行くと反対の端に回る', () => {
  assert.equal(nearestMatch([2, 10, 20], 5), 1);
  assert.equal(nearestMatch([2, 10, 20], 10), 1);
  assert.equal(nearestMatch([2, 10, 20], 21), 0);
  assert.equal(nearestMatch([], 0), -1);
  assert.equal(stepMatch(3, 2, 1), 0);
  assert.equal(stepMatch(3, 0, -1), 2);
  assert.equal(stepMatch(0, -1, 1), -1);
});

test('置き換え：変わる範囲だけを 1 回で書きかえられる形にする', () => {
  const text = '春、美咲は走る。美咲は笑う。終わり';
  const { start, end, replacement } = replaceMatches(text, findAll(text, '美咲'), '美咲', '$&千秋');
  assert.equal(text.slice(0, start) + replacement + text.slice(end), '春、$&千秋は走る。$&千秋は笑う。終わり');
  assert.equal(start, 2);
  assert.equal(replaceMatches('文', [], '無', 'x'), null);
});

// ---------- カーソルの場所 ----------
test('カーソルの場所を作品ごとに覚える。こわれた記録や、おかしな値は使わない', () => {
  let carets = setCaret(loadCarets('{こわれた'), 'A', 120);
  carets = setCaret(carets, 'B', 3);
  carets = loadCarets(JSON.stringify(carets));
  assert.equal(carets.A, 120);
  assert.equal(carets.B, 3);
  assert.deepEqual({ ...loadCarets('{"A":-1,"B":"x","C":5}') }, { C: 5 });
  assert.deepEqual({ ...loadCarets('[]') }, {});
  assert.deepEqual({ ...loadCarets(null) }, {});
});

// ---------- 窓の大きさと位置 ----------
const SCREEN = { workArea: { x: 0, y: 25, width: 1440, height: 875 } };

test('窓の大きさと位置を覚える', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-win-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createWindowStateStore(dir);
  assert.equal(store.load(), null);
  store.save({ x: 50, y: 60, width: 900, height: 700, maximized: true });
  assert.deepEqual(createWindowStateStore(dir).load(), { x: 50, y: 60, width: 900, height: 700, maximized: true });
  fs.writeFileSync(path.join(dir, 'window.json'), '{"x":"a"}');
  assert.equal(store.load(), null);
});

test('覚えた窓が今の画面に入らないときは、見える所に戻す', () => {
  const saved = { x: 50, y: 60, width: 900, height: 700, maximized: false };
  assert.deepEqual(fitToDisplays(saved, [SCREEN]), { x: 50, y: 60, width: 900, height: 700 });
  assert.deepEqual(fitToDisplays(null, [SCREEN]), DEFAULT_SIZE);
  // 外していた 2 枚めの画面にあった窓：大きさだけ使い、場所は任せる
  assert.deepEqual(fitToDisplays({ ...saved, x: 3000 }, [SCREEN]), { width: 900, height: 700 });
  // 大きすぎる窓は画面に合わせ、小さすぎる窓は最小の大きさにする
  assert.deepEqual(fitToDisplays({ ...saved, x: 0, y: 25, width: 5000, height: 5000 }, [SCREEN]), { x: 0, y: 25, width: 1440, height: 875 });
  assert.deepEqual(fitToDisplays({ ...saved, width: 10, height: 10 }, [SCREEN]), { x: 50, y: 60, width: 640, height: 480 });
});

// ---------- メニュー ----------
const flatten = (items) => items.flatMap((item) => [item, ...flatten(Array.isArray(item.submenu) ? item.submenu : [])]);

test('メニュー：すべて日本語で、画面の読み直しと開発用の道具がない', () => {
  const items = flatten(buildMenuTemplate({ send: () => {} })).filter((item) => item.type !== 'separator');
  for (const item of items) assert.match(item.label, /[ぁ-んァ-ヶ一-龠]/, JSON.stringify(item));
  for (const item of items) assert.ok(!/reload|devtools/i.test(item.role || ''), item.role);
  assert.ok(!items.some((item) => /\+R$/i.test(item.accelerator || '')));
  for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'quit', 'hide', 'minimize']) {
    assert.ok(items.some((item) => item.role === role), role);
  }
});

test('メニュー：「保存」と「探す」は画面に伝わる', () => {
  const sent = [];
  const items = flatten(buildMenuTemplate({ send: (command) => sent.push(command) }));
  for (const label of ['保存', '探す・置き換える…']) items.find((item) => item.label === label).click();
  assert.deepEqual(sent, ['save', 'find']);
});
