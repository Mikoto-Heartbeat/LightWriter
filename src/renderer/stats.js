'use strict';

/**
 * 書いた文字数の記録（提案G）
 *
 * 数え方：
 * - 「今日書いた文字数」＝ 今日はじめて開いたときの文字数から、どれだけ増えたか（減ったときは 0）
 *   消して書き直しても二重に数えないように、「増えた分」ではなく「その日の差」で数える。
 * - 「今までの合計」＝ 毎日の「今日書いた文字数」を足したもの。
 *   この機能を入れる前から書いてあった文章は、はじめに合計へ入れておく。
 * 記録はアプリの中（localStorage）だけに保存し、外には送らない。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterStats = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const VERSION = 1;
  const KEEP_DAYS = 400; // これより古い日は、合計にまとめて細かい記録は消す
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  /** その日の名前（例：2026-12-18）。パソコンの時計の日付で決める */
  function dayKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  const toCount = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);

  // start は、作品を切り替えたときにマイナスになることがある（rebaseChars を参照）
  const toStart = (v) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0);

  /** 保存してあった記録を読みこむ。こわれていたら、今の文字数から新しく始める */
  function loadStats(raw, currentChars) {
    let src = null;
    try {
      src = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      src = null;
    }
    if (!src || typeof src !== 'object' || src.version !== VERSION || typeof src.days !== 'object' || src.days === null) {
      // はじめて使うとき：すでに書いてある文章は「今までの合計」に入れておく
      return { version: VERSION, archived: toCount(currentChars), days: {} };
    }
    const days = {};
    for (const [key, day] of Object.entries(src.days)) {
      if (!DATE_RE.test(key) || !day || typeof day !== 'object') continue;
      days[key] = { start: toStart(day.start), net: toCount(day.net) };
    }
    return { version: VERSION, archived: toCount(src.archived), days };
  }

  /** 今の文字数を記録に反映する（新しい記録を返す） */
  function recordChars(stats, key, chars) {
    const count = toCount(chars);
    const days = { ...stats.days };
    const today = days[key] ? { ...days[key] } : { start: count, net: 0 };
    today.net = Math.max(0, count - today.start);
    days[key] = today;

    // 古い日は合計にまとめる
    let archived = stats.archived;
    const keys = Object.keys(days).sort();
    while (keys.length > KEEP_DAYS) {
      const old = keys.shift();
      archived += days[old].net;
      delete days[old];
    }
    return { version: VERSION, archived, days };
  }

  /**
   * 別の作品を開いたとき：「今日書いた文字数」はそのままに、数え始めの位置だけを新しい作品に合わせる
   */
  function rebaseChars(stats, key, chars) {
    const next = recordChars(stats, key, chars);
    const net = todayChars(stats, key);
    next.days[key] = { start: toCount(chars) - net, net };
    return next;
  }

  function todayChars(stats, key) {
    return stats.days[key] ? stats.days[key].net : 0;
  }

  function totalChars(stats) {
    return Object.values(stats.days).reduce((sum, d) => sum + d.net, stats.archived);
  }

  /** 書いた日（1 文字以上増えた日）の数 */
  function writingDays(stats) {
    return Object.values(stats.days).filter((d) => d.net > 0).length;
  }

  /** 今日までの n 日分（古い順）。グラフに使う */
  function recentDays(stats, today, n = 7) {
    const out = [];
    const base = today instanceof Date ? today : new Date(today);
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
      const key = dayKey(d);
      out.push({ key, date: d, chars: stats.days[key] ? stats.days[key].net : 0 });
    }
    return out;
  }

  return { dayKey, loadStats, recordChars, rebaseChars, todayChars, totalChars, writingDays, recentDays, KEEP_DAYS };
});
