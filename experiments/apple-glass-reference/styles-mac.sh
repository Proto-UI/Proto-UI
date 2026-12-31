#!/bin/bash
# The set "styles" on macOS: styles-mac.sh OUTPUT_DIRECTORY saves the parts of the system as apps use them,
# one picture and one view tree per page. PAGES names the pages to take; without it, all of them.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: styles-mac.sh OUTPUT_DIRECTORY}
all="grouped columns fields focus choices dates disclosure progress buttons segments alert-1 alert-2 alert-3
  alert-field alert-app dialog sheet popover menu popup pointed pointed-plain sections sections-plain pointed-busy short-busy
  sections-busy popover-busy help table sidebar search"
pages=${PAGES:-$all}
mkdir -p "$out"
{ sw_vers; xcodebuild -version; system_profiler SPDisplaysDataType; } > "$out/environment.txt"
# A hosted machine can come with less transparency, and then its menus are no reference for the glass.
seen() {
  echo "$1: $(swift -e 'import AppKit
let w = NSWorkspace.shared
print("reduce transparency", w.accessibilityDisplayShouldReduceTransparency, "increase contrast", w.accessibilityDisplayShouldIncreaseContrast, "reduce motion", w.accessibilityDisplayShouldReduceMotion)')" >> "$out/environment.txt"
}
seen found
for key in reduceTransparency increaseContrast; do
  defaults write com.apple.universalaccess $key -bool false 2>> "$out/environment.txt" ||
    sudo defaults write "$HOME/Library/Preferences/com.apple.universalaccess" $key -bool false 2>> "$out/environment.txt" || true
done
killall cfprefsd universalaccessd 2> /dev/null || true
sleep 3
seen used

app=$(mktemp -d)/StylesMac.app/Contents
mkdir -p "$app/MacOS"
xcrun --sdk macosx swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
  "$here/StylesMac.swift" "$here/Wallpaper.swift" -o "$app/MacOS/StylesMac"
plutil -create xml1 "$app/Info.plist"
for entry in "CFBundleIdentifier ui.proto.apple-glass-styles-mac" "CFBundleExecutable StylesMac" \
  "CFBundleName Styles" "CFBundlePackageType APPL" "LSMinimumSystemVersion 26.0"; do
  plutil -insert "${entry%% *}" -string "${entry#* }" "$app/Info.plist"
done
plutil -insert NSHighResolutionCapable -bool YES "$app/Info.plist"

for page in $pages; do
  for scheme in light dark; do
    name="$page-$scheme"
    rm -f "$out/ready"
    "$app/MacOS/StylesMac" -out "$out" -page "$page" -scheme $scheme -picture "$here/refraction.png" -ApplePersistenceIgnoreState YES \
      >> "$out/log.txt" 2>&1 &
    process=$!
    for try in {1..40}; do [ -e "$out/ready" ] && break; sleep 0.5; done
    sleep 1
    # The whole screen, because popovers and menus are windows of their own.
    if [ -e "$out/ready" ] && kill -0 $process 2> /dev/null; then
      screencapture -x "$out/$name.png" || echo "$name: FAILED" >> "$out/environment.txt"
      cp "$out/ready" "$out/$name.jsonl"
    else
      echo "$name: FAILED" >> "$out/environment.txt"
    fi
    kill -9 $process 2> /dev/null || true
    wait $process 2> /dev/null || true
  done
done
rm -f "$out/ready"
if grep FAILED "$out/environment.txt" >&2; then
  cp ~/Library/Logs/DiagnosticReports/*.ips "$out" 2> /dev/null || true
  exit 1
fi
