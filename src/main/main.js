'use strict';

/**
 * メインプロセス（STEP1）
 *
 * Electron アプリの「本体」。ウィンドウを開き、
 * 画面（レンダラー）からの問い合わせに答える係。
 * 表現データベースの検索や設定の保存はここで行う。
 */

const path = require('path');
const { app, BrowserWindow, Menu, ipcMain, screen, shell, clipboard, nativeImage } = require('electron');
const { loadDatabase } = require('../core/database');
const { extractLastSentence, isInDialogue } = require('../core/sentence');
const { suggest } = require('../core/suggester');
const { findUsedIds } = require('../core/usage');
const { cleanNames } = require('../core/names');
const { createSettingsStore } = require('./settings');
const { createWindowStateStore, fitToDisplays, MIN_WIDTH, MIN_HEIGHT } = require('./window-state');
const { buildMenuTemplate } = require('./menu');
const { createLibrary, describeError, MAX_TEXT_LENGTH } = require('./library');
const { createReviewStore } = require('./reviews');

// 画面から受け取る文章の長さの上限（大きすぎるデータで固まらないように）
const MAX_INPUT_LENGTH = 2000;
const MAX_FULL_TEXT_LENGTH = 2_000_000;
const MAX_PAGE = 1000;

// アプリのアイコン（夜空の「L」とワインレッドの花）。
// Mac の完成版アプリでは build/icon.icns が使われるので、これは開発中（npm start）と Windows/Linux 用。
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

let db;
let settingsStore;
let library = null;

