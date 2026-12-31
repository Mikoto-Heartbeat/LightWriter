'use strict';

/** 窓の大きさと位置を覚える（依頼3）。画面が変わって窓が見えなくなるときは、見える所に戻す */

const fs = require('fs');
const path = require('path');

const DEFAULT_SIZE = Object.freeze({ width: 1100, height: 760 });
const MIN_WIDTH = 640;
const MIN_HEIGHT = 480;

function sanitize(src) {
  if (!src || typeof src !== 'object') return null;
  const { x, y, width, height } = src;
  if (![x, y, width, height].every(Number.isInteger)) return null;
  return { x, y, width, height, maximized: src.maximized === true };
}

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

/** 覚えた窓を、今つながっている画面に合わせる */
function fitToDisplays(saved, displays) {
  if (!saved) return DEFAULT_SIZE;
  const width = Math.max(saved.width, MIN_WIDTH);
  const height = Math.max(saved.height, MIN_HEIGHT);
  // 窓の上の帯のまん中あたりが見えていれば、手で動かせる
  const home = displays.find(({ workArea: a }) => {
    const middle = saved.x + Math.min(width, a.width) / 2;
    return middle >= a.x && middle <= a.x + a.width && saved.y >= a.y - 1 && saved.y < a.y + a.height - 40;
  });
  const area = (home || displays[0]).workArea;
  const size = { width: Math.min(width, area.width), height: Math.min(height, area.height) };
  if (!home) return size;
  return {
    x: clamp(saved.x, area.x, area.x + area.width - size.width),
    y: clamp(saved.y, area.y, area.y + area.height - size.height),
    ...size,
  };
}

function createWindowStateStore(dir) {
  const file = path.join(dir, 'window.json');
  return {
    load() {
      try {
        return sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch {
        return null;
      }
    },
    save(state) {
      const clean = sanitize(state);
      if (!clean) return;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(clean), 'utf8');
    },
  };
}

module.exports = { createWindowStateStore, fitToDisplays, DEFAULT_SIZE, MIN_WIDTH, MIN_HEIGHT };
