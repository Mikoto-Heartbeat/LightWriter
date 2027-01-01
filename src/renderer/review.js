'use strict';

/**
 * 物語の見直しの画面
 *
 * 「見直す」を押すと、確かめることがカードで 1 枚ずつ、5 枚まで出る。
 * 返事は「印をつける」「わざと」「違う」の 3 つだけ。5 枚が終わると花が一輪咲き、本文に戻る。
 * 伏線の糸、設定と時間、テーマの濃さは、「一覧」から見たいときだけ開く。
 * アプリは場所を見せるだけで、直し方や文章の案は出さない。
 */
window.LightWriterReview = (() => {
  const Core = window.LightWriterReviewCore;
  const State = window.LightWriterReviewState;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SAVE_DELAY = 800;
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
   * @param {HTMLElement[]} options.behind 見直しの間、さわれないようにする部分
   * @param {() => string} options.getText 今の本文
   * @param {() => { id: string, names: string[] } | null} options.getWork 開いている作品
   * @param {(names: string) => Promise<void>} options.setNames 登場人物の名前を覚える
   * @param {(position?: number) => void} options.onLeave 本文に戻る。position があれば、その場所を開く
   * @param {(places: { a: number, b: number }[]) => void} options.drawMarks 本文の印に線を引く
   */
  function createReview({ api, root, behind, getText, getWork, setNames, onLeave, drawMarks, showToast }) {
    let workId = null; // 記録を読みこめた作品。読みこむまでは null
    let review = State.emptyReview();
    let text = ''; // review の印の位置が合っている文章
    let undo = [];
    let saveTimer = null;
    let saveFailed = false;

    let view = null; // 'card' | 'list' | 'threads' | 'pick' | 'facts' | 'wave'。null なら書く画面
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
      leave({ silent: true });
      drawMarks([]);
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
      if (!hasPlaces) return;
      drawMarks(State.live(review.marks));
      scheduleSave(SAVE_DELAY);
    }

    function change(next) {
      undo.push(review);
      if (undo.length > MAX_UNDO) undo.shift();
      review = next;
      changed();
    }
    function changed() {
      drawMarks(State.live(review.marks));
      scheduleSave(0);
      if (view) render();
    }
    function undoOnce() {
      if (undo.length === 0) return;
      review = undo.pop();
      left = Math.min(State.ROUND, left + 1);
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
      if (view || !isReady()) return;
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
      for (const element of behind) element.inert = true;
      root.hidden = false;
      view = next;
      render();
    }
    function leave({ position, silent = false } = {}) {
      if (!view) return;
      view = null;
      card = null;
      root.hidden = true;
      root.replaceChildren();
      for (const element of behind) element.inert = false;
      if (!silent) onLeave(position);
    }
    function start() {
      left = State.ROUND;
      later = new Set();
      if (view) show('card');
      else enter('card');
    }
    function show(next) {
      view = next;
      render();
    }

    function render({ keepScroll = true } = {}) {
      const before = root.querySelector('.review-body');
      const place = keepScroll && before && before.dataset.view === view ? [before.scrollTop, scrollLeftOf(before)] : [0, 0];
      const draw = { card: drawCard, list: drawList, threads: drawThreads, pick: drawPick, facts: drawFacts, wave: drawWave }[view];
      const content = draw();
      if (!content) return; // 書く画面に戻った
      root.replaceChildren(drawHeader(), ...content);
      const body = root.querySelector('.review-body');
      body.dataset.view = view;
      body.scrollTop = place[0];
      const wide = body.querySelector('.review-wide');
      if (wide) wide.scrollLeft = place[1];
      if (view === 'pick') body.querySelector('mark')?.scrollIntoView({ block: 'center' });
      if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
    }
    const scrollLeftOf = (body) => body.querySelector('.review-wide')?.scrollLeft || 0;

    function drawHeader() {
      const back = view === 'card' ? button('一覧', () => show('list')) : view === 'list' ? null : button('一覧に戻る', () => show('list'));
      return h('header', { className: 'toolbar' },
        h('h1', { className: 'logo', textContent: '見直し' }), h('span', { className: 'spacer' }),
        undo.length > 0 ? link('ひとつ戻す', undoOnce) : null, back, button('書く画面に戻る', () => leave()));
    }
    const page = (title, note, ...children) => [h('div', { className: 'review-body' }, h('div', { className: 'review-page' },
      h('h2', { textContent: title }), note ? h('p', { className: 'muted', textContent: note }) : null, children))];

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
        h('div', { className: 'review-body' }, h('div', { className: 'review-sheet' }, h('h2', { textContent: title }), quotes)),
        h('div', { className: 'review-foot' }, h('div', { className: 'review-sheet' }, h('div', { className: 'review-answers' }, answers), under)),
      ];
    }

    /** その文と、前後の一文 */
    function drawQuote(place, sentences, list) {
      const near = (from, to) => !/\n\s*\n/.test(text.slice(from, to));
      const previous = sentences.findLast((x) => x.b <= place.a);
      const next = sentences.find((x) => x.a >= place.b);
      return h('div', { className: 'review-quote' },
        h('small', { textContent: unitLabel(list, place.a) }),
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
        h('div', { className: 'review-body' }, h('div', { className: 'review-sheet' },
          h('h2', { textContent: `空行が ${card.gaps.length.toLocaleString()} か所あります。場面が変わるのは？` }),
          h('p', { className: 'muted', textContent: '変わる所だけを押してください。ほかは、続いている場面として扱います。' }), rows)),
        h('div', { className: 'review-foot' }, h('div', { className: 'review-sheet' }, button('これでよい　Enter', answerGaps, 'button primary'), under)),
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
      const changed = list.list.filter((u) => State.levelOf(review, u) !== 1).length;
      const row = (name, note, next) => h('button', { className: 'review-row', onclick: () => show(next) }, h('span', { textContent: name }), h('small', { textContent: note }));
      const known = new Set([...review.words, ...review.never, ...fores.map((m) => m.word)]);
      const chips = Core.shortWords(text, names()).filter((w) => !known.has(w) && !State.replyTo(review, `word:${w}`));
      const input = h('input', { type: 'text', maxLength: State.MAX_WORD, placeholder: '例：約束', className: 'review-input' });
      input.setAttribute('aria-label', '探す言葉');
      const removable = (title, words) => (words.length === 0 ? null : h('p', { className: 'muted small' }, title,
        words.map((w) => link(`${w} ✕`, () => change(State.removeWord(review, w))))));

      const title = !text.trim() ? 'まだ文章がありません' : count ? '見直しの一覧' : 'いま確かめることは、ありません';
      return page(title, '',
        count ? h('p', {}, button(`もっと見る（あと ${count.toLocaleString()} 枚）`, start)) : null,
        row('伏線の糸', fores.length ? `結んだもの ${fores.length - open}、まだのもの ${open}` : 'まだ印はありません', 'threads'),
        row('設定と時間', fixes ? `あとで直すもの ${fixes}` : 'あとで直す印はありません', 'facts'),
        row('テーマの濃さの流れ', changed ? `${changed} か所を変えました` : 'すべて「ふつう」です', 'wave'),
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
        const where = (place) => (place.lost ? '本文から消えました' : unitLabel(list, place.a));
        return h('div', { className: 'review-thread' }, name,
          h('div', {}, h('p', { textContent: mark.q }), h('small', { textContent: where(mark) }),
            pay ? [h('p', { textContent: pay.q }), h('small', { textContent: `${where(pay)} で回収` })] : null),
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
      const title = fores.length === 0 ? '伏線の印は、まだありません'
        : open.length ? `まだ結ばれていない伏線が ${open.length} つ` : '伏線は、すべて行き先が決まりました';
      return page(title, fores.length ? 'ほどけた糸は下に垂れ、回収した糸は上で結ばれます。' : '',
        fores.length ? h('div', { className: 'review-wide' }, drawLoom(fores, list)) : null,
        open.length ? [h('h3', { textContent: 'まだ回収していない' }), open.map(item)] : null,
        done.length ? [h('h3', { textContent: '行き先が決まった' }), done.map(item)] : null);
    }

    const widthFor = (count, each, side = 0) => Math.max(Math.min(980, root.clientWidth - 68), side + count * each);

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

    /** 回収した文を、本文の中から押して選ぶ */
    function drawPick() {
      const mark = State.foresOf(review).find((m) => m.id === picking);
      if (!mark) {
        view = 'threads';
        return drawThreads();
      }
      const nodes = [];
      let at = 0;
      for (const sentence of Core.sentencesOf(text)) {
        nodes.push(text.slice(at, sentence.a));
        const isMark = sentence.a < mark.b && mark.a < sentence.b;
        nodes.push(isMark ? h('mark', { textContent: sentence.t }) : h('button', {
          textContent: sentence.t,
          onclick: () => {
            view = 'threads';
            change(State.tie(review, text, mark.id, sentence));
          },
        }));
        at = sentence.b;
      }
      return page(`「${mark.name}」を回収した文を押してください`, '', h('div', { className: 'review-pick' }, nodes));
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
            h('small', { textContent: unitLabel(list, p.a) }), h('p', {}, highlighted(p.t, p.hits)), link('本文を直す', () => leave({ position: p.a })))));
      };
      const input = h('input', { type: 'text', value: names().join('、'), placeholder: '例：春樹、澪', className: 'review-input' });
      input.addEventListener('change', async () => {
        await setNames(input.value);
        if (view === 'facts') render();
      });
      const settings = State.settingsOf(names(), sentences);
      const times = State.timesOf(sentences);
      return page('設定と時間', '',
        h('label', { className: 'review-field' }, h('small', { textContent: '登場人物の名前（この作品だけ。「私」「彼女」のような呼び方も入れられます）' }), input),
        settings.length ? settings.map((g) => group(`${g.who}の「${g.attribute}」`, g))
          : h('p', { className: 'muted', textContent: '名前と、体や年齢の言葉が同じ文にあると、ここに並びます。' }),
        times.places.length ? group('時間の言葉', times, '合っている') : null);
    }

    // ---------- テーマの濃さ ----------
    function drawWave() {
      const { name, list } = units();
      const side = 52;
      const width = widthFor(list.length, 40, side);
      const step = (width - side) / Math.max(1, list.length);
      const themed = Core.findThemeWords(review.theme, Core.sentencesOf(text));
      const points = list.map((unit, i) => ({
        unit, x: side + step * (i + 0.5), y: 200 - State.levelOf(review, unit) * 80, themed: themed.some((t) => t.a >= unit.a && t.a <= unit.b),
      }));
      let curve = '';
      points.forEach((p, i) => {
        const before = points[i - 1];
        const middle = before ? (before.x + p.x) / 2 : 0;
        curve += before ? `C${middle} ${before.y},${middle} ${p.y},${p.x} ${p.y}` : `M${side} ${p.y}L${p.x} ${p.y}`;
      });
      const svg = s('svg', { 'aria-hidden': 'true' });
      if (points.length) {
        curve += `L${width} ${points[points.length - 1].y}`;
        svg.append(s('path', { class: 'water', d: `${curve}L${width} 240L${side} 240Z` }), s('path', { class: 'thread', d: curve }),
          ...points.map((p) => s('circle', { cx: p.x, cy: p.y, r: 5, class: p.themed ? 'knot themed' : 'knot' })));
      }
      const LEVELS = [[2, '濃い'], [1, 'ふつう'], [0, 'うすい']];
      const wave = h('div', { className: 'review-wave', style: { width: `${width}px` } }, svg,
        LEVELS.map(([level, label]) => h('small', { textContent: label, style: { top: `${189 - level * 80}px` } })),
        points.map((p, i) => h('div', { className: p.themed ? 'themed' : '', style: { left: `${side + step * i}px`, width: `${step}px` } },
          LEVELS.map(([level, label]) => h('button', {
            aria: { label: `${name} ${p.unit.n} を「${label}」にする`, pressed: State.levelOf(review, p.unit) === level },
            onclick: () => change(State.setLevel(review, text, p.unit, level)),
          })),
          h('small', { textContent: String(p.unit.n) }), h('div', {}, vertical(p.unit.title, 9)))));
      const theme = h('input', {
        type: 'text', value: review.theme, maxLength: 200, placeholder: '一文で書いてみてください', className: 'review-input review-theme',
        onchange: () => change({ ...review, theme: theme.value.trim() }),
      });
      return page('テーマの濃さの流れ', 'はじめは、すべて「ふつう」です。濃い所と、うすい所だけを押してください。',
        h('label', { className: 'review-field' }, h('small', { textContent: 'この物語のテーマ' }), theme),
        h('div', { className: 'review-wide' }, wave),
        themed.length ? h('p', { className: 'muted small', textContent: `金色の点は、テーマと同じ言葉が出る${name}です。` }) : null);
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
      document.body.append(own);
      setTimeout(() => {
        if (flower === own) hideFlower();
      }, FLOWER_MS);
    }

    // ---------- キー ----------
    document.addEventListener('keydown', (event) => {
      if (!view || event.isComposing) return;
      const typing = event.target.matches('input');
      const mod = event.metaKey || event.ctrlKey;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (view === 'card' || view === 'list') leave();
        else show(view === 'pick' ? 'threads' : 'list');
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
      if ((view === 'threads' || view === 'wave') && !(document.activeElement || document.body).matches('input')) render();
    });

    return { open, textChanged, flush, saveNow, toggleMark, addWord, start, showList: () => enter('list'), isOpen: () => view !== null };
  }

  return { createReview };
})();
