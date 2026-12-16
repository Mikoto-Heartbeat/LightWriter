'use strict';

/**
 * プリロード（橋渡し役）
 *
 * 画面（レンダラー）は安全のためパソコンの機能に直接さわれない。
 * ここで「使ってよい機能」だけを window.lightwriter として渡す。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lightwriter', {
  analyze: (text) => ipcRenderer.invoke('lw:analyze', { text: String(text) }),
  getSettings: () => ipcRenderer.invoke('lw:settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('lw:settings:set', settings),
  getDatabaseInfo: () => ipcRenderer.invoke('lw:db:info'),
});
