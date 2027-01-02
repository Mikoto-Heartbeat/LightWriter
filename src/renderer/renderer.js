'use strict';

/**
 * 画面の動き
 *
 * - エディターへの入力を見張り、「。」で文が終わったら候補を問い合わせる
 * - 書いている行のすぐ下に、候補の吹き出し（上段＝差し替え／下段＝要素を足す）を出す
 * - Tab で候補を選ぶと、本文の中にうすい色で「お試し表示」する
 * - Enter で決定、Esc でやめる、入れ替えキー（初期は Ctrl+R）で別の候補に入れ替える
 * - 設定画面で、候補を出すタイミングや入れ替えキーを変える
 * - 書いた文章は、開いている作品の .txt に自動で保存する。作品の切り替えや、前の版に戻すこともできる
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
  const workButton = document.getElementById('work-button');
  const copyButton = document.getElementById('copy-button');
  const versionsButton = document.getElementById('versions-button');
  const worksDialog = document.getElementById('works-dialog');
  const worksList = document.getElementById('works-list');
  const worksError = document.getElementById('works-error');
  const workNewForm = document.getElementById('work-new-form');
  const workNewTitle = document.getElementById('work-new-title');
  const versionsDialog = document.getElementById('versions-dialog');
  const versionsList = document.getElementById('versions-list');
  const versionsError = document.getElementById('versions-error');
  const versionPreview = document.getElementById('version-preview');
  const versionRestore = document.getElementById('version-restore');
  const saveAlert = document.getElementById('save-alert');
  const saveAlertText = document.getElementById('save-alert-text');
  const saveRetry = document.getElementById('save-retry');
  const findBar = document.getElementById('find-bar');
  const findInput = document.getElementById('find-input');
  const findCount = document.getElementById('find-count');
  const replaceInput = document.getElementById('replace-input');
  const rulerLayer = document.getElementById('ruler');
  const ruler = window.LightWriterRuler.createRuler(rulerLayer);
  const Search = window.LightWriterSearch;
  const Carets = window.LightWriterCarets;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // 前のアプリの原稿。引っ越しのために読むだけで、書きかえも消しもしない
  const DRAFT_KEY = 'lightwriter:draft';
  // ファイルに保存できなかった文章の避難場所。保存できたら消す
  const RESCUE_KEY = 'lightwriter:rescue';
  const CARETS_KEY = 'lightwriter:carets'; // 作品ごとのカーソルの場所
  const SAVE_DELAY = 400; // 打つ手が止まってから保存するまで
  const SAVE_MAX_WAIT = 5000; // 打ち続けていても、これだけたったら保存する
  const STATS_KEY = 'lightwriter:stats';
  const CONTEXT_LENGTH = 2000; // 問い合わせに使う「カーソルより前」の文字数
  const TERMINATOR_RE = /[。！？!?][」』）)”]*$/;
  const RESERVED_SHORTCUTS = ['Mod+A', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+S', 'Mod+D'];
  const KEY_HELP_TEXT = keyHelp.textContent;

  let settings = {
    triggerMode: 'auto', suggestInDialogue: false, maxCandidates: 3, fontSize: 18, reshuffleKey: 'Mod+R', genre: '', theme: 'night', bloomEvery: 1000,
  };

  // 今出している候補の情報
  // { sentence, start, end, insertAt, candidates: [{ kind, record }], selected, page, canShuffle, result }
  let current = null;
  let requestId = 0;
  // 自動で候補を出したばかりの位置。同じ「。」で 2 回出さないために覚え、文字を消したら忘れる
  let lastAutoTriggerAt = -1;
  let composing = false;
  let applying = false; // 候補を反映している最中（このときは次の候補を出さない）

  // ---------- 使い方の案内 ----------
  // 機能を初めて使ったときだけ、そのそばに出す。あとからは「もっと」の「使い方」で選ぶ
  const byId = (id) => document.getElementById(id);
  const guide = window.LightWriterGuide.createGuide({
    keys: () => ({ mod: IS_MAC ? 'Cmd' : 'Ctrl', reshuffle: keyLabel(settings.reshuffleKey) }),
    corner: document.querySelector('.workspace'),
    places: {
      suggest: () => ({ beside: popup, pad: lineHeightPx() * 2 }), // 書いている行も隠さない
      find: () => ({ before: document.querySelector('.stage') }),
      works: () => ({ inside: worksDialog }),
      stats: () => ({ inside: statsDialog }),
      bloom: () => ({ beside: bouquet }),
      copy: () => ({ beside: copyButton }),
      versions: () => ({ inside: versionsDialog }),
      settings: () => ({ inside: settingsDialog }),
      review: () => ({ before: byId('review') }),
      list: () => ({ before: byId('review') }),
      mark: () => ({ beside: byId('mark-button') }),
      word: () => ({ beside: byId('word-button') }),
      panels: () => ({ beside: byId('left-toggle') }),
    },
  });

  // 一覧から選んだとき、先に開いておく画面。開くだけで、原稿や記録は変えない
  const GUIDE_OPENERS = {
    find: () => openFind(),
    works: () => workButton.click(),
    stats: () => openStats(),
    versions: () => versionsButton.click(),
    settings: () => settingsButton.click(),
    review: () => openReview(review.start, 'review'),
    list: () => {
      if (review.isListOpen()) guide.first('list');
      else openReview(review.toggleList, 'list');
    },
  };
  const guideDialog = byId('guide-dialog');
  byId('guide-list').append(...window.LightWriterTips.FEATURES.map(({ id, name }) => {
    const row = document.createElement('li');
    row.append(makeButton(name, () => {
      guideDialog.close();
      guide.replay(id, GUIDE_OPENERS[id]);
    }));
    return row;
  }));
  byId('guide-button').addEventListener('click', () => {
    if (!work) return;
    hidePopup();
    guide.hide();
    guideDialog.showModal();
  });
  guideDialog.addEventListener('close', () => editor.focus({ preventScroll: true }));

  // ---------- 作品の自動保存（依頼1） ----------
  let work = null; // 開いている作品 { id, title }。読みこむまでは null
  let saveTimer = null;
  let unsavedSince = 0;
  let restoring = false; // 避難させた文章を戻し終わるまでは、保存も「避難の片づけ」もしない

  /** 本体への頼みごと。つながらなかったときも、失敗として同じ形で返す */
  async function ask(promise) {
    try {
      return await promise;
    } catch (err) {
      console.error('アプリ本体とのやりとりに失敗しました', err);
      return { ok: false, message: 'アプリの中で問題が起きました。' };
    }
  }

  function saveStats() {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  }

  function rememberCaret() {
    const carets = Carets.loadCarets(localStorage.getItem(CARETS_KEY));
    localStorage.setItem(CARETS_KEY, JSON.stringify(Carets.setCaret(carets, work.id, editor.selectionStart)));
  }

  function scheduleSave() {
    if (!work) return;
    const now = Date.now();
    unsavedSince = unsavedSince || now;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveWork, Math.max(0, Math.min(SAVE_DELAY, unsavedSince + SAVE_MAX_WAIT - now)));
  }

  /** 今の文章をファイルに保存する。保存できたら true */
  async function saveWork() {
    clearTimeout(saveTimer);
    unsavedSince = 0;
    if (!work || restoring) return false;
    const { id } = work;
    const text = editor.value;
    saveStats();
    rememberCaret();
    return afterSave(id, text, await ask(api.saveWork(id, text)));
  }

  function afterSave(id, text, result) {
    if (!result.ok) {
      let rescued = true;
      try {
        localStorage.setItem(RESCUE_KEY, JSON.stringify({ id, text }));
      } catch {
        rescued = false;
      }
      showSaveAlert(`保存できませんでした。${result.message}${rescued
        ? '書いた文章は、アプリの中に一時的に残しています。'
        : '「全文をコピー」で、別の場所に貼り付けて残してください。'}`);
      return false;
    }
    localStorage.removeItem(RESCUE_KEY);
    saveAlert.hidden = true;
    if (work && work.id === id) setWork(result.value.work);
    if (result.value.outside) showToast('ほかのアプリで書きかえた内容を「前の版」に残しました');
    return true;
  }

  function showSaveAlert(text) {
    saveAlertText.textContent = text;
    saveAlert.hidden = false;
  }

  function setWork(next) {
    work = next;
    workButton.textContent = next.title;
    document.title = `${next.title} - ライトライター`;
  }

  /** 開いた作品を画面に出す */
  function showWork({ work: next, text }) {
    clearTimeout(saveTimer);
    unsavedSince = 0;
    requestId++; // 前の作品の候補が、あとから届いても出さない
    lastAutoTriggerAt = -1;
    hidePopup();
    setWork(next);
    editor.value = text;
    editor.readOnly = false;
    // 前に書いていた場所に戻る（はじめて開く作品なら、文章の最後）
    const caret = Carets.loadCarets(localStorage.getItem(CARETS_KEY))[next.id];
    const position = Math.min(caret === undefined ? text.length : caret, text.length);
    editor.setSelectionRange(position, position);
    centerCaret({ instant: true });
    refreshFind();
    review.open(next.id);

    // 今日の記録はそのままに、花だけをこの作品の文字数で数え直す
    const chars = countChars();
    if (!stats) stats = Stats.loadStats(localStorage.getItem(STATS_KEY), chars);
    stats = Stats.rebaseChars(stats, Stats.dayKey(new Date()), chars);
    saveStats();
    bestBlooms = null;
    shownBlooms = -1;
    updateCharCount();
  }

  /** 起動したとき：引っ越しをすませて、前に開いていた作品を開く */
  async function startWorks() {
    editor.readOnly = true; // 保存先が決まるまでは書けないようにする
    const result = await ask(api.startWorks(localStorage.getItem(DRAFT_KEY) || ''));
    if (!result.ok) {
      showSaveAlert(`作品を開けませんでした。${result.message}今までの原稿は消えていません。`);
      return;
    }
    saveAlert.hidden = true;
    restoring = localStorage.getItem(RESCUE_KEY) !== null;
    showWork(result.value);
    if (result.value.notice) showToast(result.value.notice);
    await restoreRescue();
    editor.focus();
  }

  /** 前回ファイルに保存できなかった文章があれば、その作品に書き戻す */
  async function restoreRescue() {
    let rescue = null;
    try {
      rescue = JSON.parse(localStorage.getItem(RESCUE_KEY));
    } catch { /* こわれていたら使わない */ }
    if (!rescue || typeof rescue.text !== 'string') {
      restoring = false;
      return;
    }

    let opened = await ask(api.openWork(rescue.id));
    if (!opened.ok) opened = await ask(api.createWork('保存できなかった原稿'));
    if (!opened.ok) {
      showSaveAlert(`前回保存できなかった文章を戻せませんでした。${opened.message}`);
      editor.readOnly = true;
      work = null;
      return;
    }
    if (opened.value.text !== rescue.text) {
      const kept = await ask(api.keepVersion(opened.value.work.id, opened.value.text, 'rescue'));
      if (!kept.ok) {
        showSaveAlert(`前回保存できなかった文章を戻せませんでした。${kept.message}`);
        editor.readOnly = true;
        work = null;
        return;
      }
    }
    restoring = false;
    showWork({ work: opened.value.work, text: rescue.text });
    if (await saveWork()) showToast('前回保存できなかった文章を戻しました');
  }

  saveRetry.addEventListener('click', async () => {
    if (!work) await startWorks();
    else await saveByHand();
  });

  // ---------- 物語の見直し ----------
  const markButton = document.getElementById('mark-button');
  const wordButton = document.getElementById('word-button');
  const scenes = window.LightWriterScenes.createScenes(rulerLayer, ruler);
  let sceneMarks = { breaks: [], bands: [] };
  let scenesFrame = 0;
  const review = window.LightWriterReview.createReview({
    api,
    root: document.getElementById('review'),
    stage: document.querySelector('.workspace'),
    getText: () => editor.value,
    getWork: () => work,
    setNames: saveNames,
    showToast,
    drawMarks: (places) => highlight('foreshadow', places),
    drawPlaces: (places) => highlight('review-place', places),
    drawScenes(next) {
      sceneMarks = next;
      placeScenes();
    },
    // カーソルは動かさずに、その場所を見せる
    look(position) {
      centerCaret({ instant: true, position });
      centeredAt = null;
    },
    goTo(position) {
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(position, position);
      centerCaret({ instant: true });
    },
    onOpen: () => keepPlace(drawPanels),
    onClose({ looked, focus }) {
      guide.hide('review');
      guide.hide('list');
      keepPlace(drawPanels);
      if (looked) centerCaret({ instant: true }); // 書いていた所に戻す
      if (focus) editor.focus({ preventScroll: true });
    },
  });

  /** 場面の線と色の帯を、今の文字の並びに合わせて置き直す（1 回の描画につき 1 度だけ） */
  function placeScenes() {
    if (scenesFrame) return;
    scenesFrame = requestAnimationFrame(() => {
      scenesFrame = 0;
      ruler.update(editor.value);
      scenes.draw(sceneMarks, editor.value.length, lineHeightPx());
    });
  }

  function highlight(name, places) {
    ruler.update(editor.value);
    if (places.length === 0) CSS.highlights.delete(name);
    else CSS.highlights.set(name, new Highlight(...ruler.rangesBetween(places)));
  }

  // ---------- 左右のボタン置き場 ----------
  // 閉じるのは自分で押したときだけ。閉じたことは覚えておき、次に開いたときも同じにする
  const PANELS_KEY = 'lightwriter:panels';
  const panels = { left: true, right: true };
  try {
    const saved = JSON.parse(localStorage.getItem(PANELS_KEY)) || {};
    for (const side of Object.keys(panels)) panels[side] = saved[side] !== false;
  } catch {
    // こわれていたら、両方開いた形で始める
  }

  function drawPanels() {
    const reviewing = review.isOpen();
    document.body.classList.toggle('reviewing', reviewing);
    for (const [side, name, shut, opened] of [['left', 'ボタン', '›', '‹'], ['right', '見直し', '‹', '›']]) {
      const isOpen = panels[side] || (side === 'right' && reviewing);
      const toggle = document.getElementById(`${side}-toggle`);
      document.getElementById(`${side}-panel`).classList.toggle('closed', !isOpen);
      toggle.textContent = isOpen ? opened : shut;
      toggle.title = isOpen ? `${name}を閉じる` : `${name}を開く`;
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-expanded', String(isOpen));
    }
  }

  /** 本文の幅が変わっても、いま読んでいる所が動かないようにする */
  function keepPlace(resize) {
    const reading = work && centeredAt === null && !glide;
    if (reading) ruler.update(editor.value);
    const position = reading ? ruler.offsetAt(editor.scrollTop, lineHeightPx()) : 0;
    const rest = reading ? editor.scrollTop - ruler.lineTop(position, lineHeightPx()) : 0; // 行の途中まで送っていた分
    resize();
    updateMargins();
    if (!work) return;
    centerCaret(reading ? { instant: true, position } : { instant: true });
    if (!reading) return;
    editor.scrollTop += rest;
    centeredAt = null;
  }

  function togglePanel(side) {
    hidePopup();
    if (side === 'right' && review.isOpen()) {
      panels.right = false;
      review.close();
    } else {
      panels[side] = !panels[side];
      keepPlace(drawPanels);
    }
    try {
      localStorage.setItem(PANELS_KEY, JSON.stringify(panels));
    } catch (err) {
      console.error('左右の開き閉じを覚えられませんでした', err);
    }
    editor.focus({ preventScroll: true });
    guide.first('panels');
  }
  for (const side of Object.keys(panels)) {
    document.getElementById(`${side}-toggle`).addEventListener('click', () => togglePanel(side));
  }
  drawPanels();
  editor.addEventListener('click', () => {
    if (editor.selectionStart === editor.selectionEnd) review.pickAt(editor.selectionStart);
  });

  function toggleMark() {
    if (!work || composing || document.querySelector('dialog[open]')) return;
    if (guide.first('mark')) return; // 初めてのときは、説明だけを出して印はつけない
    review.toggleMark(editor.selectionStart, editor.selectionEnd);
    editor.focus({ preventScroll: true });
  }
  function openReview(show, tip) {
    if (!work || composing || document.querySelector('dialog[open]')) return;
    hidePopup();
    show();
    // 確かめることが 1 つもないと、カードの代わりに一覧が開く
    if (review.isOpen()) guide.first(review.isListOpen() ? 'list' : tip);
  }

  markButton.title = `カーソルのある文に、伏線の印をつける（${IS_MAC ? 'Cmd' : 'Ctrl'}+D）。もう一度で外れる`;
  markButton.addEventListener('click', toggleMark);
  document.getElementById('review-button').addEventListener('click', () => openReview(review.start, 'review'));
  document.getElementById('review-list-button').addEventListener('click', () => openReview(review.toggleList, 'list'));
  // 短い言葉を選んだときだけ、「探す言葉」に足すボタンを出す
  document.addEventListener('selectionchange', () => {
    if (document.activeElement !== editor) return;
    const picked = editor.value.slice(editor.selectionStart, editor.selectionEnd).trim();
    wordButton.hidden = !picked || picked.length > 10 || /[\n。、]/.test(picked);
    wordButton.dataset.word = picked;
    wordButton.textContent = `「${picked}」を探す`;
  });
  wordButton.addEventListener('click', () => {
    if (guide.first('word')) {
      editor.focus({ preventScroll: true }); // 言葉は選んだままにして、もう一度押せるようにする
      return;
    }
    wordButton.hidden = true;
    review.addWord(wordButton.dataset.word);
    editor.focus({ preventScroll: true });
  });

  // ---------- 作品の一覧 ----------
  function showDialogError(label, text) {
    label.textContent = text;
    label.hidden = !text;
  }

  const formatTime = (ms) => new Date(ms).toLocaleString('ja-JP', {
    year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });

  function makeButton(text, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
  }

  /** 大きな字と小さな説明の 2 段でできた、選べる行 */
  function makePick(title, note, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pick';
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = note;
    button.append(strong, small);
    button.addEventListener('click', onClick);
    return button;
  }

  async function renderWorks() {
    const result = await ask(api.listWorks());
    if (!result.ok) {
      showDialogError(worksError, result.message);
      return;
    }
    worksList.replaceChildren(...result.value.map((item) => {
      const row = document.createElement('li');
      row.className = 'work-row';
      const isCurrent = item.id === work.id;
      const note = `${isCurrent ? '今書いている作品 ／ ' : ''}最後の保存 ${formatTime(item.updatedAt)}`;
      const pick = makePick(item.title, note, () => {
        if (isCurrent) worksDialog.close();
        else switchWork(() => api.openWork(item.id));
      });
      if (isCurrent) pick.setAttribute('aria-current', 'true');
      row.append(pick, makeButton('名前を変える', () => editTitle(row, item)));
      return row;
    }));
  }

  /** 一覧の行を、名前の入力欄に変える */
  function editTitle(row, item) {
    const form = document.createElement('form');
    form.className = 'work-row';
    form.style.flex = '1';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'title-input';
    input.maxLength = 60;
    input.value = item.title;
    input.setAttribute('aria-label', '作品の名前');
    const ok = makeButton('決定', () => {});
    ok.type = 'submit';
    form.append(input, ok, makeButton('やめる', renderWorks));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showDialogError(worksError, '');
      const result = await ask(api.renameWork(item.id, input.value));
      if (!result.ok) {
        showDialogError(worksError, result.message);
        return;
      }
      if (item.id === work.id) setWork(result.value);
      await renderWorks();
    });
    row.replaceChildren(form);
    input.focus();
    input.select();
  }

  /** 今の作品を保存してから、別の作品に移る。保存できなければ移らない */
  let switching = false;
  async function switchWork(openNext) {
    if (switching) return;
    switching = true;
    try {
      showDialogError(worksError, '');
      if (!await saveWork()) {
        showDialogError(worksError, '今の作品を保存できていないので、切り替えられません。');
        return;
      }
      const result = await ask(openNext());
      if (!result.ok) {
        showDialogError(worksError, result.message);
        return;
      }
      showWork(result.value);
      worksDialog.close();
    } finally {
      switching = false;
    }
  }

  workButton.addEventListener('click', async () => {
    if (!work) return;
    hidePopup();
    showDialogError(worksError, '');
    workNewTitle.value = '';
    await renderWorks();
    if (!worksDialog.open) worksDialog.showModal();
    guide.first('works');
  });
  workNewForm.addEventListener('submit', (event) => {
    event.preventDefault();
    switchWork(() => api.createWork(workNewTitle.value));
  });
  worksDialog.addEventListener('close', () => editor.focus());

  // ---------- 前の版 ----------
  const VERSION_REASONS = {
    timer: '10 分ごとの控え',
    shrink: '大きく減る前',
    restore: '前の版に戻す前',
    outside: 'ほかのアプリで書いた内容',
    rescue: '書き戻す前',
  };
  let pickedVersion = null; // { id, text }

  function clearPickedVersion() {
    pickedVersion = null;
    versionPreview.value = '';
    versionRestore.disabled = true;
  }

  versionsButton.addEventListener('click', async () => {
    if (!work) return;
    hidePopup();
    clearPickedVersion();
    await saveWork();
    const result = await ask(api.listVersions(work.id));
    showDialogError(versionsError, result.ok ? '' : result.message);
    const versions = result.ok ? result.value : [];
    versionsList.replaceChildren(...versions.map((version) => {
      const row = document.createElement('li');
      const note = `${VERSION_REASONS[version.reason]} ／ ${version.chars.toLocaleString()} 字`;
      row.append(makePick(formatTime(version.savedAt), note, (event) => pickVersion(version, event.currentTarget)));
      return row;
    }));
    if (result.ok && versions.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'まだ前の版はありません。書き進めると、ここに増えていきます。';
      versionsList.append(empty);
    }
    if (!versionsDialog.open) versionsDialog.showModal();
    guide.first('versions');
  });

  async function pickVersion(version, button) {
    clearPickedVersion();
    for (const other of versionsList.querySelectorAll('.pick')) other.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'true');
    const result = await ask(api.readVersion(work.id, version.id));
    if (button.getAttribute('aria-current') !== 'true') return; // 待っている間に別の版を選んだ
    showDialogError(versionsError, result.ok ? '' : result.message);
    if (!result.ok) return;
    pickedVersion = { id: version.id, text: result.value };
    versionPreview.value = result.value;
    versionPreview.scrollTop = 0;
    versionRestore.disabled = false;
  }

  versionRestore.addEventListener('click', async () => {
    if (!pickedVersion) return;
    const { text } = pickedVersion;
    versionRestore.disabled = true;
    // 戻す前の文章も必ず残す。残せなければ戻さない
    const kept = await ask(api.keepVersion(work.id, editor.value, 'restore'));
    if (!kept.ok) {
      showDialogError(versionsError, kept.message);
      versionRestore.disabled = false;
      return;
    }
    versionsDialog.close();
    replaceRange(0, editor.value.length, text);
    if (editor.value !== text) {
      editor.value = text;
      centerCaret({ instant: true });
    }
    if (await saveWork()) showToast('前の版に戻しました');
  });
  versionsDialog.addEventListener('close', () => editor.focus());

  // ---------- 書いた文字数の記録（提案G） ----------
  let stats = null; // 作品を開いたときに読みこむ

  function recordStats(chars) {
    stats = Stats.recordChars(stats, Stats.dayKey(new Date()), chars);
  }

  function openStats() {
    if (!stats) return;
    recordStats(countChars());
    saveStats();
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
    guide.first('stats');
  }

  charCount.addEventListener('click', openStats);
  bouquet.addEventListener('click', openStats);
  statsDialog.addEventListener('close', () => editor.focus());
  // アプリを閉じるときも、作品と記録を保存しておく（書き終わるまで待つ）
  window.addEventListener('beforeunload', () => {
    review.saveNow();
    if (!work || restoring) return;
    clearTimeout(saveTimer);
    saveStats();
    rememberCaret();
    const text = editor.value;
    let result;
    try {
      result = api.saveWorkNow(work.id, text);
    } catch {
      result = { ok: false, message: '' };
    }
    afterSave(work.id, text, result);
  });

  function countChars() {
    return editor.value.replace(/\s/g, '').length;
  }

  function updateCharCount() {
    if (!stats) return; // 作品を開く前の「0 文字」を記録しない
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
      guide.first('bloom', { quiet: true });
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

  // ---------- 全文をコピー（ボタン） ----------
  async function copyAllToClipboard() {
    if (guide.first('copy')) return;
    let copied = false;
    try {
      copied = await api.copyToClipboard(editor.value);
    } catch (err) {
      console.error('クリップボードへのコピーに失敗しました', err);
    }
    showToast(copied ? '全文をコピーしました' : 'コピーできませんでした');
    editor.focus();
  }
  copyButton.addEventListener('click', copyAllToClipboard);

  // ---------- ファイルに保存（Cmd+S / Ctrl+S） ----------
  async function saveByHand() {
    if (!await saveWork()) return;
    showToast('保存しました');
    guide.first('save', { quiet: true });
  }

  // エディターの外（設定画面など）でも効くように、ウィンドウ全体で受けとる
  window.addEventListener('keydown', (event) => {
    if (event.isComposing || composing || event.target === keyInput) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
      event.preventDefault();
      saveByHand();
    }
    // Mac の Ctrl+D は「次の文字を消す」なので、Cmd だけを使う
    if ((IS_MAC ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey && event.code === 'KeyD' && !event.defaultPrevented) {
      event.preventDefault();
      if (!event.repeat) toggleMark();
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyF') {
      event.preventDefault();
      openFind();
    }
  });
  api.onMenu((command) => {
    if (command === 'save') saveByHand();
    if (command === 'find') openFind();
    if (command === 'mark') toggleMark();
    if (command === 'review') openReview(review.start, 'review');
    if (command === 'left' || command === 'right') togglePanel(command);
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

  // ---------- 打っている行を、いつも画面の中央に置く（依頼3） ----------
  // 本文の上下に画面の半分ほどの余白があるので、本文を「その行の高さ」までスクロールすると中央に来る
  const GLIDE_MS = 120;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let glide = null; // 動いている途中の { from, to, startedAt }
  let centeredAt = null; // 中央に合わせたときのスクロール位置。自分でスクロールしたら null

  function lineHeightPx() {
    return parseFloat(getComputedStyle(editor).lineHeight) || settings.fontSize * 2;
  }

  /** 窓や文字の大きさに合わせて、上下の余白を決め直す */
  function updateMargins() {
    const margin = Math.max(0, Math.floor((wrap.clientHeight - lineHeightPx()) / 2));
    wrap.style.setProperty('--editor-margin', `${margin}px`);
  }

  function centerCaret({ instant = false, position = editor.selectionStart } = {}) {
    ruler.update(editor.value);
    const lineHeight = lineHeightPx();
    const to = Math.round(ruler.lineTop(position, lineHeight));
    const from = editor.scrollTop;
    centeredAt = to;
    // となりの行へはすべるように、遠くへは一度に動かす。変換中は候補の窓とずれないように一度に動かす
    if (instant || reducedMotion.matches || Math.abs(to - from) > lineHeight * 3) {
      glide = null;
      editor.scrollTop = to;
    } else if (to !== from) {
      const running = glide !== null;
      glide = { from, to, startedAt: performance.now() };
      if (!running) requestAnimationFrame(glideStep);
    } else {
      glide = null;
    }
  }

  function glideStep(now) {
    if (!glide) return;
    const progress = Math.min(1, Math.max(0, (now - glide.startedAt) / GLIDE_MS));
    const eased = 1 - (1 - progress) ** 3;
    editor.scrollTop = Math.round(glide.from + (glide.to - glide.from) * eased);
    if (progress < 1) requestAnimationFrame(glideStep);
    else glide = null;
  }

  // 打つ・変換する・改行する・消す・元に戻す：本文が変わったら、いつでも中央に戻す
  editor.addEventListener('input', (event) => {
    centerCaret({ instant: event.isComposing || composing });
    refreshFind();
    const scenesBefore = sceneMarks.breaks.length;
    review.textChanged();
    if (sceneMarks.breaks.length > scenesBefore) guide.first('scenes', { quiet: true });
  });
  // 自分でスクロールして読み返している間は動かさない
  let wheeled = false;
  editor.addEventListener('wheel', () => {
    glide = null;
    wheeled = true;
  }, { passive: true });

  // ---------- 探す・置き換える（Cmd+F / Ctrl+F） ----------
  const MAX_MARKS = 5000; // 色を付ける数の上限（数えるのは全部）
  let matches = [];
  let matchIndex = -1;

  function openFind() {
    if (!work || document.querySelector('dialog[open]')) return;
    hidePopup();
    const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    if (selected && !selected.includes('\n')) findInput.value = selected;
    findBar.hidden = false;
    updateMargins();
    findInput.focus();
    findInput.select();
    searchFromCaret();
    guide.first('find');
  }

  function closeFind() {
    if (findBar.hidden) return;
    guide.hide('find');
    findBar.hidden = true;
    updateMargins();
    showMarks();
    editor.focus();
  }

  /** カーソルから近い場所を選び直す */
  function searchFromCaret() {
    matches = Search.findAll(editor.value, findInput.value);
    goToMatch(Search.nearestMatch(matches, editor.selectionStart));
  }

  /** 本文が変わったとき：場所を数え直すだけで、画面は動かさない */
  function refreshFind() {
    if (findBar.hidden) return;
    matches = Search.findAll(editor.value, findInput.value);
    matchIndex = matches.indexOf(editor.selectionStart);
    showMarks();
  }

  function goToMatch(index) {
    matchIndex = index;
    if (index >= 0) {
      const start = matches[index];
      hidePopup();
      editor.setSelectionRange(start, start + findInput.value.length);
      centerCaret({ instant: true, position: start });
    }
    showMarks();
  }

  function showMarks() {
    CSS.highlights.delete('found');
    CSS.highlights.delete('found-current');
    const query = findInput.value;
    if (findBar.hidden || !query) {
      findCount.textContent = '';
      return;
    }
    const total = matches.length.toLocaleString();
    if (matches.length === 0) findCount.textContent = '見つかりません';
    else findCount.textContent = matchIndex >= 0 ? `${(matchIndex + 1).toLocaleString()} / ${total}` : `${total} 件`;
    ruler.update(editor.value);
    CSS.highlights.set('found', new Highlight(...ruler.rangesOf(matches.slice(0, MAX_MARKS), query.length)));
    if (matchIndex >= 0) {
      const mark = new Highlight(...ruler.rangesOf([matches[matchIndex]], query.length));
      mark.priority = 1;
      CSS.highlights.set('found-current', mark);
    }
  }

  function moveMatch(step) {
    if (matchIndex < 0) searchFromCaret();
    else goToMatch(Search.stepMatch(matches.length, matchIndex, step));
  }

  /** 今選んでいる 1 つを置き換えて、次へ進む */
  function replaceOne() {
    if (matchIndex < 0) {
      searchFromCaret();
      return;
    }
    const start = matches[matchIndex];
    replaceRange(start, start + findInput.value.length, replaceInput.value);
    searchFromCaret();
  }

  function replaceAll() {
    matches = Search.findAll(editor.value, findInput.value);
    const change = Search.replaceMatches(editor.value, matches, findInput.value, replaceInput.value);
    if (!change) {
      showMarks();
      return;
    }
    const count = matches.length;
    replaceRange(change.start, change.end, change.replacement);
    refreshFind();
    showToast(`${count.toLocaleString()} か所を置き換えました（${IS_MAC ? 'Cmd' : 'Ctrl'}+Z で戻せます）`);
  }

  findBar.addEventListener('submit', (event) => {
    event.preventDefault();
    moveMatch(1);
  });
  findInput.addEventListener('input', (event) => { if (!event.isComposing) searchFromCaret(); });
  findInput.addEventListener('compositionend', searchFromCaret);
  document.getElementById('find-prev').addEventListener('click', () => moveMatch(-1));
  document.getElementById('replace-one').addEventListener('click', replaceOne);
  document.getElementById('replace-all').addEventListener('click', replaceAll);
  document.getElementById('find-close').addEventListener('click', closeFind);
  findBar.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFind();
    } else if (event.key === 'Enter' && event.target === replaceInput) {
      event.preventDefault();
      replaceOne();
      replaceInput.focus();
    } else if (event.key === 'Enter' && event.shiftKey && event.target === findInput) {
      event.preventDefault();
      moveMatch(-1);
    }
  });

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
    if (!typed) lastAutoTriggerAt = -1;

    if (settings.triggerMode !== 'auto' || !typed || applying) return;
    const pos = editor.selectionStart;
    if (pos !== editor.selectionEnd) return;
    const before = editor.value.slice(0, pos);
    if (TERMINATOR_RE.test(before) && pos !== lastAutoTriggerAt) {
      lastAutoTriggerAt = pos;
      requestSuggestions(0, true);
    }
  }

  // ---------- 候補の問い合わせ ----------
  async function requestSuggestions(page, auto = false) {
    const pos = editor.selectionStart;
    const text = editor.value.slice(Math.max(0, pos - CONTEXT_LENGTH), pos);
    const offset = pos - text.length; // text が文章全体のどこから始まるか
    const id = ++requestId;

    let result;
    try {
      // 文章全体も渡して、すでに使っている表現を候補から外してもらう
      result = await api.analyze({ text, fullText: editor.value, page, auto, names: work ? work.names : [] });
    } catch (err) {
      console.error('候補の取得に失敗しました', err);
      return;
    }
    // 問い合わせ中に別の操作があったら、古い結果は捨てる
    if (id !== requestId || editor.selectionStart !== pos) return;
    if (!result || result.replacements.length + result.additions.length === 0) {
      // 自動のときは何も出さず、書く手を止めない
      if (!auto) showToast('候補がありません');
      return;
    }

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

    fillList(replaceList, 'replace', '使える差し替えがありません');
    fillList(addList, 'add', '足せそうな要素がありません');
    noteLabel.hidden = true;
    // 途中を直しているときは、下の本文がなるべく見えるように吹き出しを低くする
    popup.classList.toggle('compact', editor.value.slice(current.insertAt).trim() !== '');
    popup.hidden = false;
    updatePreview();
    guide.first('suggest', { quiet: true });
    guide.place();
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
    guide.place();
    guide.did('select');
  }

  function hidePopup() {
    current = null;
    popup.hidden = true;
    clearPreview();
    guide.place();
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
      // 差し替え：書いた一文の代わりに、候補をうすく表示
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
    current.markers = markers;
    positionPopup(markers);
  }

  function clearPreview() {
    mirror.classList.remove('show');
    editor.classList.remove('previewing');
  }

  // 吹き出しを「文のすぐ下」に置く。下にはみ出すなら「文の上」に置く
  function positionPopup({ top, bottom }) {
    const lineHeight = lineHeightPx();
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
    rulerLayer.scrollTop = editor.scrollTop;
    if (!glide && centeredAt !== null && Math.abs(editor.scrollTop - centeredAt) > 2) {
      centeredAt = null;
      if (wheeled) guide.first('reread', { quiet: true });
    }
    wheeled = false;
    if (current) positionPopup(current.markers);
  });
  // 窓の大きさや、上の帯の高さが変わったとき
  new ResizeObserver(() => {
    const keep = centeredAt !== null;
    updateMargins();
    placeScenes();
    if (work && keep) centerCaret({ instant: true });
    if (current) updatePreview();
  }).observe(wrap);

  // ---------- 候補を文章に反映する ----------
  function applySelected() {
    if (!current || current.selected < 0) return;
    const { kind, record } = current.candidates[current.selected];
    const { start, end, insertAt, sentence } = current;
    hidePopup();

    // 候補を出したあとに文章が変わっていたら、安全のため反映しない
    if (editor.value.slice(start, end) !== sentence) return;

    if (kind === 'replace') {
      // 上段：書いた一文を候補と入れ替える
      replaceRange(start, end, record.text);
    } else {
      // 下段：書いた一文のうしろに、別の要素の一文を足す
      replaceRange(insertAt, insertAt, record.text);
    }
    guide.did('apply');
  }

  /**
   * 選んでいる所を text に入れ替える。「元に戻す」で 1 回で戻せる
   * 改行の多い長い文章は insertText だと何秒も固まるので、同じことが速くできる insertHTML を使う
   * （入力欄の中なので文字としてだけ入る。記号も HTML として読まれないように直しておく）
   */
  function insertUndoable(text) {
    if (text === '') return document.execCommand('delete') || editor.selectionStart === editor.selectionEnd;
    if (text.length < 1000 || !text.includes('\n')) return document.execCommand('insertText', false, text);
    const start = editor.selectionStart;
    const expected = editor.value.slice(0, start) + text + editor.value.slice(editor.selectionEnd);
    const html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (document.execCommand('insertHTML', false, html) && editor.value === expected) return true;
    // 1 文字でも違ったら元に戻して、遅くても確かな方法でやり直す
    document.execCommand('undo');
    return document.execCommand('insertText', false, text);
  }

  // 「元に戻す（Ctrl+Z）」が効くように、ブラウザーの入力機能を使って書きかえる
  function replaceRange(start, end, text) {
    editor.focus();
    editor.setSelectionRange(start, end);
    applying = true;
    try {
      const ok = insertUndoable(text);
      if (!ok) {
        editor.setRangeText(text, start, end, 'end');
        centerCaret();
      }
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
    const keep = centeredAt !== null;
    document.documentElement.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
    updateMargins();
    placeScenes();
    if (work && keep) centerCaret({ instant: true });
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
      keyHelp.textContent = `${keyLabel(shortcut)} はコピーや伏線の印などで使うので選べません。`;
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
    settingsForm.elements.suggestInDialogue.checked = settings.suggestInDialogue;
    settingsForm.elements.workNames.value = work ? work.names.join('、') : '';
    settingsForm.elements.workNames.disabled = !work;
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
    guide.first('settings');
  });

  settingsCancel.addEventListener('click', () => settingsDialog.close());

  async function saveNames(value) {
    const { id } = work;
    const result = await ask(api.setWorkNames(id, value));
    if (!result.ok) showToast(`名前を保存できませんでした。${result.message}`);
    else if (work && work.id === id) setWork(result.value);
  }

  settingsForm.addEventListener('submit', async () => {
    const form = settingsForm.elements;
    const saved = await api.saveSettings({
      triggerMode: form.triggerMode.value,
      suggestInDialogue: form.suggestInDialogue.checked,
      maxCandidates: Number(form.maxCandidates.value),
      fontSize: Number(form.fontSize.value),
      reshuffleKey: keyInput.dataset.value,
      genre: form.genre.value,
      theme: form.theme.value,
      bloomEvery: Number(form.bloomEvery.value),
    });
    applySettings(saved);
    if (work && form.workNames.value !== work.names.join('、')) {
      await saveNames(form.workNames.value);
    }
    editor.focus();
  });

  settingsDialog.addEventListener('close', () => editor.focus());

  // ---------- 起動時 ----------
  api.getSettings().then(applySettings).catch(() => applySettings(settings)).then(startWorks);
})();
