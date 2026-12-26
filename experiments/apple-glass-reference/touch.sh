#!/bin/bash
# Records a UI test, sourced by capture.sh. A touch needs a test, and a test needs a project.

# watch film|pictures|none NAME SCHEME: a film shows every step, pictures keep every colour. It runs until SIGINT.
watch() {
  if [ "$1" = none ]; then
    exit 0
  fi
  if [ "$1" = film ]; then
    exec xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/$2.mp4" 2> /dev/null
  fi
  trap 'exit 0' INT
  mkdir -p "$out/$2"
  local number
  for number in {1000..9999}; do
    echo "$number $(date +%s)" >> "$out/$2-times.txt"
    xcrun simctl io "$device" screenshot --type=png "$out/$2/$number.png" 2> /dev/null || true
    # A picture counts only when the app is still there after it; otherwise it shows the home screen.
    xcrun simctl spawn "$device" launchctl list | grep -q "UIKitApplication:ui.proto.apple-glass-touch.$3\[" ||
      rm -f "$out/$2/$number.png"
    sleep 0.5
  done
}

touch_test() {
  local scheme=$1 name=$2 test=$3 kind=$4 watcher status
  command -v xcodegen > /dev/null || brew install --quiet xcodegen
  if [ -z "${project:-}" ]; then
    project=$(mktemp -d)
    cp "$here"/*.swift "$here/project.yml" "$here/refraction.png" "$project"
    mkdir "$project/pictures"
    if [ -n "${scenes:-}" ]; then cp "$scenes"/*.png "$project/pictures"; fi
    (cd "$project" && xcodegen generate --quiet)
  fi
  xcodebuild build-for-testing -quiet -project "$project/Touch.xcodeproj" -scheme "$scheme" \
    -destination "id=$device" -derivedDataPath "$project/build" || return 1
  # Job control, because a background process of a script without it ignores SIGINT.
  local watcher=""
  if [ "$kind" != none ]; then
    set -m
    watch "$kind" "$name" "$scheme" &
    watcher=$!
    set +m
  fi
  xcodebuild test-without-building -project "$project/Touch.xcodeproj" -scheme "$scheme" \
    -only-testing:"${scheme}Tests/$test" \
    -destination "id=$device" -derivedDataPath "$project/build" > "$out/$name.txt" 2>&1
  status=$?
  if [ -n "$watcher" ]; then
    kill -INT $watcher 2> /dev/null || true
    wait $watcher || true
  fi
  return $status
}

# record_touch SCHEME NAME TEST [film|pictures]: a failure is written down and does not lose the frames.
record_touch() {
  local result=recorded
  touch_test "$1" "$2" "$3" "${4:-film}" || result=FAILED
  echo "$2: $result" >> "$out/environment.txt"
}

# A test of Motion.swift, with the log that the app writes.
record_motion() {
  local notes
  record_touch Motion "motion-$1" "$2" "$3"
  notes=$(xcrun simctl get_app_container "$device" ui.proto.apple-glass-touch.Motion data)/Documents/motion.txt
  mv "$notes" "$out/motion-$1.log" || echo "motion-$1: no log" >> "$out/environment.txt"
}
