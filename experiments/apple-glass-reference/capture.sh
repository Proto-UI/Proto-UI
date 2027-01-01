#!/bin/bash
# Builds Reference.swift for the iOS simulator and saves one picture per frame.
# The set "rest" measures the shape of glass at rest; "behaviour" what changes with its size,
# colour, content, neighbours and touch; "trial" checks in a few minutes that the latter runs;
# "controls" and "stills" show the system's own controls,
# and "parts" the same controls while they are held and bare glass in their sizes;
# "styles" shows the parts as apps use them: forms, dialogs, sheets, lists;
# "panels" writes down how popovers, menus, alerts and sheets open and close;
# "sheets" films sheets under a finger and on each other, and notifications;
# "droplets" shows how two pieces of glass merge and how the lens of a tab bar moves;
# "tabs" films the lens of a tab bar over that background, at normal speed and ten times slower;
# "refraction" shows controls and glass over the background that every target shares,
# and films the controls in motion.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: capture.sh OUTPUT_DIRECTORY [rest|controls|stills|popup|refraction|motion|flick|magnet|pointer|parts|trial|behaviour|matrix|styles|panels|sheets|droplets|tabs|probe-ios|probe-ipados|probe-macos]}
set=${2:-rest}
# The set "matrix" is large: this run takes the frames of one part.
part=${3:-0}
mkdir -p "$out"
if [ "$set" = probe-macos ]; then exec "$here/probe-mac.sh" "$out"; fi

if [ "$set" = matrix ]; then
  # A screen with 2 pixels per point.
  if python3 "$here/matrix.py" "$part" | grep "$(printf '\t')2x$(printf '\t')" > /dev/null; then
    xcrun simctl create glass-2x "iPhone 11" com.apple.CoreSimulator.SimRuntime.iOS-26-2 > /dev/null
  fi
fi

# Every image has this one, but not as the last of its list.
family="iPhone 16e"
if [ "$set" = pointer ] || [ "$set" = probe-ipados ]; then family=iPad; fi
# A hardware keyboard keeps text fields from pushing form rows up with the software keyboard.
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true 2> /dev/null || true
device=$(xcrun simctl list devices available --json |
  jq -r --arg family "$family" '[.devices | to_entries[] | select(.key | endswith("iOS-26-2")) | .value[] | select(.name | startswith($family))][-1].udid')
if xcrun simctl list devices available | grep glass-2x > /dev/null; then
  device=$(xcrun simctl list devices available --json | jq -r '.devices[][] | select(.name == "glass-2x") | .udid')
fi
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b

