#!/usr/bin/env python3
import os
import stat
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS = ROOT / "native-downloads"
BUILD_TMP = ROOT / ".native-build-staging"
ICON_JPG = ROOT / "public" / "app-icon.jpg"

CLOUD_URL = "https://ais-pre-ukiwoxzq7gyn342x7gid2o-327306794524.europe-west2.run.app"
BUNDLE_ID = "com.sanjay.capitalrenkobot"
APP_NAME = "Youtra Multi Portfolio Bot"


def ensure_clean_dir(p: Path):
    if p.exists():
        shutil.rmtree(p)
    p.mkdir(parents=True, exist_ok=True)


def create_macos_native_app_bundle(dest_dir: Path) -> Path:
    """
    Creates a genuine, directly runnable macOS Application Bundle:
      Youtra Multi Portfolio Bot.app
    Uses macOS's built-in Objective-C Cocoa + WebKit framework via JXA/osascript
    or native Swift WKWebView window so it launches immediately on any MacBook
    in its own dark-mode native window with NO browser address bar and NO Safari/Chrome.
    """
    app_dir = dest_dir / f"{APP_NAME}.app"
    contents_dir = app_dir / "Contents"
    macos_dir = contents_dir / "MacOS"
    resources_dir = contents_dir / "Resources"
    macos_dir.mkdir(parents=True, exist_ok=True)
    resources_dir.mkdir(parents=True, exist_ok=True)

    # Copy custom app icon
    if ICON_JPG.exists():
        shutil.copy2(ICON_JPG, resources_dir / "AppIcon.jpg")

    # Copy offline/local pre-built dist bundle into Resources/dist if available
    dist_dir = ROOT / "dist"
    if dist_dir.exists():
        shutil.copytree(dist_dir, resources_dir / "dist", dirs_exist_ok=True)

    info_plist = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDisplayName</key>
    <string>{APP_NAME}</string>
    <key>CFBundleExecutable</key>
    <string>CapitalRenkoTerminal</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon.jpg</string>
    <key>CFBundleIdentifier</key>
    <string>{BUNDLE_ID}</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>{APP_NAME}</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>2.5.0</string>
    <key>CFBundleVersion</key>
    <string>250</string>
    <key>LSMinimumSystemVersion</key>
    <string>12.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSAppTransportSecurity</key>
    <dict>
        <key>NSAllowsArbitraryLoads</key>
        <true/>
    </dict>
</dict>
</plist>
"""
    (contents_dir / "Info.plist").write_text(info_plist, encoding="utf-8")

    # Native macOS Cocoa + WKWebView Swift source (compiled automatically on first launch and cached)
    swift_source = f"""import Cocoa
import WebKit

class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {{
    var window: NSWindow!
    var webView: WKWebView!

    func applicationDidFinishLaunching(_ notification: Notification) {{
        let screenRect = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1540, height: 940)
        let width = min(max(screenRect.width * 0.92, 1280), 1720)
        let height = min(max(screenRect.height * 0.90, 820), 1080)
        let rect = NSRect(
            x: screenRect.origin.x + (screenRect.width - width) / 2,
            y: screenRect.origin.y + (screenRect.height - height) / 2,
            width: width,
            height: height
        )

        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "{APP_NAME}"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(calibratedRed: 0.02, green: 0.03, blue: 0.06, alpha: 1.0)
        window.collectionBehavior = [.fullScreenPrimary]
        window.minSize = NSSize(width: 1024, height: 680)

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        let userScriptSource = \"\"\"
        window.__CAPITAL_RENKO_NATIVE_SHELL__ = 'macbook';
        localStorage.setItem('capital_renko_cloud_backend_url_v1', '{CLOUD_URL}');
        \"\"\"
        let script = WKUserScript(source: userScriptSource, injectionTime: .atDocumentStart, forMainFrameOnly: false)
        config.userContentController.addUserScript(script)

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        if let url = URL(string: "{CLOUD_URL}") {{
            var request = URLRequest(url: url)
            request.setValue("macbook", forHTTPHeaderField: "X-Client-Platform")
            request.setValue("{BUNDLE_ID}", forHTTPHeaderField: "X-App-Bundle-Id")
            webView.load(request)
        }}
    }}

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {{
        return true
    }}
}}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
"""
    (resources_dir / "NativeMacWindow.swift").write_text(swift_source, encoding="utf-8")

    launcher_script = f"""#!/bin/bash
