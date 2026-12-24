#!/bin/bash
# The set "matrix", sourced by capture.sh: the frames that matrix.py lists for one part.
blind="$(dirname "$out")/blind"
mkdir -p "$blind"
# Part 12: a finger holds the controls, and fields have the cursor. A picture is taken about every second.
if [ "$part" = 12 ]; then
  { read -r shown; read -r hidden; } < <(python3 "$here/matrix.py" held)
  export TEST_RUNNER_BACKDROPS=$shown
  record_touch Controls matrix-held ControlsTouch/testHeld pictures
  record_touch Stills matrix-focus StillsTouch/testFocus pictures
  export TEST_RUNNER_BACKDROPS=$hidden
  frames=$out out=$blind
  record_touch Controls matrix-held ControlsTouch/testHeld pictures
  out=$frames
  if [ -e "$blind/environment.txt" ]; then cat "$blind/environment.txt" >> "$out/environment.txt"; fi
  exit
fi
# Parts 14 to 20: the light and the shape of glass under a finger. Films, and a log of every layer in every frame.
if [ "$part" -ge 14 ]; then
  frames=$out
  # First one press on every shape. A page whose shapes do not react ends the part here.
  for kind in first open blind; do
    if [ "$kind" = blind ]; then out=$blind; fi
    python3 "$here/matrix.py" touch "$part" "$kind" | tr '\n' ';' > "$out/touch-$part-$kind.plan"
    TEST_RUNNER_PLAN=$(cat "$out/touch-$part-$kind.plan")
    export TEST_RUNNER_PLAN
    record_motion "touch-$part-$kind" MagnetTouch/testPlan film
    if ! python3 "$here/matrix.py" reacted "$out/motion-touch-$part-$kind.log" >> "$out/environment.txt"; then
      echo "touch-$part-$kind: FAILED, a shape did not react to the finger" >> "$frames/environment.txt"
      if [ "$kind" = first ]; then exit; fi
    fi
  done
  out=$frames
  cat "$blind/environment.txt" >> "$out/environment.txt"
  exit
fi
list=$(mktemp)
python3 "$here/matrix.py" "$part" > "$list"
for name in Reference Controls Stills; do
  build "$name" "ui.proto.apple-glass-$(echo "$name" | tr '[:upper:]' '[:lower:]')"
done

# apply SETTING puts the device into one setting and takes the others back.
apply() {
  local contrast=disabled size=large transparency=false motion=false
  case $1 in *contrast*) contrast=enabled ;; esac
  case $1 in *transparency*) transparency=true ;; esac
  case $1 in
    text) size=accessibility-large ;;
    motion) motion=true ;;
  esac
  xcrun simctl ui "$device" increase_contrast $contrast
  xcrun simctl ui "$device" content_size $size
  xcrun simctl spawn "$device" defaults write com.apple.Accessibility EnhancedBackgroundContrastEnabled -bool $transparency
  xcrun simctl spawn "$device" defaults write com.apple.Accessibility ReduceMotionEnabled -bool $motion
}

# The page says which settings reached it.
arrived() {
  local word
  # A device that still lies on its side from the frame before.
  if [ "$setting" != wide ] && grep -q wide "$ready"; then return 1; fi
  for word in ${setting//+/ }; do
    if [ "$word" = text ]; then word=AccessibilityL; fi
    [ "$word" = none ] || grep -q "$word" "$ready" || return 1
  done
}

alive() { xcrun simctl spawn "$device" launchctl list | grep "UIKitApplication:$id\[" > /dev/null; }

# Two equal pictures in a row: the glass has settled.
settled() {
  local file=$1 try
  shift
  # A setting can reach the app late, right after it was changed. One more start; then the frame fails.
  if ! { launch "$@" && arrived; }; then
    sleep 5
    { launch "$@" && arrived; } || return 1
  fi
  sleep 2
  xcrun simctl io "$device" screenshot --type=png "$file" 2> /dev/null
  for try in 1 2 3 4 5; do
    xcrun simctl io "$device" screenshot --type=png "$file.next.png" 2> /dev/null
    if cmp -s "$file" "$file.next.png"; then break; fi
    mv "$file.next.png" "$file"
    if [ "$try" = 5 ]; then echo "$(basename "$file"): still changing" >> "$out/environment.txt"; fi
  done
  rm -f "$file.next.png"
  alive || { rm -f "$file"; return 1; }
}

# The film starts before the page, so that it shows how things appear.
filmed() {
  local file=$1 seconds=$2 recorder
  shift 2
  xcrun simctl io "$device" recordVideo --codec=h264 --force "$file" 2> /dev/null &
  recorder=$!
  sleep 1
  local result=0
  launch "$@" || result=1
  sleep "$seconds"
  alive || result=1
  kill -INT $recorder
  wait $recorder || true
  test -s "$file" && return $result
}

current=
while IFS=$'\t' read -r -a field <&3; do
  folder=$out
  if [ "${field[0]}" = blind ]; then folder=$blind; fi
  film=${field[1]} name=${field[2]} app=${field[3]} setting=${field[5]}
  if [ "$setting" != "$current" ]; then apply "$setting"; current=$setting; fi
  use "ui.proto.apple-glass-$(echo "$app" | tr '[:upper:]' '[:lower:]')"
  rm -f "$data/tmp/tree.jsonl" "$data/tmp/measures.jsonl"
  if [ "$film" = 0 ]; then
    settled "$folder/$name.png" "${field[@]:6}" || echo "$name: FAILED" >> "$out/environment.txt"
  else
    filmed "$folder/$name.mp4" "$film" "${field[@]:6}" || echo "$name: FAILED" >> "$out/environment.txt"
  fi
  printf '%s\t%s\n' "$name" "${POOL:-local}" >> "$folder/pool.tsv"
  for file in tree measures; do
    if [ -e "$data/tmp/$file.jsonl" ]; then cp "$data/tmp/$file.jsonl" "$folder/$name-$file.jsonl"; fi
  done
done 3< "$list"
cp "$list" "$out/matrix-$part.tsv"
