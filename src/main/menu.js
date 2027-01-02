'use strict';

/**
 * 画面の上のメニュー（依頼3）
 * 画面の読み直し（Cmd+R）は「元に戻す」の履歴が消えるので、入れない。
 */

const separator = { type: 'separator' };

/** @param {{ send: (command: 'save' | 'find' | 'mark' | 'review' | 'left' | 'right') => void }} options send：選ばれたことを画面に伝える */
function buildMenuTemplate({ send }) {
  return [
    {
      label: 'ライトライター',
      submenu: [
        { label: 'ライトライターについて', role: 'about' },
        separator,
        { label: 'サービス', role: 'services' },
        separator,
        { label: 'ライトライターを隠す', role: 'hide' },
        { label: 'ほかを隠す', role: 'hideOthers' },
        { label: 'すべてを表示', role: 'unhide' },
        separator,
        { label: 'ライトライターを終了', role: 'quit' },
      ],
    },
    {
      label: 'ファイル',
      submenu: [
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        separator,
        { label: 'ウインドウを閉じる', role: 'close' },
      ],
    },
    {
      label: '編集',
      submenu: [
        { label: '元に戻す', role: 'undo' },
        { label: 'やり直す', role: 'redo' },
        separator,
        { label: '切り取り', role: 'cut' },
        { label: 'コピー', role: 'copy' },
        { label: '貼り付け', role: 'paste' },
        { label: 'すべてを選択', role: 'selectAll' },
        separator,
        { label: '探す・置き換える…', accelerator: 'CmdOrCtrl+F', click: () => send('find') },
        separator,
        { label: '伏線の印をつける・外す', accelerator: 'CmdOrCtrl+D', click: () => send('mark') },
        { label: '見直す', click: () => send('review') },
      ],
    },
    {
      label: '表示',
      submenu: [
        { label: '実際のサイズ', role: 'resetZoom' },
        { label: '拡大', role: 'zoomIn' },
        { label: '縮小', role: 'zoomOut' },
        separator,
        { label: '左のボタンを閉じる・開く', click: () => send('left') },
        { label: '右の見直しを閉じる・開く', click: () => send('right') },
        separator,
        { label: 'フルスクリーンにする', role: 'togglefullscreen' },
      ],
    },
    {
      label: 'ウインドウ',
      submenu: [
        { label: 'しまう', role: 'minimize' },
        { label: '拡大／縮小', role: 'zoom' },
        separator,
        { label: 'すべてを手前に移動', role: 'front' },
      ],
    },
  ];
}

module.exports = { buildMenuTemplate };
