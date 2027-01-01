'use strict';

/**
 * 物語の見直し：カードと返事の記録
 *
 * 見直しの記録（review）の形
 * - marks：伏線の印（kind: 'fore'）と、それを回収した所（kind: 'pay'、of が伏線の番号）
 * - replies：カードへの返事。'mark'（印をつける） / 'meant'（わざと） / 'no'（違う）
 *   sign があるものは、その文が変わったらもう一度たずねる
 * - words：自分で足した探す言葉 / never：もう出さない言葉
 * - cuts：空行で場面が変わるかどうか / levels：テーマの濃さ（0 うすい・2 濃い。1 ふつうは残さない）
 * - feels：読者の感情で、書き手が決めた所（-1 冷たい・0 ふつう・1 暖かい。目安のままの所は残さない）/ hideBand：色の帯を出さない
 *
 * どの関数も、渡された記録を書きかえずに、新しい記録を返す（「ひとつ戻す」で前の記録に戻れるように）。
 */
(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('./review-core') : root.LightWriterReviewCore;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterReviewState = api;
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const ROUND = 5; // 1 回の見直しに出すカードの枚数
  const MAX_ITEMS = 5000;
  const MAX_WORD = 20;
  const MAX_TEXT = 5000;
  const REPLIES = ['mark', 'meant', 'no'];

  const emptyReview = () => ({
    version: 1, nextId: 1, theme: '', marks: [], replies: {}, words: [], never: [], cuts: [], levels: [], feels: [], hideBand: false,
  });

  // ---------- 読みこんだ記録を確かめる ----------
  const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
  const isPlace = (v) => v && Number.isInteger(v.a) && Number.isInteger(v.b) && v.a >= 0 && v.b > v.a && isText(v.q, MAX_TEXT);
  const listOf = (v) => (Array.isArray(v) ? v.slice(0, MAX_ITEMS) : []);
  const wordsOf = (v) => [...new Set(listOf(v).filter((w) => isText(w, MAX_WORD)))];

  function placeOf(v) {
    const place = { a: v.a, b: v.b, q: v.q };
    if (typeof v.before === 'string' && v.before.length <= 100) place.before = v.before;
    if (typeof v.after === 'string' && v.after.length <= 100) place.after = v.after;
    if (v.lost === true) place.lost = true;
    return place;
  }

  /** こわれた所や知らない項目を捨てて、使える記録だけにする */
  function cleanReview(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const review = emptyReview();
    review.theme = typeof src.theme === 'string' ? src.theme.slice(0, 200) : '';
    const ids = new Set();
    for (const v of listOf(src.marks)) {
      if (!isPlace(v) || !Number.isInteger(v.id) || v.id < 1 || ids.has(v.id)) continue;
      const mark = { ...placeOf(v), id: v.id, kind: v.kind };
      if (v.kind === 'fore') {
        mark.name = isText(v.name, 60) ? v.name : nameOf(v.q);
        if (isText(v.word, MAX_WORD)) mark.word = v.word;
        if (v.keep === true) mark.keep = true;
      } else if (v.kind === 'pay' && Number.isInteger(v.of)) {
        mark.of = v.of;
      } else {
        continue;
      }
      ids.add(v.id);
      review.marks.push(mark);
    }
    const fores = new Set(review.marks.filter((m) => m.kind === 'fore').map((m) => m.id));
    review.marks = review.marks.filter((m) => m.kind === 'fore' || fores.has(m.of));
    review.nextId = Math.max(0, ...ids) + 1;
    for (const [key, v] of Object.entries(src.replies && typeof src.replies === 'object' ? src.replies : {}).slice(0, MAX_ITEMS)) {
      if (!/^(?:setting|payoff|word|hint|time)(?::|$)/.test(key) || !v || !REPLIES.includes(v.reply)) continue;
      review.replies[key] = typeof v.sign === 'string' ? { reply: v.reply, sign: v.sign } : { reply: v.reply };
    }
    review.words = wordsOf(src.words);
    review.never = wordsOf(src.never);
    review.cuts = listOf(src.cuts).filter((v) => isPlace(v) && typeof v.on === 'boolean').map((v) => ({ ...placeOf(v), on: v.on }));
    review.levels = listOf(src.levels).filter((v) => isPlace(v) && (v.level === 0 || v.level === 2)).map((v) => ({ ...placeOf(v), level: v.level }));
    review.feels = listOf(src.feels).filter((v) => isPlace(v) && [-1, 0, 1].includes(v.feel)).map((v) => ({ ...placeOf(v), feel: v.feel }));
    review.hideBand = src.hideBand === true;
    return review;
  }

  // ---------- 本文に合わせて印を動かす ----------
  const PLACES = ['marks', 'cuts', 'levels', 'feels'];
  const mapPlaces = (review, change) => ({ ...review, ...Object.fromEntries(PLACES.map((key) => [key, change(review[key])])) });

  const attachReview = (review, text) => mapPlaces(review, (list) => Core.attachMarks(list, text));
  const moveReview = (review, before, after) => (before === after ? review : mapPlaces(review, (list) => Core.moveMarks(list, before, after)));
  /** ファイルに残す形。前後の文章もそえて、次に開いたときに探し直せるようにする */
  const packReview = (review, text) => mapPlaces(review, (list) => list.map((place) => Core.withContext(place, text)));

  const live = (list) => list.filter((place) => !place.lost);

  // ---------- 印 ----------
  const overlaps = (x, y) => x.a < y.b && y.a < x.b;
  const foresOf = (review) => review.marks.filter((m) => m.kind === 'fore').sort((x, y) => x.a - y.a);
  const payoffOf = (review, id) => review.marks.find((m) => m.kind === 'pay' && m.of === id && !m.lost) || null;
  /** まだ回収しておらず、「わざと」でもない伏線 */
  const openFores = (review) => foresOf(review).filter((m) => !m.keep && !payoffOf(review, m.id));
  const foreAt = (review, place) => live(foresOf(review)).find((m) => overlaps(m, place)) || null;

  function nameOf(q, names = []) {
    return Core.keyWords(q, names)[0] || q.replace(/^[\s「『（]+/, '').split(/[。」、]/)[0].slice(0, 9) || '伏線';
  }

  function addMark(review, kind, text, { a, b }, extra) {
    const mark = { id: review.nextId, kind, a, b, q: text.slice(a, b), ...extra };
    return { ...review, nextId: review.nextId + 1, marks: [...review.marks, mark] };
  }

  const addFore = (review, text, place, { name, word, names } = {}) => addMark(review, 'fore', text, place, {
    name: name || nameOf(text.slice(place.a, place.b), names), ...(word ? { word } : {}),
  });

  function tie(review, text, id, place) {
    const marks = review.marks.filter((m) => m.of !== id);
    return addMark({ ...review, marks }, 'pay', text, place, { of: id });
  }

  function without(object, key) {
    const { [key]: removed, ...rest } = object;
    return rest;
  }

  function removeFore(review, id) {
    const mark = review.marks.find((m) => m.id === id);
    let replies = without(review.replies, `payoff:${id}`);
    // 印を外した言葉は、すぐにまたカードで出さない
    if (mark && mark.word && replies[`word:${mark.word}`]) replies = { ...replies, [`word:${mark.word}`]: { reply: 'meant' } };
    return { ...review, replies, marks: review.marks.filter((m) => m.id !== id && m.of !== id) };
  }

  function untie(review, id) {
    const pay = payoffOf(review, id);
    if (!pay) return review;
    const replies = { ...review.replies, [`payoff:${id}`]: { reply: 'no', sign: Core.signOf(pay.q) } };
    return { ...review, replies, marks: review.marks.filter((m) => m.of !== id) };
  }

  const changeFore = (review, id, change) => ({
    ...review, marks: review.marks.map((m) => (m.id === id && m.kind === 'fore' ? { ...m, ...change } : m)),
  });

  // ---------- カード ----------
  /** 同じ文章への返事があれば返す。文章が変わっていたら、まだ返事をしていないことにする */
  function replyTo(review, key, sign) {
    const saved = Object.hasOwn(review.replies, key) ? review.replies[key] : null;
    return saved && (sign === undefined || saved.sign === sign) ? saved.reply : '';
  }
  const signOfPlaces = (places) => Core.signOf(places.map((p) => p.t).join('\n'));

  const settingsOf = (names, sentences) => Core.findSettings(names, sentences)
    .map((g) => ({ ...g, key: `setting:${g.who}/${g.attribute}`, sign: signOfPlaces(g.places) }));
  function timesOf(sentences) {
    const places = Core.findTimes(sentences);
    return { key: 'time', places, sign: signOfPlaces(places) };
  }

  /** まだ返事をしていないカードを、大事そうな順に並べる */
  function cardsOf(review, text, names) {
    const sentences = Core.sentencesOf(text);
    const cards = [];

    for (const g of settingsOf(names, sentences)) {
      if (g.values.length < 2 || replyTo(review, g.key, g.sign)) continue;
      cards.push({ type: 'setting', key: g.key, sign: g.sign, who: g.who, attribute: g.attribute, places: g.places });
    }

    for (const mark of live(openFores(review))) {
      const found = Core.findPayoff(mark, names, sentences);
      if (!found) continue;
      const key = `payoff:${mark.id}`;
      const sign = Core.signOf(found.place.t);
      if (replyTo(review, key, sign)) continue;
      const first = { a: mark.a, b: mark.b, t: mark.q };
      cards.push({ type: 'payoff', key, sign, id: mark.id, name: mark.name, places: [first, found.place].map((p) => ({ ...p, hits: [found.word] })) });
    }

    const marked = new Set(foresOf(review).map((m) => m.word));
    const closed = (word) => review.never.includes(word) || marked.has(word) || replyTo(review, `word:${word}`);
    const addWordCard = (type, word, places) => cards.push({
      type, key: `word:${word}`, word, places: places.map((p) => ({ ...p, hits: [word] })),
    });
    for (const word of review.words) {
      const places = sentences.filter((s) => s.t.includes(word));
      if (places.length > 0 && !closed(word)) addWordCard('own', word, places);
    }
    const used = (place) => live(review.marks).some((m) => overlaps(m, place));
    for (const c of Core.findForeshadows(text, names, sentences)) {
      const [first] = c.places;
      if (used(first) || review.never.includes(c.word)) continue;
      if (c.type === 'hint') {
        const key = `hint:${Core.signOf(first.t)}`;
        if (!replyTo(review, key)) cards.push({ type: 'hint', key, word: c.word, places: [{ ...first, hits: [c.word] }] });
      } else if (!review.words.includes(c.word) && !closed(c.word)) {
        addWordCard(c.type, c.word, c.places);
      }
    }

    const time = timesOf(sentences);
    if (time.places.length > 1 && !replyTo(review, time.key, time.sign)) cards.push({ type: 'time', ...time });

    const gaps = Core.splitScenes(text, live(review.cuts)).flatMap((s) => s.gaps);
    if (gaps.length > 0) cards.push({ type: 'gaps', key: 'gaps', gaps });
    return cards;
  }

  /** カードへの返事を記録する */
  function answer(review, text, card, reply, names = []) {
    if (!REPLIES.includes(reply)) throw new Error(`知らない返事です: ${reply}`);
    const record = card.sign === undefined ? { reply } : { reply, sign: card.sign };
    const next = { ...review, replies: { ...review.replies, [card.key]: record } };
    if (card.type === 'payoff') {
      if (reply === 'mark') return tie(next, text, card.id, card.places[1]);
      return reply === 'meant' ? changeFore(next, card.id, { keep: true }) : next;
    }
    if (!card.word) return next;
    if (reply === 'no') {
      return {
        ...next,
        replies: without(next.replies, card.key),
        words: next.words.filter((w) => w !== card.word),
        never: [...new Set([...next.never, card.word])],
      };
    }
    if (reply === 'meant') return next;
    const first = card.places[0];
    const last = card.places[card.places.length - 1];
    const name = card.type === 'hint' ? undefined : card.word;
    const added = addFore(next, text, first, { name, word: card.word, names });
    // くり返す言葉は、最初と最後の場所を一度に結ぶ
    return last.a === first.a ? added : tie(added, text, next.nextId, last);
  }

  /** その行を目じるしにした場所 */
  function lineAt(text, a) {
    const end = text.indexOf('\n', a);
    const q = text.slice(a, Math.min(end < 0 ? text.length : end, a + MAX_TEXT));
    return { a, b: a + q.length, q };
  }

  /** 空行のカードの返事。on に入っている所だけ、場面が変わる */
  function answerGaps(review, text, gaps, on) {
    return { ...review, cuts: [...review.cuts.filter((c) => !gaps.includes(c.a)), ...gaps.map((a) => ({ ...lineAt(text, a), on: on.has(a) }))] };
  }

  // ---------- 言葉とテーマ ----------
  function addWord(review, word) {
    return {
      ...review, words: [...new Set([...review.words, word])], never: review.never.filter((w) => w !== word), replies: without(review.replies, `word:${word}`),
    };
  }
  const removeWord = (review, word) => ({ ...review, words: review.words.filter((w) => w !== word), never: review.never.filter((w) => w !== word) });

  const inUnit = (unit, v) => !v.lost && v.a >= unit.a && v.a <= unit.b;
  const levelOf = (review, unit) => (review.levels.find((v) => inUnit(unit, v)) || { level: 1 }).level;
  function setLevel(review, text, unit, level) {
    const others = review.levels.filter((v) => !inUnit(unit, v));
    return { ...review, levels: level === 1 ? others : [...others, { ...lineAt(text, unit.a), level }] };
  }

  /** 書き手が決めた感情。決めていなければ null（言葉からの目安を使う） */
  function feelOf(review, unit) {
    const found = review.feels.find((v) => inUnit(unit, v));
    return found ? found.feel : null;
  }
  /** 同じ所をもう一度選ぶと、目安に戻る */
  function setFeel(review, text, unit, feel) {
    const others = review.feels.filter((v) => !inUnit(unit, v));
    return { ...review, feels: feelOf(review, unit) === feel ? others : [...others, { ...lineAt(text, unit.a), feel }] };
  }

  return {
    ROUND, MAX_WORD, emptyReview, cleanReview, attachReview, moveReview, packReview, live,
    foresOf, openFores, payoffOf, foreAt, addFore, removeFore, changeFore, tie, untie,
    settingsOf, timesOf, replyTo, cardsOf, answer, answerGaps, addWord, removeWord, levelOf, setLevel, feelOf, setFeel,
    clearReply: (review, key) => ({ ...review, replies: without(review.replies, key) }),
  };
});
