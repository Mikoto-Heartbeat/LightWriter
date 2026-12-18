'use strict';

/**
 * アプリのアイコン（SVG）を組み立てる
 *
 * デザイン：夜空のような濃紺の背景に、明朝体風の「L」を浮かべ、
 * ワインレッドの水彩の花が左下からからみつく。上にはつぼみ寄りの小さな花をひとつ。
 * 文字も花もすべてこのファイルの中で描いている（外部の画像やフォントは使わない）。
 */

// いつ実行しても同じ絵になるように、決まった並びの乱数を使う
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const f = (n) => Math.round(n * 10) / 10;

// 花びら1枚（根元が細く、先がふくらんだしずく形）
function petalPath(len, wid) {
  const w = wid / 2;
  return `M0 0 C ${f(-w * 0.9)} ${f(-len * 0.25)}, ${f(-w * 1.15)} ${f(-len * 0.85)}, ${f(-w * 0.25)} ${f(-len)} `
    + `Q 0 ${f(-len * 1.06)}, ${f(w * 0.25)} ${f(-len)} `
    + `C ${f(w * 1.15)} ${f(-len * 0.85)}, ${f(w * 0.9)} ${f(-len * 0.25)}, 0 0 Z`;
}

// 水彩の花ひとつ
function flower({ x, y, r, rot = 0, petals = 5, seed = 1, open = 1 }) {
  const rnd = seeded(seed);
  let out = `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">`;
  // 花のうしろのにじみ（絵の具が紙にしみた跡）
  out += `<circle r="${f(r * 1.15)}" fill="url(#bleed)" filter="url(#wcSoft)" opacity="0.55"/>`;
  for (let i = 0; i < petals; i++) {
    const a = (360 / petals) * i + (rnd() - 0.5) * 16;
    const len = r * (0.92 + rnd() * 0.18) * open;
    const wid = r * (0.95 + rnd() * 0.2);
    const grad = rnd() < 0.5 ? 'petalA' : 'petalB';
    out += `<g transform="rotate(${f(a)})">`
      + `<path d="${petalPath(len, wid)}" fill="url(#${grad})" filter="url(#wc)" opacity="0.93"/>`
      // 花びらのふちに絵の具がたまった濃い線
      + `<path d="${petalPath(len * 0.98, wid * 0.96)}" fill="none" stroke="#3d0514" stroke-width="${f(r * 0.06)}" opacity="0.7" filter="url(#wcEdge)"/>`
      // 筋（花脈）
      + `<path d="M0 ${f(-len * 0.12)} Q ${f((rnd() - 0.5) * r * 0.1)} ${f(-len * 0.5)}, 0 ${f(-len * 0.8)}" stroke="#5c0b20" stroke-width="${f(r * 0.025)}" fill="none" opacity="0.35"/>`
      + `</g>`;
  }
  // 花の中心：深い色のしべと、金色の花粉
  out += `<circle r="${f(r * 0.24)}" fill="#2a0410" filter="url(#wcSoft)" opacity="0.95"/>`;
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2;
    const d = r * (0.1 + rnd() * 0.18);
    out += `<circle cx="${f(Math.cos(a) * d)}" cy="${f(Math.sin(a) * d)}" r="${f(r * 0.045)}" fill="#e8c46a" opacity="0.9"/>`;
  }
  out += `</g>`;
  return out;
}

