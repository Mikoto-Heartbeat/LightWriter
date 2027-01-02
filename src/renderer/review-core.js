'use strict';

/**
 * 物語の見直し：文章を調べる計算
 *
 * 文章から「場面」「伏線かもしれない所」「設定の言葉」「時間の言葉」を取り出す。
 * 決まった言葉で探すだけで、AI も通信も使わない。良し悪しは決めず、場所だけを返す。
 * 場所は、文章の先頭からの文字数 a（始まり）と b（終わり。含まない）で表す。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterReviewCore = api;
})(typeof self !== 'undefined' ? self : this, () => {
  // 場面の区切りの行。「……」だけの行は会話の間（ま）のこともあるので、区切りにしない
  const SYMBOL_RE = /^\s*(?:[＊*◇◆□■○●☆★†‡#＃＝=][\s＊*◇◆□■○●☆★†‡#＃＝=]*|[―─—\-－]{3,})\s*$/;
  // 見出しの行。文の終わりの記号で終わる行は、本文とみなす
  const HEADING_RE = /^\s*(?:#{1,4}\s*\S.*|第[0-9０-９一二三四五六七八九十百]+[章話幕節部回](?!\S{13,}).*|[一二三四五六七八九十]{1,3}|[0-9０-９]{1,3}|(?:プロローグ|エピローグ|序章|終章).{0,20})(?<![。！？!?」』、])\s*$/;
  const KANJI = '一-龠々';
  const WORD_RE = new RegExp(`[${KANJI}]?[ァ-ヴー]{3,}|[${KANJI}]{2,}(?![げえけせてねべめれらりるっきぎしちみいう])`, 'g');

  // 含みのある言い方
  const HINT_RE = /なぜか|見覚え|聞き覚え|どこかで|気のせい|違和感|胸騒ぎ|嫌な予感|思い出せない|言いかけ|言いそびれ|まだ知らない|知るよしもな|秘密|隠し|見なかったこと|誰にも言わ|約束|いつか(?!ら)|開かない/;
  // 一度だけ出ると気になる、小さな物
  const THING_RE = /鍵|手紙|指輪|写真|箱|日記|手帳|ナイフ|小瓶|薬|切符|人形|地図|首飾り|ペンダント|封筒|傷あと|傷跡|懐中時計|オルゴール|仮面|刀|剣|杖|電話番号|メモ/g;
  // どの物語にもくり返し出るので、候補にしない言葉
  const COMMON = new Set('一緒 自分 今日 明日 昨日 今夜 時間 最後 最初 一人 二人 三人 彼女 彼等 彼ら 少女 少年 何度 一度 一番 場所 言葉 気持 本当 全部 今度 名前 大人 子供 途中'.split(' '));
  const SHORT_SKIP = new Set('私僕俺彼人何今中前後上下内外所時事物方者目手心声日年間一二三四五六七八九十気様君誰皆奴次先');

  const ECHO_MAX_PLACES = 4; // これより多い段落に出る言葉は、物語全体の言葉とみなす
  const FAR = 120; // 「離れている」とみなす文字数

  const NUMBER = '(?:[0-9０-９]+|[一二三四五六七八九十百千数何]+)';
  const TIME_RE = new RegExp([
    `${NUMBER}(?:年|か月|ヶ月|カ月|ヵ月|週間|日(?:前|後|間|ぶり|目)|時間|時(?:半|[一二三四五六七八九十0-9０-９]+分)?|分(?:前|後|間))(?:前|後|ぶり|間)?`,
    '一昨日|昨日|おととい|翌日|翌朝|翌年|先週|来週|先月|来月|去年|昨年|来年|あの日',
    '(?:子供|子ども|幼|若)(?:だった|の|い|かった)(?:時|頃|ころ|とき)',
    '大人にな(?:った|る|り)|生まれた(?:時|年|日)|死んだ(?:時|年|日)',
  ].join('|'), 'g');

  const COLOR = '青|碧|黒|茶|緑|翠|灰|金|銀|赤|紅|紫|琥珀|白';
  const ATTRIBUTES = [
    { name: '手', re: /(左|右)(?:手|利き)/g },
    { name: '目の色', re: new RegExp(`(${COLOR})(?:い|色の|の)?(?:目|瞳|眼)`, 'g') },
    { name: '髪', re: new RegExp(`(${COLOR}|長|短)(?:い|色の|の)?髪`, 'g') },
    { name: '年齢', re: /([0-9０-９]{1,3}|[一二三四五六七八九十百]{1,4})歳/g, read: readNumber },
    { name: 'きょうだい', re: /(一人っ子|兄|弟|姉|妹)(?![弟妹])/g },
  ];

  // ---------- 文章を分ける ----------
  function linesOf(text) {
    let at = 0;
    return text.split('\n').map((t) => {
      const line = { t, a: at, b: at + t.length };
      at = line.b + 1;
      return line;
    });
  }

  const isBlank = (line) => line.t.trim() === '';
  const isBreak = (line) => SYMBOL_RE.test(line.t) || HEADING_RE.test(line.t);

  /**
   * 場面に分ける。「＊＊＊＊」などの記号と見出しでは自動で分ける。
   * 空行は「変わり目かもしれない所」（gaps）にとどめ、決めるのは書き手。
   * @param {{ a: number, on: boolean }[]} cuts 書き手が決めた所。a は行の始まり、on は「ここで場面が変わる」
   */
  function splitScenes(text, cuts = []) {
    const decided = new Map(cuts.map((cut) => [cut.a, cut.on]));
    const scenes = [];
    let current = null;
    let broken = false;
    let gap = false;
    for (const line of linesOf(text)) {
      if (isBlank(line)) {
        gap = true;
      } else if (isBreak(line)) {
        broken = true;
      } else {
        if (!current || broken || decided.get(line.a) === true) {
          current = { n: scenes.length + 1, a: line.a, b: line.b, title: titleOf(line.t), gaps: [] };
          scenes.push(current);
        } else if (gap && !decided.has(line.a)) {
          current.gaps.push(line.a);
        }
        current.b = line.b;
        broken = false;
        gap = false;
      }
    }
    return scenes;
  }

  /**
   * 場面が変わる所に線を引く行。前の場面のすぐ次の行なので、空行か、「＊＊＊＊」や見出しの行になる
   * @returns {{ n: number, at: number, blank: boolean }[]} 2 つめの場面から順に
   */
  function breaksOf(text, scenes) {
    return scenes.slice(1).map((scene, i) => {
      const at = scenes[i].b + 1;
      const end = text.indexOf('\n', at);
      return { n: scene.n, at, blank: text.slice(at, end < 0 ? text.length : end).trim() === '' };
    });
  }

  function titleOf(line) {
    return line.replace(/^[\s「『（]+/, '').split(/[。」]/)[0].slice(0, 40);
  }

  /** 一文ずつに分ける。見出しと区切りの記号は入れない */
  function sentencesOf(text) {
    const out = [];
    for (const line of linesOf(text)) {
      if (isBlank(line) || isBreak(line)) continue;
      for (const m of line.t.matchAll(/[^。！？!?]+[。！？!?]*[」』）)]*/g)) {
        const t = m[0].trim();
        if (!t) continue;
        const a = line.a + m.index + m[0].indexOf(t);
        out.push({ a, b: a + t.length, t });
      }
    }
    return out;
  }

  /** その位置がある一文。文のない行なら null */
  function sentenceAt(text, position) {
    const from = text.lastIndexOf('\n', position - 1) + 1;
    const to = text.indexOf('\n', position);
    const list = sentencesOf(text.slice(from, to < 0 ? text.length : to));
    const at = position - from;
    const found = list.find((s) => at < s.b) || list[list.length - 1];
    return found ? { a: found.a + from, b: found.b + from, t: found.t } : null;
  }

  const MAX_PARAGRAPHS = 120;

  /** 一覧の目盛り。場面が 3 つ以上あれば場面、なければ空行で区切った段落 */
  function unitsOf(text, cuts = []) {
    const scenes = splitScenes(text, cuts);
    if (scenes.length >= 3) return { name: '場面', list: scenes };
    const starts = [...scenes.flatMap((s) => s.gaps), ...cuts.map((cut) => cut.a)];
    const list = splitScenes(text, starts.map((a) => ({ a, on: true })));
    if (list.length <= MAX_PARAGRAPHS) return { name: '段落', list };
    // 段落がとても多いときは、となりどうしをまとめて、画面に入る数にする
    const size = Math.ceil(list.length / MAX_PARAGRAPHS);
    const groups = [];
    for (let i = 0; i < list.length; i += size) {
      groups.push({ ...list[i], n: groups.length + 1, b: list[Math.min(i + size, list.length) - 1].b });
    }
    return { name: 'まとまり', list: groups };
  }

  // ---------- 伏線かもしれない所 ----------
  /** 離れた段落でくり返す言葉 */
  function echoWords(text, names) {
    const seen = new Map();
    let block = 0;
    let gap = false;
    for (const line of linesOf(text)) {
      if (isBlank(line) || isBreak(line)) {
        gap = true;
        continue;
      }
      if (gap) block++;
      gap = false;
      for (const m of line.t.matchAll(WORD_RE)) {
        const word = m[0];
        if (COMMON.has(word) || names.includes(word)) continue;
        if (!seen.has(word)) seen.set(word, { word, first: line.a + m.index, last: 0, blocks: new Set() });
        const entry = seen.get(word);
        entry.last = line.a + m.index;
        entry.blocks.add(block);
      }
    }
    return [...seen.values()]
      .filter((e) => e.blocks.size >= 2 && e.blocks.size <= ECHO_MAX_PLACES && e.last - e.first >= FAR)
      .map((e) => e.word);
  }

  /**
   * 遠く離れて戻ってくる言葉（echo）、含みのある言い方（hint）、一度だけ出る物（once）の順に返す
   * @returns {{ type: 'echo' | 'hint' | 'once', word: string, places: { a: number, b: number, t: string }[] }[]}
   */
  function findForeshadows(text, names = [], sentences = sentencesOf(text)) {
    const placesOf = (word) => sentences.filter((s) => s.t.includes(word));
    const hints = sentences.flatMap((s) => {
      const m = s.t.match(HINT_RE);
      return m ? [{ type: 'hint', word: m[0], places: [s] }] : [];
    });
    const taken = new Set(hints.map((h) => h.places[0].a));
    const fresh = (c) => c.places.length > 0 && !taken.has(c.places[0].a);
    const echoes = echoWords(text, names)
      .map((word) => ({ type: 'echo', word, places: placesOf(word) }))
      .filter(fresh);
    const span = (c) => c.places[c.places.length - 1].a - c.places[0].a;
    echoes.sort((x, y) => span(y) - span(x));
    for (const c of echoes) taken.add(c.places[0].a);
    const once = [...new Set(text.match(THING_RE) || [])]
      .filter((word) => text.indexOf(word) === text.lastIndexOf(word))
      .map((word) => ({ type: 'once', word, places: placesOf(word) }))
      .filter(fresh);
    return [...echoes, ...hints, ...once];
  }

  /** 文の中の、手がかりになる言葉 */
  function keyWords(sentence, names = []) {
    const words = [...(sentence.match(WORD_RE) || []), ...(sentence.match(THING_RE) || [])];
    return [...new Set(words)].filter((word) => !COMMON.has(word) && !names.includes(word));
  }

  /** 伏線の印と同じ言葉が、ずっとあとで最後に出てくる文（回収した所かもしれない） */
  function findPayoff(mark, names, sentences) {
    const later = sentences.filter((s) => s.a - mark.b >= FAR);
    for (const word of [mark.word, ...keyWords(mark.q, names)]) {
      if (!word) continue;
      const found = later.filter((s) => s.t.includes(word));
      if (found.length > 0) return { word, place: found[found.length - 1] };
    }
    return null;
  }

  /** 何度も出る 1 文字の言葉（空・窓など）。関係のないものも多いので、選べるように並べるだけ */
  function shortWords(text, names = []) {
    const seen = new Map();
    let block = 0;
    for (const line of linesOf(text)) {
      if (isBlank(line)) block++;
      for (const m of line.t.matchAll(new RegExp(`(?<![${KANJI}])[${KANJI}](?=[がはをにのもでとかやへ、。])`, 'g'))) {
        const word = m[0];
        if (SHORT_SKIP.has(word) || names.includes(word)) continue;
        if (!seen.has(word)) seen.set(word, new Set());
        seen.get(word).add(block);
      }
    }
    return [...seen].filter(([, blocks]) => blocks.size >= 2)
      .sort((x, y) => y[1].size - x[1].size).slice(0, 8).map(([word]) => word);
  }

  // ---------- 設定・時間・テーマ ----------
  function readNumber(raw) {
    const text = raw.normalize('NFKC');
    if (/^\d+$/.test(text)) return String(Number(text));
    let total = 0;
    let digit = 0;
    for (const c of text) {
      const unit = { 十: 10, 百: 100 }[c];
      if (unit) {
        total += (digit || 1) * unit;
        digit = 0;
      } else {
        digit = '一二三四五六七八九'.indexOf(c) + 1;
      }
    }
    return String(total + digit);
  }

  /** 登録した名前と、体や年齢の言葉が同じ文にある所を、人物と種類ごとに集める */
  function findSettings(names, sentences) {
    const groups = new Map();
    for (const s of sentences) {
      const people = names.flatMap((name) => [...indexesOf(s.t, name)].map((at) => ({ name, at })))
        .sort((x, y) => x.at - y.at || y.name.length - x.name.length);
      if (people.length === 0) continue;
      for (const attribute of ATTRIBUTES) {
        for (const m of s.t.matchAll(attribute.re)) {
          // すぐ前に出た人物のこととみなす。前にいなければ、最初に出た人物
          const before = people.filter((p) => p.at < m.index);
          const who = (before[before.length - 1] || people[0]).name;
          const key = `${who}/${attribute.name}`;
          if (!groups.has(key)) groups.set(key, { who, attribute: attribute.name, values: new Set(), places: [] });
          const group = groups.get(key);
          group.values.add(attribute.read ? attribute.read(m[1]) : m[1]);
          const last = group.places[group.places.length - 1];
          if (last && last.a === s.a) last.hits.push(m[0]);
          else group.places.push({ ...s, hits: [m[0]] });
        }
      }
    }
    return [...groups.values()].map((g) => ({ ...g, values: [...g.values] }));
  }

  function* indexesOf(text, word) {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) yield at;
  }

  function findTimes(sentences) {
    return sentences.flatMap((s) => {
      const hits = s.t.match(TIME_RE);
      return hits ? [{ ...s, hits }] : [];
    });
  }

  /** テーマの文と同じ言葉が出る文（「変わりたい」なら「変わる」「変われない」も） */
  function findThemeWords(theme, sentences) {
    const parts = [...theme.matchAll(new RegExp(`([${KANJI}]+)([ぁ-ん]?)|[ァ-ヴー]{3,}`, 'g'))].map(([all, kanji, kana]) => {
      if (!kanji) return all;
      if (kanji.length > 1 || !kana || /[のをにはがともで]/.test(kana)) return kanji;
      return `(?<![${KANJI}])${kanji}[ぁ-ん]`;
    });
    if (parts.length === 0) return [];
    const re = new RegExp(parts.join('|'));
    return sentences.filter((s) => re.test(s.t));
  }

  // ---------- 印の移動 ----------
  // 印は { a, b, q } を持つ。q は印をつけた文章。見つからなくなった印には lost をつけて残す
  const CONTEXT = 16;

  /** 前後の文章も覚えておく。同じ文が 2 つあるとき、どちらの印かを見分けるために使う */
  function withContext(mark, text) {
    if (mark.lost) return mark;
    return { ...mark, before: text.slice(Math.max(0, mark.a - CONTEXT), mark.a), after: text.slice(mark.b, mark.b + CONTEXT) };
  }

  function sameLength(x, y, fromEnd) {
    const max = Math.min(x.length, y.length);
    let n = 0;
    while (n < max && (fromEnd ? x[x.length - 1 - n] === y[y.length - 1 - n] : x[n] === y[n])) n++;
    return n;
  }

  /** 印の文章を、今の文章の中から探し直す。どれのことか決められなければ lost にする */
  function findAgain(mark, text) {
    const places = [...indexesOf(text, mark.q)];
    let at = places.length === 1 ? places[0] : -1;
    if (places.length > 1) {
      const scores = places.map((a) => sameLength(mark.before || '', text.slice(Math.max(0, a - CONTEXT), a), true)
        + sameLength(mark.after || '', text.slice(a + mark.q.length, a + mark.q.length + CONTEXT), false));
      const best = Math.max(...scores);
      if (best >= 4 && scores.indexOf(best) === scores.lastIndexOf(best)) at = places[scores.indexOf(best)];
    }
    if (at < 0) return { ...mark, lost: true };
    const { lost, ...rest } = mark;
    return { ...rest, a: at, b: at + mark.q.length };
  }

  /** 開いたとき：覚えていた位置に同じ文章がなければ、探し直す */
  function attachMarks(marks, text) {
    return marks.map((mark) => (!mark.lost && text.slice(mark.a, mark.b) === mark.q ? mark : findAgain(mark, text)));
  }

  /** 本文が before から after に変わったとき、印を一緒に動かす */
  function moveMarks(marks, before, after) {
    if (before === after || marks.length === 0) return marks;
    const head = sameLength(before, after, false);
    const max = Math.min(before.length, after.length) - head;
    let tail = 0;
    while (tail < max && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
    const end = before.length - tail;
    const shift = after.length - before.length;
    let pairs = null;
    return marks.map((mark) => {
      if (mark.lost) return findAgain(mark, after);
      if (mark.b <= head) return mark;
      if (mark.a >= end) return { ...mark, a: mark.a + shift, b: mark.b + shift };
      if (mark.a <= head && mark.b >= end && mark.b + shift - mark.a >= 2) {
        return { ...mark, b: mark.b + shift, q: after.slice(mark.a, mark.b + shift) };
      }
      const found = findAgain(withContext(mark, before), after);
      if (!found.lost) return found;
      // 「すべて置き換える」などで、行の数を変えずにあちこちが変わったとき：同じ行の、同じ順番の文へ移す
      pairs = pairs || linePairs(before, after, head, end, end + shift);
      return followSentence(mark, pairs) || found;
    });
  }

  function linePairs(before, after, head, oldEnd, newEnd) {
    const cut = (text, to) => {
      const a = text.lastIndexOf('\n', head - 1) + 1;
      const b = text.indexOf('\n', to);
      return linesOf(text.slice(a, b < 0 ? text.length : b)).map((line) => ({ t: line.t, a: line.a + a }));
    };
    const old = cut(before, oldEnd);
    const fresh = cut(after, newEnd);
    return old.length === fresh.length ? old.map((line, i) => [line, fresh[i]]) : [];
  }

  function followSentence(mark, pairs) {
    const pair = pairs.find(([line]) => mark.a >= line.a && mark.b <= line.a + line.t.length);
    if (!pair) return null;
    const [from, to] = pair.map((line) => sentencesOf(line.t));
    const index = from.findIndex((s) => s.a + pair[0].a === mark.a && s.b + pair[0].a === mark.b);
    if (index < 0 || from.length !== to.length) return null;
    const next = to[index];
    const kept = [...new Set(mark.q)].filter((c) => next.t.includes(c)).length;
    if (kept < new Set(mark.q).size * 0.6) return null; // 似ていない文は、別の文とみなす
    const a = next.a + pair[1].a;
    return { ...mark, a, b: a + next.t.length, q: next.t };
  }

  /** 文章の目じるし。文章が変わったかどうかを、短い文字で見分ける */
  function signOf(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
    return `${text.length}:${hash}`;
  }

  return {
    splitScenes, breaksOf, sentencesOf, sentenceAt, unitsOf, findForeshadows, keyWords, findPayoff, shortWords,
    findSettings, findTimes, findThemeWords, withContext, attachMarks, moveMarks, signOf,
  };
});