function createWindow() {
  const windowState = createWindowStateStore(app.getPath('userData'));
  const saved = windowState.load();
  const win = new BrowserWindow({
    ...fitToDisplays(saved, screen.getAllDisplays()),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: 'ライトライター',
    backgroundColor: '#0b1230',
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      // ↓ 安全のための設定：画面側からパソコンの中身に直接さわれないようにする
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  if (saved && saved.maximized) win.maximize();
  // 閉じるときの大きさと位置を覚える（最大にしていても、元の大きさを残しておく）
  win.on('close', () => {
    try {
      windowState.save({ ...win.getNormalBounds(), maximized: win.isMaximized() });
    } catch (err) {
      console.error('窓の大きさを覚えられませんでした', err); // 原稿の保存と終了は止めない
    }
  });

  if (process.platform !== 'darwin') win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // 画面が外部のページへ移動したり、新しいウィンドウを勝手に開いたりしないようにする
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function registerIpc() {
  // 文章を受け取り、最後の一文を取り出して候補を返す
  ipcMain.handle('lw:analyze', (_event, payload) => {
    const text = payload && typeof payload.text === 'string' ? payload.text.slice(-MAX_INPUT_LENGTH) : '';
    const found = extractLastSentence(text);
    if (!found) return null;

    // 文章全体から「使用済みの表現」を探して、候補から外す
    const fullText = typeof payload.fullText === 'string' ? payload.fullText.slice(0, MAX_FULL_TEXT_LENGTH) : '';
    const page = Number.isInteger(payload.page) ? Math.min(Math.max(payload.page, 0), MAX_PAGE) : 0;

    const settings = settingsStore.load();
    // 会話文の中では、自動では出さない（自分で呼び出したときは出す）
    if (payload.auto === true && !settings.suggestInDialogue && isInDialogue(text)) return null;
    const result = suggest(found.sentence, db, {
      maxReplacements: settings.maxCandidates,
      maxAdditions: settings.maxCandidates,
      page,
      exclude: findUsedIds(fullText, db),
      genre: settings.genre,
      names: cleanNames(payload.names),
    });

    return {
      sentence: found.sentence,
      // 受け取った text の末尾から数えた位置で返す（画面側で場所を計算しやすいように）
      startFromEnd: text.length - found.start,
      endFromEnd: text.length - found.end,
      topics: result.analysis.topics.map((t) => t.topic),
      category: result.analysis.category,
      replacements: result.replacements,
      additions: result.additions,
      canShuffle: result.canShuffle,
    };
  });

  ipcMain.handle('lw:settings:get', () => settingsStore.load());
  ipcMain.handle('lw:settings:set', (_event, next) => settingsStore.save(next));
  ipcMain.handle('lw:db:info', () => ({
    topics: db.topics.length,
    records: db.records.length,
    categories: db.categories,
    genres: db.genres,
  }));

  // 文章全体をクリップボードにコピーする（「全文をコピー」ボタン）
  ipcMain.handle('lw:clipboard:write', (_event, text) => {
    // 長すぎるときに途中で切ると気づけないので、コピーせずに失敗を返す
    if (typeof text !== 'string' || text.length > MAX_TEXT_LENGTH) return false;
    clipboard.writeText(text);
    return true;
  });

  registerLibraryIpc();
  registerReviewIpc();
}

// ---------- 作品の保存と、前の版（依頼1） ----------

/** 書類フォルダーがまだ使えないこともあるので、必要になったときに用意する */
function getLibrary() {
  if (!library) {
    library = createLibrary({
      dir: path.join(app.getPath('documents'), 'LightWriter'),
      dataDir: app.getPath('userData'),
    });
  }
  return library;
}

/** 失敗しても画面側で必ず気づけるように、成功か失敗かをつけて返す */
function attempt(work) {
  try {
    return { ok: true, value: work(getLibrary()) };
  } catch (err) {
    console.error('作品の読み書きに失敗しました', err);
    return { ok: false, message: describeError(err) };
  }
}

function registerLibraryIpc() {
  const handle = (channel, work) => ipcMain.handle(channel, (_event, ...args) => attempt((lib) => work(lib, ...args)));

  handle('lw:works:start', (lib, draft) => lib.start({ draft }));
  handle('lw:works:list', (lib) => lib.list());
  handle('lw:works:create', (lib, title) => lib.create(title));
  handle('lw:works:open', (lib, id) => lib.open(id));
  handle('lw:works:rename', (lib, id, title) => lib.rename(id, title));
  handle('lw:works:names', (lib, id, names) => lib.setNames(id, names));
  handle('lw:works:save', (lib, id, text) => lib.save(id, text));
  handle('lw:versions:list', (lib, id) => lib.listVersions(id));
  handle('lw:versions:read', (lib, id, versionId) => lib.readVersion(id, versionId));
  handle('lw:versions:keep', (lib, id, text, reason) => lib.keepVersion(id, text, reason === 'rescue' ? 'rescue' : 'restore'));

  // 窓を閉じる直前の保存。書き終わるまで画面側に待ってもらう
  ipcMain.on('lw:works:save-now', (event, id, text) => {
    event.returnValue = attempt((lib) => {
      const result = lib.save(id, text);
      lib.flush();
      return result;
    });
  });
}

// ---------- 物語の見直しの記録 ----------

function registerReviewIpc() {
  let store = null;
  const reviews = (work) => attempt((lib) => {
    store = store || createReviewStore({ dataDir: app.getPath('userData'), hasWork: lib.has });
    return work(store);
  });
  ipcMain.handle('lw:reviews:load', (_event, id) => reviews((s) => s.load(id)));
  ipcMain.handle('lw:reviews:save', (_event, id, json) => reviews((s) => s.save(id, json)));
  // 窓を閉じる直前の保存
  ipcMain.on('lw:reviews:save-now', (event, id, json) => {
    event.returnValue = reviews((s) => s.save(id, json));
  });
}

// 同じ原稿を 2 つのアプリが同時に書きかえないように、開けるのは 1 つだけにする
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  if (!isFirstInstance) return;
  // 開発中（npm start）でも Dock にアプリのアイコンを出す
  if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
    const icon = nativeImage.createFromPath(ICON_PATH);
    if (!icon.isEmpty()) app.dock.setIcon(icon);
  }

  // 英語のふつうのメニューの代わりに、日本語のメニューを出す
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({
    send: (command) => {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      if (win) win.webContents.send('lw:menu', command);
    },
  })));

  db = loadDatabase();
  settingsStore = createSettingsStore(app.getPath('userData'));
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