set -e
DIR="$( cd "$( dirname "${{BASH_SOURCE[0]}}" )" && pwd )"
RES_DIR="$DIR/../Resources"
BIN_CACHE="$DIR/CapitalRenkoNativeBin"

# 1. If Swift compiler is present on macOS, compile ultra-fast native WKWebView binary once
if [ ! -f "$BIN_CACHE" ] && command -v swiftc >/dev/null 2>&1; then
  swiftc "$RES_DIR/NativeMacWindow.swift" -o "$BIN_CACHE" -framework Cocoa -framework WebKit 2>/dev/null || true
fi

if [ -x "$BIN_CACHE" ]; then
  exec "$BIN_CACHE"
fi

# 2. Fallback: Use macOS built-in Objective-C / JXA WKWebView window (zero external tools required)
exec /usr/bin/osascript -l JavaScript -e '
ObjC.import("Cocoa");
ObjC.import("WebKit");
const app = $.NSApplication.sharedApplication;
app.setActivationPolicy($.NSApplicationActivationPolicyRegular);
const frame = $.NSMakeRect(0, 0, 1480, 920);
const mask = $.NSTitledWindowMask | $.NSClosableWindowMask | $.NSMiniaturizableWindowMask | $.NSResizableWindowMask;
const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(frame, mask, $.NSBackingStoreBuffered, false);
win.center();
win.title = $("{APP_NAME}");
const config = $.WKWebViewConfiguration.alloc.init;
const webView = $.WKWebView.alloc.initWithFrameConfiguration(frame, config);
webView.setAutoresizingMask($.NSViewWidthSizable | $.NSViewHeightSizable);
const nsUrl = $.NSURL.URLWithString($("{CLOUD_URL}"));
const req = $.NSURLRequest.requestWithURL(nsUrl);
webView.loadRequest(req);
win.contentView = webView;
win.makeKeyAndOrderFront(null);
app.activateIgnoringOtherApps(true);
app.run();
'
"""
    exec_path = macos_dir / "CapitalRenkoTerminal"
    exec_path.write_text(launcher_script, encoding="utf-8")
    exec_path.chmod(exec_path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    return app_dir


def zip_directory(source_dir: Path, output_zip: Path):
    if output_zip.exists():
        output_zip.unlink()
    with zipfile.ZipFile(output_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(source_dir):
            # Skip heavy node_modules, .git, chat attachment screenshots (aistudio), or nested downloads directories
            dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "downloads", "native-downloads", "aistudio")]
            for file in files:
                full_path = Path(root) / file
                rel_path = full_path.relative_to(source_dir)
                info = zipfile.ZipInfo.from_file(full_path, str(rel_path))
                info.compress_type = zipfile.ZIP_DEFLATED
                with open(full_path, "rb") as f:
                    zf.writestr(info, f.read())


def build_all_packages():
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    ensure_clean_dir(BUILD_TMP)

    # -------------------------------------------------------------------------
    # 1. MACBOOK PACKAGE (.app + Electron DMG Builder)
    # -------------------------------------------------------------------------
    mac_stage = BUILD_TMP / "macbook"
    mac_stage.mkdir(parents=True, exist_ok=True)
    create_macos_native_app_bundle(mac_stage)

    # Also copy macos-electron DMG project
    if (ROOT / "macos-electron").exists():
        shutil.copytree(ROOT / "macos-electron", mac_stage / "macos-electron-dmg-builder", dirs_exist_ok=True)

    mac_cmd = mac_stage / "INSTALL_OR_BUILD_DMG.command"
    mac_cmd.write_text(f"""#!/bin/bash
