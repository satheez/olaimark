#!/usr/bin/env bash
# Double-click to build Olaimark for Mac, put it in Applications and open it.
cd "$(dirname "$0")" || exit 1
mkdir -p build
LOG="build/install.log"
if ! xcode-select -p >/dev/null 2>&1; then
    echo "Apple's developer tools are needed first. Run:  xcode-select --install" | tee "$LOG"
    read -r -p "Press Return to close."
    exit 1
fi
{ sw_vers; swift --version; } >"$LOG" 2>&1
./scripts/build-app.sh --install 2>&1 | tee -a "$LOG"
if [ "${PIPESTATUS[0]}" -eq 0 ]; then
    open -a /Applications/Olaimark.app
    echo "Done. You can close this window."
else
    echo
    echo "It didn't build. The details are in build/install.log."
    read -r -p "Press Return to close."
    exit 1
fi
