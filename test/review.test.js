'use strict';

// 物語の見直し：候補を探す計算と、カードへの返事のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/renderer/review-core');
const State = require('../src/renderer/review-state');

const FILL = '　坂の途中で息をついた。風はまだ冷たく、遠くで犬が鳴いている。\n'.repeat(6);
const placeOf = (text, q) => ({ a: text.indexOf(q), b: text.indexOf(q) + q.length });
const markOf = (text, q, extra = {}) => ({ id: 1, ...placeOf(text, q), q, ...extra });
const textsOf = (text, marks) => marks.map((m) => (m.lost ? null : text.slice(m.a, m.b)));
const cards = (review, text, names = ['春樹']) => State.cardsOf(review, text, names);
const card = (review, text, type, names) => cards(review, text, names).find((c) => c.type === type);

// ---------- 場面 ----------
test('場面：＊＊＊＊ と見出しで分かれ、空行は候補にとどまる', () => {
  const text = '第一章　雨\n\n一つめ。\n\n続き。\n\n＊＊＊＊\n\n二つめ。\n第二章\n三つめ。';
  const scenes = Core.splitScenes(text);
  assert.deepEqual(scenes.map((s) => s.title), ['一つめ', '二つめ', '三つめ']);
  assert.deepEqual(scenes[0].gaps, [text.indexOf('続き')]);
  assert.equal(Core.splitScenes(text, [{ a: text.indexOf('続き'), on: true }]).length, 4);
  assert.deepEqual(Core.splitScenes(text, [{ a: text.indexOf('続き'), on: false }])[0].gaps, []);
  assert.deepEqual(Core.splitScenes(''), []);
});

test('場面：間をあらわす「……」や、「第一部隊が来た。」は区切りにしない', () => {
  assert.equal(Core.splitScenes('あ。\n……\n第一部隊が来た。\n「一」\nい。').length, 1);
});

test('一覧の目盛り：場面が少ない文章では、空行で区切った段落を使う', () => {
  assert.deepEqual([Core.unitsOf('あ。\n\nい。\n\nう。').name, Core.unitsOf('あ。\n\nい。\n\nう。').list.length], ['段落', 3]);
  const many = Core.unitsOf(Array.from({ length: 1000 }, (_, i) => `${i}番。`).join('\n\n'));
  assert.deepEqual([many.name, many.list.length, many.list.at(-1).b], ['まとまり', 112, 1000 * 2 + 2890 + 999 * 2]);
  assert.equal(Core.unitsOf('あ。\n＊\nい。\n＊\nう。\n\nえ。').name, '場面');
});

// ---------- 候補 ----------
test('伏線の候補：離れてくり返す言葉、含みのある言い方、一度だけの物を見つける', () => {
  const text = `オルガンが鳴った。\n\n${FILL}\n彼はなぜか笑った。古い写真が一枚ある。\n\nオルガンは、もう鳴らない。`;
  const found = Core.findForeshadows(text);
  assert.deepEqual(found.map((c) => [c.type, c.word, c.places.length]), [['echo', 'オルガン', 2], ['hint', 'なぜか', 1], ['once', '写真', 1]]);
});

test('伏線の候補：登場人物の名前と、近くでくり返すだけの言葉は出さない', () => {
  const text = `ミサキが来た。ランタンを持つ。\n\nランタンが光る。\n\n${FILL}\nミサキは帰った。`;
  assert.deepEqual(Core.findForeshadows(text, ['ミサキ']).map((c) => c.word), []);
  assert.deepEqual(Core.findForeshadows(text).map((c) => c.word), ['ミサキ']);
});

test('設定：名前のすぐあとの言葉を、その人物のものとして集める', () => {
  const s = Core.sentencesOf('春樹は左利きだ。澪の黒い瞳は春樹を見た。春樹は右手で書く。十七歳の澪。');
  const groups = Core.findSettings(['春樹', '澪'], s);
  assert.deepEqual(groups.map((g) => [g.who, g.attribute, g.values]), [['春樹', '手', ['左', '右']], ['澪', '目の色', ['黒']], ['澪', '年齢', ['17']]]);
  assert.deepEqual(Core.findSettings([], s), []);
});

test('時間の言葉を、出てくる順に集める', () => {
  const s = Core.sentencesOf('あれから5年が過ぎ、彼女は大人になった。\n子供だった時のことだ。\n三匹の猫。');
  assert.deepEqual(Core.findTimes(s).map((t) => t.hits), [['5年', '大人になった'], ['子供だった時']]);
});

test('テーマ：活用が違っても、同じ言葉の文を見つける', () => {
  const s = Core.sentencesOf('彼女は変わっていく。私は変われない。大変だ。');
  assert.deepEqual(Core.findThemeWords('変わりたい', s).map((t) => t.t), ['彼女は変わっていく。', '私は変われない。']);
  assert.deepEqual(Core.findThemeWords('', s), []);
});

