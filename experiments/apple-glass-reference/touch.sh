#!/bin/bash
# Records a UI test, sourced by capture.sh. A touch needs a test, and a test needs a project.

touch_test() {
  local scheme=$1 name=$2 project recorder status
  command -v xcodegen > /dev/null || brew install --quiet xcodegen
  project=$(mktemp -d)
  cp "$here"/*.swift "$here/project.yml" "$project"
  (cd "$project" && xcodegen generate --quiet)
  xcodebuild build-for-testing -quiet -project "$project/Touch.xcodeproj" -scheme "$scheme" \
    -destination "id=$device" -derivedDataPath "$project/build" || return 1
  xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/$name.mp4" 2> /dev/null &
  recorder=$!
  xcodebuild test-without-building -project "$project/Touch.xcodeproj" -scheme "$scheme" \
    -destination "id=$device" -derivedDataPath "$project/build" > "$out/$name.txt" 2>&1
  status=$?
  kill -INT $recorder
  wait $recorder || true
  return $status
}

# record_touch SCHEME NAME: a failure is written down and does not lose the frames.
record_touch() {
  local result=recorded
  touch_test "$1" "$2" || result=FAILED
  echo "$2: $result" >> "$out/environment.txt"
}
