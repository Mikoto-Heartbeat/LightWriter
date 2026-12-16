'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractLastSentence, endsWithTerminator } = require('../src/core/sentence');
const { loadDatabase } = require('../src/core/database');
const { analyze } = require('../src/core/analyzer');
const { suggest } = require('../src/core/suggester');
const { sanitize } = require('../src/main/settings');

const db = loadDatabase();

test('最後の一文を取り出せる', () => {
  const text = '朝になった。雨の音がした。';
  const r = extractLastSentence(text);
  assert.equal(r.sentence, '雨の音がした。');
  assert.equal(text.slice(r.start, r.end), '雨の音がした。');
});

test('かぎかっこの中の文は、かっこを範囲に含めない', () => {
  const text = '彼は言った。「雨が降ってきたね。」';
  const r = extractLastSentence(text);
  assert.equal(r.sentence, '雨が降ってきたね。');
  assert.equal(text.slice(r.end), '」');
});

test('改行のあとの文だけを取り出す', () => {
  const r = extractLastSentence('一行目\n　夜の街を歩いた。');
  assert.equal(r.sentence, '夜の街を歩いた。');
});

test('空や記号だけのときは null', () => {
  assert.equal(extractLastSentence(''), null);
  assert.equal(extractLastSentence('。'), null);
});

test('文の終わりの判定', () => {
  assert.equal(endsWithTerminator('雨だ。'), true);
  assert.equal(endsWithTerminator('「雨だ。」'), true);
  assert.equal(endsWithTerminator('雨だ'), false);
});

test('表現データベースは数百件あり、IDが重複しない', () => {
  assert.ok(db.records.length >= 300, `件数: ${db.records.length}`);
  const ids = new Set(db.records.map((r) => r.id));
  assert.equal(ids.size, db.records.length);
  for (const r of db.records) assert.ok(r.text.endsWith('。'), r.id);
});

test('雨の音 → テーマ「雨」・カテゴリー「聴覚」', () => {
  const a = analyze('雨の音が聞こえた。', db);
  assert.equal(a.topics[0].topic, '雨');
  assert.equal(a.category, '聴覚');
});

test('五感の言葉がないときはテーマのふだんのカテゴリー', () => {
  const a = analyze('彼女は悲しんでいた。', db);
  assert.equal(a.topics[0].topic, '悲しみ');
  assert.equal(a.category, '感情');
});

test('言い換えは同じカテゴリー、追加は別のカテゴリーから出る', () => {
  const r = suggest('雨の音が聞こえた。', db, { maxReplacements: 3, maxAdditions: 3 });
  assert.equal(r.replacements.length, 3);
  assert.ok(r.replacements.every((x) => x.topic === '雨' && x.category === '聴覚'));
  assert.equal(r.additions.length, 3);
  assert.ok(r.additions.every((x) => x.category !== '聴覚'));
});

test('何も当てはまらない文では候補は空', () => {
  const r = suggest('それは定理である。', db);
  assert.equal(r.replacements.length, 0);
  assert.equal(r.additions.length, 0);
});

test('設定はおかしな値を受けつけない', () => {
  assert.deepEqual(sanitize({ triggerMode: 'evil', maxCandidates: 999, fontSize: 'x' }), {
    triggerMode: 'auto',
    maxCandidates: 6,
    fontSize: 18,
    reshuffleKey: 'Mod+R',
  });
  assert.equal(sanitize({ triggerMode: 'manual' }).triggerMode, 'manual');
});

// ---------- 調整段階 ----------
const { findUsedIds } = require('../src/core/usage');
const { isValidShortcut } = require('../src/main/settings');

test('文章の中にある表現は「使用済み」、消すと「未使用」に戻る', () => {
  const rec = db.find('雨', '聴覚')[0];
  const used = findUsedIds(`夜になった。${rec.text}`, db);
  assert.ok(used.has(rec.id));
  assert.equal(findUsedIds('夜になった。', db).has(rec.id), false);
});

test('使用済みの表現は候補にまったく出ない', () => {
  const rec = db.find('雨', '聴覚')[0];
  const exclude = findUsedIds(rec.text, db);
  for (let page = 0; page < 5; page += 1) {
    const r = suggest('雨の音が聞こえた。', db, { page, exclude });
    const ids = [...r.replacements, ...r.additions].map((x) => x.id);
    assert.ok(!ids.includes(rec.id), `page ${page}`);
  }
});

test('同じ page なら同じ候補、page を進めると入れ替わる', () => {
  const a = suggest('雨の音が聞こえた。', db, { maxReplacements: 2, page: 0 });
  const b = suggest('雨の音が聞こえた。', db, { maxReplacements: 2, page: 0 });
  const c = suggest('雨の音が聞こえた。', db, { maxReplacements: 2, page: 1 });
  assert.deepEqual(a.replacements, b.replacements);
  assert.notDeepEqual(a.replacements.map((x) => x.id), c.replacements.map((x) => x.id));
  assert.notDeepEqual(a.additions.map((x) => x.id), c.additions.map((x) => x.id));
  assert.equal(a.canShuffle, true);
});

test('入れ替えキーは安全な組み合わせだけ受けつける', () => {
  assert.equal(isValidShortcut('Mod+R'), true);
  assert.equal(isValidShortcut('Alt+Shift+N'), true);
  assert.equal(isValidShortcut('R'), false); // 文字の入力とぶつかる
  assert.equal(isValidShortcut('Mod+Z'), false); // 元に戻すとぶつかる
  assert.equal(isValidShortcut('Mod+<script>'), false);
  assert.equal(sanitize({ reshuffleKey: 'Shift+R' }).reshuffleKey, 'Mod+R');
});
