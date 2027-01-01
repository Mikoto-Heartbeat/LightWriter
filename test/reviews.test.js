'use strict';

// 見直しの記録の保存のテスト。本物のフォルダーに書いて確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLibrary } = require('../src/main/library');
const { createReviewStore } = require('../src/main/reviews');
const State = require('../src/renderer/review-state');
const { buildMenuTemplate } = require('../src/main/menu');

const TEXT = '鍵を拾った。\n雨が降る。\n';

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const dir = path.join(root, 'LightWriter');
  const lib = createLibrary({ dir, dataDir });
  const { work } = lib.create('鍵の話', TEXT);
  const store = createReviewStore({ dataDir, hasWork: lib.has });
  return { lib, work, store, dataDir, manuscript: path.join(dir, '鍵の話.txt'), file: path.join(dataDir, 'reviews', `${work.id}.json`) };
}
const marked = () => State.packReview(State.addFore(State.emptyReview(), TEXT, { a: 0, b: 6 }), TEXT);

test('見直しの記録：保存して読み直せる。原稿は 1 文字も変わらない', (t) => {
  const { work, store, manuscript } = setup(t);
  assert.deepEqual(store.load(work.id), { review: State.emptyReview(), broken: false });
  store.save(work.id, JSON.stringify(marked()));
  assert.deepEqual(store.load(work.id).review, marked());
  assert.equal(fs.readFileSync(manuscript, 'utf8'), TEXT);
});

test('見直しの記録：作品の番号以外では、読むことも書くこともできない', (t) => {
  const { store } = setup(t);
  for (const id of ['../library', '', null, '00000000-0000-0000-0000-000000000000']) {
    assert.throws(() => store.load(id));
    assert.throws(() => store.save(id, '{}'));
  }
});

test('見直しの記録：こわれたファイルは消さずに脇によけて、空から始める', (t) => {
  const { work, store, file } = setup(t);
  store.save(work.id, JSON.stringify(marked()));
  fs.writeFileSync(file, '{"marks":[');
  assert.deepEqual(store.load(work.id), { review: State.emptyReview(), broken: true });
  assert.equal(fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.broken-')).length, 1);
});

test('見直しの記録：こわれた内容は保存せず、前の記録を残す', (t) => {
  const { work, store } = setup(t);
  store.save(work.id, JSON.stringify(marked()));
  assert.throws(() => store.save(work.id, 'こわれた'));
  assert.deepEqual(store.load(work.id).review, marked());
});

test('メニュー：「見直す」と「伏線の印」が、画面に伝わる', () => {
  const sent = [];
  const items = buildMenuTemplate({ send: (command) => sent.push(command) }).flatMap((menu) => menu.submenu);
  for (const label of ['見直す', '伏線の印をつける・外す']) items.find((item) => item.label === label).click();
  assert.deepEqual(sent, ['review', 'mark']);
});
