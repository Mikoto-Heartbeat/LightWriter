'use strict';

/**
 * アイコンの画像ファイルを作るスクリプト
 *
 *   npx -y -p playwright node tools/icon/build-icon.js
 *
 * icon-svg.js で描いた絵を、ブラウザの部品（Playwright）で PNG にして、
 * Mac 用のアイコン形式（.icns）にまとめる。
 * できあがるファイル：
 *   build/icon.icns   … Mac アプリのアイコン（electron-builder が使う）
 *   build/icon.png    … 1024px の元画像
 *   assets/icon.png   … 開発中（npm start）のときのウィンドウ／Dock 用
 *   tools/icon/icon.svg … 描いた絵のもと（拡大しても荒れない）
 * アイコンを描き直したいときは icon-svg.js を直して、もう一度実行する。
 */

const fs = require('fs');
const path = require('path');
const { buildIconSvg } = require('./icon-svg');

const ROOT = path.join(__dirname, '..', '..');

// .icns の中に入れる画像の種類と大きさ（PNG で入れられるもの）
const ICNS_ENTRIES = [
  ['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256],
  ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
];

function buildIcns(pngBySize) {
  const chunks = ICNS_ENTRIES.map(([type, size]) => {
    const png = pngBySize.get(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

async function main() {
  const { chromium } = require('playwright');
  const svg = buildIconSvg();
  const browser = await chromium.launch();
  const pngBySize = new Map();
  try {
    for (const size of [...new Set(ICNS_ENTRIES.map(([, s]) => s))]) {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      const sized = svg.replace('width="1024" height="1024"', `width="${size}" height="${size}"`);
      await page.setContent(`<html><body style="margin:0">${sized}</body></html>`);
      pngBySize.set(size, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
      await page.close();
    }
  } finally {
    await browser.close();
  }

  fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.icns'), buildIcns(pngBySize));
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), pngBySize.get(1024));
  fs.writeFileSync(path.join(ROOT, 'assets', 'icon.png'), pngBySize.get(512));
  fs.writeFileSync(path.join(__dirname, 'icon.svg'), svg);
  console.log('アイコンを作りました：build/icon.icns, build/icon.png, assets/icon.png');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { buildIcns, ICNS_ENTRIES };
