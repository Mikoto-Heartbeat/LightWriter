'use strict';

// 使い方の案内のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const Tips = require('../src/renderer/tips');

const keys = { mod: 'Cmd', reshuffle: 'Cmd+R' };

test('どの案内も、キーの名前が全部入り、1 ページが短い', () => {
  assert.equal(new Set(Tips.FEATURES.map((f) => f.id)).size, Tips.FEATURES.length);
  for (const feature of Tips.FEATURES) {
    for (const again of [false, true]) {
      for (const { text } of Tips.pagesOf(feature, { again, keys })) {
        assert.doesNotMatch(text, /[{}]|undefined/, feature.id);
        assert.ok(text.length <= 120, `${feature.id}: ${text.length} 字`);
      }
    }
  }
});

test('押すとすぐに働くボタンは、初めてのときだけ「もう一度押すと」と伝える', () => {
  const early = Tips.FEATURES.filter((f) => f.early);
  assert.deepEqual(early.map((f) => f.id), ['copy', 'mark', 'word']);
  for (const feature of early) {
    assert.match(Tips.pagesOf(feature, { again: false, keys })[0].text, /まだ.*もう一度押すと/);
    assert.doesNotMatch(Tips.pagesOf(feature, { again: true, keys })[0].text, /まだ/);
  }
});

test('見た機能の記録：こわれていたり、知らない名前が入っていても困らない', () => {
  assert.deepEqual(Tips.loadSeen(null), []);
  assert.deepEqual(Tips.loadSeen('{"a":'), []);
  assert.deepEqual(Tips.loadSeen('{"find":true}'), []);
  assert.deepEqual(Tips.loadSeen('["find","なぞ","find",3]'), ['find']);
});

test('操作をすると、その説明の次のページに進む', () => {
  const pages = Tips.find('suggest').steps;
  assert.equal(Tips.pageAfter(pages, 0, 'select'), 1);
  assert.equal(Tips.pageAfter(pages, 0, 'apply'), 2); // マウスで選ぶと、いきなり決まる
  assert.equal(Tips.pageAfter(pages, 1, 'select'), 1);
  assert.equal(Tips.pageAfter(pages, 2, 'apply'), 2);
});
