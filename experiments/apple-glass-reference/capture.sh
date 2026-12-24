#!/bin/bash
# Builds Reference.swift for the iOS simulator and saves one picture per frame.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: capture.sh OUTPUT_DIRECTORY}
id=ui.proto.apple-glass-reference
app=$(mktemp -d)/Reference.app
mkdir -p "$out" "$app"

xcrun --sdk iphonesimulator swiftc -parse-as-library -O -target "$(uname -m)-apple-ios26.0-simulator" \
  "$here/Reference.swift" -o "$app/Reference"
plutil -create xml1 "$app/Info.plist"
for entry in "CFBundleIdentifier $id" "CFBundleExecutable Reference" "CFBundleName Reference" \
  "CFBundlePackageType APPL" "CFBundleVersion 1" "CFBundleShortVersionString 1.0" "MinimumOSVersion 26.0"; do
  plutil -insert "${entry%% *}" -string "${entry#* }" "$app/Info.plist"
done
plutil -insert UILaunchScreen -dictionary "$app/Info.plist"

device=$(xcrun simctl list devices available --json |
  jq -r '[.devices | to_entries[] | select(.key | contains("iOS-26")) | .value[] | select(.name | startswith("iPhone"))][-1].udid')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"

{ sw_vers; xcodebuild -version; xcrun simctl list devices booted; } > "$out/environment.txt"

frame() {
  local name=$1; shift
  xcrun simctl launch --terminate-running-process "$device" "$id" "$@" > /dev/null
  sleep 3
  xcrun simctl io "$device" screenshot --type=png "$out/$name.png"
}
frame scene -glass 0
frame scene-again -glass 0
for variant in regular clear; do
  for scheme in light dark; do frame "$variant-$scheme-0" -variant $variant -scheme $scheme; done
done
for offset in 5 10 15; do frame "regular-light-$offset" -variant regular -offset $offset; done
frame regular-light-0-again -variant regular
cmp "$out/scene.png" "$out/scene-again.png"
cmp "$out/regular-light-0.png" "$out/regular-light-0-again.png"