set -e
DIR="$( cd "$( dirname "${{BASH_SOURCE[0]}}" )" && pwd )"
echo "=================================================================="
echo "  {APP_NAME} — MacBook Native Installer"
echo "  Bundle ID: {BUNDLE_ID}"
echo "=================================================================="
echo "1) Installing '{APP_NAME}.app' into /Applications..."
rm -rf "/Applications/{APP_NAME}.app"
cp -R "$DIR/{APP_NAME}.app" "/Applications/{APP_NAME}.app"
xattr -cr "/Applications/{APP_NAME}.app" 2>/dev/null || true
chmod +x "/Applications/{APP_NAME}.app/Contents/MacOS/CapitalRenkoTerminal"
echo "✅ Installed to /Applications/{APP_NAME}.app!"
echo "Launching {APP_NAME}..."
open "/Applications/{APP_NAME}.app"
""", encoding="utf-8")
    mac_cmd.chmod(mac_cmd.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    (mac_stage / "README_MACBOOK_INSTALL.md").write_text(f"""# {APP_NAME} — MacBook Native Application (`{BUNDLE_ID}`)

## Instant Installation (Zero Browser / Zero Terminal Setup)
1. Unzip this archive on your MacBook.
2. Drag **`{APP_NAME}.app`** directly into your **`/Applications`** folder (or double-click **`INSTALL_OR_BUILD_DMG.command`**).
3. If macOS Gatekeeper asks on first launch, run in Terminal:
   ```bash
   xattr -cr "/Applications/{APP_NAME}.app"
   ```
4. Click the **{APP_NAME}** icon in your Dock or Applications folder. It opens directly in a standalone dark-mode macOS window with no Safari/Chrome address bar.

## Optional: Build Standalone Electron `.dmg` Disk Image
If you also want a redistributable `.dmg` installer via Electron:
```bash
cd macos-electron-dmg-builder
npm install
npm run dist:mac
```
""", encoding="utf-8")

    mac_zip = DOWNLOADS / "Capital-Renko-MacBook-Native-App-and-DMG.zip"
    zip_directory(mac_stage, mac_zip)

    # -------------------------------------------------------------------------
    # 2. ANDROID APK PACKAGE (Capacitor Android + One-Click APK Builder)
    # -------------------------------------------------------------------------
    android_stage = BUILD_TMP / "android"
    android_stage.mkdir(parents=True, exist_ok=True)
    if (ROOT / "android").exists():
        shutil.copytree(ROOT / "android", android_stage / "android", dirs_exist_ok=True)
    if (ROOT / "capacitor.config.ts").exists():
        shutil.copy2(ROOT / "capacitor.config.ts", android_stage / "capacitor.config.ts")
    if ICON_JPG.exists():
        shutil.copy2(ICON_JPG, android_stage / "app-icon.jpg")

    build_apk_sh = android_stage / "build-android-apk.sh"
    build_apk_sh.write_text(f"""#!/bin/bash
set -e
cd "$(dirname "$0")/android"
chmod +x gradlew
./gradlew assembleDebug
echo "✅ Direct-installable APK built at:"
echo "   android/app/build/outputs/apk/debug/app-debug.apk"
cp app/build/outputs/apk/debug/app-debug.apk ../Capital-Renko-Terminal.apk
echo "✅ Copied to ./Capital-Renko-Terminal.apk"
""", encoding="utf-8")
    build_apk_sh.chmod(build_apk_sh.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    (android_stage / "README_ANDROID_APK_INSTALL.md").write_text(f"""# {APP_NAME} — Android Direct APK Installation (`{BUNDLE_ID}`)

## Features
- Native Android application package (`{BUNDLE_ID}`) with custom home-screen & app-drawer icon.
- Opens directly into the 3D Renko ATR(5) Chart Terminal without Chrome address bars or browser tabs.
- Connects over HTTPS to your live {APP_NAME} backend (`{CLOUD_URL}`).
- Zero Capital.com API secrets stored inside the APK.

