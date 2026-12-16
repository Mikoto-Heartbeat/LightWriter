'use strict';

/**
 * プリロード（橋渡し役）
 *
 * 画面（レンダラー）は安全のためパソコンの機能に直接さわれない。
 * ここで「使ってよい機能」だけを window.lightwriter として渡す。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lightwriter', {
  // text: カーソルより前の文章 / fullText: 文章全体 / page: 入れ替えた回数
  analyze: (text, fullText, page) =>
    ipcRenderer.invoke('lw:analyze', { text: String(text), fullText: String(fullText), page: Number(page) }),
  getSettings: () => ipcRenderer.invoke('lw:settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('lw:settings:set', settings),
  getDatabaseInfo: () => ipcRenderer.invoke('lw:db:info'),
  copyToClipboard: (text) => ipcRenderer.invoke('lw:clipboard:write', String(text)),
});
