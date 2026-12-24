#!/bin/bash
# The set "behaviour", sourced by capture.sh. Each group changes one property.

# looks "VARIANT SCHEME" ... -- NAME SCENE SIZES ARGUMENTS... repeats a page for every look.
looks() {
  local all=()
  while [ "$1" != -- ]; do all+=("$1"); shift; done
  shift
  local name=$1 scene=$2 sizes=$3 look variant scheme; shift 3
  for look in "${all[@]}"; do
    read -r variant scheme <<< "$look"
    page "$name-$variant-$scheme" "$scene" "$sizes" -variant "$variant" -scheme "$scheme" "$@"
  done
}
# colors NAME SIZE "COLOR ..." ARGUMENTS... shows one size over up to four colours.
colors() {
  local name=$1 size=$2 list=$3 color items=""; shift 3
  for color in $list; do items+="$color,$size "; done
  frame "$name" -items "$items" "$@"
}
light="regular light" dark="regular dark" clear="clear light" clearDark="clear dark"

# Unchanged frames of the set "rest": they tie both runs together.
page waves-regular-light-2 waves "240,120,0 240,120,8 240,120,24 240,120,40" -variant regular
page waves-regular-light-2-again waves "240,120,0 240,120,8 240,120,24 240,120,40" -variant regular
cmp "$out/waves-regular-light-2.png" "$out/waves-regular-light-2-again.png"

# Label and glass over every grey, close steps where small glass turns.
greys=("000000 101010 202020 303030" "343434 383838 3c3c3c 404040" "505050 707070 909090 b0b0b0"
  "d0d0d0 e0e0e0 e4e4e4 e8e8e8" "ececec f0f0f0 f8f8f8 ffffff")
for look in "$light" "$dark" "$clear" "$clearDark"; do
  read -r variant scheme <<< "$look"
  for number in "${!greys[@]}"; do
    colors "label-$variant-$scheme-$number" 240,56,28 "${greys[$number]}" -variant $variant -scheme $scheme -label 1
    case $number in 0 | 2 | 4)
      colors "label-large-$variant-$scheme-$number" 240,120,24 "${greys[$number]}" -variant $variant -scheme $scheme -label 1 ;;
    esac
  done
done

# What the average covers: a colour that ends 0 to 24 points beyond the shape.
for pair in 808080:000000 808080:ffffff 303030:ffffff ff0000:808080; do
  items=""
  for reach in 0 8 16 24; do items+="patch:$pair:$reach,56,56,28 "; done
  for scheme in light dark; do frame "patch-${pair/:/-}-$scheme" -items "$items" -variant regular -scheme $scheme; done
done
looks "$light" "$dark" -- split split:000000:ffffff "240,56,28 120,56,28 56,56,28 240,120,24" -label 1

# The size at which glass stops turning: by height, then by width.
heights=("240,56,12 240,64,12 240,72,12 240,80,12" "240,88,12 240,96,12 240,104,12 240,112,12")
widths="56,56,12 72,56,12 120,56,12 340,56,12"
for number in 0 1; do
  looks "$light" -- "turn-height-$number-000000" 000000 "${heights[$number]}"
  looks "$dark" -- "turn-height-$number-ffffff" ffffff "${heights[$number]}"
  looks "$light" "$dark" -- "turn-height-$number-808080" 808080 "${heights[$number]}"
done
looks "$light" -- turn-width-000000 000000 "$widths"
looks "$dark" -- turn-width-ffffff ffffff "$widths"
looks "$light" "$dark" -- turn-width-808080 808080 "$widths"

# Shifts, blur and rim that the first two runs lack.
between="240,64,12 240,72,12 240,96,12 240,104,12"
taller="240,140,12 240,160,12 240,200,12"
capsules="240,56,28,circular 240,120,60,circular 120,56,28,circular 56,56,28"
sizes="240,24,12 240,40,12 240,56,12 240,80,12 240,120,12"
for scene in ramp-x ramp-y edge-y waves; do
  looks "$light" "$dark" -- "between-$scene" $scene "$between"
  looks "$light" -- "taller-$scene" $scene "$taller"
  looks "$dark" -- "sizes-$scene" $scene "$sizes"
done
for scene in ramp-x waves; do
  looks "$light" "$dark" "$clear" -- "capsules-$scene" $scene "$capsules"
  looks "$clearDark" -- "corners-$scene" $scene "240,120,0 240,120,8 240,120,24 240,120,40"
done

# Tint over greys and over waves.
for tint in 0a60ff ffe680 101010; do
  for scheme in light dark; do
    for size in 240,56,28 240,120,24; do
      name="tint-$tint-${size//,/x}-$scheme"
      colors "$name-0" $size "000000 303030 404040 808080" -variant regular -scheme $scheme -tint $tint -label 1
      colors "$name-1" $size "c0c0c0 e0e0e0 f0f0f0 ffffff" -variant regular -scheme $scheme -tint $tint -label 1
    done
    page "tint-$tint-waves-$scheme" waves "240,56,28 240,120,24 56,56,28" -variant regular -scheme $scheme -tint $tint
  done
  colors "tint-$tint-clear" 240,56,28 "000000 404040 808080 ffffff" -variant clear -tint $tint -label 1
done

# Two circles in one container, by gap and by the distance at which the container starts to join them.
for spacing in 20 40; do
  looks "$light" "$clear" -- "pair-$spacing" waves \
    "56,56,28,gap=0 56,56,28,gap=8 56,56,28,gap=20 56,56,28,gap=40" -spacing $spacing
done

# film NAME SECONDS ARGUMENTS... records a page that states its own time in every frame.
film() {
  local name=$1 seconds=$2 recorder; shift 2
  xcrun simctl launch --terminate-running-process "$device" "$id" "$@" > /dev/null
  xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/$name.mp4" 2> /dev/null &
  recorder=$!
  sleep "$seconds"
  kill -INT $recorder
  wait $recorder || true
  test -s "$out/$name.mp4"
}
turning="808080,240,56,28 808080,56,56,28 808080,240,72,12 808080,240,80,12 808080,240,96,12"
film levels-light 54 -film levels:20:50 -items "$turning" -variant regular -scheme light -label 1
film levels-dark 54 -film levels:d0:fc -items "$turning" -variant regular -scheme dark -label 1
film appear 14 -film appear -items "waves,240,56,28 waves,240,120,24 waves,56,56,28" -variant regular
film merge 26 -film merge -items "waves,56,56,28 ramp-x,56,56,28 ffffff,56,56,28" -variant regular

# A touch needs a UI test, which needs a project. Its failure does not lose the frames above.
press() {
  command -v xcodegen > /dev/null || brew install --quiet xcodegen
  local project recorder status
  project=$(mktemp -d)
  cp "$here/Reference.swift" "$here/Press.swift" "$here/project.yml" "$project"
  (cd "$project" && xcodegen generate --quiet)
  xcodebuild build-for-testing -quiet -project "$project/Press.xcodeproj" -scheme Press \
    -destination "id=$device" -derivedDataPath "$project/build" || return 1
  xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/press.mp4" 2> /dev/null &
  recorder=$!
  xcodebuild test-without-building -project "$project/Press.xcodeproj" -scheme Press \
    -destination "id=$device" -derivedDataPath "$project/build" > "$out/press.txt" 2>&1
  status=$?
  kill -INT $recorder
  wait $recorder || true
  return $status
}
if press; then echo "press: recorded" >> "$out/environment.txt"; else echo "press: FAILED" >> "$out/environment.txt"; fi
