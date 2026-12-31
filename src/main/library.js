'use strict';

/**
 * 作品の本棚（依頼1：原稿を失わないようにする）
 *
 * - 作品は 1 つずつ .txt（UTF-8）で、書類フォルダーの中の LightWriter に置く。
 * - 書きこむときは別の名前で書き終えてから入れ替えるので、途中で落ちても元の原稿はこわれない。
 * - 前の版は、アプリ用フォルダーの versions/作品の番号/ に置く。
 *   10 分ごとと、文章が一度に大きく減る（または入れ替わる）直前に残す。
 * - 画面から届くのは「作品の番号」だけ。ファイルの場所は必ずここで決める（安全のため）。
 */

const nodeFs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cleanNames } = require('../core/names');

const VERSION_INTERVAL_MS = 10 * 60 * 1000;
// 前の版を残す日数。null にすると全部残す（みことの決定：30 日分）
const VERSION_KEEP_DAYS = 30;
// しばらく開かなかった作品でも戻せるように、古くてもこの数だけは残す
const VERSION_KEEP_MIN = 10;
// 「大きく減った」とみなす文字数。短い文章では、半分以上（20 字以上）消えたとき
const BIG_LOSS_CHARS = 200;
const SMALL_LOSS_CHARS = 20;

const MAX_TEXT_LENGTH = 20_000_000;
const MAX_TITLE_BYTES = 180;
const DRAFT_TITLE = 'いままでの原稿';
const EMPTY_TITLE = '無題';
const TEMP_NAME = '.lightwriter-saving.tmp';

const VERSION_RE = /^(\d{13})-(timer|shrink|restore|outside|rescue)-(\d+)$/;

/** 画面にそのまま見せてよい、やさしい言葉のエラー */
class LibraryError extends Error {}

/** 失敗の理由を、画面に出す言葉に直す（ファイルの場所などの細かい情報は出さない） */
function describeError(err) {
  if (err instanceof LibraryError) return err.message;
  switch (err && err.code) {
    case 'EPERM':
    case 'EACCES':
      return '書類フォルダーを使う許可がありません。Mac の「システム設定」→「プライバシーとセキュリティ」→「ファイルとフォルダ」で、LightWriter の「書類フォルダ」をオンにしてください。';
    case 'ENOSPC':
      return 'パソコンの空き容量が足りません。いらないファイルを減らしてください。';
    case 'EROFS':
      return '保存先のフォルダーが、読むだけの状態になっています。';
    default:
      return 'ファイルの読み書きに失敗しました。';
  }
}

const normalize = (text) => text.replace(/\r\n?/g, '\n');
const hashOf = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const nameKey = (title) => title.normalize('NFC').toLowerCase();
const titleOf = (file) => file.replace(/\.txt$/i, '').normalize('NFC');

