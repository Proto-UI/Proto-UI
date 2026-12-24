#!/bin/bash
# The set "controls", sourced by capture.sh: the system's own controls, with what they measure.

build Controls ui.proto.apple-glass-controls
for page in text label icon roles others; do
  for scheme in light dark; do
    for backdrop in plain demo; do
      frame "controls-$page-$scheme-$backdrop" -page $page -scheme $scheme -backdrop $backdrop
    done
  done
  cp "$data/tmp/measures.jsonl" "$out/measures-$page.jsonl"
done
for page in popover alert sheet; do
  for scheme in light dark; do frame "controls-$page-$scheme-demo" -page $page -scheme $scheme -backdrop demo; done
  if [ -e "$data/tmp/measures.jsonl" ]; then cp "$data/tmp/measures.jsonl" "$out/measures-$page.jsonl"; fi
done
cat "$out"/measures-*.jsonl

# The checkbox exists on macOS alone. A failure here keeps the frames of the simulator.
mac() {
  local work scheme backdrop process try
  work=$(mktemp -d)
  xcrun --sdk macosx swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
    "$here/ControlsMac.swift" -o "$work/ControlsMac" || return 1
  for scheme in light dark; do
    for backdrop in plain color; do
      rm -f "$out/mac-window"
      "$work/ControlsMac" "$out" $scheme $backdrop &
      process=$!
      for try in {1..40}; do [ -e "$out/mac-window" ] && break; sleep 0.5; done
      sleep 1
      screencapture -x -o -l"$(cat "$out/mac-window")" "$out/mac-$scheme-$backdrop.png" ||
        screencapture -x "$out/mac-$scheme-$backdrop.png"
      kill $process
      wait $process 2> /dev/null || true
    done
  done
  cat "$out/mac-measures.jsonl"
  test -s "$out/mac-light-plain.png"
}
if mac; then echo "macOS controls: captured"; else echo "macOS controls: FAILED"; fi >> "$out/environment.txt"

record_touch Controls controls-touch ControlsTouch/testTouch
record_touch Controls controls-menu ControlsTouch/testMenu
