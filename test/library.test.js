'use strict';

// 依頼1「原稿を失わないようにする」のテスト。本物のフォルダーに書いて確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLibrary, cleanTitle, LibraryError, VERSION_INTERVAL_MS } = require('../src/main/library');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const LONG = '雨が降っていた。美咲は弟を捜し続けた。\n'.repeat(50);

function setup(t, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const clock = { now: Date.UTC(2027, 0, 1) };
  const options = {
    dir: path.join(root, '書類', 'LightWriter'), dataDir: path.join(root, 'data'), now: () => clock.now, ...extra,
  };
  return { root, clock, options, dir: options.dir, lib: createLibrary(options), reopen: () => createLibrary(options) };
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const versionTexts = (lib, id) => lib.listVersions(id).map((v) => lib.readVersion(id, v.id));

// ---------- 引っ越し ----------
test('引っ越し：今の原稿が 1 文字も欠けずに 1 つめの作品になる', (t) => {
  const { lib, dir } = setup(t);
  const draft = `　吾輩は猫である。\n\n「𠮷野家👨‍👩‍👧」\tか\u3099\n${LONG}  \n`;
  const opened = lib.start({ draft });
  assert.equal(opened.text, draft);
  assert.equal(read(dir, `${opened.work.title}.txt`), draft);
  assert.equal(lib.list().length, 1);
});

test('引っ越し：2 回目に開いても、もう一度は引っ越さない', (t) => {
  const { lib, reopen } = setup(t);
  const first = lib.start({ draft: LONG });
  lib.save(first.work.id, `${LONG}続き。`);
  const second = reopen().start({ draft: LONG });
  assert.equal(second.work.id, first.work.id);
  assert.equal(second.text, `${LONG}続き。`);
  assert.equal(reopen().list().length, 1);
});

test('引っ越し：古い版のアプリで書き足された原稿は、別の作品として受けとる', (t) => {
  const { lib, reopen } = setup(t);
  lib.start({ draft: LONG });
  const again = reopen();
  assert.equal(again.start({ draft: `${LONG}古い版で書いた。` }).text, `${LONG}古い版で書いた。`);
  assert.equal(again.list().length, 2);
});

test('引っ越し：前からある同じ名前のファイルを上書きしない', (t) => {
  const { lib, dir } = setup(t);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'いままでの原稿.txt'), '大事な別の文章');
  assert.equal(lib.start({ draft: LONG }).text, LONG);
  assert.equal(read(dir, 'いままでの原稿.txt'), '大事な別の文章');
});

test('はじめて使うとき（原稿なし）は、空の作品を 1 つ作る', (t) => {
  const { lib } = setup(t);
  assert.equal(lib.start({ draft: '' }).text, '');
  assert.equal(lib.list().length, 1);
});

// ---------- 作品 ----------
test('作品を 2 つ作って行き来しても、中身が混ざらない', (t) => {
  const { lib, dir, reopen } = setup(t);
  const a = lib.create('一作目').work;
  const b = lib.create('二作目').work;
  lib.save(a.id, 'Aの文章。');
  lib.save(b.id, 'Bの文章。');
  assert.equal(lib.open(a.id).text, 'Aの文章。');
  assert.equal(lib.open(b.id).text, 'Bの文章。');
  assert.equal(read(dir, '一作目.txt'), 'Aの文章。');
  assert.equal(read(dir, '二作目.txt'), 'Bの文章。');
  assert.equal(reopen().start({ draft: '' }).work.id, b.id); // 最後に開いた作品から始まる
});

test('同じ名前で新しく作ると番号がつき、前の作品は残る', (t) => {
  const { lib } = setup(t);
  const a = lib.create('雨').work;
  lib.save(a.id, '元の文章。');
  assert.equal(lib.create('雨').work.title, '雨 (2)');
  assert.equal(lib.open(a.id).text, '元の文章。');
});

test('名前を変えると、中身と前の版を保ったままファイル名が変わる', (t) => {
  const { lib, dir } = setup(t);
  const { id } = lib.create('仮').work;
  lib.save(id, LONG);
  lib.save(id, '');
  assert.equal(lib.rename(id, '本題').title, '本題');
  assert.deepEqual(fs.readdirSync(dir), ['本題.txt']);
  assert.deepEqual(versionTexts(lib, id), [LONG]);
});

test('ほかの作品と同じ名前には変えられない', (t) => {
  const { lib, dir } = setup(t);
  const a = lib.create('A').work;
  const b = lib.create('B').work;
  lib.save(b.id, 'Bの文章。');
  assert.throws(() => lib.rename(a.id, 'b'), /同じ名前/);
  assert.equal(read(dir, 'B.txt'), 'Bの文章。');
});