// ---------- 印の移動 ----------
test('印：前や中を直しても、同じ文についてくる', () => {
  const text = '朝だ。鍵が落ちていた。夜だ。';
  const marks = [markOf(text, '鍵が落ちていた。')];
  for (const [after, expected] of [
    ['もう朝だ。鍵が落ちていた。夜だ。', '鍵が落ちていた。'],
    ['朝だ。銀の鍵が落ちていた。夜だ。', '鍵が落ちていた。'],
    ['朝だ。鍵がひとつ落ちていた。夜だ。', '鍵がひとつ落ちていた。'],
    ['朝だ。鍵が落ちていた。もう夜だ。', '鍵が落ちていた。'],
  ]) assert.deepEqual(textsOf(after, Core.moveMarks(marks, text, after)), [expected]);
});

test('印：消した文の印は見失うが、元に戻すと印も戻る。切り取って別の場所に貼ってもついてくる', () => {
  const text = '朝だ。鍵が落ちていた。夜だ。';
  const gone = Core.moveMarks([markOf(text, '鍵が落ちていた。')], text, '朝だ。夜だ。');
  assert.equal(gone[0].lost, true);
  assert.deepEqual(textsOf(text, Core.moveMarks(gone, '朝だ。夜だ。', text)), ['鍵が落ちていた。']);
  const moved = '朝だ。夜だ。鍵が落ちていた。';
  assert.deepEqual(textsOf(moved, Core.moveMarks(gone, '朝だ。夜だ。', moved)), ['鍵が落ちていた。']);
});

test('印：名前をすべて置き換えても、あちこちの印がついてくる', () => {
  const text = '春樹は走った。春樹は左利きだ。\n雨が降る。\n鍵は春樹の手の中にあった。';
  const marks = ['春樹は左利きだ。', '鍵は春樹の手の中にあった。'].map((q) => markOf(text, q));
  const after = text.replaceAll('春樹', '冬馬');
  assert.deepEqual(textsOf(after, Core.moveMarks(marks, text, after)), ['冬馬は左利きだ。', '鍵は冬馬の手の中にあった。']);
});

test('印：同じ文が 2 つあるときは前後の文章で見分け、決められなければ見失ったことにする', () => {
  const text = '猫がいた。雨だ。犬がいた。雨だ。';
  const second = { q: '雨だ。', a: text.lastIndexOf('雨だ。'), b: text.length };
  const [packed] = [Core.withContext(second, text)];
  const outside = `はじめに。${text}`;
  assert.equal(Core.attachMarks([packed], outside)[0].a, outside.lastIndexOf('雨だ。'));
  assert.equal(Core.attachMarks([{ q: '雨だ。', a: 90, b: 93 }], text)[0].lost, true);
});

// ---------- カードと返事 ----------
const STORY = `オルガンが鳴った。\n\n${FILL}\n彼はなぜか笑った。春樹は左利きだ。\n\n${FILL}\nオルガンは、もう鳴らない。春樹は右手を上げた。`;

test('カード：設定の違い、くり返す言葉、含みのある言い方、空行の順に出る', () => {
  assert.deepEqual(cards(State.emptyReview(), STORY).map((c) => c.type), ['setting', 'echo', 'hint', 'gaps']);
  assert.equal(card(State.emptyReview(), STORY, 'setting', []), undefined); // 名前を登録していない作品でも動く
  assert.deepEqual(cards(State.emptyReview(), ''), []);
});

test('返事「印をつける」：くり返す言葉は、最初と最後が一度に結ばれる', () => {
  const before = State.emptyReview();
  const review = State.answer(before, STORY, card(before, STORY, 'echo'), 'mark');
  const [fore] = State.foresOf(review);
  assert.deepEqual([fore.name, fore.q, State.payoffOf(review, fore.id).q], ['オルガン', 'オルガンが鳴った。', 'オルガンは、もう鳴らない。']);
  assert.deepEqual(State.openFores(review), []);
  assert.equal(card(review, STORY, 'echo'), undefined);
  assert.deepEqual(before, State.emptyReview()); // 前の記録は書きかえない（ひとつ戻すため）
});

test('返事「違う」：その言葉は、別の文に出てきても二度と出ない', () => {
  let review = State.emptyReview();
  review = State.answer(review, STORY, card(review, STORY, 'hint'), 'no');
  review = State.answer(review, STORY, card(review, STORY, 'echo'), 'no');
  assert.deepEqual(review.never, ['なぜか', 'オルガン']);
  assert.deepEqual(cards(review, `${STORY}\nなぜか涙が出た。`).map((c) => c.type), ['setting', 'gaps']);
});

