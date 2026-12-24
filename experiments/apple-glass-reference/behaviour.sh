#!/bin/bash
# The sets "parts", "trial" and "behaviour", sourced by capture.sh. Each group changes one property.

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
# colors NAME SIZE "COLOR ..." ARGUMENTS... shows one size over several colours.
colors() {
  local name=$1 size=$2 list=$3 color items=""; shift 3
  for color in $list; do items+="$color,$size "; done
  frame "$name" -items "$items" "$@"
}
light="regular light" dark="regular dark" clear="clear light" clearDark="clear dark"

# film NAME SECONDS ARGUMENTS... records a page that states its own time in every frame.
film() {
  local name=$1 seconds=$2 recorder; shift 2
  launch "$@"
  xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/$name.mp4" 2> /dev/null &
  recorder=$!
  sleep "$seconds"
  kill -INT $recorder
  wait $recorder || true
  test -s "$out/$name.mp4"
}

# The set "parts": the controls while they are held, then bare and tinted glass in the boxes of Apple's buttons.
if [ "$set" = parts ]; then
  record_touch Reference hold Press/testHold pictures
  record_touch Reference growth Press/testGrowth
  boxes="240,50,25 91,50,25 75,34,17 66,28,14 50,50,25 34,34,17 28,28,14"
  for scheme in light dark; do
    look="regular $scheme"
    for scene in ramp-x ramp-y edge-x edge-y waves demo:$scheme; do
      looks "$look" -- "parts-${scene%:*}" $scene "$boxes"
    done
    for size in 91,50,25 66,28,14; do
      name="parts-${size%%,*}-$scheme"
      colors "$name-dark-greys" $size "000000 202020 404040 606060 808080 a0a0a0" -variant regular -scheme $scheme
      colors "$name-light-greys" $size "a0a0a0 c0c0c0 e0e0e0 f0f0f0 f8f8f8 ffffff" -variant regular -scheme $scheme
      colors "$name-colors" $size "ff0000 00ff00 0000ff ffff00 00ffff ff00ff" -variant regular -scheme $scheme
    done
    for tint in 0088ff ff383c 34c759; do
      colors "parts-tint-$tint-$scheme" 91,50,25 "000000 404040 808080 c0c0c0 e0e0e0 ffffff" \
        -variant regular -scheme $scheme -tint $tint
      looks "$look" -- "parts-tint-$tint-waves" waves "$boxes" -tint $tint
      looks "$look" -- "parts-tint-$tint-demo" demo:$scheme "$boxes" -tint $tint
    done
  done
  build Controls ui.proto.apple-glass-controls
  for scheme in light dark; do
    for backdrop in white black; do
      frame "controls-others-$scheme-$backdrop" -page others -scheme $scheme -backdrop $backdrop
    done
  done
  cp "$data/tmp/measures.jsonl" "$out/measures-others.jsonl"
  exit
fi

# The set "trial": does everything compile and run? One frame per new kind of page, then the touch.
if [ "$set" = trial ]; then
  colors trial-label 240,56,28 "000000 808080 ffffff" -variant regular -tint 0a60ff -label 1
  page trial-pair waves "56,56,28,gap=8 240,120,60,circular" -variant regular -spacing 40
  frame trial-patch -items "patch:808080:000000:8,56,56,28 split:000000:ffffff,240,56,28" -variant regular
  record_touch Reference press Press/testPress
  exit
fi

# Unchanged frames of the set "rest": they tie both runs together.
page waves-regular-light-2 waves "240,120,0 240,120,8 240,120,24 240,120,40" -variant regular
page waves-regular-light-2-again waves "240,120,0 240,120,8 240,120,24 240,120,40" -variant regular
if ! cmp "$out/waves-regular-light-2.png" "$out/waves-regular-light-2-again.png"; then
  echo "repeat: DIFFERS" >> "$out/environment.txt"
fi

