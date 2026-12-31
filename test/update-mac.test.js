'use strict';

// Mac のアプリを 1 行で更新する仕組みのテスト
// 本物の git や npm の代わりに小さな偽物を使い、「アプリケーション」も仮のフォルダーで確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'tools', 'mac', 'update.sh');

function setup(t, stubs = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-up-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const apps = path.join(root, 'apps');
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'log');
  for (const dir of [path.join(repo, 'tools', 'mac'), path.join(apps, 'LightWriter.app'), bin]) fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(repo, 'tools', 'mac', 'update.sh'));
  fs.writeFileSync(path.join(apps, 'LightWriter.app', 'version'), 'old');
  const commands = {
    uname: 'if [ "$1" = "-m" ]; then echo arm64; else echo Darwin; fi',
    pgrep: 'exit 1',
    git: 'exit 0',
    npm: 'exit 0',
    npx: 'mkdir -p dist/mac-arm64/LightWriter.app && printf new > dist/mac-arm64/LightWriter.app/version',
    codesign: 'exit 0',
    ditto: 'cp -R "$1" "$2"',
    ...stubs,
  };
  for (const [name, body] of Object.entries(commands)) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${log}"\n${body}\n`, { mode: 0o755 });
  }
  const run = (...args) => spawnSync('bash', [path.join(repo, 'tools', 'mac', 'update.sh'), ...args], {
    encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LIGHTWRITER_APPS_DIR: apps, HOME: root },
  });
  return {
    run,
    log: () => fs.readFileSync(log, 'utf8'),
    installed: () => fs.readFileSync(path.join(apps, 'LightWriter.app', 'version'), 'utf8'),
    names: () => fs.readdirSync(apps).sort(),
    apps,
    trash: path.join(root, '.Trash'),
  };
}

test('更新：新しいアプリに入れ替わり、前のアプリは別の名前で残る', (t) => {
  const env = setup(t);
  const result = env.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(env.installed(), 'new');
  const old = env.names().find((n) => n.startsWith('LightWriter-old-'));
  assert.equal(fs.readFileSync(path.join(env.apps, old, 'version'), 'utf8'), 'old');
  assert.equal(env.names().length, 2);
  assert.match(env.log(), /git fetch origin main/);
});

test('更新：試したいブランチの名前を渡せる', (t) => {
  const env = setup(t);
  assert.equal(env.run('try/this').status, 0);
  assert.match(env.log(), /git fetch origin try\/this/);
});

test('更新：はじめて入れるとき（アプリがまだない）も動く', (t) => {
  const env = setup(t);
  fs.rmSync(path.join(env.apps, 'LightWriter.app'), { recursive: true });
  assert.equal(env.run().status, 0);
  assert.deepEqual(env.names(), ['LightWriter.app']);
});

for (const [why, stubs] of [
  ['アプリが開いたまま', { pgrep: 'exit 0' }],
  ['手元のコードに変更がある', { git: '[ "$1" = "status" ] && echo " M package.json"; exit 0' }],
  ['テストに失敗した', { npm: '[ "$1" = "test" ] && exit 1; exit 0' }],
  ['組み立てに失敗した', { npx: 'exit 1' }],
  ['署名が正しくない', { codesign: 'exit 1' }],
  ['コピーの途中で失敗した', { ditto: 'mkdir -p "$2"; exit 1' }],
  ['最後の入れ替えに失敗した', { mv: 'case "$1" in *new*) exit 1;; esac; /bin/mv "$@"' }],
]) {
  test(`更新：${why}ときは、今のアプリをそのまま残して止まる`, (t) => {
    const env = setup(t, stubs);
    const result = env.run();
    assert.notEqual(result.status, 0);
    assert.equal(env.installed(), 'old');
    assert.deepEqual(env.names(), ['LightWriter.app']);
    assert.match(result.stderr, /止まりました/);
  });
}

test('更新：Mac の古い bash が読み違える書き方（$名前のすぐあとに日本語）をしない', () => {
  const risky = fs.readFileSync(SCRIPT, 'utf8').split('\n').filter((line) => /\$[A-Za-z_]\w*[^\x00-\x7F]/.test(line));
  assert.deepEqual(risky, []);
});

const OLD = ['LightWriter-old-20250101-000000.app', 'LightWriter-old-20250102-000000.app', 'LightWriter-old-20250103-000000.app'];

test('更新：古いアプリは新しい 2 つだけ残し、残りはゴミ箱に移す（関係ない物にはさわらない）', (t) => {
  const env = setup(t);
  fs.mkdirSync(env.trash);
  const others = ['LightWriter-old-my-copy.app', 'Other.app'];
  for (const name of [...OLD, ...others]) fs.mkdirSync(path.join(env.apps, name));
  assert.equal(env.run().status, 0);
  assert.deepEqual(fs.readdirSync(env.trash).sort(), OLD.slice(0, 2));
  const kept = env.names().filter((n) => /^LightWriter-old-\d/.test(n));
  assert.equal(kept.length, 2); // 今回入れ替えた分と、その前の 1 つ
  assert.equal(kept[0], OLD[2]);
  for (const name of others) assert.ok(env.names().includes(name));
});

test('更新：ゴミ箱に移せなくても、消さずに残して更新は成功する', (t) => {
  const env = setup(t);
  for (const name of OLD) fs.mkdirSync(path.join(env.apps, name)); // ゴミ箱のフォルダーがない
  const result = env.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(env.installed(), 'new');
  for (const name of OLD) assert.ok(env.names().includes(name));
});

test('更新に失敗したときは、古いアプリも片づけない', (t) => {
  const env = setup(t, { npx: 'exit 1' });
  fs.mkdirSync(env.trash);
  for (const name of OLD) fs.mkdirSync(path.join(env.apps, name));
  assert.notEqual(env.run().status, 0);
  assert.deepEqual(fs.readdirSync(env.trash), []);
});
