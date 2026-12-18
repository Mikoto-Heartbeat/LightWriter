'use strict';

/**
 * 画面の動き
 *
 * - エディターへの入力を見張り、「。」で文が終わったら候補を問い合わせる
 * - 書いている行のすぐ下に、候補の吹き出し（上段＝言い換え／下段＝要素を足す）を出す
 * - Tab で候補を選ぶと、本文の中にうすい色で「お試し表示」する
 * - Enter で決定、Esc でやめる、入れ替えキー（初期は Ctrl+R）で別の候補に入れ替える
 * - 設定画面で、候補を出すタイミングや入れ替えキーを変える
 */

(() => {
  const api = window.lightwriter;
  const IS_MAC = /Mac/i.test(navigator.platform);

  const wrap = document.getElementById('editor-wrap');
  const editor = document.getElementById('editor');
  const mirror = document.getElementById('mirror');
  const popup = document.getElementById('suggest-popup');
  const analysisLabel = document.getElementById('suggest-analysis');
  const keysLabel = document.getElementById('suggest-keys');
  const noteLabel = document.getElementById('suggest-note');
  const replaceList = document.getElementById('replace-list');
  const addList = document.getElementById('add-list');
  const charCount = document.getElementById('char-count');
  const modeLabel = document.getElementById('mode-label');
  const settingsButton = document.getElementById('settings-button');
  const settingsDialog = document.getElementById('settings-dialog');
  const settingsForm = document.getElementById('settings-form');
  const settingsCancel = document.getElementById('settings-cancel');
  const keyInput = settingsForm.elements.reshuffleKey;
  const keyHelp = document.getElementById('key-help');
  const dbInfo = document.getElementById('db-info');
  const toast = document.getElementById('toast');
  const bouquet = document.getElementById('bouquet');
  const bouquetSvg = document.getElementById('bouquet-svg');
  const bouquetCount = document.getElementById('bouquet-count');
  const Bloom = window.LightWriterBloom;
  const Stats = window.LightWriterStats;
  const statsDialog = document.getElementById('stats-dialog');
  const statsToday = document.getElementById('stats-today');
  const statsTotal = document.getElementById('stats-total');
  const statsDays = document.getElementById('stats-days');
  const statsChart = document.getElementById('stats-chart');
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const STORAGE_KEY = 'lightwriter:draft';
  const STATS_KEY = 'lightwriter:stats';
  const CONTEXT_LENGTH = 2000; // 問い合わせに使う「カーソルより前」の文字数
  const TERMINATOR_RE = /[。！？!?][」』）)”]*$/;
  const RESERVED_SHORTCUTS = ['Mod+A', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+S'];
  const KEY_HELP_TEXT = keyHelp.textContent;

  let settings = {
    triggerMode: 'auto', maxCandidates: 3, fontSize: 18, reshuffleKey: 'Mod+R', genre: '', theme: 'night', bloomEvery: 1000,
  };

  // 今出している候補の情報
  // { sentence, start, end, insertAt, candidates: [{ kind, record }], selected, page, canShuffle, result }
  let current = null;
  let requestId = 0;
  let lastAutoTriggerAt = -1;
  let composing = false;
  let applying = false; // 候補を反映している最中（このときは次の候補を出さない）

  // ---------- 下書きの自動保存 ----------
  editor.value = localStorage.getItem(STORAGE_KEY) || '';
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      localStorage.setItem(STORAGE_KEY, editor.value);
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    }, 400);
  }

  // ---------- 書いた文字数の記録（提案G） ----------
  let stats = Stats.loadStats(localStorage.getItem(STATS_KEY), countChars());

  function recordStats(chars) {
    stats = Stats.recordChars(stats, Stats.dayKey(new Date()), chars);
  }

  function openStats() {
    recordStats(countChars());
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    const key = Stats.dayKey(new Date());
    statsToday.textContent = `${Stats.todayChars(stats, key).toLocaleString()} 字`;
    statsTotal.textContent = `${Stats.totalChars(stats).toLocaleString()} 字`;
    statsDays.textContent = `${Stats.writingDays(stats).toLocaleString()} 日`;

    // この 7 日間の棒グラフ
    const days = Stats.recentDays(stats, new Date(), 7);
    const max = Math.max(1, ...days.map((d) => d.chars));
    const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
    statsChart.replaceChildren(...days.map((d, i) => {
      const col = document.createElement('div');
      col.className = i === days.length - 1 ? 'bar-col today' : 'bar-col';
      col.title = `${d.date.getMonth() + 1}/${d.date.getDate()}：${d.chars.toLocaleString()} 字`;
      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = d.chars > 0 ? d.chars.toLocaleString() : '';
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.style.height = `${Math.round((d.chars / max) * 100)}%`;
      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = i === days.length - 1 ? '今日' : weekdays[d.date.getDay()];
      const track = document.createElement('div');
      track.className = 'bar-track';
      track.append(bar);
      col.append(value, track, label);
      return col;
    }));
    statsDialog.showModal();
  }

  charCount.addEventListener('click', openStats);
  bouquet.addEventListener('click', openStats);
  statsDialog.addEventListener('close', () => editor.focus());
  // アプリを閉じるときも、下書きと記録を保存しておく
  window.addEventListener('beforeunload', () => {
    localStorage.setItem(STORAGE_KEY, editor.value);
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  });

  function countChars() {
    return editor.value.replace(/\s/g, '').length;
  }

  function updateCharCount() {
    const chars = countChars();
    charCount.textContent = `${chars.toLocaleString()} 文字`;
    recordStats(chars);
    updateBouquet(chars);
  }

  // ---------- 文字数で咲く花（提案F） ----------
  // bestBlooms：今までに咲いた花のいちばん多い数。これを超えたときだけ「咲いた」とお祝いする
  let bestBlooms = null;
  let shownBlooms = -1;

  function drawFlower(slot, isNew) {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('transform', `translate(${slot.x} ${slot.y}) rotate(${slot.rot})`);
    const inner = document.createElementNS(SVG_NS, 'g');
    inner.setAttribute('class', isNew ? 'bloom new' : 'bloom');
    const r = slot.r;
    for (let i = 0; i < 5; i++) {
      // 花びら：根元が細く、先がふくらんだしずく形
      const petal = document.createElementNS(SVG_NS, 'path');
      const w = r * 0.5;
      petal.setAttribute('d', `M0 0 C ${-w} ${-r * 0.3}, ${-w * 1.1} ${-r * 0.9}, 0 ${-r} C ${w * 1.1} ${-r * 0.9}, ${w} ${-r * 0.3}, 0 0 Z`);
      petal.setAttribute('transform', `rotate(${i * 72})`);
      petal.setAttribute('fill', 'url(#bloomPetal)');
      petal.setAttribute('filter', 'url(#bloomInk)');
      petal.setAttribute('opacity', '0.92');
      inner.append(petal);
    }
    const center = document.createElementNS(SVG_NS, 'circle');
    center.setAttribute('r', String(r * 0.22));
    center.setAttribute('fill', '#2a0410');
    const pollen = document.createElementNS(SVG_NS, 'circle');
    pollen.setAttribute('r', String(r * 0.08));
    pollen.setAttribute('fill', '#e8c46a');
    inner.append(center, pollen);
    g.append(inner);
    return g;
  }

  function updateBouquet(chars) {
    const count = Bloom.countBlooms(chars, settings.bloomEvery);
    let celebrate = false;
    if (bestBlooms === null) {
      bestBlooms = count; // 起動したとき：すでに咲いている花は、お祝いせずにそのまま並べる
    } else {
      const next = Bloom.nextBloomState(bestBlooms, count);
      celebrate = next.celebrate;
      bestBlooms = next.best;
    }
    if (count === shownBlooms && !celebrate) return;

    const slots = Bloom.bloomSlots(count);
    const keep = bouquetSvg.querySelector('defs');
    bouquetSvg.replaceChildren(keep);
    slots.forEach((slot, i) => bouquetSvg.append(drawFlower(slot, celebrate && i === slots.length - 1)));
    bouquetCount.textContent = count > Bloom.MAX_VISIBLE ? `× ${count}` : '';
    bouquet.hidden = count === 0;
    shownBlooms = count;

    if (celebrate) {
      showToast(`${(count * settings.bloomEvery).toLocaleString()} 字。一輪、咲きました`);
    }
  }

  // ---------- 小さなお知らせ ----------
  let toastTimer = null;
  function showToast(text) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 1800);
  }

  // ---------- 全文をクリップボードに保存（Cmd+S / Ctrl+S） ----------
  async function copyAllToClipboard() {
    localStorage.setItem(STORAGE_KEY, editor.value); // アプリの中の下書きもすぐ保存
    try {
      await api.copyToClipboard(editor.value);
      showToast('保存しました（全文をクリップボードにコピー）');
    } catch (err) {
      console.error('クリップボードへの保存に失敗しました', err);
      showToast('保存できませんでした');
    }
  }

  // エディターの外（設定画面など）でも効くように、ウィンドウ全体で受けとる
  window.addEventListener('keydown', (event) => {
    if (event.isComposing || composing || event.target === keyInput) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
      event.preventDefault();
      copyAllToClipboard();
    }
  });

  // ---------- キーの名前 ----------
  // 設定には「Mod+R」のように保存し、画面では Ctrl+R（Mac は Cmd+R）と表示する
  function keyLabel(shortcut) {
    return String(shortcut).replace('Mod', IS_MAC ? 'Cmd' : 'Ctrl');
  }

  // キーボードの操作を「Mod+Shift+R」のような形の文字に直す
  function shortcutFromEvent(event) {
    let key = null;
    if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
    else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
    if (!key) return null;
    const parts = [];
    if (event.ctrlKey || event.metaKey) parts.push('Mod');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    parts.push(key);
    return parts.join('+');
  }

  // ---------- 文の終わりを見つける ----------
  editor.addEventListener('compositionstart', () => {
    composing = true;
    hidePopup();
  });
  editor.addEventListener('compositionend', () => {
    composing = false;
    onTextChanged(true);
  });
  editor.addEventListener('input', (event) => {
    if (event.isComposing || composing) return; // 日本語の変換中は何もしない
    const typed = event.inputType === 'insertText' || event.inputType === 'insertCompositionText';
    onTextChanged(typed);
  });

  function onTextChanged(typed) {
    updateCharCount();
    scheduleSave();
    hidePopup();

    if (settings.triggerMode !== 'auto' || !typed || applying) return;
    const pos = editor.selectionStart;
    if (pos !== editor.selectionEnd) return;
    const before = editor.value.slice(0, pos);
    if (TERMINATOR_RE.test(before) && pos !== lastAutoTriggerAt) {
      lastAutoTriggerAt = pos;
      requestSuggestions(0);
    }
  }

  // ---------- 候補の問い合わせ ----------
  async function requestSuggestions(page) {
    const pos = editor.selectionStart;
    const text = editor.value.slice(Math.max(0, pos - CONTEXT_LENGTH), pos);
    const offset = pos - text.length; // text が文章全体のどこから始まるか
    const id = ++requestId;

    let result;
    try {
      // 文章全体も渡して、すでに使っている表現を候補から外してもらう
      result = await api.analyze(text, editor.value, page);
    } catch (err) {
      console.error('候補の取得に失敗しました', err);
      return;
    }
    // 問い合わせ中に別の操作があったら、古い結果は捨てる
    if (id !== requestId || editor.selectionStart !== pos) return;
    if (!result) return;

    const start = offset + text.length - result.startFromEnd;
    const end = offset + text.length - result.endFromEnd;
    const candidates = [
      ...result.replacements.map((record) => ({ kind: 'replace', record })),
      ...result.additions.map((record) => ({ kind: 'add', record })),
    ];

    current = {
      sentence: result.sentence,
      start,
      end,
      insertAt: pos,
      candidates,
      selected: -1,
      page,
      canShuffle: result.canShuffle,
      result,
    };
    renderPopup();
  }

  // ---------- 候補の吹き出し ----------
  function renderPopup() {
    const { result } = current;
    const topics = result.topics.length > 0 ? result.topics.slice(0, 2).join('・') : '判定できませんでした';
    // 右上に、判定したテーマとカテゴリーを小さく出す
    analysisLabel.textContent = `${topics} ／ ${result.category || '—'}`;
    keysLabel.textContent = `Tab 選ぶ・Enter 決定・Esc 閉じる・${keyLabel(settings.reshuffleKey)} 入れ替え`;

    fillList(replaceList, 'replace', '使える言い換えがありません');
    fillList(addList, 'add', '足せそうな要素がありません');
    noteLabel.hidden = true;
    popup.hidden = false;
    updatePreview();
  }

  function fillList(listEl, kind, emptyText) {
    listEl.replaceChildren();
    const items = current.candidates
      .map((c, index) => ({ ...c, index }))
      .filter((c) => c.kind === kind);

    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = emptyText;
      listEl.append(li);
      return;
    }

    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'candidate';
      li.dataset.index = String(item.index);
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = `${item.record.topic}／${item.record.category}`;
      const body = document.createElement('span');
      body.textContent = item.record.text; // textContent なので HTML として解釈されない（安全）
      li.append(tag, body);
      // マウスでも選べる（mousedown にするとエディターのカーソルが動かない）
      li.addEventListener('mousedown', (event) => {
        event.preventDefault();
        current.selected = item.index;
        applySelected();
      });
      listEl.append(li);
    }
  }

  function updateSelection() {
    for (const li of popup.querySelectorAll('.candidate')) {
      const selected = Number(li.dataset.index) === current.selected;
      li.classList.toggle('selected', selected);
      if (selected) li.scrollIntoView({ block: 'nearest' });
    }
    updatePreview();
  }

  function hidePopup() {
    current = null;
    popup.hidden = true;
    clearPreview();
  }

  function showNote(text) {
    noteLabel.textContent = text;
    noteLabel.hidden = false;
  }

  // ---------- 鏡（ミラー）：位置の計算とお試し表示 ----------
  // 本文と同じ文字組みの見えない層に文章を写し、目印（マーカー）の位置を測る

  function marker() {
    const span = document.createElement('span');
    span.textContent = '​'; // 幅のない文字。位置を測るためだけに置く
    return span;
  }

  function ghostSpan(kind, text) {
    const span = document.createElement('span');
    span.className = `ghost ${kind}`;
    span.textContent = text;
    return span;
  }

  /**
   * 鏡に文章を写す
   * @param {{ kind: string, text: string } | null} ghost お試し表示する候補
   * @returns {{ top: HTMLElement, bottom: HTMLElement }} 吹き出しの位置合わせに使う目印
   */
  function renderMirror(ghost) {
    const value = editor.value;
    const { start, end, insertAt } = current;
    const top = marker();
    const bottom = marker();
    let nodes;

    if (ghost && ghost.kind === 'replace') {
      // 言い換え：書いた一文の代わりに、候補をうすく表示
      nodes = [value.slice(0, start), top, ghostSpan('replace', ghost.text), bottom, value.slice(end)];
    } else if (ghost && ghost.kind === 'add') {
      // 要素を足す：書いた一文のうしろに、候補をうすく表示
      nodes = [value.slice(0, start), top, value.slice(start, insertAt), ghostSpan('add', ghost.text), bottom, value.slice(insertAt)];
    } else {
      nodes = [value.slice(0, start), top, value.slice(start, insertAt), bottom, value.slice(insertAt)];
    }
    // 最後が改行だと高さが測れないので、幅のない文字を足しておく
    nodes.push('​');
    mirror.replaceChildren(...nodes);
    mirror.scrollTop = editor.scrollTop;
    return { top, bottom };
  }

  // 選んでいる候補をお試し表示し、吹き出しの位置を合わせる
  function updatePreview() {
    if (!current) return;
    const selected = current.selected >= 0 ? current.candidates[current.selected] : null;
    const ghost = selected ? { kind: selected.kind, text: selected.record.text } : null;
    const markers = renderMirror(ghost);

    mirror.classList.toggle('show', Boolean(ghost));
    editor.classList.toggle('previewing', Boolean(ghost));
    positionPopup(markers);
  }

  function clearPreview() {
    mirror.classList.remove('show');
    editor.classList.remove('previewing');
  }

  // 吹き出しを「文のすぐ下」に置く。下にはみ出すなら「文の上」に置く
  function positionPopup({ top, bottom }) {
    const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || settings.fontSize * 2;
    const scroll = editor.scrollTop;
    const halfLeading = (lineHeight - bottom.offsetHeight) / 2;

    const lineBottom = bottom.offsetTop - halfLeading + lineHeight - scroll;
    const lineTop = top.offsetTop - halfLeading - scroll;
    const wrapWidth = wrap.clientWidth;
    const wrapHeight = wrap.clientHeight;
    const popupWidth = popup.offsetWidth;
    const popupHeight = popup.offsetHeight;
    const gap = 4;

    let y = lineBottom + gap;
    if (y + popupHeight > wrapHeight - 8) {
      const above = lineTop - popupHeight - gap;
      y = above >= 8 ? above : Math.max(8, wrapHeight - popupHeight - 8);
    }
    let x = bottom.offsetLeft - 24;
    x = Math.min(x, wrapWidth - popupWidth - 8);
    x = Math.max(x, 8);

    popup.style.left = `${Math.round(x)}px`;
    popup.style.top = `${Math.round(y)}px`;
  }

  editor.addEventListener('scroll', () => {
    mirror.scrollTop = editor.scrollTop;
    if (current) updatePreview();
  });
  window.addEventListener('resize', () => {
    if (current) updatePreview();
  });

  // ---------- 候補を文章に反映する ----------
  function applySelected() {
    if (!current || current.selected < 0) return;
    const { kind, record } = current.candidates[current.selected];
    const { start, end, insertAt, sentence } = current;
    hidePopup();

    // 候補を出したあとに文章が変わっていたら、安全のため反映しない
    if (editor.value.slice(start, end) !== sentence) return;

    if (kind === 'replace') {
      // 上段：書いた一文を言い換えに置き換える
      replaceRange(start, end, record.text);
    } else {
      // 下段：書いた一文のうしろに、別の要素の一文を足す
      replaceRange(insertAt, insertAt, record.text);
    }
  }

  // 「元に戻す（Ctrl+Z）」が効くように、ブラウザーの入力機能を使って書きかえる
  function replaceRange(start, end, text) {
    editor.focus();
    editor.setSelectionRange(start, end);
    applying = true;
    try {
      const ok = document.execCommand('insertText', false, text);
      if (!ok) editor.setRangeText(text, start, end, 'end');
    } finally {
      applying = false;
    }
    updateCharCount();
    scheduleSave();
  }

  // ---------- キー操作 ----------
  editor.addEventListener('keydown', (event) => {
    if (event.isComposing || composing) return; // 変換中の Enter などは日本語入力に任せる

    // 手動モードの呼び出し：Ctrl+Enter（Mac は Cmd+Enter）
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      requestSuggestions(0);
      return;
    }

    // 入れ替えキー：吹き出しが出ているときだけ、別の候補に入れ替える
    if (shortcutFromEvent(event) === settings.reshuffleKey) {
      event.preventDefault();
      if (!current || popup.hidden) return;
      if (!current.canShuffle) {
        showNote('ほかの候補はもうありません');
        return;
      }
      requestSuggestions(current.page + 1);
      return;
    }

    if (current && !popup.hidden) {
      if (event.key === 'Tab') {
        event.preventDefault();
        const n = current.candidates.length;
        if (n === 0) return;
        const step = event.shiftKey ? -1 : 1;
        current.selected = current.selected < 0
          ? (step > 0 ? 0 : n - 1)
          : (current.selected + step + n) % n;
        updateSelection();
        return;
      }
      if (event.key === 'Enter' && current.selected >= 0) {
        // 候補を選んでいるときだけ Enter で決定。選んでいなければふつうの改行になる
        event.preventDefault();
        applySelected();
        return;
      }
      if (event.key === 'Escape') {
        // お試し表示も消えて、元の文章のまま
        event.preventDefault();
        hidePopup();
        return;
      }
      // 矢印キーなどでカーソルを動かしたら閉じる
      if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') {
        hidePopup();
      }
    }

    // 吹き出しが出ていないときの Tab は、全角スペース（字下げ）を入れる
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      replaceRange(editor.selectionStart, editor.selectionEnd, '　');
    }
  });

  // カーソルをクリックで動かしたら候補は閉じる
  editor.addEventListener('mousedown', () => hidePopup());

  // ---------- 設定 ----------
  function applySettings(next) {
    const bloomChanged = next.bloomEvery !== settings.bloomEvery;
    settings = next;
    document.documentElement.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
    // 画面の色（提案E）：<html data-theme="paper"> のとき、styles.css の「明るい紙」の色になる
    document.documentElement.dataset.theme = settings.theme === 'paper' ? 'paper' : 'night';
    // 区切りを変えたときは、お祝いせずに花を数え直す
    if (bloomChanged) bestBlooms = null;
    shownBlooms = -1;
    updateCharCount();
    modeLabel.textContent = settings.triggerMode === 'auto'
      ? '自動：「。」で候補'
      : `手動：${IS_MAC ? 'Cmd' : 'Ctrl'}+Enter で候補`;
    hidePopup();
  }

  // 入れ替えキーの欄：クリックしてからキーを押すと、その組み合わせになる
  keyInput.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' || event.key === 'Escape') return; // 移動・閉じるはふつうに使う
    event.preventDefault();
    const shortcut = shortcutFromEvent(event);
    if (!shortcut) return; // Ctrl だけ押した途中などは無視
    if (!shortcut.startsWith('Mod+') && !shortcut.includes('Alt+')) {
      keyHelp.textContent = `${IS_MAC ? 'Cmd' : 'Ctrl'} か Alt といっしょに押してください。`;
      return;
    }
    if (RESERVED_SHORTCUTS.includes(shortcut)) {
      keyHelp.textContent = `${keyLabel(shortcut)} はコピーや元に戻すで使うので選べません。`;
      return;
    }
    keyInput.dataset.value = shortcut;
    keyInput.value = keyLabel(shortcut);
    keyHelp.textContent = KEY_HELP_TEXT;
  });

  settingsButton.addEventListener('click', async () => {
    settingsForm.elements.triggerMode.value = settings.triggerMode;
    settingsForm.elements.maxCandidates.value = String(settings.maxCandidates);
    settingsForm.elements.fontSize.value = String(settings.fontSize);
    settingsForm.elements.genre.value = settings.genre || '';
    settingsForm.elements.theme.value = settings.theme;
    settingsForm.elements.bloomEvery.value = String(settings.bloomEvery);
    keyInput.dataset.value = settings.reshuffleKey;
    keyInput.value = keyLabel(settings.reshuffleKey);
    keyHelp.textContent = KEY_HELP_TEXT;
    try {
      const info = await api.getDatabaseInfo();
      dbInfo.textContent = `表現データベース：${info.topics} テーマ／${info.records} 件`;
    } catch {
      dbInfo.textContent = '';
    }
    settingsDialog.showModal();
  });

  settingsCancel.addEventListener('click', () => settingsDialog.close());

  settingsForm.addEventListener('submit', async () => {
    const form = settingsForm.elements;
    const saved = await api.saveSettings({
      triggerMode: form.triggerMode.value,
      maxCandidates: Number(form.maxCandidates.value),
      fontSize: Number(form.fontSize.value),
      reshuffleKey: keyInput.dataset.value,
      genre: form.genre.value,
      theme: form.theme.value,
      bloomEvery: Number(form.bloomEvery.value),
    });
    applySettings(saved);
    editor.focus();
  });

  settingsDialog.addEventListener('close', () => editor.focus());

  // ---------- 起動時 ----------
  api.getSettings().then(applySettings).catch(() => applySettings(settings));
  editor.focus();
})();
