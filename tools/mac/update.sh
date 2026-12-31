#!/bin/bash
#
# Mac のライトライターを、いちばん新しい版に入れ替える
#
#   npm run update:mac                    … main の最新にする
#   npm run update:mac -- ブランチの名前   … まだ main に入っていない版を試す
#
# 守っていること：
#   - ライトライターが開いている間は入れ替えない
#   - テスト・組み立て・署名の確認がすべて成功するまで、今のアプリにはさわらない
#   - 前のアプリは LightWriter-old-日時.app として、新しい 2 つを残す。それより古い物はゴミ箱に移す
#   - 原稿（書類フォルダーの LightWriter）や設定にはさわらない

set -euo pipefail

APPS="${LIGHTWRITER_APPS_DIR:-/Applications}"
APP="$APPS/LightWriter.app"
NEW="$APPS/.LightWriter-new-$$.app"
KEEP_OLD=2
STEP="準備"
DONE=""

say() { printf '\n▶ %s\n' "$1"; }

stop() {
  printf '\n■ 止まりました：%s\n' "$1" >&2
  exit 1
}

# Mac の bash は、エラーで止まっても「成功」と伝えることがあるので、最後まで進んだかを自分で覚えておく
on_exit() {
  rm -rf "$NEW" # 自分で作った、入れ替え前の仮のコピーだけを片づける
  if [ -z "$DONE" ]; then
    printf '\n■ 「%s」で止まりました。原稿にはさわっていません。上に出ている文字を Claude に送ってください。\n' "$STEP" >&2
    exit 1
  fi
}

check_closed() {
  if pgrep -x LightWriter > /dev/null; then
    stop "ライトライターが開いています。⌘+Q で終わらせてから、もう一度実行してください。"
  fi
}

# この命令が付けた名前（LightWriter-old-日時.app）の物だけを数え、古い物をゴミ箱に移す
tidy_old() {
  local d='[0-9]' list=() item count
  for item in "$APPS"/LightWriter-old-$d$d$d$d$d$d$d$d-$d$d$d$d$d$d.app; do # 名前の順＝古い順
    if [ -d "$item" ]; then list+=("$item"); fi
  done
  count=${#list[@]}
  while [ "$count" -gt "$KEEP_OLD" ]; do
    item="${list[$((${#list[@]} - count))]}"
    if [ -d "$HOME/.Trash" ] && mv -n "$item" "$HOME/.Trash/" 2> /dev/null; then
      printf '  ゴミ箱に移した古いアプリ：%s\n' "$(basename "$item")"
    else
      printf '  移せなかったので、そのまま残しました：%s\n' "$item"
    fi
    count=$((count - 1))
  done
}

main() {
  local ref="${1:-main}" folder built old

  [ "$(uname)" = "Darwin" ] || stop "この命令は Mac 専用です。"
  trap on_exit EXIT
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."
  check_closed

  STEP="新しいコードを取ってくる"
  say "$STEP"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || stop "手元のコードに変更があります。消さないように、ここで止めます。"
  git fetch origin "$ref"
  git checkout --quiet --detach FETCH_HEAD

  STEP="部品をそろえて、テストする"
  say "$STEP"
  npm ci --no-fund --no-audit
  npm test

  STEP="アプリを組み立てる"
  say "${STEP}（数分かかることがあります）"
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --publish never
  if [ "$(uname -m)" = "arm64" ]; then folder="dist/mac-arm64"; else folder="dist/mac"; fi
  built="$folder/LightWriter.app"
  [ -d "$built" ] || stop "組み立てたアプリが見つかりません。"
  codesign --verify --deep --strict "$built"

  STEP="新しいアプリに入れ替える"
  say "$STEP"
  ditto "$built" "$NEW"
  check_closed # 組み立てている間に開いたかもしれない
  old=""
  if [ -e "$APP" ]; then
    old="$APPS/LightWriter-old-$(date +%Y%m%d-%H%M%S).app"
    [ ! -e "$old" ] || stop "同じ名前の控えがあります。少し待ってから、もう一度実行してください。"
    mv "$APP" "$old"
  fi
  if ! mv "$NEW" "$APP"; then
    if [ -n "$old" ]; then mv "$old" "$APP"; fi # 前のアプリを元の場所に戻す
    stop "入れ替えに失敗したので、前のアプリに戻しました。"
  fi

  DONE=1
  printf '\n✓ 新しいライトライターが入りました。\n'
  if [ -n "$old" ]; then printf '  前のアプリ：%s\n' "$old"; fi
  tidy_old
}

# 途中でこのファイル自身が新しい版に変わっても困らないように、全部読みこんでから動かす
main "$@"; exit