// 水彩のにじみ（大きくゆるい絵の具の広がり）と、はねた絵の具の点
function washes(seed) {
  const rnd = seeded(seed);
  const blobs = [
    [270, 640, 190, '#8e1430', 0.32], [420, 760, 140, '#6d0f27', 0.28],
    [220, 520, 120, '#b02a4a', 0.2], [470, 330, 70, '#8e1430', 0.18],
  ];
  let out = blobs.map(([x, y, r, c, o]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${f(r * 0.8)}" fill="${c}" opacity="${o}" filter="url(#wash)"/>`).join('');
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI * 0.15 - rnd() * Math.PI * 0.9;
    const d = 160 + rnd() * 170;
    out += `<circle cx="${f(300 + Math.cos(a) * d * -1)}" cy="${f(660 + Math.sin(a) * d * -0.9)}" r="${f(1.5 + rnd() * rnd() * 7)}" fill="#a3203f" opacity="${f(0.35 + rnd() * 0.5)}"/>`;
  }
  return out;
}

// 葉っぱ
function leaf({ x, y, len, rot, seed = 1 }) {
  const w = len * 0.42;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">`
    + `<path d="M0 0 C ${f(w)} ${f(-len * 0.3)}, ${f(w * 0.7)} ${f(-len * 0.85)}, 0 ${f(-len)} C ${f(-w * 0.7)} ${f(-len * 0.85)}, ${f(-w)} ${f(-len * 0.3)}, 0 0 Z" fill="url(#leaf)" filter="url(#wc)" opacity="0.9"/>`
    + `<path d="M0 ${f(-len * 0.05)} L0 ${f(-len * 0.9)}" stroke="#20402a" stroke-width="${f(len * 0.035)}" opacity="0.5"/>`
    + `</g>`;
}

// 星
function stars(seed, count) {
  const rnd = seeded(seed);
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = 130 + rnd() * 764;
    const y = 130 + rnd() * 560;
    const r = 0.8 + rnd() * rnd() * 3.2;
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff6e0" opacity="${f(0.25 + rnd() * 0.6)}"/>`;
  }
  // 少し大きめのきらめき星
  const sparkle = (x, y, s) => `<path d="M${x} ${y - s} Q ${x} ${y}, ${x + s} ${y} Q ${x} ${y}, ${x} ${y + s} Q ${x} ${y}, ${x - s} ${y} Q ${x} ${y}, ${x} ${y - s} Z" fill="#fff3d6" opacity="0.9" filter="url(#glowSmall)"/>`;
  out += sparkle(742, 248, 20) + sparkle(640, 172, 10) + sparkle(820, 420, 9);
  return out;
}

// 明朝体風の「L」（太い縦線、細い横線、くさび形のセリフ）
const L_PATH = [
  'M 318 222',
  'L 566 222',
  'L 566 236',
  'C 522 238, 506 248, 504 282',
  'L 504 740',
  'C 504 758, 512 764, 532 764',
  'L 650 764',
  'C 706 764, 734 734, 754 668',
  'L 768 668',
  'L 752 792',
  'L 318 792',
  'L 318 778',
  'C 362 776, 380 766, 382 736',
  'L 382 282',
  'C 380 248, 362 238, 318 236',
  'Z',
].join(' ');

// アイコンと .dmg の背景で共通に使う色・にじみ加工
function sharedDefs() {
  return `  <linearGradient id="sky" x1="0" y1="0" x2="0.35" y2="1">
    <stop offset="0" stop-color="#070b1f"/>
    <stop offset="0.55" stop-color="#0d1838"/>
    <stop offset="1" stop-color="#18264f"/>
  </linearGradient>
  <radialGradient id="moonGlow" cx="0.72" cy="0.24" r="0.55">
    <stop offset="0" stop-color="#3a4f8f" stop-opacity="0.55"/>
    <stop offset="1" stop-color="#3a4f8f" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="ivory" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fffaf0"/>
    <stop offset="0.6" stop-color="#f1e6cf"/>
    <stop offset="1" stop-color="#d9c79f"/>
  </linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/>
    <stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/>
  </linearGradient>
  <radialGradient id="petalA" cx="0.5" cy="0.92" r="1" fx="0.5" fy="0.95">
    <stop offset="0" stop-color="#f6c9d2"/>
    <stop offset="0.3" stop-color="#c2324f"/>
    <stop offset="0.7" stop-color="#8e1430"/>
    <stop offset="1" stop-color="#5a0a1f"/>
  </radialGradient>
  <radialGradient id="petalB" cx="0.5" cy="0.9" r="1" fx="0.45" fy="0.95">
    <stop offset="0" stop-color="#ffdbe0"/>
    <stop offset="0.35" stop-color="#a8243f"/>
    <stop offset="0.75" stop-color="#781029"/>
    <stop offset="1" stop-color="#4a0718"/>
  </radialGradient>
  <radialGradient id="bleed">
    <stop offset="0" stop-color="#9c1a39" stop-opacity="0.6"/>
    <stop offset="1" stop-color="#9c1a39" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="leaf" x1="0" y1="1" x2="0" y2="0">
    <stop offset="0" stop-color="#2f5a3c"/>
    <stop offset="1" stop-color="#8fb38a"/>
  </linearGradient>
  <filter id="wc" x="-30%" y="-30%" width="160%" height="160%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="7" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="3" result="g"/>
    <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.9 1.25" result="ga"/>
    <feComposite in="d" in2="ga" operator="in"/>
  </filter>
  <filter id="wcEdge" x="-30%" y="-30%" width="160%" height="160%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="7" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feGaussianBlur in="d" stdDeviation="1.6"/>
  </filter>
  <filter id="wcSoft" x="-50%" y="-50%" width="200%" height="200%">
    <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="11" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="22" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feGaussianBlur in="d" stdDeviation="4"/>
  </filter>
  <filter id="wash" x="-50%" y="-50%" width="200%" height="200%">
    <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="4" seed="5" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="90" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feGaussianBlur in="d" stdDeviation="10"/>
  </filter>
  <filter id="glowSmall" x="-100%" y="-100%" width="300%" height="300%">
    <feGaussianBlur stdDeviation="3" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="letterGlow" x="-30%" y="-30%" width="160%" height="160%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="22" result="b"/>
    <feFlood flood-color="#cfd9ff" flood-opacity="0.35"/>
    <feComposite in2="b" operator="in" result="glow"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="8" result="sb"/>
    <feOffset in="sb" dx="0" dy="14" result="so"/>
    <feFlood flood-color="#000010" flood-opacity="0.6"/>
    <feComposite in2="so" operator="in" result="shadow"/>
    <feMerge><feMergeNode in="glow"/><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="iconShadow" x="-20%" y="-20%" width="140%" height="140%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="14"/>
    <feOffset dy="10" result="o"/>
    <feFlood flood-color="#000000" flood-opacity="0.35"/>
    <feComposite in2="o" operator="in"/>
    <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>`;
}

function buildIconSvg() {
  // 左下の花のかたまり（大きく、たっぷり）
  const cluster = [
    { x: 300, y: 660, r: 92, rot: 8, seed: 11 },
    { x: 430, y: 742, r: 74, rot: -20, seed: 23 },
    { x: 238, y: 528, r: 62, rot: 30, seed: 37 },
    { x: 360, y: 548, r: 50, rot: -5, seed: 41 },
    { x: 196, y: 760, r: 52, rot: 14, seed: 53, open: 0.95 },
    { x: 540, y: 800, r: 40, rot: 40, seed: 67 },
  ];
  const leaves = [
    { x: 250, y: 600, len: 70, rot: -70, seed: 2 },
    { x: 410, y: 640, len: 62, rot: 40, seed: 3 },
    { x: 330, y: 470, len: 56, rot: 20, seed: 4 },
    { x: 486, y: 728, len: 56, rot: 75, seed: 5 },
    { x: 170, y: 670, len: 52, rot: -110, seed: 6 },
      ];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<defs>
${sharedDefs()}
</defs>

<g filter="url(#iconShadow)">
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#sky)"/>
</g>
<g clip-path="url(#tile)">
  <rect x="100" y="100" width="824" height="824" fill="url(#moonGlow)"/>
  ${stars(2026, 46)}

  ${washes(77)}
  <!-- 枝 -->
  <g fill="none" stroke="#7a4b33" stroke-linecap="round" opacity="0.9">
    <path d="M150 860 C 220 760, 260 700, 300 660 S 380 560, 360 548" stroke-width="7"/>
    <path d="M300 660 C 270 610, 250 560, 238 528" stroke-width="5"/>
    <path d="M330 640 C 380 690, 410 720, 430 742 S 520 800, 540 800" stroke-width="5"/>
    <path d="M238 528 C 200 600, 190 700, 196 760" stroke-width="4"/>
  </g>
  ${leaves.map(leaf).join('')}

  <!-- 「L」 -->
  <path d="${L_PATH}" fill="url(#ivory)" filter="url(#letterGlow)"/>
  <path d="${L_PATH}" fill="url(#rim)"/>
  <path d="${L_PATH}" fill="none" stroke="#e9cf8e" stroke-width="2" opacity="0.55"/>

  <!-- L の縦線に巻きつくつる（文字の手前） -->
  <g fill="none" stroke="#8a5a3c" stroke-linecap="round" opacity="0.95">
    <path d="M360 548 C 450 528, 530 480, 478 432 C 432 392, 410 366, 436 320" stroke-width="3.5"/>
    <path d="M490 450 C 508 430, 520 412, 532 392" stroke-width="2.5"/>
  </g>
  ${leaf({ x: 532, y: 392, len: 40, rot: 50 })}
  ${leaf({ x: 404, y: 420, len: 36, rot: -60 })}

  <!-- 文字の前にからむ花 -->
  ${cluster.map(flower).join('')}
  <!-- 上の小さな花とつぼみ -->
  ${flower({ x: 438, y: 318, r: 34, rot: -15, seed: 91 })}
  <ellipse cx="470" cy="268" rx="11" ry="17" transform="rotate(30 470 268)" fill="url(#petalA)" filter="url(#wc)"/>
</g>
</svg>`;
}

module.exports = { buildIconSvg, sharedDefs, flower, leaf, seeded, f };