test('作品の名前は、フォルダーの外を指せず、ファイル名に使える形になる', () => {
  assert.equal(cleanTitle('../../etc/passwd').includes('/'), false);
  assert.equal(cleanTitle('.かくれる'), 'かくれる');
  assert.equal(cleanTitle('第1話：雨/風?'), '第1話：雨／風？');
  assert.equal(cleanTitle(' \n '), '');
  assert.ok(Buffer.byteLength(`${cleanTitle('長'.repeat(500))}.txt`) < 255);
});

test('知らない作品の番号や、おかしな版の番号は受けつけない', (t) => {
  const { lib } = setup(t);
  const { id } = lib.create('A').work;
  assert.throws(() => lib.open('../A'));
  assert.throws(() => lib.save('nope', 'x'));
  assert.throws(() => lib.save(id, null));
  assert.throws(() => lib.readVersion(id, '../../library'));
});

test('Finder で入れた .txt も一覧に出て、名前を変えても前の版とのつながりが残る', (t) => {
  const { lib, dir, reopen } = setup(t);
  const { id } = lib.create('前').work;
  lib.save(id, LONG);
  lib.save(id, '書き直した。');
  lib.flush();
  fs.renameSync(path.join(dir, '前.txt'), path.join(dir, '後.txt'));
  fs.writeFileSync(path.join(dir, '別.txt'), '外から来た。');
  const again = reopen();
  assert.deepEqual(again.list().map((w) => w.title).sort(), ['別', '後'].sort());
  assert.equal(again.list().find((w) => w.title === '後').id, id);
  assert.deepEqual(versionTexts(again, id), [LONG]);
});

test('書いている最中に Finder で名前を変えられても、新しい名前のほうに保存する', (t) => {
  const { lib, dir } = setup(t);
  const { id } = lib.create('前').work;
  lib.save(id, 'ひとつ。');
  fs.renameSync(path.join(dir, '前.txt'), path.join(dir, '後.txt'));
  assert.equal(lib.save(id, 'ひとつ。ふたつ。').work.title, '後');
  assert.deepEqual(fs.readdirSync(dir), ['後.txt']);
});

test('UTF-8 でないファイルは、こわさないように開かない', (t) => {
  const { lib, dir } = setup(t);
  lib.create('A');
  const sjis = Buffer.from([0x89, 0x4a, 0x81, 0x42]); // 「雨。」の Shift_JIS
  fs.writeFileSync(path.join(dir, '古い.txt'), sjis);
  const old = lib.list().find((w) => w.title === '古い');
  assert.throws(() => lib.open(old.id), /UTF-8/);
  assert.deepEqual(fs.readFileSync(path.join(dir, '古い.txt')), sjis);
});

// ---------- 書きこみ ----------
test('書きこみの途中で落ちても、元の原稿はこわれない', (t) => {
  let broken = false;
  const flaky = {
    ...fs,
    renameSync: (...args) => {
      if (broken) throw Object.assign(new Error('落ちた'), { code: 'EIO' });
      return fs.renameSync(...args);
    },
  };
  const { lib, dir } = setup(t, { fs: flaky });
  const { id } = lib.create('A').work;
  lib.save(id, '守りたい文章。');
  broken = true;
  assert.throws(() => lib.save(id, '守りたい文章。続き。'));
  assert.equal(read(dir, 'A.txt'), '守りたい文章。');
  assert.deepEqual(fs.readdirSync(dir), ['A.txt']); // 書きかけのファイルも残さない
  broken = false;
  lib.save(id, '守りたい文章。続き。');
  assert.equal(read(dir, 'A.txt'), '守りたい文章。続き。');
});

test('ほかのアプリで変わっていたら、その内容を前の版に残してから保存する', (t) => {
  const { lib, dir } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, 'もと。');
  fs.writeFileSync(path.join(dir, 'A.txt'), 'もと。外で書いた。');
  assert.equal(lib.save(id, 'もと。中で書いた。').outside, true);
  assert.deepEqual(versionTexts(lib, id), ['もと。外で書いた。']);
  assert.equal(read(dir, 'A.txt'), 'もと。中で書いた。');
});

// ---------- 前の版 ----------
test('全文を消して別の文を書き、開き直しても、前の版から戻せる', (t) => {
  const { lib, reopen } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, LONG);
  lib.save(id, '');
  lib.save(id, 'まったく別の文。');
  lib.flush();
  const again = reopen();
  assert.equal(again.start({ draft: '' }).text, 'まったく別の文。');
  assert.deepEqual(versionTexts(again, id), [LONG]);
});

test('同じくらいの長さの文章に丸ごと入れ替えても、前の版が残る', (t) => {
  const { lib } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, LONG);
  lib.save(id, '別'.repeat(LONG.length));
  assert.deepEqual(versionTexts(lib, id), [LONG]);
});

