#!/usr/bin/env bash
set -euo pipefail

APP_NAME="${1:-Antigravity (Usage)}"
TARGET_DIR="${HOME}/Applications/${APP_NAME}.app"
SOURCE_APP="/Applications/Antigravity.app"

mkdir -p "${TARGET_DIR}/Contents/MacOS" "${TARGET_DIR}/Contents/Resources"

cat > "${TARGET_DIR}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>CFBundleIdentifier</key>
  <string>com.stack.agy-usage.launcher</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>${APP_NAME}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

cat > "${TARGET_DIR}/Contents/MacOS/launcher" <<'EOF'
#!/usr/bin/env bash
exec /usr/bin/open -a "Antigravity" --args --remote-debugging-port=0
EOF
chmod +x "${TARGET_DIR}/Contents/MacOS/launcher"

if [ -f "${SOURCE_APP}/Contents/Resources/icon.icns" ]; then
  cp "${SOURCE_APP}/Contents/Resources/icon.icns" "${TARGET_DIR}/Contents/Resources/icon.icns"
fi

touch "${TARGET_DIR}"
echo "已创建启动器: ${TARGET_DIR}"
