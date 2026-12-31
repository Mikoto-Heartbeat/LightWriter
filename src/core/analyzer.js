'use strict';

/**
 * 文の読み取りと分類（STEP4）
 *
 * 文の中に含まれる「キーワード」を手がかりに、
 *   - テーマ（雨・夜・悲しみ など）
 *   - カテゴリー（情景・視覚・聴覚・嗅覚・触覚・味覚・感情）
 * を判定する。AI は使わず、辞書との照らし合わせだけで動く。
 */

const { hideDecoys, isNegated } = require('./meaning');

// 五感・感情を表すキーワード（文の中にあれば、そのカテゴリーの文と判断する）
const CATEGORY_KEYWORDS = {
  聴覚: ['音', '聞こえ', '聴こえ', '響', '声', '鳴', '囁', 'ささや', 'ざわ', '静か', '静寂'],
  嗅覚: ['匂', '臭', '香', '薫', 'におい'],
  視覚: ['見', '光', '色', '輝', '景色', '眺', '映', '眩', 'まぶし', '影', '揺れ'],
  触覚: ['冷た', '暖か', '温か', 'あたたか', '熱', '触', '肌', '痛', '柔らか', '硬', '寒', '暑', '濡れ'],
  味覚: ['味', '甘', '苦', '酸っぱ', '辛', 'しょっぱ', '舌', '美味', 'おいし'],
  感情: ['心', '胸', '気持ち', '想', '思い', '感じ'],
};

/**
 * 文の中にキーワードが何回出てくるかで点数をつける
 * 長いキーワードほど「たしかな手がかり」なので点数を高くする
 */
function scoreKeywords(sentence, keywords) {
  let score = 0;
  const hits = [];
  for (const kw of keywords) {
    if (kw && sentence.includes(kw)) {
      score += kw.length;
      hits.push(kw);
    }
  }
  return { score, hits };
}

/**
 * テーマ用の点数づけ。打ち消されている言葉（笑わなかった）は数えない
 */
function scoreTopic(text, keywords) {
  const found = [];
  for (const kw of keywords) {
    if (!kw) continue;
    for (let at = text.indexOf(kw); at >= 0; at = text.indexOf(kw, at + kw.length)) {
      const end = at + kw.length;
      found.push({ kw, at, end, negated: isNegated(text, kw, end) });
    }
  }
  // 「雨粒は落ちてこなかった」の「雨」のように、打ち消された長い言葉の一部も数えない
  const negated = found.filter((f) => f.negated);
  const alive = found.filter((f) => !negated.some((n) => n.at <= f.at && f.end <= n.end));
  const hits = [...new Set(alive.map((f) => f.kw))];
  return { score: hits.reduce((sum, kw) => sum + kw.length, 0), hits };
}

/**
 * 文を読み取って、テーマとカテゴリーを判定する
 * @param {string} sentence
 * @param {{ topics: Array<{topic:string, keywords:string[], defaultCategory:string}>, categories: string[] }} db
 * @param {{ names?: string[] }} [options] names：登場人物の名前（テーマ探しから外す）
 * @returns {{
 *   topics: Array<{ topic: string, score: number, hits: string[] }>,
 *   category: string | null,
 *   categoryHits: string[],
 * }}
 */
function analyze(sentence, db, options = {}) {
  // 月曜日・風呂のような意味の違う言葉と、人の名前を先に隠しておく
  const text = hideDecoys(typeof sentence === 'string' ? sentence : '', options.names || []);

  // テーマの判定：点数の高い順に並べる
  const topics = db.topics
    .map((t) => {
      const { score, hits } = scoreTopic(text, t.keywords);
      return { topic: t.topic, score: score * (t.weight || 1), hits };
    })
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score);

  // カテゴリーの判定：いちばん点数が高いもの
  let category = null;
  let categoryHits = [];
  let best = 0;
  for (const [name, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (!db.categories.includes(name)) continue;
    const { score, hits } = scoreKeywords(text, keywords);
    if (score > best) {
      best = score;
      category = name;
      categoryHits = hits;
    }
  }

  // 五感のキーワードがなければ、テーマごとの「ふだんのカテゴリー」を使う
  if (!category && topics.length > 0) {
    const main = db.topics.find((t) => t.topic === topics[0].topic);
    category = main ? main.defaultCategory : null;
  }

  return { topics, category, categoryHits };
}

module.exports = { analyze, CATEGORY_KEYWORDS };
