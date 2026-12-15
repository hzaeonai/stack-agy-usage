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
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  BASE_PNG="${TMP_DIR}/base.png"
  BADGED_PNG="${TMP_DIR}/badged.png"
  ICONSET_DIR="${TMP_DIR}/icon.iconset"

  if command -v swift >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1 && command -v sips >/dev/null 2>&1; then
    sips -s format png "${SOURCE_APP}/Contents/Resources/icon.icns" --out "${BASE_PNG}" >/dev/null 2>&1
    swift - "${BASE_PNG}" "${BADGED_PNG}" <<'SWIFT'
import AppKit
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard args.count >= 3,
      let srcImage = NSImage(contentsOfFile: args[1]),
      let cgSrc = srcImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  exit(1)
}

let size = 1024
let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
  data: nil,
  width: size,
  height: size,
  bitsPerComponent: 8,
  bytesPerRow: 0,
  space: colorSpace,
  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
  exit(1)
}

ctx.interpolationQuality = .high
ctx.setAllowsAntialiasing(true)
ctx.setShouldAntialias(true)

// 1. 绘制原版 Antigravity 图标
ctx.draw(cgSrc, in: CGRect(x: 0, y: 0, width: size, height: size))

// 2. 右下角用量角标（位于 macOS 圆角图标安全区内，不裁切且高辨识）
let cx: CGFloat = 744
let cy: CGFloat = 264
let outerR: CGFloat = 152
let innerR: CGFloat = 128

// 白色外描边 + 柔和投影，使角标与下方图形干净分离
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: CGColor(red: 0.06, green: 0.12, blue: 0.28, alpha: 0.24))
ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
ctx.fillEllipse(in: CGRect(x: cx - outerR, y: cy - outerR, width: outerR * 2, height: outerR * 2))
ctx.restoreGState()

// 柔和 Antigravity 蓝紫渐变圆底
ctx.saveGState()
let innerRect = CGRect(x: cx - innerR, y: cy - innerR, width: innerR * 2, height: innerR * 2)
ctx.addEllipse(in: innerRect)
ctx.clip()
let colors = [
  CGColor(red: 0.23, green: 0.51, blue: 0.96, alpha: 1.0), // #3B82F6
  CGColor(red: 0.31, green: 0.27, blue: 0.90, alpha: 1.0), // #4F46E5
] as CFArray
if let grad = CGGradient(colorsSpace: colorSpace, colors: colors, locations: [0.0, 1.0]) {
  ctx.drawLinearGradient(
    grad,
    start: CGPoint(x: cx - innerR * 0.7, y: cy + innerR * 0.8),
    end: CGPoint(x: cx + innerR * 0.7, y: cy - innerR * 0.8),
    options: []
  )
}
ctx.restoreGState()

// 内嵌高对比白色三柱用量图标（小尺寸缩略图下同样清晰）
ctx.saveGState()
ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 0.98))
let barW: CGFloat = 28
let gap: CGFloat = 20
let baseY: CGFloat = cy - 56
let bars: [(CGFloat, CGFloat)] = [
  (cx - barW - gap - barW / 2, 54),
  (cx - barW / 2, 108),
  (cx + barW / 2 + gap, 78),
]
for (x, h) in bars {
  let rect = CGRect(x: x, y: baseY, width: barW, height: h)
  let path = CGPath(roundedRect: rect, cornerWidth: 12, cornerHeight: 12, transform: nil)
  ctx.addPath(path)
  ctx.fillPath()
}
ctx.restoreGState()

guard let outCG = ctx.makeImage() else { exit(1) }
let rep = NSBitmapImageRep(cgImage: outCG)
guard let pngData = rep.representation(using: .png, properties: [:]) else { exit(1) }
try pngData.write(to: URL(fileURLWithPath: args[2]))
SWIFT

    mkdir -p "${ICONSET_DIR}"
    for s in 16 32 128 256 512; do
      sips -z "${s}" "${s}" "${BADGED_PNG}" --out "${ICONSET_DIR}/icon_${s}x${s}.png" >/dev/null 2>&1
      s2=$((s * 2))
      sips -z "${s2}" "${s2}" "${BADGED_PNG}" --out "${ICONSET_DIR}/icon_${s}x${s}@2x.png" >/dev/null 2>&1
    done
    iconutil -c icns "${ICONSET_DIR}" -o "${TARGET_DIR}/Contents/Resources/icon.icns"
  else
    cp "${SOURCE_APP}/Contents/Resources/icon.icns" "${TARGET_DIR}/Contents/Resources/icon.icns"
  fi
fi

touch "${TARGET_DIR}"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "${TARGET_DIR}" >/dev/null 2>&1 || true
echo "已创建启动器: ${TARGET_DIR}"