test('返事「わざと」：設定の違いは、文が変わるまで出ない', () => {
  let review = State.emptyReview();
  review = State.answer(review, STORY, card(review, STORY, 'setting'), 'meant');
  assert.equal(card(review, STORY, 'setting'), undefined);
  assert.equal(card(review, `${STORY}\n別の話。`, 'setting'), undefined);
  assert.ok(card(review, `${STORY}\n春樹の左手が光る。`, 'setting'));
});

test('書きながらつけた伏線：同じ言葉があとに出たら、回収した所かをたずねる', () => {
  const marked = State.addFore(State.emptyReview(), STORY, placeOf(STORY, 'オルガンが鳴った。'));
  const ask = card(marked, STORY, 'payoff');
  assert.equal(ask.places[1].t, 'オルガンは、もう鳴らない。');
  assert.equal(card(marked, STORY, 'echo'), undefined);
  assert.deepEqual(State.openFores(State.answer(marked, STORY, ask, 'mark')), []);
  const kept = State.answer(marked, STORY, ask, 'meant');
  assert.deepEqual([State.openFores(kept).length, State.foresOf(kept)[0].keep], [0, true]);
  const no = State.answer(marked, STORY, ask, 'no');
  assert.deepEqual([State.openFores(no).length, card(no, STORY, 'payoff')], [1, undefined]);
});

test('印を外す・糸をほどく：同じカードがすぐには戻ってこない', () => {
  const start = State.emptyReview();
  const tied = State.answer(start, STORY, card(start, STORY, 'echo'), 'mark');
  const { id } = State.foresOf(tied)[0];
  const removed = State.removeFore(tied, id);
  assert.deepEqual([removed.marks, card(removed, STORY, 'echo')], [[], undefined]);
  const loose = State.untie(tied, id);
  assert.deepEqual([State.openFores(loose).length, card(loose, STORY, 'payoff')], [1, undefined]);
});

test('探す言葉：1 文字でも足せて、「違う」とした言葉も足し直せる', () => {
  let review = State.addWord(State.emptyReview(), '犬');
  assert.equal(card(review, STORY, 'own').places.length, 12);
  review = State.answer(review, STORY, card(review, STORY, 'own'), 'no');
  assert.deepEqual([review.words, review.never], [[], ['犬']]);
  assert.ok(card(State.addWord(review, '犬'), STORY, 'own'));
});

test('空行：答えた所は、前に文章を足しても、もう一度たずねない', () => {
  const text = 'あさ。\n\nひる。\n\nよる。';
  const review = State.answerGaps(State.emptyReview(), text, [5, 10], new Set([10]));
  assert.equal(card(review, text, 'gaps'), undefined);
  const after = `まえがき。\n${text}`;
  const moved = State.moveReview(review, text, after);
  assert.equal(card(moved, after, 'gaps'), undefined);
  assert.deepEqual(Core.splitScenes(after, State.live(moved.cuts)).map((s) => s.title), ['まえがき', 'よる']);
});

test('テーマの濃さ：変えた所だけを覚え、ふつうに戻すと消える', () => {
  const text = 'あさ。\n\nひる。';
  const [, noon] = Core.unitsOf(text).list;
  const deep = State.setLevel(State.emptyReview(), text, noon, 2);
  assert.deepEqual([State.levelOf(deep, noon), deep.levels.length], [2, 1]);
  assert.deepEqual(State.setLevel(deep, text, noon, 1).levels, []);
});

test('保存した記録：読み直しても同じで、こわれた所は捨てる', () => {
  let review = State.answer(State.emptyReview(), STORY, card(State.emptyReview(), STORY, 'echo'), 'mark');
  review = State.answerGaps(State.setLevel(review, STORY, Core.unitsOf(STORY).list[0], 2), STORY, [], new Set());
  const packed = State.packReview(review, STORY);
  assert.deepEqual(State.cleanReview(JSON.parse(JSON.stringify(packed))), packed);
  for (const broken of [null, 1, 'x', [], { marks: 1, replies: [], words: {} }]) assert.deepEqual(State.cleanReview(broken), State.emptyReview());
  const odd = State.cleanReview({
    marks: [{ id: 1, kind: 'fore', a: -1, b: 2, q: 'x' }, { id: 2, kind: 'pay', of: 9, a: 0, b: 1, q: 'x' }, { id: 3, kind: 'fore', a: 0, b: 1, q: 'あ', evil: 1 }],
    replies: { __proto__x: { reply: 'no' }, 'word:鍵': { reply: 'delete' }, time: { reply: 'no', sign: '1:2' } }, words: ['鍵', 3, 'あ'.repeat(30)],
  });
  assert.deepEqual([odd.marks, odd.replies, odd.words, odd.nextId], [[{ a: 0, b: 1, q: 'あ', id: 3, kind: 'fore', name: 'あ' }], { time: { reply: 'no', sign: '1:2' } }, ['鍵'], 4]);
});

