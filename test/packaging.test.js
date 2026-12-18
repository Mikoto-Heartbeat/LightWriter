'use strict';

// Mac アプリにするための設定とアイコンファイルを確かめるテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildIcns, ICNS_ENTRIES } = require('../tools/icon/build-icon');

const ROOT = path.join(__dirname, '..');

test('icns の形：先頭が "icns" で、全体の長さが正しく、すべての大きさが入っている', () => {
  const fakePng = (n) => Buffer.from([0x89, 0x50, 0x4e, 0x47, n]);
  const pngBySize = new Map(ICNS_ENTRIES.map(([, size]) => [size, fakePng(size % 256)]));
  const icns = buildIcns(pngBySize);
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);

  const types = [];
  for (let i = 8; i < icns.length;) {
    const len = icns.readUInt32BE(i + 4);
    types.push(icns.toString('ascii', i, i + 4));
    assert.equal(icns.toString('hex', i + 8, i + 12), '89504e47');
    i += len;
  }
  assert.deepEqual(types, ICNS_ENTRIES.map(([t]) => t));
});

test('できあがったアイコンファイルがそろっている', () => {
  const icns = fs.readFileSync(path.join(ROOT, 'build', 'icon.icns'));
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  for (const file of ['build/icon.png', 'assets/icon.png']) {
    const png = fs.readFileSync(path.join(ROOT, file));
    assert.equal(png.toString('hex', 0, 4), '89504e47', file);
  }
});

test('Mac 用のビルド設定：dmg を作り、アイコンとデータを同梱する', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['dist:mac']);
  assert.equal(pkg.build.mac.icon, 'build/icon.icns');
  assert.ok(pkg.build.mac.target.some((t) => t.target === 'dmg'));
  for (const needed of ['src/**/*', 'data/**/*', 'assets/**/*']) {
    assert.ok(pkg.build.files.includes(needed), needed);
  }
});
