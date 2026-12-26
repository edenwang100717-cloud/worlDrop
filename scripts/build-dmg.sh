#!/bin/bash
# 打包成 macOS dmg
# 关键点：整个构建必须在 /tmp 里做。工作目录在 iCloud Drive 下（~/Documents），
# 系统会给 bundle 根目录挂上 com.apple.FinderInfo / fileprovider 属性，
# codesign 会直接拒绝，而且清不掉。复制到 /tmp 就等于换了个干净的根。
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME="worlDrop"
WORK="$(mktemp -d /tmp/${APP_NAME}-build.XXXXXX)"
APP="$WORK/$APP_NAME.app"
STAGE="$WORK/stage"
DMG="$WORK/$APP_NAME.dmg"
OUT="build/$APP_NAME.dmg"

cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

APP_INFO="$(node scripts/bump-version.mjs)"
APP_VERSION="${APP_INFO%%|*}"
BUILD_NUMBER="${APP_INFO##*|}"
VERSIONED_OUT="build/$APP_NAME-$APP_VERSION.dmg"
echo "版本: $APP_VERSION (build $BUILD_NUMBER)"
echo "[1/6] 构建 renderer"
node build.mjs > /dev/null

echo "[2/6] 复制 Electron 骨架到 $WORK"
cp -R node_modules/electron/dist/Electron.app "$APP"

echo "[3/6] 替换可执行文件与应用信息"
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/$APP_NAME"
PB=/usr/libexec/PlistBuddy
PLIST="$APP/Contents/Info.plist"
$PB -c "Set :CFBundleExecutable $APP_NAME" "$PLIST"
$PB -c "Set :CFBundleName $APP_NAME" "$PLIST"
$PB -c "Set :CFBundleDisplayName $APP_NAME" "$PLIST"
$PB -c "Set :CFBundleIdentifier com.worlddrop.launcher" "$PLIST"
$PB -c "Set :CFBundleShortVersionString $APP_VERSION" "$PLIST"
$PB -c "Set :CFBundleVersion $BUILD_NUMBER" "$PLIST"
$PB -c "Set :CFBundleIconFile app" "$PLIST"
$PB -c "Set :LSMinimumSystemVersion 11.0" "$PLIST"

echo "[4/6] 打包应用代码"
RES="$APP/Contents/Resources"
rm -f "$RES/default_app.asar"
mkdir -p "$RES/app"
cp -R dist electron package.json "$RES/app/"
mkdir -p "$RES/app/node_modules"
# node_modules 里 adm-zip 是 pnpm 的软链，cp -R 会把链接本身拷进去（变成断链），必须 -L
cp -RL node_modules/adm-zip "$RES/app/node_modules/"
test -f "$RES/app/node_modules/adm-zip/package.json" || { echo "依赖没打进去，退出"; exit 1; }
cp build/app.icns "$RES/app.icns"
# 许可与第三方声明随包分发
cp LICENSE THIRD-PARTY-NOTICES.txt "$RES/"

echo "[5/6] 临时签名（ad-hoc）"
xattr -cr "$APP" 2>/dev/null || true
xattr -c "$APP" 2>/dev/null || true
find "$APP/Contents/Frameworks" -maxdepth 1 -name "*.app" -type d | while read -r b; do
  codesign --force --sign - "$b"
done
for fw in "$APP/Contents/Frameworks/"*.framework; do
  codesign --force --sign - "$fw"
done
codesign --force --sign - "$APP"
codesign --verify --deep --strict "$APP"
echo "    签名校验通过"

echo "[6/6] 生成 dmg"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$APP_NAME" -srcfolder "$STAGE" -ov -format UDZO "$DMG" > /dev/null
mkdir -p build
cp "$DMG" "$OUT"
cp "$DMG" "$VERSIONED_OUT"
# 每次迭代都留一份带版本号的 DMG 到桌面，同时保留稳定入口
mkdir -p "$HOME/Desktop"
cp "$DMG" "$HOME/Desktop/$APP_NAME.dmg"
cp "$DMG" "$HOME/Desktop/$APP_NAME-$APP_VERSION.dmg"
rm -rf build/$APP_NAME.app
ls -lh "$OUT" "$VERSIONED_OUT"