test('10 万字でも、カードを作るのに時間がかからない', () => {
  const long = Array.from({ length: 1700 }, (_, i) => `${String.fromCharCode(0x4e00 + i * 3, 0x4e01 + i * 5)}の春樹は左手で鍵を拾い、なぜか笑って空を見上げながら長い坂をゆっくり下りていく。また${String.fromCharCode(0x4e00 + ((i * 7) % 1700) * 3)}だ。`).join('\n\n');
  assert.ok(long.length > 80000);
  let review = State.emptyReview();
  for (let i = 0; i < 50; i++) review = State.addFore(review, long, { a: i * 52, b: i * 52 + 20 });
  const started = performance.now();
  cards(review, long);
  State.moveReview(review, long, `${long.slice(0, 40000)}あ${long.slice(40000)}`);
  assert.ok(performance.now() - started < 1500, `${performance.now() - started} ms`);
});

test('場面の線：前の場面のすぐ次の行に引く。空行なら、その空行の中', () => {
  const text = '朝だ。\n\n昼だ。\n＊＊＊＊\n夜だ。\n\n第二章　雨\n\n朝だ。';
  const scenes = Core.splitScenes(text, [{ a: text.indexOf('昼'), on: true }]);
  const lineAt = (at) => text.slice(at).split('\n')[0];
  assert.deepEqual(Core.breaksOf(text, scenes).map((b) => [b.n, lineAt(b.at), b.blank]), [[2, '', true], [3, '＊＊＊＊', false], [4, '', true]]);
  assert.deepEqual(Core.breaksOf('一つだけ。', Core.splitScenes('一つだけ。')), []);
  assert.deepEqual(Core.breaksOf('', Core.splitScenes('')), []);
});

test('感情の色の帯：場面の中は同じ色で、境目の前後だけ変わる', () => {
  const { bandStops } = require('../src/renderer/scenes');
  assert.deepEqual(bandStops([0, 1000, 2000], [0, 1]), [{ at: 0, score: 0 }, { at: 910, score: 0 }, { at: 1090, score: 1 }, { at: 2000, score: 1 }]);
  // 短い場面でも、真ん中ではその場面の色になり、高さの順番は乱れない
  const short = bandStops([0, 40, 80, 120], [-1, 1, -1]);
  assert.deepEqual(short.filter((s) => s.score === 1), [{ at: 60, score: 1 }, { at: 60, score: 1 }]);
  assert.ok(short.every((s, i) => i === 0 || s.at >= short[i - 1].at));
});

test('読者の感情の目安：言葉から決め、手がかりがなければ真ん中にする', () => {
  const { feelingOf } = require('../src/renderer/feelings');
  const sign = (text, names) => Math.sign(feelingOf(text, names).score);
  assert.equal(sign('温かい手だった。ほっとして笑った。'), 1);
  assert.equal(sign('悲鳴が聞こえた。怖くて逃げた。'), -1);
  assert.equal(sign('彼は不幸せだった。'), -1);
  assert.equal(sign('ひとりで泣いた。寂しかった。'), -1);
  assert.deepEqual(feelingOf('窓の外に山が見える。'), { score: 0, words: [] });
  assert.equal(sign('怖くない。泣かなかった。'), 0); // 打ち消しは数えない
  assert.equal(sign('笑子が座っている。', ['笑子']), 0); // 名前は数えない
  assert.equal(sign('恐らく明日だ。'), 0);
  assert.ok(feelingOf('笑った。笑った。笑った。').score > feelingOf('笑った。').score); // 手がかりが多いほど、はっきりする
});

test('読者の感情：決めた所だけを覚え、もう一度選ぶと目安に戻る', () => {
  const text = '朝だ。\n＊＊＊＊\n夜だ。';
  const [, night] = Core.splitScenes(text);
  const chosen = State.setFeel(State.emptyReview(), text, night, -1);
  assert.equal(State.feelOf(chosen, night), -1);
  assert.equal(State.feelOf(chosen, Core.splitScenes(text)[0]), null);
  const again = State.cleanReview(JSON.parse(JSON.stringify(State.packReview({ ...chosen, hideBand: true }, text))));
  assert.equal(State.feelOf(State.attachReview(again, text), night), -1);
  assert.equal(again.hideBand, true);
  const after = `前に足した。\n${text}`;
  assert.equal(State.feelOf(State.moveReview(chosen, text, after), Core.splitScenes(after)[1]), -1);
  assert.equal(State.feelOf(State.setFeel(chosen, text, night, -1), night), null);
  assert.deepEqual(State.cleanReview({ feels: [{ a: 0, b: 2, q: '朝だ', feel: 9 }] }).feels, []);
});
