#!/bin/bash
# Mac アプリを作って ~/Applications に入れる（npm run app:install）。Xcode のコマンドラインツールだけで作れる
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
project="$(dirname "$here")"
target="$HOME/Applications/Claude Office.app"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
app="$work/office.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$work/icon.iconset" "$HOME/Applications"

swiftc -O "$here/main.swift" "$here/sprite.swift" "$here/pet.swift" "$here/acts.swift" "$here/hotkey.swift" "$here/behind.swift" -o "$app/Contents/MacOS/ClaudeOffice" &
main_pid=$!
swiftc "$here/icon.swift" "$here/sprite.swift" -o "$work/icon"
wait "$main_pid"

for n in 16 32 128 256 512; do
  "$work/icon" "$work/icon.iconset/icon_${n}x${n}.png" "$n"
  "$work/icon" "$work/icon.iconset/icon_${n}x${n}@2x.png" "$((n * 2))"
done
iconutil -c icns "$work/icon.iconset" -o "$app/Contents/Resources/AppIcon.icns"

plist="$app/Contents/Info.plist"
plutil -create xml1 "$plist"
set_key() { plutil -insert "$1" "-$2" "$3" "$plist"; }
set_key CFBundleIdentifier string local.claude-company.office
set_key CFBundleName string "Claude Office"
set_key CFBundleExecutable string ClaudeOffice
set_key CFBundleIconFile string AppIcon
set_key CFBundlePackageType string APPL
set_key CFBundleShortVersionString string 0.1.0
set_key CFBundleVersion string 1
set_key CFBundleDevelopmentRegion string ja
set_key NSHighResolutionCapable bool true
set_key NSAppTransportSecurity json '{"NSAllowsLocalNetworking":true}'
set_key ProjectDir string "$project" # サーバーを起動する場所。プロジェクトを移したら作り直す

codesign --force --sign - "$app"
rm -rf "$target"
mv "$app" "$target"
touch "$target" # Finder と Dock に、アイコンが変わったことを気づかせる
echo "できました：$target"