# Label and glass over greys, with close steps where small glass turns.
labels() {
  local look=$1 variant scheme number=0 list; shift
  read -r variant scheme <<< "$look"
  for list in "$@"; do
    colors "label-$variant-$scheme-$number" 240,56,28 "$list" -variant "$variant" -scheme "$scheme" -label 1
    number=$((number + 1))
  done
  colors "label-large-$variant-$scheme" 240,120,24 "000000 808080 ffffff" \
    -variant "$variant" -scheme "$scheme" -label 1
}
dim="000000 202020 303030 343434" low="383838 3c3c3c 404040 606060"
high="a0a0a0 c0c0c0 e0e0e0 e4e4e4" bright="e8e8e8 ececec f0f0f0 ffffff"
labels "$light" "$dim" "$low" "$high" "$bright"
labels "$dark" "$dim" "$low" "$high" "$bright"
labels "$clear" "$dim" "404040 606060 808080 a0a0a0" "$bright"
labels "$clearDark" "$dim" "404040 606060 808080 a0a0a0" "$bright"

# What the average covers: a colour that ends 0 to 24 points beyond the shape.
patch() {
  local reach items=""
  for reach in 0 8 16 24; do items+="patch:$1:$reach,56,56,28 "; done
  frame "patch-${1/:/-}-$2" -items "$items" -variant regular -scheme "$2"
}
patch 808080:000000 light
patch 303030:ffffff light
patch ff0000:808080 light
patch 808080:ffffff dark
looks "$light" "$dark" -- split split:000000:ffffff "240,56,28 120,56,28 56,56,28 240,120,24" -label 1

# The size at which glass stops turning: by height, then by width.
low="240,56,12 240,64,12 240,72,12 240,80,12" high="240,88,12 240,96,12 240,104,12 240,112,12"
widths="56,56,12 72,56,12 120,56,12 340,56,12"
looks "$light" -- turn-height-low 000000 "$low"
looks "$light" -- turn-height-high 000000 "$high"
looks "$light" -- turn-width 000000 "$widths"
looks "$dark" -- turn-height-low ffffff "$low"
looks "$dark" -- turn-height-high ffffff "$high"
looks "$dark" -- turn-width ffffff "$widths"

# Shift, colour and rim that the first two runs lack.
for scene in ramp-y waves; do
  looks "$light" "$dark" -- "between-$scene" $scene "240,64,12 240,72,12 240,88,12 240,104,12"
  looks "$dark" -- "sizes-$scene" $scene "240,24,12 240,40,12 240,56,12 240,80,12 240,120,12"
done
looks "$light" -- taller-waves waves "240,140,12 240,160,12 240,200,12"
looks "$light" "$dark" "$clear" -- capsules-waves waves \
  "240,56,28,circular 240,120,60,circular 120,56,28,circular 56,56,28"
looks "$clearDark" -- corners-waves waves "240,120,0 240,120,8 240,120,24 240,120,40"
looks "$light" -- interactive-waves waves "240,56,28 240,120,24" -interactive 1

# Tint over greys; one tint over waves and on clear glass.
for tint in 0a60ff ffe680 101010; do
  for scheme in light dark; do
    colors "tint-$tint-$scheme" 240,56,28 "000000 404040 808080 ffffff" \
      -variant regular -scheme $scheme -tint $tint -label 1
    colors "tint-large-$tint-$scheme" 240,120,24 "000000 808080 ffffff" \
      -variant regular -scheme $scheme -tint $tint -label 1
  done
done
looks "$light" "$dark" "$clear" -- tint-waves waves "240,56,28 240,120,24 56,56,28" -tint 0a60ff

# Two circles in one container, by gap.
looks "$light" "$clear" -- pair waves \
  "56,56,28,gap=0 56,56,28,gap=8 56,56,28,gap=20 56,56,28,gap=40" -spacing 40

# film NAME SECONDS ARGUMENTS... records a page that states its own time in every frame.
film() {
  local name=$1 seconds=$2 recorder; shift 2
  launch "$@"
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

record_touch Reference press Press/testPress
