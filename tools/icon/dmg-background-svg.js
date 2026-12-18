'use strict';

/**
 * .dmg を開いたときの窓の背景（SVG）を組み立てる
 *
 * アイコンと同じ夜空・ワインレッドの水彩の花で、
 * 「アプリをアプリケーションフォルダへドラッグする」ことが伝わる絵にする。
 * 大きさは 660×400（Retina 用はその 2 倍で書き出す）。
 */

const { sharedDefs, flower, leaf, seeded, f } = require('./icon-svg');

const WIDTH = 660;
const HEIGHT = 400;

// .dmg の窓の中で、アイコンを置く位置（package.json の dmg.contents と同じにする）
const APP_POS = { x: 180, y: 205 };
const APPS_POS = { x: 480, y: 205 };
const ICON_SIZE = 104;

function stars(seed, count) {
  const rnd = seeded(seed);
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = rnd() * WIDTH;
    const y = rnd() * HEIGHT * 0.95;
    const r = 0.4 + rnd() * rnd() * 1.6;
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff6e0" opacity="${f(0.2 + rnd() * 0.6)}"/>`;
  }
  return out;
}

// 名前（Finder が描く文字）の下に敷く、半透明の札。
// ライトモード（黒い文字）でもダークモード（白い文字）でも読めるよう、中間の明るさにしている。
function namePlate({ x, y }) {
  const top = y + ICON_SIZE / 2 + 6;
  return `<rect x="${x - 70}" y="${top}" width="140" height="24" rx="12" fill="#8191bb" opacity="0.5" filter="url(#plateSoft)"/>`;
}

function buildDmgBackgroundSvg() {
  // 花の位置（窓の 1024 基準ではなく、この背景の座標で描く）
  const scale = (o, k) => ({ ...o, r: o.r * k });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
<defs>
${sharedDefs()}
  <linearGradient id="dmgSky" x1="0" y1="0" x2="0.25" y2="1">
    <stop offset="0" stop-color="#070b1f"/>
    <stop offset="0.6" stop-color="#0e1a3c"/>
    <stop offset="1" stop-color="#1a2852"/>
  </linearGradient>
  <radialGradient id="dmgGlow" cx="0.5" cy="0.5" r="0.6">
    <stop offset="0" stop-color="#3a4f8f" stop-opacity="0.45"/>
    <stop offset="1" stop-color="#3a4f8f" stop-opacity="0"/>
  </radialGradient>
  <filter id="plateSoft" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#e9cf8e" stop-opacity="0.15"/>
    <stop offset="0.5" stop-color="#e9cf8e" stop-opacity="0.9"/>
    <stop offset="1" stop-color="#e9cf8e" stop-opacity="0.6"/>
  </linearGradient>
</defs>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#dmgSky)"/>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#dmgGlow)"/>
${stars(1218, 90)}

<!-- 題字 -->
<text x="${WIDTH / 2}" y="66" text-anchor="middle" font-family="'Liberation Serif', 'FreeSerif', serif" font-size="30" letter-spacing="6" fill="#f4ead3">LightWriter</text>
<path d="M${WIDTH / 2 - 70} 84 L${WIDTH / 2 + 70} 84" stroke="#e9cf8e" stroke-width="0.8" opacity="0.6"/>
<circle cx="${WIDTH / 2}" cy="84" r="2" fill="#e9cf8e" opacity="0.8"/>

<!-- アプリ → アプリケーションフォルダ への矢印（金の細い線） -->
<path d="M${APP_POS.x + 78} ${APP_POS.y} C ${APP_POS.x + 130} ${APP_POS.y - 34}, ${APPS_POS.x - 130} ${APPS_POS.y - 34}, ${APPS_POS.x - 80} ${APPS_POS.y - 4}" fill="none" stroke="url(#gold)" stroke-width="1.6" stroke-dasharray="1 6" stroke-linecap="round"/>
<path d="M${APPS_POS.x - 92} ${APPS_POS.y - 14} L${APPS_POS.x - 79} ${APPS_POS.y - 3} L${APPS_POS.x - 95} ${APPS_POS.y + 1}" fill="none" stroke="#e9cf8e" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>

${namePlate(APP_POS)}
${namePlate(APPS_POS)}

<!-- 左下と右上の花 -->
<g fill="none" stroke="#7a4b33" stroke-linecap="round" opacity="0.9">
  <path d="M-10 420 C 30 370, 60 350, 78 330 S 110 300, 122 292" stroke-width="3"/>
  <path d="M78 330 C 64 310, 50 300, 40 292" stroke-width="2.2"/>
  <path d="M670 -10 C 640 30, 620 50, 600 58" stroke-width="2.2"/>
</g>
${leaf({ x: 100, y: 318, len: 28, rot: 50 })}
${leaf({ x: 52, y: 352, len: 24, rot: -80 })}
${flower(scale({ x: 70, y: 348, r: 42, rot: 10, seed: 11 }, 1))}
${flower(scale({ x: 128, y: 384, r: 30, rot: -20, seed: 23 }, 1))}
${flower(scale({ x: 34, y: 290, r: 26, rot: 30, seed: 37 }, 1))}
${flower(scale({ x: 122, y: 292, r: 18, rot: -5, seed: 41 }, 1))}
${leaf({ x: 616, y: 52, len: 22, rot: -120 })}
${flower(scale({ x: 640, y: 26, r: 28, rot: 15, seed: 91 }, 1))}
${flower(scale({ x: 596, y: 60, r: 14, rot: -10, seed: 53 }, 1))}

<!-- 案内 -->
<text x="${WIDTH / 2}" y="352" text-anchor="middle" font-family="'IPAPGothic', 'Hiragino Sans', sans-serif" font-size="12.5" letter-spacing="2" fill="#d9d2c0" opacity="0.85">LightWriter を Applications フォルダへドラッグしてください</text>
</svg>`;
}

module.exports = { buildDmgBackgroundSvg, WIDTH, HEIGHT, APP_POS, APPS_POS, ICON_SIZE };
