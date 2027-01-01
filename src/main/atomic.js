'use strict';

const nodeFs = require('fs');
const path = require('path');

const TEMP_NAME = '.lightwriter-saving.tmp';

/** 別の名前で最後まで書いてから、本物と入れ替える。途中で落ちても、元のファイルはこわれない */
function writeAtomic(file, text, fs = nodeFs) {
  const folder = path.dirname(file);
  fs.mkdirSync(folder, { recursive: true });
  const temp = path.join(folder, TEMP_NAME);
  try {
    const fd = fs.openSync(temp, 'w');
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd); // ディスクに届くまで待つ
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } catch (err) {
    try { fs.rmSync(temp, { force: true }); } catch { /* 元のエラーを優先して伝える */ }
    throw err;
  }
}

module.exports = { writeAtomic };