/** 作品の名前を、ファイル名に使える形に直す */
function cleanTitle(input) {
  const wide = { '/': '／', '\\': '＼', ':': '：', '*': '＊', '?': '？', '"': '”', '<': '＜', '>': '＞', '|': '｜' };
  const text = String(input)
    .normalize('NFC')
    .replace(/[\\/:*?"<>|]/g, (c) => wide[c])
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  let out = '';
  for (const ch of text) {
    if (Buffer.byteLength(out + ch) > MAX_TITLE_BYTES) break;
    out += ch;
  }
  return out.trim();
}

/** before から after になったとき、消えた文字数（前後の同じ部分を除いて数える） */
function lostChars(before, after) {
  const max = Math.min(before.length, after.length);
  let head = 0;
  while (head < max && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return before.length - head - tail;
}

function isBigLoss(before, after) {
  const lost = lostChars(before, after);
  return lost >= BIG_LOSS_CHARS || (lost >= SMALL_LOSS_CHARS && lost * 2 >= before.length);
}

function createLibrary({ dir, dataDir, now = Date.now, keepDays = VERSION_KEEP_DAYS, fs = nodeFs }) {
  const indexFile = path.join(dataDir, 'library.json');
  const versionsDir = path.join(dataDir, 'versions');
  // 消し続けている間の「消し始める前の文章」（作品の番号 → 文章）
  const beforeDeleting = new Map();
  let index = loadIndex();

  // ---------- ファイルの読み書き ----------

  /** 別の名前で最後まで書いてから、本物と入れ替える */
  function writeAtomic(file, text) {
    const folder = path.dirname(file);
    fs.mkdirSync(folder, { recursive: true });
    const temp = path.join(folder, TEMP_NAME);
    try {
      const fd = fs.openSync(temp, 'w');
      try {
        fs.writeFileSync(fd, text, 'utf8');
        fs.fsyncSync(fd); // ディスクに届くまで待つ
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temp, file);
    } catch (err) {
      try { fs.rmSync(temp, { force: true }); } catch { /* 元のエラーを優先して伝える */ }
      throw err;
    }
  }

  function readText(file) {
    const bytes = fs.readFileSync(file);
    try {
      return normalize(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new LibraryError(`「${titleOf(path.basename(file))}」は UTF-8 の文章ではないため開けません。ファイルはそのまま残しています。`);
    }
  }

  // ---------- 目次（どの番号がどのファイルか） ----------

  function loadIndex() {
    const empty = { version: 1, currentId: null, draftHash: null, works: [] };
    let raw;
    try {
      raw = fs.readFileSync(indexFile, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return empty;
      throw err;
    }
    try {
      const src = JSON.parse(raw);
      const works = src.works.filter((w) => w
        && /^[0-9a-f-]{36}$/.test(w.id)
        && typeof w.file === 'string' && path.basename(w.file) === w.file && /\.txt$/i.test(w.file))
        .map((w) => ({
          id: w.id,
          file: w.file,
          hash: String(w.hash || ''),
          openedAt: Number(w.openedAt) || 0,
          versionClock: Number(w.versionClock) || 0,
          names: cleanNames(w.names),
        }));
      return { ...empty, currentId: src.currentId || null, draftHash: src.draftHash || null, works };
    } catch {
      // こわれた目次は脇によけ、フォルダーの中の .txt から作り直す
      fs.renameSync(indexFile, `${indexFile}.broken-${now()}`);
      return empty;
    }
  }

  function flush() {
    writeAtomic(indexFile, JSON.stringify(index, null, 2));
  }

  function addEntry(file, text, versionClock) {
    const entry = { id: crypto.randomUUID(), file, hash: text === null ? '' : hashOf(text), openedAt: 0, versionClock, names: [] };
    index.works.push(entry);
    return entry;
  }

  function filesInFolder() {
    fs.mkdirSync(dir, { recursive: true });
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.') && /\.txt$/i.test(f.name))
      .map((f) => f.name);
  }

  /** フォルダーの中身と目次を合わせる。Finder での名前の変更は、中身が同じことで見分ける */
  function sync() {
    const files = filesInFolder();
    const present = new Set(files);
    const known = new Set(index.works.map((w) => w.file));
    const missing = index.works.filter((w) => !present.has(w.file));
    for (const file of files) {
      if (known.has(file)) continue;
      let text = null;
      try {
        text = readText(path.join(dir, file));
      } catch (err) {
        if (!(err instanceof LibraryError)) throw err;
      }
      const moved = text ? missing.findIndex((w) => w.hash === hashOf(text)) : -1;
      if (moved >= 0) missing.splice(moved, 1)[0].file = file;
      else addEntry(file, text, 0);
    }
    return index.works.filter((w) => files.includes(w.file));
  }

  function find(id) {
    const entry = index.works.find((w) => w.id === id);
    if (!entry) throw new LibraryError('その作品が見つかりません。');
    return entry;
  }

  const fileOf = (entry) => path.join(dir, entry.file);
  const describe = (entry) => ({ id: entry.id, title: titleOf(entry.file), names: entry.names });

  // ---------- 作品 ----------

  function list() {
    return sync()
      .map((entry) => ({ ...describe(entry), updatedAt: fs.statSync(fileOf(entry)).mtimeMs, openedAt: entry.openedAt }))
      .sort((a, b) => b.openedAt - a.openedAt || b.updatedAt - a.updatedAt);
  }

  function create(title, text = '') {
    const base = cleanTitle(title) || EMPTY_TITLE;
    const used = new Set(filesInFolder().map((f) => nameKey(titleOf(f))));
    let name = base;
    for (let n = 2; used.has(nameKey(name)); n++) name = `${base} (${n})`;
    const file = `${name}.txt`;
    // 'wx'：同じ名前のファイルがもしあれば、上書きせずに失敗する
    fs.writeFileSync(path.join(dir, file), '', { encoding: 'utf8', flag: 'wx' });
    const entry = addEntry(file, '', text ? 0 : now());
    if (text) {
      writeAtomic(fileOf(entry), text);
      entry.hash = hashOf(text);
    }
    return open(entry.id);
  }

  function open(id) {
    const entry = find(id);
    if (!fs.existsSync(fileOf(entry))) sync();
    const text = readText(fileOf(entry));
    entry.hash = hashOf(text);
    entry.openedAt = now();
    index.currentId = id;
    beforeDeleting.delete(id);
    flush();
    return { work: describe(entry), text };
  }

  function rename(id, title) {
    const entry = find(id);
    const name = cleanTitle(title);
    if (!name) throw new LibraryError('名前を入れてください。');
    const file = `${name}.txt`;
    if (file === entry.file) return describe(entry);
    const taken = filesInFolder().some((f) => f !== entry.file && nameKey(titleOf(f)) === nameKey(name));
    if (taken) throw new LibraryError('同じ名前の作品があります。別の名前にしてください。');
    fs.renameSync(fileOf(entry), path.join(dir, file));
    entry.file = file;
    flush();
    return describe(entry);
  }

  /** 登場人物の名前（作品ごと）を覚える */
  function setNames(id, names) {
    const entry = find(id);
    entry.names = cleanNames(names);
    flush();
    return describe(entry);
  }

  function checkText(text) {
    if (typeof text !== 'string') throw new LibraryError('文章を受けとれませんでした。');
    // 長すぎるときに切り捨てて保存すると原稿が欠けるので、必ず失敗として知らせる
    if (text.length > MAX_TEXT_LENGTH) throw new LibraryError('文章が長すぎて保存できません。作品を分けてください。');
    return normalize(text);
  }

  function save(id, rawText) {
    const text = checkText(rawText);
    const entry = find(id);
    if (!fs.existsSync(fileOf(entry))) sync(); // 書いている間に Finder で名前が変わったかもしれない
    const before = fs.existsSync(fileOf(entry)) ? readText(fileOf(entry)) : '';
    const outside = before !== '' && hashOf(before) !== entry.hash && before !== text;

    if (before !== text) {
      if (outside) keepVersion(id, before, 'outside');
      else keepBeforeChange(entry, before, text);
      writeAtomic(fileOf(entry), text);
    }
    entry.hash = hashOf(text);
    return { work: describe(entry), outside };
  }

  // ---------- 前の版 ----------

  function keepBeforeChange(entry, before, text) {
    // 少しずつ消している間は、消し始める前の文章と比べる
    const deleting = text.length < before.length && lostChars(before, text) === before.length - text.length;
    if (!deleting) beforeDeleting.delete(entry.id);
    else if (!beforeDeleting.has(entry.id)) beforeDeleting.set(entry.id, before);
    const origin = beforeDeleting.get(entry.id) || before;

    if (isBigLoss(origin, text)) keepVersion(entry.id, origin, 'shrink');
    else if (now() - entry.versionClock >= VERSION_INTERVAL_MS) keepVersion(entry.id, before, 'timer');
  }

  function versionFolder(id) {
    return path.join(versionsDir, find(id).id);
  }

  function listVersions(id) {
    let names;
    try {
      names = fs.readdirSync(versionFolder(id));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    return names
      .map((name) => name.replace(/\.txt$/, ''))
      .filter((name) => VERSION_RE.test(name))
      .sort()
      .reverse()
      .map((name) => {
        const [, time, reason, chars] = VERSION_RE.exec(name);
        return { id: name, savedAt: Number(time), reason, chars: Number(chars) };
      });
  }

  function readVersion(id, versionId) {
    if (typeof versionId !== 'string' || !VERSION_RE.test(versionId)) throw new LibraryError('その版が見つかりません。');
    return readText(path.join(versionFolder(id), `${versionId}.txt`));
  }

  function keepVersion(id, rawText, reason) {
    const text = checkText(rawText);
    const entry = find(id);
    if (text === '') return;
    const versions = listVersions(id);
    const latest = versions[0];
    if (!(latest && latest.chars === text.length && readVersion(id, latest.id) === text)) {
      // 時計が戻っても、新しい版がいつも一番新しい番号になるようにする
      const time = Math.max(now(), latest ? latest.savedAt + 1 : 0);
      const name = `${String(time).padStart(13, '0')}-${reason}-${text.length}`;
      if (!VERSION_RE.test(name)) throw new LibraryError('前の版を残せませんでした。');
      writeAtomic(path.join(versionFolder(id), `${name}.txt`), text);
      prune(id);
    }
    entry.versionClock = now();
  }

  function prune(id) {
    if (keepDays === null) return;
    const limit = now() - keepDays * 24 * 60 * 60 * 1000;
    for (const version of listVersions(id).slice(VERSION_KEEP_MIN)) {
      if (version.savedAt >= limit) continue;
      // 片づけに失敗しても、原稿の保存は止めない
      try { fs.rmSync(path.join(versionFolder(id), `${version.id}.txt`)); } catch { /* 次の機会に片づける */ }
    }
  }

  // ---------- 起動したとき ----------

  /** @param {{ draft: string }} input draft：前のアプリが localStorage に残していた原稿 */
  function start({ draft }) {
    const text = checkText(draft || '');
    // 引っ越し：前と同じ原稿なら、もう引っ越しは済んでいる
    if (text && hashOf(text) !== index.draftHash) {
      const moved = create(DRAFT_TITLE, text);
      if (moved.text !== text) throw new LibraryError('今までの原稿をそのままの形で写せませんでした。元の原稿はアプリの中に残っています。');
      index.draftHash = hashOf(text);
      flush();
      return moved;
    }

    const works = list();
    const current = works.findIndex((w) => w.id === index.currentId);
    if (current > 0) works.unshift(works.splice(current, 1)[0]);
    let unreadable = null;
    for (const work of works) {
      try {
        return { ...open(work.id), notice: unreadable };
      } catch (err) {
        if (!(err instanceof LibraryError)) throw err;
        unreadable = unreadable || err.message;
      }
    }
    return { ...create(EMPTY_TITLE), notice: unreadable };
  }

  return { start, list, create, open, rename, setNames, save, listVersions, readVersion, keepVersion, flush };
}

module.exports = {
  createLibrary, cleanTitle, describeError, LibraryError, VERSION_INTERVAL_MS, VERSION_KEEP_DAYS, MAX_TEXT_LENGTH,
};
