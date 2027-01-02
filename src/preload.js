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
  // auto: 「。」で自動で出すときは true / names: 登場人物の名前
  analyze: ({ text, fullText, page, auto, names }) => ipcRenderer.invoke('lw:analyze', {
    text: String(text), fullText: String(fullText), page: Number(page), auto: auto === true, names: Array.from(names, String),
  }),
  getSettings: () => ipcRenderer.invoke('lw:settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('lw:settings:set', settings),
  getDatabaseInfo: () => ipcRenderer.invoke('lw:db:info'),
  copyToClipboard: (text) => ipcRenderer.invoke('lw:clipboard:write', String(text)),

  // メニューの「保存」「探す」「見直す」などが選ばれたとき
  onMenu: (listener) => ipcRenderer.on('lw:menu', (_event, command) => listener(String(command))),

  // 物語の見直しの記録（印と返事）。原稿とは別のファイルに残す
  loadReview: (id) => ipcRenderer.invoke('lw:reviews:load', String(id)),
  saveReview: (id, json) => ipcRenderer.invoke('lw:reviews:save', String(id), String(json)),
  saveReviewNow: (id, json) => ipcRenderer.sendSync('lw:reviews:save-now', String(id), String(json)),

  // 作品と前の版。どれも { ok: true, value } か { ok: false, message } が返る
  startWorks: (draft) => ipcRenderer.invoke('lw:works:start', String(draft)),
  listWorks: () => ipcRenderer.invoke('lw:works:list'),
  createWork: (title) => ipcRenderer.invoke('lw:works:create', String(title)),
  openWork: (id) => ipcRenderer.invoke('lw:works:open', String(id)),
  renameWork: (id, title) => ipcRenderer.invoke('lw:works:rename', String(id), String(title)),
  setWorkNames: (id, names) => ipcRenderer.invoke('lw:works:names', String(id), String(names)),
  saveWork: (id, text) => ipcRenderer.invoke('lw:works:save', String(id), String(text)),
  saveWorkNow: (id, text) => ipcRenderer.sendSync('lw:works:save-now', String(id), String(text)),
  listVersions: (id) => ipcRenderer.invoke('lw:versions:list', String(id)),
  readVersion: (id, versionId) => ipcRenderer.invoke('lw:versions:read', String(id), String(versionId)),
  keepVersion: (id, text, reason) => ipcRenderer.invoke('lw:versions:keep', String(id), String(text), String(reason)),
});