test('少しずつ消し続けても、消し始める前の版が 1 つ残る', (t) => {
  const { lib } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, LONG);
  for (let n = LONG.length - 50; n > 0; n -= 50) lib.save(id, LONG.slice(0, n));
  assert.deepEqual(versionTexts(lib, id), [LONG]);
});

test('書き進めている間は、10 分ごとに前の版が残る', (t) => {
  const { lib, clock } = setup(t);
  const { id } = lib.create('A').work;
  let text = '';
  for (let minute = 0; minute <= 35; minute++) {
    text += `${minute}分の文。`;
    lib.save(id, text);
    clock.now += MINUTE;
  }
  assert.equal(VERSION_INTERVAL_MS, 10 * MINUTE);
  assert.equal(lib.listVersions(id).length, 3);
  const saved = lib.listVersions(id)[0]; // 新しい順
  assert.equal(saved.chars, versionTexts(lib, id)[0].length);
  assert.ok(saved.savedAt > lib.listVersions(id)[1].savedAt);
});

test('変わっていないときは、版もファイルも増えない', (t) => {
  const { lib, clock } = setup(t);
  const { id } = lib.start({ draft: LONG }).work;
  for (let i = 0; i < 5; i++) {
    clock.now += 20 * MINUTE;
    lib.save(id, LONG);
  }
  assert.equal(lib.listVersions(id).length, 0);
});

test('版を戻す前に、今の文章も版として残せる', (t) => {
  const { lib } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, '今の文章。');
  lib.keepVersion(id, '今の文章。', 'restore');
  lib.keepVersion(id, '今の文章。', 'restore'); // 同じ中身は 2 つ残さない
  assert.deepEqual(versionTexts(lib, id), ['今の文章。']);
});

test('30 日より古い版は片づけるが、新しい 10 個はいつまでも残す', (t) => {
  const { lib, clock } = setup(t, { keepDays: 30 });
  const { id } = lib.create('A').work;
  for (let i = 0; i < 15; i++) lib.keepVersion(id, `古い版${i}`, 'timer');
  clock.now += 31 * DAY;
  lib.keepVersion(id, '新しい版', 'timer');
  assert.equal(lib.listVersions(id).length, 10);
  assert.equal(versionTexts(lib, id)[0], '新しい版');
});

test('期間を「全部」（null）にすると、古い版も消えない', (t) => {
  const { lib, clock } = setup(t, { keepDays: null });
  const { id } = lib.create('A').work;
  for (let i = 0; i < 15; i++) lib.keepVersion(id, `古い版${i}`, 'timer');
  clock.now += 400 * DAY;
  lib.keepVersion(id, '新しい版', 'timer');
  assert.equal(lib.listVersions(id).length, 16);
});

// ---------- 困ったとき ----------
test('最後に開いた作品が消えていても、残っている作品から始まる', (t) => {
  const { lib, dir, reopen } = setup(t);
  const a = lib.create('A').work;
  lib.save(a.id, 'Aの文章。');
  lib.create('B');
  fs.rmSync(path.join(dir, 'B.txt'));
  assert.equal(reopen().start({ draft: '' }).text, 'Aの文章。');
});

test('目次ファイルがこわれていても、原稿は開ける', (t) => {
  const { lib, options, reopen } = setup(t);
  const { id } = lib.create('A').work;
  lib.save(id, 'Aの文章。');
  fs.writeFileSync(path.join(options.dataDir, 'library.json'), '{こわれた');
  assert.equal(reopen().start({ draft: '' }).text, 'Aの文章。');
});

test('保存の失敗は、次に何をすればよいか分かる言葉で伝える', () => {
  const { describeError } = require('../src/main/library');
  const quiet = (code) => describeError(Object.assign(new Error('/Users/secret'), { code }));
  assert.match(quiet('EPERM'), /プライバシーとセキュリティ/);
  assert.match(quiet('ENOSPC'), /空き/);
  assert.equal(quiet('EIO').includes('/Users'), false);
  assert.equal(describeError(new LibraryError('そのまま')), 'そのまま');
});

test('登場人物の名前は作品ごとに覚え、名前の変更や保存でも消えない', (t) => {
  const { lib, reopen } = setup(t);
  const a = lib.create('A').work;
  const b = lib.create('B').work;
  assert.deepEqual(lib.setNames(a.id, '千秋、美月').names, ['千秋', '美月']);
  lib.rename(a.id, 'A2');
  assert.deepEqual(lib.save(a.id, '文章。').work.names, ['千秋', '美月']);
  const again = reopen();
  assert.deepEqual(again.open(a.id).work.names, ['千秋', '美月']);
  assert.deepEqual(again.open(b.id).work.names, []);
});
