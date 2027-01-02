'use strict';

/**
 * 使い方の案内：機能ごとの言葉と、「もう見たか」の計算
 *
 * 案内は、その機能を初めて使ったときに 1 度だけ出る。2 回目からは「もっと」の「使い方」で選んで見る。
 * 読むだけのもので、原稿や見直しの記録には何もしない。画面に出すのは guide.js。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LightWriterTips = api;
})(typeof self !== 'undefined' ? self : this, () => {
  // steps の文字の中の {mod} は Cmd か Ctrl、{reshuffle} は設定した入れ替えキーに変わる。
  // on があるページは、その操作をすると自動で次に進む。
  // early：押すとすぐに働くボタン。初めての 1 回は案内だけを出し、何も変えない
  const FEATURES = [
    {
      id: 'suggest',
      name: '言葉の候補',
      steps: [
        { text: '「。」で文を終えると、合う言葉が見つかったときに候補が出ます。青は書いた一文との差し替え、ワインレッドは一文のうしろに足す言葉です。候補が出ている間に Tab を押すと、選べます。', on: 'select' },
        { text: '選んだ候補は、本文の中にうすい色で試しに出ます。Enter で決まり、Esc でやめられます。決めるまで、原稿は変わりません。', on: 'apply' },
        { text: '{reshuffle} で別の候補に入れ替わります。{mod}+Enter を押すと、いつでも呼び出せます。決めたあとも {mod}+Z で戻せます。' },
      ],
    },
    {
      id: 'reread',
      name: '読み返す',
      steps: [{ text: '打っている行は、いつも画面の真ん中に来ます。スクロールして読み返している間は動きません。また打ち始めると、書いていた所に戻ります。' }],
    },
    {
      id: 'find',
      name: '探す・置き換える',
      steps: [
        { text: '探す言葉を入れると、本文の同じ言葉に色が付きます。Enter で次へ、Shift+Enter で前へ進みます。' },
        { text: '右の欄に新しい言葉を入れると、1 つずつでも、すべてまとめてでも置き換えられます。{mod}+Z で戻せます。Esc で閉じます。' },
      ],
    },
    {
      id: 'save',
      name: '保存',
      steps: [{ text: '書いた文章は、手を止めると自動で保存されます。{mod}+S は、今すぐ保存したいときに使います。' }],
    },
    {
      id: 'works',
      name: '作品',
      steps: [
        { text: '物語ごとに、作品を分けて書けます。名前を入れて「新しく作る」を押すと、白い原稿が開きます。今の原稿は、保存してから閉じます。' },
        { text: '下の一覧で、別の作品に切り替えたり、名前を変えたりできます。' },
      ],
    },
    {
      id: 'stats',
      name: '文字数の記録',
      steps: [{ text: '今日書いた文字数、今までの合計、この 7 日間の様子が見られます。記録は、このパソコンの中だけに残ります。' }],
    },
    {
      id: 'bloom',
      name: '咲く花',
      steps: [{ text: '書いた文字数が区切りに届くと、右下に花が一輪咲きます。何文字ごとに咲くかは、「もっと」の「設定」で変えられます。花を押すと、文字数の記録が開きます。' }],
    },
    {
      id: 'copy',
      name: '全文をコピー',
      early: true,
      steps: [{ text: '原稿の全文をコピーして、投稿サイトなどに貼り付けられます。まだコピーしていません。もう一度押すと、コピーします。' }],
      again: '原稿の全文をコピーして、投稿サイトなどに貼り付けられます。原稿は変わりません。',
    },
    {
      id: 'versions',
      name: '前の版',
      steps: [
        { text: '書いている間、前の文章が自動で残ります。左の一覧から選ぶと、中身を読めます。読むだけなら、原稿は変わりません。' },
        { text: '「この版に戻す」を押すと、その時の文章に戻ります。戻す前の文章もここに残るので、やり直せます。' },
      ],
    },
    {
      id: 'settings',
      name: '設定',
      steps: [
        { text: '候補が出るタイミング、ジャンル、画面の色、文字の大きさなどを変えられます。「保存する」を押すまで、何も変わりません。' },
        { text: '登場人物の名前を入れておくと、「千秋」の「秋」で候補が出るのを防げます。見直しで、人物の設定のちがいも探せるようになります。' },
      ],
    },
    {
      id: 'review',
      name: '見直す',
      steps: [
        { text: '伏線や設定など、確かめてほしい所が 1 枚ずつ、5 枚まで出ます。「場面 3」のような文字を押すと、本文のその場所が見えます。' },
        { text: '返事は 3 つです。気になるなら「印をつける」、知っていてそうしたなら「わざと」、的外れなら「違う」。返事をしても、原稿は変わりません。「ひとつ戻す」で取り消せます。' },
      ],
    },
    {
      id: 'list',
      name: '見直しの一覧',
      steps: [
        { text: '伏線の糸、設定と時間、読者の感情の起伏、テーマの濃さを、見たいものだけ押して開けます。' },
        { text: '本文の横の色の帯は、読者の感情の目安です。青は不安や悲しみ、橙は喜びや安らぎ。違う所は「読者の感情の起伏」で直せます。' },
      ],
    },
    {
      id: 'mark',
      name: '伏線の印',
      early: true,
      steps: [{ text: 'カーソルのある文に、伏線の印をつけます（{mod}+D）。まだつけていません。もう一度押すと印がつき、次に押すと外れます。印は原稿には書きこみません。' }],
      again: 'カーソルのある文に、伏線の印をつけます（{mod}+D）。もう一度押すと外れます。つけた印は「一覧」の「伏線の糸」に並びます。印は原稿には書きこみません。',
    },
    {
      id: 'word',
      name: '言葉を探してもらう',
      early: true,
      steps: [{ text: '本文で選んだ言葉が出てくる所を、次の見直しのカードで確かめられます。まだ足していません。もう一度押すと足します。' }],
      again: '本文で短い言葉を選ぶと、右に「「窓」を探す」のようなボタンが出ます。押すと、その言葉が出てくる所を、次の見直しのカードで確かめられます。',
    },
    {
      id: 'scenes',
      name: '場面の区切り',
      steps: [{ text: '「＊＊＊＊」や「第一章」の行で、場面が分かれます。線と小さな花は見えるだけで、原稿には書きこみません。' }],
    },
    {
      id: 'panels',
      name: '左右を閉じる',
      steps: [{ text: '「‹」と「›」で、左右のボタンを別々に閉じたり開いたりできます。閉じた形は、次に開いたときもそのままです。' }],
    },
  ];

  const find = (id) => FEATURES.find((feature) => feature.id === id) || null;

  /** 覚えている「もう見た機能」。こわれていたら、まだ何も見ていないことにする */
  function loadSeen(raw) {
    try {
      const saved = JSON.parse(raw);
      return Array.isArray(saved) ? FEATURES.map((f) => f.id).filter((id) => saved.includes(id)) : [];
    } catch {
      return [];
    }
  }

  /** 出すページの文章。一覧から選んだときは、「もう一度押すと」と言わない */
  function pagesOf(feature, { again, keys }) {
    const pages = again && feature.again ? [{ text: feature.again }] : feature.steps;
    return pages.map((page) => ({ ...page, text: page.text.replace(/\{(\w+)\}/g, (_all, key) => keys[key]) }));
  }

  /** その操作をしたあとのページ。先のページの操作を先にしたら、そこまで進む */
  function pageAfter(pages, index, event) {
    const at = pages.findIndex((page, i) => i >= index && page.on === event);
    return at < 0 ? index : Math.min(at + 1, pages.length - 1);
  }

  return { FEATURES, find, loadSeen, pagesOf, pageAfter };
});
