#!/usr/bin/env bash
# Builds Olaimark.app from the Swift package in mac/, with the interface from web/dist.
#
#   ./scripts/build-app.sh              release build → mac/build/Olaimark.app
#   ./scripts/build-app.sh --install    …and copy it to /Applications
#   ./scripts/build-app.sh --universal  Apple silicon + Intel binary
#   ./scripts/build-app.sh --debug      debug build, with the web inspector
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="Olaimark"
CONFIG="release"
INSTALL=0
ARCH_ARGS=()

for arg in "$@"; do
    case "$arg" in
        --install) INSTALL=1 ;;
        --universal) ARCH_ARGS=(--arch arm64 --arch x86_64) ;;
        --debug) CONFIG="debug" ;;
        -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
        *) echo "Unknown option: $arg" >&2; exit 64 ;;
    esac
done

echo "▸ Building $APP_NAME ($CONFIG)…"
swift build -c "$CONFIG" --product "$APP_NAME" ${ARCH_ARGS[@]+"${ARCH_ARGS[@]}"}
BIN_DIR="$(swift build -c "$CONFIG" ${ARCH_ARGS[@]+"${ARCH_ARGS[@]}"} --show-bin-path)"

echo "▸ Checking locking and saving on this Mac…"
swift run -c "$CONFIG" OlaimarkCheck

APP="build/$APP_NAME.app"
echo "▸ Assembling ${APP}…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN_DIR/$APP_NAME" "$APP/Contents/MacOS/$APP_NAME"
cp Resources/Info.plist "$APP/Contents/Info.plist"
cp Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
mkdir -p "$APP/Contents/Resources/web"
cp ../web/dist/index.html "$APP/Contents/Resources/web/index.html"
cp ../LICENSE ../THIRD_PARTY_NOTICES.md "$APP/Contents/Resources/"
printf 'APPL????' > "$APP/Contents/PkgInfo"

echo "▸ Signing (ad hoc)…"
codesign --force --deep --sign - "$APP" >/dev/null

if [ "$INSTALL" -eq 1 ]; then
    echo "▸ Installing to /Applications…"
    if pgrep -x "$APP_NAME" >/dev/null; then
        # Let it save and quit by itself. Never force it.
        osascript -e "quit app \"$APP_NAME\"" || true
        for _ in $(seq 1 20); do pgrep -x "$APP_NAME" >/dev/null || break; sleep 0.5; done
        if pgrep -x "$APP_NAME" >/dev/null; then
            echo "✗ $APP_NAME is still open. Quit it, then run this again." >&2
            exit 1
        fi
    fi
    rm -rf "/Applications/$APP_NAME.app"
    ditto "$APP" "/Applications/$APP_NAME.app"
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
        -f "/Applications/$APP_NAME.app" >/dev/null 2>&1 || true
    echo "✓ Installed /Applications/$APP_NAME.app"
else
    echo "✓ Built $APP  (run with: open \"$APP\")"
fi
