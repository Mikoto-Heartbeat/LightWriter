'use strict';

/**
 * 物語の見直しの画面。本文の右に開くので、見直しながら本文を読んだり直したりできる
 *
 * 「見直す」を押すと、本文の右に、確かめることがカードで 1 枚ずつ、5 枚まで出る。
 * 返事は「印をつける」「わざと」「違う」の 3 つだけ。5 枚が終わると花が一輪咲き、本文に戻る。
 * 伏線の糸、設定と時間、テーマの濃さは、「一覧」から見たいときだけ開く。
 * アプリは場所を見せるだけで、直し方や文章の案は出さない。
 */
window.LightWriterReview = (() => {
  const Core = window.LightWriterReviewCore;
  const State = window.LightWriterReviewState;
  const { feelingOf } = window.LightWriterFeelings;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SAVE_DELAY = 800;
  const REDRAW_DELAY = 400; // 本文を打つ手が止まってから、カードや一覧を書き直すまで
  const MAX_UNDO = 100;
  const FLOWER_MS = 7000;

  // ---------- 部品を組み立てる ----------
  // 文章はいつも「文字」として入れるので、原稿に < や & があっても画面はこわれない
  function h(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    const { style, aria, ...rest } = props;
    Object.assign(element, tag === 'button' ? { type: 'button', ...rest } : rest);
    Object.assign(element.style, style);
    for (const [name, value] of Object.entries(aria || {})) element.setAttribute(`aria-${name}`, String(value));
    element.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== ''));
    return element;
  }
  function s(tag, attributes = {}, ...children) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    element.append(...children);
    return element;
  }
  const button = (text, onclick, className = 'button') => h('button', { className, onclick, textContent: text });
  const link = (text, onclick) => button(text, onclick, 'link-button muted');

  /** 見つけた言葉に色を付けた文 */
  function highlighted(text, hits = []) {
    const nodes = [];
    let rest = text;
    for (const hit of hits) {
      const at = rest.indexOf(hit);
      if (at < 0) continue;
      nodes.push(rest.slice(0, at), h('b', { textContent: hit }));
      rest = rest.slice(at + hit.length);
    }
    return [...nodes, rest];
  }

  /** 1 文字ずつ縦に並べる */
  function vertical(text, max) {
    const letters = [...text];
    const shown = letters.length > max ? [...letters.slice(0, max - 1), '…'] : letters;
    return shown.map((c) => h('span', { textContent: c, className: /[ー…—―〜（）「」『』()-]/.test(c) ? 'turned' : '' }));
  }

  // ---------- カードの言葉 ----------
  const CARD_TEXTS = {
    setting: (c) => [`${c.who}の「${c.attribute}」に、ちがう言葉があります`, ['あとで直す', 'このままでよい', 'ちがっていない']],
    payoff: (c) => [`伏線「${c.name}」は、ここで回収していますか？`, ['糸を結ぶ', '回収しないまま残す', 'ここではない']],
    own: (c) => [`「${c.word}」が、${c.places.length.toLocaleString()} か所に出てきます`, ['伏線として結ぶ', '知っていてくり返した', 'この言葉は、もう出さない']],
    echo: (c) => [`「${c.word}」が、あとでまた出てきます`, ['伏線として結ぶ', '知っていてくり返した', 'この言葉は、もう出さない']],
    hint: (c) => ['含みのある言い方です。あとで効いてきますか？', ['伏線にする', '余韻として残す', `「${c.word}」は、もう出さない`]],
    once: (c) => [`「${c.word}」が出るのは、ここだけです`, ['伏線にする', '一度だけでよい', 'この言葉は、もう出さない']],
    time: () => ['時間の言葉を並べました。流れは合っていますか？', ['合わない。あとで直す', '合わないのは、わざと', '合っている']],
  };
  const REPLIES = [['mark', '印をつける'], ['meant', 'わざと'], ['no', '違う']];

  /**
   * @param {object} options
   * @param {HTMLElement} options.root 見直しの画面を出す場所
   * @param {HTMLElement} options.stage 本文のある場所（終わりの花を咲かせる）
   * @param {() => string} options.getText 今の本文
   * @param {() => { id: string, names: string[] } | null} options.getWork 開いている作品
   * @param {(names: string) => Promise<void>} options.setNames 登場人物の名前を覚える
   * @param {(position: number) => void} options.look カーソルを動かさずに、本文のその場所を見せる
   * @param {(position: number) => void} options.goTo 本文のその場所にカーソルを置く
   * @param {() => void} options.onOpen 右が開いた
   * @param {(how: { looked: boolean, focus: boolean }) => void} options.onClose 右が閉じた
   * @param {(places: { a: number, b: number }[]) => void} options.drawMarks 本文の印に線を引く
   * @param {(places: { a: number, b: number }[]) => void} options.drawPlaces 今のカードの場所に色を付ける
   * @param {(scenes: { breaks: object[], bands: object[] }) => void} options.drawScenes 場面の区切りと感情の色の帯を、本文に出す
   */
  function createReview({ api, root, stage, getText, getWork, setNames, look, goTo, onOpen, onClose, drawMarks, drawPlaces, drawScenes, showToast }) {
    let workId = null; // 記録を読みこめた作品。読みこむまでは null
    let review = State.emptyReview();
    let text = ''; // review の印の位置が合っている文章
    let undo = [];
    let saveTimer = null;
    let saveFailed = false;

    let view = null; // 'card' | 'list' | 'pick'。null なら閉じている
    let section = null; // 一覧の中で開いている所 'threads' | 'facts' | 'feels' | 'wave'
    let redrawTimer = null; // 本文が変わって、書き直しを待っている間だけ数が入る
    let looked = false; // カードから本文の場所を見に行ったか
    let left = 0; // この回で、あと何枚出すか
    let card = null;
    let later = new Set(); // 「あとで」にしたカード
    let showAll = false;
    let changes = new Set(); // 空行のカードで「変わる」を選んだ所
    let picking = 0; // 回収した文を選んでいる伏線の番号

    const names = () => (getWork() ? getWork().names : []);
    const units = () => Core.unitsOf(text, State.live(review.cuts));
    const unitLabel = (list, a) => {
      const unit = list.list.find((u) => a >= u.a && a <= u.b);
      return unit ? `${list.name} ${unit.n}` : list.name;
    };

    // ---------- 読みこみと保存 ----------
    async function call(promise) {
      try {
        return await promise;
      } catch (err) {
        console.error('見直しの記録のやりとりに失敗しました', err);
        return { ok: false, message: 'アプリの中で問題が起きました。' };
      }
    }

    async function open(id) {
      flush();
      workId = null;
      review = State.emptyReview();
      undo = [];
      leave({ focus: false });
      drawMarks([]);
      drawScenes({ breaks: [], bands: [] });
      const result = await call(api.loadReview(id));
      if (!getWork() || getWork().id !== id || workId === id) return; // 待っている間に、別の作品に移った
      if (!result.ok) {
        // 読めないだけかもしれないので、空の記録で上書きしないように、この作品の見直しは止めておく
        showToast(`見直しの記録を読めませんでした。${result.message}`);
        return;
      }
      if (result.value.broken) showToast('見直しの記録がこわれていたので、新しく始めます');
      workId = id;
      saveFailed = false;
      text = getText();
      review = State.attachReview(State.cleanReview(result.value.review), text);
      drawMarks(State.live(review.marks));
      paintScenes();
    }

    const packed = () => JSON.stringify(State.packReview(review, text));

    function scheduleSave(delay) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, delay);
    }

    async function flush() {
      if (saveTimer === null || workId === null) return;
      clearTimeout(saveTimer);
      saveTimer = null;
      reportSave(await call(api.saveReview(workId, packed())));
    }

    function reportSave(result) {
      if (!result.ok && !saveFailed) showToast(`見直しの記録を保存できませんでした。${result.message}`);
      saveFailed = !result.ok;
    }

    /** 窓を閉じる直前の保存 */
    function saveNow() {
      if (saveTimer === null || workId === null) return;
      clearTimeout(saveTimer);
      saveTimer = null;
      try {
        api.saveReviewNow(workId, packed());
      } catch (err) {
        console.error('見直しの記録を保存できませんでした', err); // 原稿の保存と終了は止めない
      }
    }

    /** 本文が変わったら、印を一緒に動かす */
    function textChanged() {
      if (workId === null) return;
      const next = getText();
      if (next === text) return;
      const hasPlaces = review.marks.length + review.cuts.length + review.levels.length > 0;
      review = State.moveReview(review, text, next);
      text = next;
      undo = []; // 前の記録は、前の文章の位置で覚えているので使えない
      if (view) {
        clearTimeout(redrawTimer);
        redrawTimer = setTimeout(render, REDRAW_DELAY);
      }
      paintScenes();
      if (!hasPlaces) return;
      drawMarks(State.live(review.marks));
      scheduleSave(SAVE_DELAY);
    }

    let guesses = new Map(); // 場面の文章ごとの目安。変わっていない場面を数え直さないため
    /** 場面ごとの、読者の感情。書き手が決めた所はそれを、ほかは言葉からの目安を使う */
    function feelingsOf(list) {
      const known = names();
      const next = new Map();
      const out = list.map((unit) => {
        const key = `${known.join('、')}\n${text.slice(unit.a, unit.b)}`;
        const guess = guesses.get(key) || feelingOf(text.slice(unit.a, unit.b), known);
        next.set(key, guess);
        const own = State.feelOf(review, unit);
        return { own, words: guess.words, score: own === null ? guess.score : own };
      });
      guesses = next;
      return out;
    }

    /** 本文に、場面の区切りと、感情の色の帯を出す */
    function paintScenes() {
      const cuts = State.live(review.cuts);
      const breaks = Core.breaksOf(text, Core.splitScenes(text, cuts));
      const { list } = Core.unitsOf(text, cuts);
      if (review.hideBand || list.length === 0) {
        drawScenes({ breaks, bands: [] });
        return;
      }
      const tops = [{ at: 0, blank: false }, ...Core.breaksOf(text, list)];
      drawScenes({ breaks, bands: feelingsOf(list).map(({ score }, i) => ({ ...tops[i], score })) });
    }

    function change(next) {
      undo.push(review);
      if (undo.length > MAX_UNDO) undo.shift();
      review = next;
      changed();
    }
    function changed() {
      drawMarks(State.live(review.marks));
      paintScenes();
      scheduleSave(0);
      if (view) render();
    }
    function undoOnce() {
      if (undo.length === 0) return;
      review = undo.pop();
      left = Math.min(State.ROUND, left + 1);
      card = null; // 戻したカードを、もう一度出す
      changed();
    }

    function isReady() {
      textChanged();
      if (workId === null) showToast('見直しの記録を、まだ読みこめていません');
      return workId !== null;
    }

    // ---------- 書く画面から ----------
    /** 選んだ所か、カーソルのある一文に、伏線の印をつける。もう一度で外れる */
    function toggleMark(start, end) {
      if (!isReady()) return;
      const picked = text.slice(start, end);
      const space = picked.length - picked.trimStart().length;
      const place = picked.trim() ? { a: start + space, b: start + space + picked.trim().length } : Core.sentenceAt(text, start);
      if (!place) {
        showToast('印をつける文に、カーソルを置いてください');
        return;
      }
      const old = State.foreAt(review, place);
      change(old ? State.removeFore(review, old.id) : State.addFore(review, text, place, { names: names() }));
      showToast(old ? '印を外しました' : '伏線の印をつけました');
    }

    function addWord(raw) {
      if (!isReady()) return;
      const word = raw.trim();
      if (!word) return;
      const count = word.length > State.MAX_WORD ? 0 : Core.sentencesOf(text).filter((x) => x.t.includes(word)).length;
      if (count === 0) {
        showToast(word.length > State.MAX_WORD ? `探す言葉は ${State.MAX_WORD} 文字までです` : `「${word}」は、本文に出てきません`);
        return;
      }
      change(State.addWord(review, word));
      showToast(`「${word}」を、次の見直しで出します`);
    }

    // ---------- 開く・閉じる ----------
    function enter(next) {
      if (!isReady()) return;
      hideFlower();
      const opening = view === null;
      view = next;
      root.hidden = false;
      if (opening) {
        looked = false;
        onOpen();
      }
      render({ focus: true });
    }
    function leave({ focus = true } = {}) {
      if (!view) return;
      view = null;
      card = null;
      clearTimeout(redrawTimer);
      redrawTimer = null;
      root.hidden = true;
      root.replaceChildren();
      drawPlaces([]);
      stage.classList.remove('picking');
      onClose({ looked, focus });
    }
    function start() {
      if (view !== 'card') {
        left = State.ROUND;
        later = new Set();
        card = null;
      }
      enter('card');
    }
    function toggleList() {
      if (view === 'list') leave();
      else enter('list');
    }
    function show(next) {
      view = next;
      render({ focus: true });
    }
    function lookAt(position) {
      looked = true;
      look(position);
    }

    function render({ keepScroll = true, focus = false } = {}) {
      if (!view) return;
      clearTimeout(redrawTimer);
      // 右の欄に書きこんでいる途中なら、消してしまわないように、あとにする
      if (redrawTimer !== null && !focus && root.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) {
        redrawTimer = setTimeout(render, REDRAW_DELAY);
        return;
      }
      redrawTimer = null;
      const hadFocus = root.contains(document.activeElement);
      const before = root.querySelector('.review-body');
      const place = keepScroll && before && before.dataset.view === view ? [before.scrollTop, scrollLeftOf(before)] : [0, 0];
      const content = { card: drawCard, list: drawList, pick: drawPick }[view]();
      if (!content) return; // 終わって閉じた
      drawPlaces(view === 'card' && card.places ? card.places : []);
      stage.classList.toggle('picking', view === 'pick');
      root.replaceChildren(drawHeader(), ...content);
      const body = root.querySelector('.review-body');
      body.dataset.view = view;
      body.scrollTop = place[0];
      const wide = body.querySelector('.review-wide');
      if (wide) wide.scrollLeft = place[1];
      // 本文を書いている間は、カーソルを取らない
      if (focus || hadFocus) root.focus({ preventScroll: true });
    }
    const scrollLeftOf = (body) => body.querySelector('.review-wide')?.scrollLeft || 0;

    function drawHeader() {
      return h('header', { className: 'review-head' },
        undo.length > 0 ? link('ひとつ戻す', undoOnce) : null, h('span', { className: 'spacer' }), link('見直しを閉じる', () => leave()));
    }
    const page = (title, ...children) => [h('div', { className: 'review-body' }, h('h2', { textContent: title }), children)];
    const placeLink = (label, position) => h('button', {
      className: 'link-button muted review-look', textContent: label, title: '本文のこの場所を見る', onclick: () => lookAt(position),
    });

    // ---------- カード ----------
    function drawCard() {
      const all = State.cardsOf(review, text, names());
      const cards = [...all.filter((c) => !later.has(c.key)), ...all.filter((c) => later.has(c.key))];
      if (cards.length === 0 && left === State.ROUND) {
        view = 'list';
        return drawList();
      }
      if (cards.length === 0 || left <= 0) {
        leave();
        showFlower();
        return null;
      }
      // 本文を直している間に、見ているカードが別のものに替わらないようにする
      const same = card && !later.has(card.key) ? cards.findIndex((c) => c.key === card.key) : -1;
      if (same > 0) cards.unshift(...cards.splice(same, 1));
      if (!card || card.key !== cards[0].key) {
        showAll = false;
        changes = new Set();
      }
      [card] = cards;
      const under = h('div', { className: 'review-under' },
        h('span', { className: 'muted small', textContent: `あと ${Math.min(left, cards.length)} 枚` }), h('span', { className: 'spacer' }),
        h('button', { className: 'button review-word', hidden: true, onclick: (event) => addWord(event.target.dataset.word) }),
        cards.length > 1 ? link('あとで', () => {
          later.delete(card.key);
          later.add(card.key);
          render({ keepScroll: false });
        }) : null);
      return card.type === 'gaps' ? drawGaps(under) : drawQuestion(under);
    }

    function drawQuestion(under) {
      const [title, notes] = CARD_TEXTS[card.type](card);
      const sentences = Core.sentencesOf(text);
      const list = units();
      let { places } = card;
      const hidden = showAll || card.type === 'time' || places.length <= 4 ? 0 : places.length - 2;
      if (hidden) places = [places[0], places[places.length - 1]];
      const quotes = places.map((p) => drawQuote(p, sentences, list));
      if (hidden) {
        quotes.splice(1, 0, h('p', {}, link(`あいだの ${hidden.toLocaleString()} か所も見る`, () => {
          showAll = true;
          render();
        })));
      }
      const answers = REPLIES.map(([reply, name], i) => h('button', { className: 'review-answer', onclick: () => answer(reply) },
        h('kbd', { textContent: String(i + 1) }), h('strong', { textContent: name }), h('small', { textContent: notes[i] })));
      return [
        h('div', { className: 'review-body' }, h('h2', { textContent: title }), quotes),
        h('div', { className: 'review-foot' }, h('div', { className: 'review-answers' }, answers), under),
      ];
    }

    /** その文と、前後の一文 */
    function drawQuote(place, sentences, list) {
      const near = (from, to) => !/\n\s*\n/.test(text.slice(from, to));
      const previous = sentences.findLast((x) => x.b <= place.a);
      const next = sentences.find((x) => x.a >= place.b);
      return h('div', { className: 'review-quote' },
        placeLink(unitLabel(list, place.a), place.a),
        h('p', {},
          previous && near(previous.b, place.a) ? h('span', { className: 'muted', textContent: text.slice(previous.a, place.a) }) : null,
          highlighted(text.slice(place.a, place.b), place.hits),
          next && near(place.b, next.a) ? h('span', { className: 'muted', textContent: text.slice(place.b, next.b) }) : null));
    }

    function answer(reply) {
      if (!card || card.type === 'gaps') return;
      left--;
      change(State.answer(review, text, card, reply, names()));
    }

    function drawGaps(under) {
      const rows = card.gaps.map((a) => {
        const state = h('small');
        const row = h('button', {
          className: 'review-gap',
          onclick: () => {
            if (!changes.delete(a)) changes.add(a);
            paint();
          },
        }, state, h('span', { textContent: text.slice(a, a + 200).trim().split('\n')[0].slice(0, 36) }));
        const paint = () => {
          row.setAttribute('aria-pressed', String(changes.has(a)));
          state.textContent = changes.has(a) ? 'ここで変わる' : '続いている';
        };
        paint();
        return row;
      });
      return [
        h('div', { className: 'review-body' },
          h('h2', { textContent: `空行が ${card.gaps.length.toLocaleString()} か所あります。場面が変わるのは？` }),
          h('p', { className: 'muted', textContent: '変わる所だけを押してください。ほかは、続いている場面として扱います。' }), rows),
        h('div', { className: 'review-foot' }, button('これでよい　Enter', answerGaps, 'button primary'), under),
      ];
    }
    function answerGaps() {
      left--;
      change(State.answerGaps(review, text, card.gaps, changes));
    }

    // ---------- 一覧 ----------
    function drawList() {
      const count = State.cardsOf(review, text, names()).length;
      const fores = State.foresOf(review);
      const open = State.openFores(review).length;
      const sentences = Core.sentencesOf(text);
      const time = State.timesOf(sentences);
      const fixes = [...State.settingsOf(names(), sentences), time].filter((g) => State.replyTo(review, g.key, g.sign) === 'mark').length;
      const list = units();
      const felt = State.live(review.feels).length;
      const changed = list.list.filter((u) => State.levelOf(review, u) !== 1).length;
      // 押すと、その場で開いたり閉じたりする
      const row = (name, note, key, draw) => [h('button', {
        className: 'review-row',
        aria: { expanded: section === key },
        onclick: () => {
          section = section === key ? null : key;
          render({ focus: true });
        },
      }, h('span', { textContent: name }), h('small', { textContent: note })), section === key ? h('div', { className: 'review-section' }, draw()) : null];
      const known = new Set([...review.words, ...review.never, ...fores.map((m) => m.word)]);
      const chips = Core.shortWords(text, names()).filter((w) => !known.has(w) && !State.replyTo(review, `word:${w}`));
      const input = h('input', { type: 'text', maxLength: State.MAX_WORD, placeholder: '例：約束', className: 'review-input' });
      input.setAttribute('aria-label', '探す言葉');
      const removable = (title, words) => (words.length === 0 ? null : h('p', { className: 'muted small' }, title,
        words.map((w) => link(`${w} ✕`, () => change(State.removeWord(review, w))))));

      const title = !text.trim() ? 'まだ文章がありません' : count ? '見直しの一覧' : 'いま確かめることは、ありません';
      return page(title,
        count ? h('p', {}, button(`もっと見る（あと ${count.toLocaleString()} 枚）`, start)) : null,
        row('伏線の糸', fores.length ? `結んだもの ${fores.length - open}、まだのもの ${open}` : 'まだ印はありません', 'threads', drawThreads),
        row('設定と時間', fixes ? `あとで直すもの ${fixes}` : 'あとで直す印はありません', 'facts', drawFacts),
        row('読者の感情の起伏', felt ? `自分で決めた所 ${felt}、ほかはアプリの目安` : '言葉からつけた目安です', 'feels', drawFeels),
        row('テーマの濃さの流れ', changed ? `${changed} か所を変えました` : 'すべて「ふつう」です', 'wave', drawTheme),
        chips.length ? [h('h3', { textContent: '気になる言葉があれば、押して足せます' }),
          h('p', { className: 'muted small', textContent: '短すぎて自動では選べない、よく出る言葉です。足すと、カードが 1 枚増えます。' }),
          h('div', { className: 'review-chips' }, chips.map((w) => button(w, () => addWord(w))))] : null,
        h('h3', { textContent: '探す言葉を足す' }),
        h('form', {
          className: 'review-form',
          onsubmit: (event) => {
            event.preventDefault();
            addWord(input.value);
          },
        }, input, h('button', { type: 'submit', className: 'button', textContent: '足す' })),
        removable('探している言葉：', review.words), removable('もう出さない言葉：', review.never),
        review.cuts.length ? h('p', {}, link('空行の区切りを選び直す', () => {
          left = State.ROUND;
          change({ ...review, cuts: [] });
        })) : null);
    }

    // ---------- 伏線の糸 ----------
    function drawThreads() {
      const fores = State.foresOf(review);
      const open = State.openFores(review);
      const list = units();
      const item = (mark) => {
        const pay = State.payoffOf(review, mark.id);
        const name = h('input', {
          type: 'text', value: mark.name, maxLength: 60, className: 'review-input', id: `thread-${mark.id}`,
          onchange: () => change(State.changeFore(review, mark.id, { name: name.value.trim() || mark.name })),
        });
        name.setAttribute('aria-label', '伏線の呼び名');
        const where = (place, after) => (place.lost ? h('small', { textContent: '本文から消えました' }) : placeLink(unitLabel(list, place.a) + after, place.a));
        return h('div', { className: 'review-thread' }, name,
          h('div', {}, h('p', { textContent: mark.q }), where(mark, ''),
            pay ? [h('p', { textContent: pay.q }), where(pay, ' で回収')] : null),
          h('div', { className: 'review-actions' },
            pay ? link('糸をほどく', () => change(State.untie(review, mark.id)))
              : mark.keep ? link('「わざと」をやめる', () => change(State.changeFore(review, mark.id, { keep: false })))
                : mark.lost ? null : [button('回収した文を選ぶ', () => {
                  picking = mark.id;
                  show('pick');
                }), button('わざと', () => change(State.changeFore(review, mark.id, { keep: true })))],
            link('印を外す', () => change(State.removeFore(review, mark.id)))));
      };
      const done = fores.filter((m) => !open.includes(m));
      if (fores.length === 0) return h('p', { className: 'muted', textContent: '本文の文にカーソルを置いて「伏線の印」を押すと、ここに並びます。' });
      return [h('p', { className: 'muted', textContent: 'ほどけた糸は下に垂れ、回収した糸は上で結ばれます。' }),
        h('div', { className: 'review-wide' }, drawLoom(fores, list)),
        open.length ? [h('h3', { textContent: 'まだ回収していない' }), open.map(item)] : null,
        done.length ? [h('h3', { textContent: '行き先が決まった' }), done.map(item)] : null];
    }

    const widthFor = (count, each, side = 0) => Math.max(Math.min(980, root.clientWidth - 56), side + count * each);

    function drawLoom(fores, { name, list }) {
      const width = widthFor(list.length, 74);
      const step = width / Math.max(1, list.length);
      const axis = 170;
      const indexOf = (place) => list.findIndex((u) => place.a >= u.a && place.a <= u.b);
      const x = (index) => step * (index + 0.5);
      const svg = s('svg', { 'aria-hidden': 'true' }, s('line', { x1: 0, x2: width, y1: axis, y2: axis, class: 'axis' }));
      const loom = h('div', { className: 'review-loom', style: { width: `${width}px` } }, svg);
      const hanging = new Map(); // 場面ごとの、垂れている糸の数
      const tops = [];
      const jump = (mark) => () => {
        const input = document.getElementById(`thread-${mark.id}`);
        input.scrollIntoView({ block: 'center' });
        input.focus({ preventScroll: true });
      };
      for (const mark of fores) {
        const from = mark.lost ? -1 : indexOf(mark);
        if (from < 0) continue;
        const pay = State.payoffOf(review, mark.id);
        const to = pay ? indexOf(pay) : -1;
        if (to >= 0) {
          const [x1, x2] = from === to ? [x(from) - 7, x(from) + 7] : [x(from), x(to)];
          const middle = (x1 + x2) / 2;
          let height = Math.min(140, 34 + (100 * Math.abs(x2 - x1)) / width);
          while (height > 24 && tops.some((t) => Math.abs(t.x - middle) < 84 && Math.abs(t.height - height) < 20)) height -= 20;
          tops.push({ x: middle, height });
          const bulge = from === to ? 22 : 0; // 同じ場面の中で回収したときは、小さな輪にする
          const top = axis - height * 1.33;
          svg.append(s('path', { class: 'thread', d: `M${x1} ${axis}C${x1 - bulge} ${top},${x2 + bulge} ${top},${x2} ${axis}` }));
          loom.append(h('button', { className: 'review-knot', textContent: mark.name, style: { left: `${middle}px`, top: `${axis - height - 12}px` }, onclick: jump(mark) }));
        } else {
          const nth = hanging.get(from) || 0;
          hanging.set(from, nth + 1);
          const end = x(from) + nth * 34;
          const length = 34 + (nth % 2) * 12;
          svg.append(s('path', { class: mark.keep ? 'thread kept' : 'thread', d: `M${x(from)} ${axis}C${x(from)} ${axis + 26},${end} ${axis + 14},${end} ${axis + length}` }));
          loom.append(h('button', {
            className: mark.keep ? 'review-tag kept' : 'review-tag', aria: { label: mark.name }, style: { left: `${end - 16}px`, top: `${axis + length}px` }, onclick: jump(mark),
          }, vertical(mark.name, 7)));
        }
      }
      list.forEach((unit, i) => {
        svg.append(s('circle', { cx: x(i), cy: axis, r: 5, class: 'knot' }));
        loom.append(h('span', { className: 'review-place', textContent: `${name} ${unit.n}`, style: { left: `${x(i)}px` } }));
      });
      return loom;
    }

    /** 回収した文を、本文をそのまま押して選ぶ */
    function drawPick() {
      const mark = State.foresOf(review).find((m) => m.id === picking);
      if (!mark) {
        view = 'list';
        return drawList();
      }
      return page(`「${mark.name}」を回収した文を、本文の中で押してください`,
        h('div', { className: 'review-quote' }, h('p', { textContent: mark.q })), button('やめる', () => show('list')));
    }
    function pickAt(position) {
      if (view !== 'pick' || !isReady()) return;
      const mark = State.foresOf(review).find((m) => m.id === picking);
      const sentence = Core.sentenceAt(text, position);
      if (!mark || !sentence) return;
      if (sentence.a < mark.b && mark.a < sentence.b) {
        showToast('ここは、印をつけた文です。回収した文を押してください');
        return;
      }
      view = 'list';
      change(State.tie(review, text, mark.id, sentence));
      showToast(`「${mark.name}」の糸を結びました`);
    }

    // ---------- 設定と時間 ----------
    function drawFacts() {
      const list = units();
      const sentences = Core.sentencesOf(text);
      const states = { mark: 'あとで直す', meant: 'わざと', no: 'ちがっていない' };
      const group = (title, g, no = states.no) => {
        const reply = State.replyTo(review, g.key, g.sign);
        return h('section', { className: 'review-group' },
          h('header', {}, h('strong', { textContent: title }),
            reply ? h('span', { className: reply === 'mark' ? 'review-fix' : 'muted', textContent: reply === 'no' ? no : states[reply] }) : null,
            reply ? link('返事を取り消す', () => change(State.clearReply(review, g.key))) : null),
          g.places.map((p) => h('div', { className: 'review-line' },
            placeLink(unitLabel(list, p.a), p.a), h('p', {}, highlighted(p.t, p.hits)), link('本文を直す', () => goTo(p.a)))));
      };
      const input = h('input', { type: 'text', value: names().join('、'), placeholder: '例：春樹、澪', className: 'review-input' });
      input.addEventListener('change', async () => {
        await setNames(input.value);
        if (section === 'facts') render();
      });
      const settings = State.settingsOf(names(), sentences);
      const times = State.timesOf(sentences);
      return [h('label', { className: 'review-field' }, h('small', { textContent: '登場人物の名前（この作品だけ。「私」「彼女」のような呼び方も入れられます）' }), input),
        settings.length ? settings.map((g) => group(`${g.who}の「${g.attribute}」`, g))
          : h('p', { className: 'muted', textContent: '名前と、体や年齢の言葉が同じ文にあると、ここに並びます。' }),
        times.places.length ? group('時間の言葉', times, '合っている') : null];
    }

    // ---------- 波（テーマの濃さ、読者の感情） ----------
    /**
     * 場面を横に並べた波。上・中・下のどこかを押して決める
     * @param {{ list: object[], name: string }} of 場面の並び
     * @param {{ height: number, chosen: number, dot: string, title?: string }[]} values 場面ごとの高さ（0〜2）と、今選んでいる段
     * @param {string[]} labels 上から順の呼び名
     */
    function drawWave({ name, list }, values, labels, kind, choose) {
      const side = 60;
      const width = widthFor(list.length, 40, side);
      const step = (width - side) / Math.max(1, list.length);
      const points = values.map((value, i) => ({ ...value, x: side + step * (i + 0.5), y: 200 - value.height * 80 }));
      let curve = '';
      points.forEach((p, i) => {
        const before = points[i - 1];
        const middle = before ? (before.x + p.x) / 2 : 0;
        curve += before ? `C${middle} ${before.y},${middle} ${p.y},${p.x} ${p.y}` : `M${side} ${p.y}L${p.x} ${p.y}`;
      });
      const svg = s('svg', { 'aria-hidden': 'true' });
      if (points.length) {
        curve += `L${width} ${points[points.length - 1].y}`;
        svg.append(s('linearGradient', { id: 'feelWater', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: 40, y2: 200 },
          ...['warm', 'calm', 'cold'].map((feel, i) => s('stop', { offset: i / 2, class: `feel-${feel}` }))));
        svg.append(s('path', { class: `water ${kind}`, d: `${curve}L${width} 240L${side} 240Z` }), s('path', { class: `thread ${kind}`, d: curve }),
          ...points.map((p) => s('circle', { cx: p.x, cy: p.y, r: 5, class: `knot ${p.dot}` })));
      }
      return h('div', { className: 'review-wide' }, h('div', { className: 'review-wave', style: { width: `${width}px` } }, svg,
        labels.map((label, i) => h('small', { textContent: label, style: { top: `${29 + i * 80}px` } })),
        points.map((p, i) => h('div', { className: p.dot, title: p.title || '', style: { left: `${side + step * i}px`, width: `${step}px` } },
          labels.map((label, k) => h('button', {
            aria: { label: `${name} ${list[i].n} を「${label}」にする`, pressed: p.chosen === 2 - k },
            onclick: () => choose(list[i], 2 - k),
          })),
          h('small', { textContent: String(list[i].n) }), h('div', {}, vertical(list[i].title, 9))))));
    }

    function drawTheme() {
      const all = units();
      const themed = Core.findThemeWords(review.theme, Core.sentencesOf(text));
      const values = all.list.map((unit) => {
        const level = State.levelOf(review, unit);
        return { height: level, chosen: level, dot: themed.some((t) => t.a >= unit.a && t.a <= unit.b) ? 'filled' : '' };
      });
      const theme = h('input', {
        type: 'text', value: review.theme, maxLength: 200, placeholder: '一文で書いてみてください', className: 'review-input review-theme',
        onchange: () => change({ ...review, theme: theme.value.trim() }),
      });
      return [h('p', { className: 'muted', textContent: 'はじめは、すべて「ふつう」です。濃い所と、うすい所だけを押してください。' }),
        h('label', { className: 'review-field' }, h('small', { textContent: 'この物語のテーマ' }), theme),
        drawWave(all, values, ['濃い', 'ふつう', 'うすい'], '', (unit, level) => change(State.setLevel(review, text, unit, level))),
        themed.length ? h('p', { className: 'muted small', textContent: `金色の点は、テーマと同じ言葉が出る${all.name}です。` }) : null];
    }

    function drawFeels() {
      const all = units();
      const values = feelingsOf(all.list).map(({ own, words, score }) => ({
        height: score + 1,
        chosen: own === null ? -1 : own + 1,
        dot: own === null ? '' : 'filled',
        title: own !== null ? '自分で決めた所' : words.length ? `手がかりの言葉：${words.slice(0, 8).join('、')}` : '手がかりの言葉なし',
      }));
      const band = h('input', { type: 'checkbox', checked: !review.hideBand, onchange: () => change({ ...review, hideBand: !band.checked }) });
      return [h('p', { className: 'muted', textContent: '本文の言葉からつけた目安で、正解ではありません。違う所だけを押して直せます。もう一度押すと、目安に戻ります。' }),
        drawWave(all, values, ['暖かい', 'ふつう', '冷たい'], 'feel', (unit, k) => change(State.setFeel(review, text, unit, k - 1))),
        h('p', { className: 'muted small', textContent: '「暖かい」は喜びや安らぎ、「冷たい」は不安、怖さ、悲しみなど。金色の点は、自分で決めた所です。' }),
        h('label', { className: 'review-check' }, band, '本文の横に色の帯を出す')];
    }

    // ---------- 終わりの花 ----------
    let flower = null;
    function hideFlower() {
      if (flower) flower.remove();
      flower = null;
    }
    /** 5 枚が終わったお祝いの一輪。文字数で咲く花束の数は変えない */
    function showFlower() {
      hideFlower();
      const r = 30;
      const petal = `M0 0C${-r / 2} ${-r * 0.3},${-r * 0.55} ${-r * 0.9},0 ${-r}C${r * 0.55} ${-r * 0.9},${r / 2} ${-r * 0.3},0 0Z`;
      const stops = [[0, '#f6c9d2'], [0.35, '#c2324f'], [0.75, '#8e1430'], [1, '#5a0a1f']];
      const own = s('svg', { viewBox: '-40 -40 80 80', width: 96, height: 96, class: 'review-flower', 'aria-hidden': 'true' },
        s('defs', {}, s('radialGradient', { id: 'reviewPetal', cx: 0.5, cy: 0.95, r: 1 }, ...stops.map(([offset, color]) => s('stop', { offset, 'stop-color': color })))),
        s('g', {}, ...[0, 72, 144, 216, 288].map((turn) => s('path', { d: petal, transform: `rotate(${turn})`, fill: 'url(#reviewPetal)' })),
          s('circle', { r: 6.6, fill: '#2a0410' }), s('circle', { r: 2.4, fill: '#e8c46a' })));
      flower = own;
      stage.append(own);
      setTimeout(() => {
        if (flower === own) hideFlower();
      }, FLOWER_MS);
    }

    // ---------- キー ----------
    document.addEventListener('keydown', (event) => {
      if (!view || event.isComposing || event.defaultPrevented || !root.contains(event.target)) return; // 本文で打っているキーは、本文のもの
      const typing = event.target.matches('input');
      const mod = event.metaKey || event.ctrlKey;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (view === 'pick') show('list');
        else leave();
      } else if (mod && !event.shiftKey && event.code === 'KeyZ' && !typing) {
        event.preventDefault();
        undoOnce();
      } else if (view === 'card' && card && !mod && !event.altKey && !event.shiftKey && !event.repeat) {
        const digit = /^(?:Digit|Numpad)([123])$/.exec(event.code);
        if (digit && card.type !== 'gaps') {
          event.preventDefault();
          answer(REPLIES[digit[1] - 1][0]);
        } else if (event.key === 'Enter' && card.type === 'gaps' && !event.target.matches('button:not(.review-gap)')) {
          event.preventDefault();
          answerGaps();
        }
      }
    });
    // 本文を打った直後は、カードや一覧の場所が古い。先に書き直して、古い場所に印をつけないようにする
    for (const type of ['click', 'keydown']) {
      root.addEventListener(type, (event) => {
        if (redrawTimer === null || event.target.matches('input')) return;
        event.preventDefault();
        event.stopPropagation();
        render({ focus: true });
      }, { capture: true });
    }
    // カードの文の中で短い言葉を選ぶと、その場で「探す言葉」に足せる
    document.addEventListener('selectionchange', () => {
      const wordButton = view === 'card' && root.querySelector('.review-word');
      if (!wordButton) return;
      const selection = document.getSelection();
      const picked = selection.toString().trim();
      wordButton.hidden = !picked || picked.length > 10 || /[\n。、]/.test(picked) || !root.querySelector('.review-body').contains(selection.anchorNode);
      wordButton.dataset.word = picked;
      wordButton.textContent = `「${picked}」も探す`;
    });
    window.addEventListener('resize', () => {
      if (view === 'list' && section && !(document.activeElement || document.body).matches('input')) render();
    });

    return { open, textChanged, flush, saveNow, toggleMark, addWord, start, toggleList, pickAt, close: leave, isOpen: () => view !== null, isListOpen: () => view === 'list' };
  }

  return { createReview };
})();