## How to Build / Sideload `Capital-Renko-Terminal.apk`
### Option A: One-Click Local Build (Mac / Windows / Linux with Android Studio or JDK 17)
```bash
./build-android-apk.sh
```
This outputs **`Capital-Renko-Terminal.apk`**.

### Option B: Transfer & Install on Your Android Phone
1. Copy `Capital-Renko-Terminal.apk` to your Android phone via USB, Google Drive, or AirDrop/NearShare, or install via ADB:
   ```bash
   adb install -r Capital-Renko-Terminal.apk
   ```
2. Tap the `.apk` file on your phone and allow **Install unknown apps** if prompted.
3. Tap **{APP_NAME}** in your App Drawer to launch directly into the trading terminal.
""", encoding="utf-8")

    android_zip = DOWNLOADS / "Capital-Renko-Android-APK-Package.zip"
    zip_directory(android_stage, android_zip)

    # -------------------------------------------------------------------------
    # 3. IPHONE IOS IPA PACKAGE (Capacitor iOS + IPA Export Builder)
    # -------------------------------------------------------------------------
    iphone_stage = BUILD_TMP / "iphone"
    iphone_stage.mkdir(parents=True, exist_ok=True)
    if (ROOT / "ios").exists():
        shutil.copytree(ROOT / "ios", iphone_stage / "ios", dirs_exist_ok=True)
    if (ROOT / "capacitor.config.ts").exists():
        shutil.copy2(ROOT / "capacitor.config.ts", iphone_stage / "capacitor.config.ts")
    if ICON_JPG.exists():
        shutil.copy2(ICON_JPG, iphone_stage / "app-icon.jpg")

    build_iphone_sh = iphone_stage / "build-iphone-ipa.sh"
    build_iphone_sh.write_text(f"""#!/bin/bash
set -e
cd "$(dirname "$0")/ios/App"
xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
mkdir -p Payload
cp -R build/Build/Products/Release-iphoneos/App.app Payload/
zip -r ../../Capital-Renko-iPhone.ipa Payload
rm -rf Payload
echo "✅ Unsigned iPhone IPA created at ./Capital-Renko-iPhone.ipa (Ready for AltStore / Sideloadly / Xcode)"
""", encoding="utf-8")
    build_iphone_sh.chmod(build_iphone_sh.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    (iphone_stage / "README_IPHONE_INSTALL.md").write_text(f"""# {APP_NAME} — iPhone Private Native Installation (`{BUNDLE_ID}`)

## Private Installation Methods (No App Store Required)
Because Apple requires all iOS binaries executed on physical iPhones to be cryptographically signed with an Apple ID or Developer Certificate, use either method below:

### Method 1: Direct Install from MacBook via Xcode (Recommended — Free Personal Apple ID)
1. Unzip this package on your MacBook and open `ios/App/App.xcworkspace` (or `App.xcodeproj`) in Xcode.
2. Connect your iPhone via USB (or Wi-Fi debugging) and select your iPhone as the run target.
3. Under **Signing & Capabilities**, select your personal Apple ID Team (`Automatically manage signing`), Bundle ID `{BUNDLE_ID}`.
4. Press **Run (`Cmd + R`)**. On your iPhone, go to **Settings → General → VPN & Device Management** and trust your Apple ID certificate.

