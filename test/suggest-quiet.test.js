'use strict';

// 依頼2「候補が書く手を止めないようにする」のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDatabase } = require('../src/core/database');
const { analyze } = require('../src/core/analyzer');
const { suggest } = require('../src/core/suggester');
const { extractLastSentence, isInDialogue } = require('../src/core/sentence');
const { cleanNames } = require('../src/core/names');
const { sanitize } = require('../src/main/settings');

const db = loadDatabase();
const topicsOf = (text, names) => analyze(text, db, { names }).topics.map((t) => t.topic);
/** 自動で出るときと同じ道すじで、候補の数を数える */
const autoCount = (text) => {
  if (isInDialogue(text)) return 0;
  const { replacements, additions } = suggest(extractLastSentence(text).sentence, db);
  return replacements.length + additions.length;
};

for (const text of [
  '彼は黙って椅子に座った。',
  'その通りだ、と彼は思った。',
  '風呂から上がると、兄が待っていた。',
  '海外にいる父から手紙が届いた。',
  '心配はいらない、と医者は言った。',
  '雨は降っていなかった。',
  '春樹は答えずに煙草を消した。',
  '町内会の名簿に彼の名前はなかった。',
  '「好きにすれば。」',
  '誰も笑わなかった。',
  '火曜日までに決めろと言われた。',
]) test(`指示書の例文：候補が出ない「${text}」`, () => assert.equal(autoCount(text), 0));

test('指示書の例文：「月曜日の朝、小林は遅刻した。」は朝だけ', () => {
  assert.deepEqual(topicsOf('月曜日の朝、小林は遅刻した。'), ['朝']);
});

test('指示書の例文：雨粒と雪の文では、今と同じく候補が出る', () => {
  assert.equal(topicsOf('雨粒が窓を叩いていた。')[0], '雨');
  assert.equal(topicsOf('雪が膝まで積もっていた。')[0], '雪');
  assert.ok(autoCount('雨粒が窓を叩いていた。') > 0);
  assert.ok(autoCount('雪が膝まで積もっていた。') > 0);
});

test('意味の違う言葉ではテーマを選ばない', () => {
  for (const text of [
    '三月に越してきた。', '半年と二か月が過ぎた。', '彼は風邪をひいた。', 'そんな風に言うな。', '電波が届かない。',
    '言われた通りにした。', '車が通り過ぎた。', '恐竜の図鑑を開いた。', '新しいパンツを買った。', '空の箱を捨てた。',
    '恐らく彼は来る。', '意識を失った。',
  ]) assert.deepEqual(topicsOf(text), [], text);
});

test('似ていても、本当にそのテーマの言葉なら残る', () => {
  for (const [text, topic] of [
    ['三日月が出ていた。', '夜'], ['大通りを歩いた。', '街'], ['その通りを北へ歩いた。', '街'], ['通り雨に遭った。', '雨'],
    ['風が強い。', '風'], ['窓の外に冬の通りが見えた。', '街'], ['濡れた通りが光る。', '街'], ['海の見える家だった。', '海'], ['空の青さが目にしみた。', '空'], ['焼きたてのパンをちぎった。', '食事'],
  ]) assert.ok(topicsOf(text).includes(topic), `${text} → ${topicsOf(text)}`);
});

test('打ち消しの文では、そのテーマを選ばない', () => {
  for (const [text, topic] of [
    ['寒くはなかった。', '冬'], ['彼は怒っていない。', '怒り'], ['少しも怖くない。', '不安'], ['風はなかった。', '風'],
    ['雪も降らなかった。', '雪'], ['彼女は涙を見せなかった。', '悲しみ'], ['怒りは感じなかった。', '怒り'],
    ['好きではなかった。', '恋'], ['笑わずに頷いた。', '喜び'], ['雨粒は落ちてこなかった。', '雨'], ['月は出ていません。', '夜'],
  ]) assert.ok(!topicsOf(text).includes(topic), `${text} → ${topicsOf(text)}`);
});

test('打ち消しの形でも、本当はそうである文ではテーマが残る', () => {
  for (const [text, topic] of [
    ['笑わずにはいられなかった。', '喜び'], ['雨が止まない。', '雨'], ['雨はやまなかった。', '雨'], ['涙が止まらなかった。', '悲しみ'],
    ['寂しくてたまらない。', '悲しみ'], ['喜びを隠せない。', '喜び'], ['不安が消えなかった。', '不安'], ['泣くしかなかった。', '悲しみ'],
    ['明日は雨かもしれない。', '雨'], ['外は雨に違いない。', '雨'],
  ]) assert.ok(topicsOf(text).includes(topic), `${text} → ${topicsOf(text)}`);
});

test('打ち消しているのが別のことなら、テーマは残る', () => {
  for (const [text, topic] of [
    ['夜の町に誰もいなかった。', '夜'], ['雨の中、彼は来なかった。', '雨'], ['夜は眠れなかった。', '夜'],
    ['雪は溶けなかった。', '雪'], ['雪は音もなく降り積もった。', '雪'], ['海を見たことがなかった。', '海'], ['雨は降っていないが、風が強い。', '風'],
  ]) assert.ok(topicsOf(text).includes(topic), `${text} → ${topicsOf(text)}`);
});

test('登録した名前は、テーマ探しから外れる', () => {
  assert.ok(topicsOf('千秋は駆け出した。').includes('秋'));
  assert.deepEqual(topicsOf('千秋は駆け出した。', ['千秋']), []);
  assert.deepEqual(topicsOf('千秋は秋の空を見た。', ['千秋']).includes('秋'), true);
  assert.deepEqual(suggest('千秋は駆け出した。', db, { names: ['千秋'] }).replacements, []);
});

test('名前の欄：区切って読みこみ、重なりや空は捨てる', () => {
  assert.deepEqual(cleanNames('山田 千秋、美月\n美月,　雪乃'), ['山田', '千秋', '美月', '雪乃']);
  assert.deepEqual(cleanNames(['春', 3, null, ' 雨宮 ']), ['春', '雨宮']);
  assert.deepEqual(cleanNames(undefined), []);
  assert.ok(cleanNames(Array.from({ length: 999 }, (_, i) => `名${i}`)).length <= 200);
});

test('会話文の中かどうかを見分ける', () => {
  assert.equal(isInDialogue('「雨が降っている。'), true);
  assert.equal(isInDialogue('「雨が降っている。」'), true);
  assert.equal(isInDialogue('「『雨だ。』と言った。'), true);
  assert.equal(isInDialogue('「雨だ。」と彼は言った。'), false);
  assert.equal(isInDialogue('「閉じ忘れた会話\n雨が降っていた。'), false);
});

test('設定：会話文の中では、はじめは候補を出さない', () => {
  assert.equal(sanitize({}).suggestInDialogue, false);
  assert.equal(sanitize({ suggestInDialogue: true }).suggestInDialogue, true);
  assert.equal(sanitize({ suggestInDialogue: 'yes' }).suggestInDialogue, false);
});