{ echo "pool ${POOL:-local} $(uname -m) image ${ImageVersion:-none}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; xcrun simctl list devices booted; } > "$out/environment.txt"

# A set runs to its end, so that one failure does not lose the other frames. Then it fails, with the crash reports.
finish() {
  local status=$?
  if grep -q FAILED "$out/environment.txt"; then
    grep FAILED "$out/environment.txt" >&2
    mkdir -p "$out/crashes"
    cp ~/Library/Logs/DiagnosticReports/*.ips "$out/crashes" 2> /dev/null || true
    exit 1
  fi
  exit "$status"
}
trap finish EXIT

# build NAME IDENTIFIER compiles NAME.swift, installs it and makes it the app of the next frames.
build() {
  id=$2
  local app
  app=$(mktemp -d)/$1.app
  mkdir -p "$app"
  local common="$here/Common.swift" motionExtra=""
  if [ "$1" = Stills ]; then motionExtra="$here/Wallpaper.swift"; fi
  if [ "$1" = Motion ]; then common=; fi
  if [ "$1" = Motion ]; then motionExtra="$here/Panels.swift $here/ProbeAll.swift $here/Wallpaper.swift"; fi
  xcrun --sdk iphonesimulator swiftc -parse-as-library -O -target "$(uname -m)-apple-ios26.0-simulator" \
    "$here/$1.swift" $motionExtra ${common:+"$common"} -o "$app/$1"
  plutil -create xml1 "$app/Info.plist"
  local entry
  for entry in "CFBundleIdentifier $id" "CFBundleExecutable $1" "CFBundleName $1" \
    "CFBundlePackageType APPL" "CFBundleVersion 1" "CFBundleShortVersionString 1.0" "MinimumOSVersion 26.0"; do
    plutil -insert "${entry%% *}" -string "${entry#* }" "$app/Info.plist"
  done
  plutil -insert UISupportedInterfaceOrientations \
    -json '["UIInterfaceOrientationPortrait","UIInterfaceOrientationLandscapeRight"]' "$app/Info.plist"
  plutil -insert UILaunchScreen -dictionary "$app/Info.plist"
  cp "$here/refraction.png" "$app"
  if [ -n "${scenes:-}" ]; then cp "$scenes"/*.png "$app"; fi
  xcrun simctl install "$device" "$app"
  use "$id"
}

# use IDENTIFIER makes an installed app the app of the next frames.
use() {
  id=$1
  data=$(xcrun simctl get_app_container "$device" "$id" data)
  # The app writes this file when its page appears. Without it, a slow start gives a white frame.
  ready="$data/tmp/ready"
}

launch() {
  rm -f "$ready"
  xcrun simctl launch --terminate-running-process "$device" "$id" "$@" > /dev/null
  local try
  for try in {1..60}; do
    if [ -e "$ready" ]; then return; fi
    sleep 0.5
  done
  echo "The page did not appear: $*" >&2
  return 1
}

frame() {
  local name=$1; shift
  launch "$@" || return 1
  sleep 2.5
  xcrun simctl io "$device" screenshot --type=png "$out/$name.png"
  # A page can appear and then crash. The picture then shows the home screen and does not count.
  if ! xcrun simctl spawn "$device" launchctl list | grep "UIKitApplication:$id\[" > /dev/null; then
    rm -f "$out/$name.png"
    echo "The app was gone after the picture: $name" >&2
    return 1
  fi
}

# page NAME SCENE SIZES ARGUMENTS... shows every size over the same scene.
page() {
  local name=$1 scene=$2 sizes=$3; shift 3
  local items=""
  for size in $sizes; do items+="$scene,$size "; done
  frame "$name" -items "$items" "$@"
}
source "$here/touch.sh"
case $set in
  controls) source "$here/controls.sh"; exit ;;
  popup) source "$here/popup.sh"; exit ;;
  stills) source "$here/stills.sh"; exit ;;
  styles) source "$here/styles.sh"; exit ;;
  motion | flick | magnet | pointer | panels | sheets | probe-ios | probe-ipados) source "$here/motion.sh"; exit ;;
  refraction) source "$here/refraction.sh"; source "$here/motion.sh"; exit ;;
  tabs)
    record_motion tabs-busy MagnetTouch/testTabsBusy film
    record_motion tabs-busy-pictures MagnetTouch/testTabsBusy pictures
    record_motion tabs-busy-slow-window MagnetTouch/testTabsBusySlowWindow film
    exit ;;
  droplets) source "$here/droplets.sh"; exit ;;
  matrix) source "$here/matrix.sh"; exit ;;
  parts | trial | behaviour) build Reference ui.proto.apple-glass-reference; source "$here/behaviour.sh"; exit ;;
esac
build Reference ui.proto.apple-glass-reference

frame scene -glass 0
frame scene-again -glass 0
for variant in regular clear; do
  for scheme in light dark; do frame "$variant-$scheme-0" -variant $variant -scheme $scheme; done
done
for offset in 5 10 15; do frame "regular-light-$offset" -variant regular -offset $offset; done
frame regular-light-0-again -variant regular

# The height, the width, the radius and the size of a circle change one at a time.
pages=(
  "240,260,12 240,180,12 240,120,12"
  "240,24,12 240,40,12 240,56,12 240,80,12 240,56,28 120,56,28 340,56,28"
  "240,120,0 240,120,8 240,120,24 240,120,40"
  "240,120,60 56,56,28 40,40,20 80,80,40 120,120,60"
  "200,200,100 340,260,24 240,120,24,circular"
)
for number in "${!pages[@]}"; do
  for scene in ramp-x ramp-y edge-x edge-y waves; do
    for variant in regular clear; do
      page "$scene-$variant-light-$number" $scene "${pages[$number]}" -variant $variant
    done
  done
  for scheme in light dark; do
    page "ffffff-regular-$scheme-$number" ffffff "${pages[$number]}" -variant regular -scheme $scheme
  done
done
page ramp-x-scene-2 ramp-x "${pages[2]}" -glass 0
page waves-scene-2 waves "${pages[2]}" -glass 0
page waves-regular-dark-2 waves "${pages[2]}" -variant regular -scheme dark
page waves-regular-light-2-again waves "${pages[2]}" -variant regular

# Uniform fields under a large and a small shape: greys, then hues.
fields=(
  "000000 101010 202020 303030" "404040 505050 606060 707070" "808080 909090 a0a0a0 b0b0b0"
  "c0c0c0 d0d0d0 e0e0e0 f0f0f0" "ff0000 00ff00 0000ff ffff00" "00ffff ff00ff c08080 80c080"
  "8080c0 804040 408040 404080"
)
for number in "${!fields[@]}"; do
  large="" small=""
  for color in ${fields[$number]}; do large+="$color,240,120,24 " small+="$color,56,56,28 "; done
  for look in "regular light" "regular dark" "clear light"; do
    read -r variant scheme <<< "$look"
    frame "field-$variant-$scheme-$number" -items "$large" -variant $variant -scheme $scheme
    frame "field-small-$variant-$scheme-$number" -items "$small" -variant $variant -scheme $scheme
  done
done
# One shape alone: no neighbour can change its colour or its shadow.
for color in 000000 808080 ffffff; do
  for scheme in light dark; do
    frame "alone-$color-$scheme" -items "$color,240,120,24" -variant regular -scheme $scheme
    frame "alone-small-$color-$scheme" -items "$color,56,56,28" -variant regular -scheme $scheme
  done
done

cmp "$out/scene.png" "$out/scene-again.png"
cmp "$out/waves-regular-light-2.png" "$out/waves-regular-light-2-again.png"
cmp "$out/regular-light-0.png" "$out/regular-light-0-again.png"
