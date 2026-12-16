'use strict';

/**
 * 画面の動き（STEP1・2・5・6）
 *
 * - エディターへの入力を見張り、「。」で文が終わったら候補を問い合わせる
 * - 候補パネル（上段＝言い換え／下段＝要素を足す）を表示する
 * - Tab で候補を選び、Enter で文章に反映する
 * - 設定画面を開いて、候補を出すタイミングなどを変える
 */

(() => {
  const api = window.lightwriter;

  const editor = document.getElementById('editor');
  const panel = document.getElementById('suggest-panel');
  const analysisLabel = document.getElementById('suggest-analysis');
  const replaceList = document.getElementById('replace-list');
  const addList = document.getElementById('add-list');
  const charCount = document.getElementById('char-count');
  const modeLabel = document.getElementById('mode-label');
  const settingsButton = document.getElementById('settings-button');
  const settingsDialog = document.getElementById('settings-dialog');
  const settingsForm = document.getElementById('settings-form');
  const settingsCancel = document.getElementById('settings-cancel');
  const dbInfo = document.getElementById('db-info');

  const STORAGE_KEY = 'lightwriter:draft';
  const CONTEXT_LENGTH = 2000; // 問い合わせに使う「カーソルより前」の文字数
  const TERMINATOR_RE = /[。！？!?][」』）)”]*$/;

  let settings = { triggerMode: 'auto', maxCandidates: 3, fontSize: 18 };

  // 今出している候補の情報
  // { sentence, start, end, insertAt, candidates: [{ kind, record }], selected }
  let current = null;
  let requestId = 0;
  let lastAutoTriggerAt = -1;
  let composing = false;
  let applying = false; // 候補を反映している最中（このときは次の候補を出さない）

  // ---------- 下書きの自動保存 ----------
  editor.value = localStorage.getItem(STORAGE_KEY) || '';
  updateCharCount();
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => localStorage.setItem(STORAGE_KEY, editor.value), 400);
  }

  function updateCharCount() {
    charCount.textContent = `${editor.value.replace(/\s/g, '').length.toLocaleString()} 文字`;
  }

  // ---------- STEP2：「。」で文の終わりを見つける ----------
  editor.addEventListener('compositionstart', () => { composing = true; });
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
    hidePanel();

    if (settings.triggerMode !== 'auto' || !typed || applying) return;
    const pos = editor.selectionStart;
    if (pos !== editor.selectionEnd) return;
    const before = editor.value.slice(0, pos);
    if (TERMINATOR_RE.test(before) && pos !== lastAutoTriggerAt) {
      lastAutoTriggerAt = pos;
      requestSuggestions();
    }
  }

  // ---------- 候補の問い合わせ ----------
  async function requestSuggestions() {
    const pos = editor.selectionStart;
    const text = editor.value.slice(Math.max(0, pos - CONTEXT_LENGTH), pos);
    const offset = pos - text.length; // text が文章全体のどこから始まるか
    const id = ++requestId;

    let result;
    try {
      result = await api.analyze(text);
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

    current = { sentence: result.sentence, start, end, insertAt: pos, candidates, selected: -1 };
    renderPanel(result);
  }

  // ---------- STEP5：2 段の候補パネル ----------
  function renderPanel(result) {
    const topics = result.topics.length > 0 ? result.topics.slice(0, 2).join('・') : '判定できませんでした';
    analysisLabel.textContent = `テーマ：${topics}　／　カテゴリー：${result.category || '—'}`;

    fillList(replaceList, 'replace', '近い言い換えが見つかりませんでした');
    fillList(addList, 'add', '足せそうな要素が見つかりませんでした');
    panel.hidden = false;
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
    for (const li of panel.querySelectorAll('.candidate')) {
      const selected = Number(li.dataset.index) === current.selected;
      li.classList.toggle('selected', selected);
      if (selected) li.scrollIntoView({ block: 'nearest' });
    }
  }

  function hidePanel() {
    current = null;
    panel.hidden = true;
  }

  // ---------- 候補を文章に反映する ----------
  function applySelected() {
    if (!current || current.selected < 0) return;
    const { kind, record } = current.candidates[current.selected];
    const value = editor.value;

    // 候補を出したあとに文章が変わっていたら、安全のため反映しない
    if (value.slice(current.start, current.end) !== current.sentence) {
      hidePanel();
      return;
    }

    if (kind === 'replace') {
      // 上段：書いた一文を言い換えに置き換える
      replaceRange(current.start, current.end, record.text);
    } else {
      // 下段：書いた一文のうしろに、別の要素の一文を足す
      replaceRange(current.insertAt, current.insertAt, record.text);
    }
    hidePanel();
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
      requestSuggestions();
      return;
    }

    if (current && !panel.hidden) {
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
        event.preventDefault();
        hidePanel();
        return;
      }
    }

    // パネルが出ていないときの Tab は、全角スペース（字下げ）を入れる
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      replaceRange(editor.selectionStart, editor.selectionEnd, '　');
    }
  });

  // カーソルをクリックで動かしたら候補は閉じる
  editor.addEventListener('mousedown', () => hidePanel());

  // ---------- STEP6：設定 ----------
  function applySettings(next) {
    settings = next;
    document.documentElement.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
    modeLabel.textContent = settings.triggerMode === 'auto'
      ? '自動：「。」で候補'
      : '手動：Ctrl+Enter で候補';
  }

  settingsButton.addEventListener('click', async () => {
    settingsForm.elements.triggerMode.value = settings.triggerMode;
    settingsForm.elements.maxCandidates.value = String(settings.maxCandidates);
    settingsForm.elements.fontSize.value = String(settings.fontSize);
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
    });
    applySettings(saved);
    editor.focus();
  });

  settingsDialog.addEventListener('close', () => editor.focus());

  // ---------- 起動時 ----------
  api.getSettings().then(applySettings).catch(() => applySettings(settings));
  editor.focus();
})();
