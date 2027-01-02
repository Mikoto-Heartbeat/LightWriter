'use strict';

/**
 * 使い方の案内の画面（言葉は tips.js）
 *
 * 初めて使った機能のそばに、小さな案内を 1 つだけ出す。書く手を止めないように、カーソルは取らない。
 * 案内のボタンは、ページを送るか閉じるだけ。原稿にも見直しの記録にも触れない。
 */
window.LightWriterGuide = (() => {
  const Tips = window.LightWriterTips;
  const SEEN_KEY = 'lightwriter:tips';
  const GAP = 12;
  const EDGE = 8;

  /**
   * @param {object} options
   * @param {() => { mod: string, reshuffle: string }} options.keys 今のキーの名前
   * @param {Record<string, () => { inside?: HTMLElement, before?: HTMLElement, beside?: HTMLElement, pad?: number }>} options.places
   *   機能ごとの出す場所。inside：その中の先頭 ／ before：その手前 ／ beside：その横に浮かべる（pad は上下に空ける幅）
   * @param {HTMLElement} options.corner 横に置けないときは、この左下に浮かべる
   */
  function createGuide({ keys, places, corner }) {
    const box = document.createElement('section');
    box.className = 'guide';
    box.setAttribute('role', 'status');
    box.hidden = true;
    const make = (tag, className, text = '') => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      if (tag === 'button') element.type = 'button';
      return element;
    };
    const title = make('strong', 'guide-title');
    const body = make('p', 'guide-text');
    const where = make('small', 'muted');
    const count = make('span', 'muted guide-count');
    const close = make('button', 'link-button muted', '閉じる');
    const next = make('button', 'button primary');
    const foot = make('div', 'guide-foot');
    foot.append(count, close, next);
    box.append(title, body, where, foot);
    document.body.append(box);

    let open = null; // 今出している案内 { id, pages, index, place }
    let again = null; // 一覧から選んで、これから出す機能
    let seen = [];
    try {
      seen = Tips.loadSeen(localStorage.getItem(SEEN_KEY));
    } catch (err) {
      console.error('案内の記録を読めませんでした', err);
    }

    function remember(id) {
      if (seen.includes(id)) return;
      seen.push(id);
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
      } catch (err) {
        console.error('案内を見たことを覚えられませんでした', err);
      }
    }

    /**
     * その機能を使ったときに呼ぶ。初めてなら案内を出して true を返す
     * @param {{ quiet?: boolean }} how quiet：ほかの案内を読んでいる途中なら出さず、次の機会に回す
     */
    function first(id, { quiet = false } = {}) {
      const isAgain = again === id;
      if (!isAgain && (seen.includes(id) || (quiet && open))) return false;
      again = null;
      remember(id);
      open = {
        id, index: 0, pages: Tips.pagesOf(Tips.find(id), { again: isAgain, keys: keys() }), place: places[id] ? places[id]() : {},
      };
      const { inside, before } = open.place;
      box.hidden = true;
      if (inside) inside.prepend(box);
      else if (before) before.before(box);
      else document.body.append(box);
      box.classList.toggle('floating', !inside && !before);
      title.textContent = Tips.find(id).name;
      draw();
      return true;
    }

    /** 一覧から選んだとき。use はその機能を開く操作で、なければ案内だけを出す */
    function replay(id, use) {
      again = id;
      if (use) use();
      else first(id);
    }

    function draw() {
      const { pages, index } = open;
      const last = index === pages.length - 1;
      body.textContent = pages[index].text;
      where.textContent = last ? 'もう一度見るときは、左の「もっと」の「使い方」から' : '';
      count.textContent = pages.length > 1 ? `${index + 1} / ${pages.length}` : '';
      close.hidden = last;
      next.textContent = last ? 'わかった' : '次へ';
      box.hidden = false;
      place();
    }

    function hide(id) {
      if (!open || (id && open.id !== id)) return;
      open = null;
      box.hidden = true;
      document.body.append(box); // 閉じる画面の中に残さない
    }

    /** 操作をしたら、その説明のページを終える */
    function did(event) {
      if (!open) return;
      const index = Tips.pageAfter(open.pages, open.index, event);
      if (index === open.index) return;
      open.index = index;
      draw();
    }

    /** 浮かべる案内を、説明する物を隠さない所に置く */
    function place() {
      if (!open || !box.classList.contains('floating')) return;
      const { beside, pad = 0 } = open.place;
      const { offsetWidth: width, offsetHeight: height } = box;
      const fit = (value, max) => Math.max(EDGE, Math.min(value, max - EDGE));
      const area = corner.getBoundingClientRect();
      let spot = { x: area.left + GAP, y: area.bottom - height - GAP };
      const target = beside && beside.getClientRects().length > 0 ? beside.getBoundingClientRect() : null;
      if (target) {
        const top = target.top - pad;
        const bottom = target.bottom + pad;
        const middle = fit(target.top, window.innerHeight - height);
        const start = fit(target.left, window.innerWidth - width);
        spot = [
          { x: target.right + GAP, y: middle },
          { x: target.left - GAP - width, y: middle },
          { x: start, y: top - GAP - height },
          { x: start, y: bottom + GAP },
        ].find(({ x, y }) => x >= EDGE && y >= EDGE && x + width <= window.innerWidth - EDGE && y + height <= window.innerHeight - EDGE) || spot;
      }
      box.style.left = `${Math.round(fit(spot.x, window.innerWidth - width))}px`;
      box.style.top = `${Math.round(fit(spot.y, window.innerHeight - height))}px`;
    }

    box.addEventListener('mousedown', (event) => event.preventDefault()); // 書いている所からカーソルを取らない
    close.addEventListener('click', () => hide());
    next.addEventListener('click', () => {
      if (open.index === open.pages.length - 1) {
        hide();
        return;
      }
      open.index++;
      draw();
    });
    window.addEventListener('resize', place);
    // 画面（作品、設定など）を閉じたら、その案内も閉じる
    document.addEventListener('close', (event) => {
      if (event.target.contains(box)) hide();
    }, { capture: true });

    return { first, replay, did, hide, place };
  }

  return { createGuide };
})();