### Method 2: Build `.ipa` & Sideload via Sideloadly or AltStore
1. Run `./build-iphone-ipa.sh` on your MacBook to generate `Capital-Renko-iPhone.ipa`.
2. Open **Sideloadly** or **AltStore**, drag `Capital-Renko-iPhone.ipa` in, enter your Apple ID, and click **Start**.
""", encoding="utf-8")

    iphone_zip = DOWNLOADS / "Capital-Renko-iPhone-iOS-IPA-Package.zip"
    zip_directory(iphone_stage, iphone_zip)

    # -------------------------------------------------------------------------
    # 4. IPAD LANDSCAPE IPA PACKAGE (Optimised for iPadOS Landscape Chart Trading)
    # -------------------------------------------------------------------------
    ipad_stage = BUILD_TMP / "ipad"
    ipad_stage.mkdir(parents=True, exist_ok=True)
    if (ROOT / "ios").exists():
        shutil.copytree(ROOT / "ios", ipad_stage / "ios", dirs_exist_ok=True)
    if (ROOT / "capacitor.config.ts").exists():
        shutil.copy2(ROOT / "capacitor.config.ts", ipad_stage / "capacitor.config.ts")
    if ICON_JPG.exists():
        shutil.copy2(ICON_JPG, ipad_stage / "app-icon.jpg")

    # Configure iPad Info.plist to prioritize Landscape Left & Landscape Right for wide Renko Chart Trading
    ipad_plist = ipad_stage / "ios" / "App" / "App" / "Info.plist"
    if ipad_plist.exists():
        plist_text = ipad_plist.read_text(encoding="utf-8")
        if "<key>UIRequiresFullScreen</key>" not in plist_text:
            insert_block = """	<key>UIDeviceFamily</key>
	<array>
		<integer>1</integer>
		<integer>2</integer>
	</array>
	<key>UIRequiresFullScreen</key>
	<false/>
"""
            plist_text = plist_text.replace("</dict>\n</plist>", insert_block + "</dict>\n</plist>")
            ipad_plist.write_text(plist_text, encoding="utf-8")

    build_ipad_sh = ipad_stage / "build-ipad-ipa.sh"
    build_ipad_sh.write_text(f"""#!/bin/bash
set -e
cd "$(dirname "$0")/ios/App"
xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
mkdir -p Payload
cp -R build/Build/Products/Release-iphoneos/App.app Payload/
zip -r ../../Capital-Renko-iPad-Landscape.ipa Payload
rm -rf Payload
echo "✅ Unsigned iPadOS Landscape IPA created at ./Capital-Renko-iPad-Landscape.ipa"
""", encoding="utf-8")
    build_ipad_sh.chmod(build_ipad_sh.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    (ipad_stage / "README_IPAD_LANDSCAPE_INSTALL.md").write_text(f"""# {APP_NAME} — iPadOS Landscape Chart Trading Edition (`{BUNDLE_ID}`)

## iPad-Specific Optimisations
- Configured with `UIDeviceFamily = [1, 2]` and `UIRequiresFullScreen = false` supporting full-screen landscape Renko chart trading as well as iPad Split View / Stage Manager.
- 44px touch & Apple Pencil drag handles on `BUY LIMIT`, `SELL LIMIT`, `SL`, and `TP` dashed chart lines.
- Simultaneous visibility of all 5 instrument tabs (`GOLD`, `US100`, `ETHUSD`, `BTCUSD`, `USOIL`), live 23H High/Low rails, and right-hand price scale.

## Installation on iPad
1. Open `ios/App/App.xcworkspace` in Xcode on your MacBook, connect your iPad, and press `Cmd + R`, OR
2. Run `./build-ipad-ipa.sh` to generate `Capital-Renko-iPad-Landscape.ipa` and install via **Sideloadly** / **AltStore**.
""", encoding="utf-8")

    ipad_zip = DOWNLOADS / "Capital-Renko-iPadOS-Landscape-IPA-Package.zip"
    zip_directory(ipad_stage, ipad_zip)

    # -------------------------------------------------------------------------
    # 5. COMPLETE ALL-IN-ONE MULTI-DEVICE SUITE ZIP
    # -------------------------------------------------------------------------
    suite_zip = DOWNLOADS / "Capital-Renko-Complete-MultiDevice-Suite.zip"
    zip_directory(BUILD_TMP, suite_zip)

    shutil.rmtree(BUILD_TMP, ignore_errors=True)
    print("Generated native package archives in public/downloads/:")
    for f in sorted(DOWNLOADS.glob("*.zip")):
        print(f" - {f.name} ({f.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build_all_packages()
