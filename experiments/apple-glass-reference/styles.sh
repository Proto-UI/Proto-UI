#!/bin/bash
# The set "styles", sourced by capture.sh: the parts of iOS as apps use them, each page with its view tree.
# PAGES names the pages to take; without it, all of them.
all="fields focus error disabled pickers dates wheel buttons toggles search alert-1 alert-2 alert-3 alert-field dialog
  sheet-medium sheet-large popover progress checklist select plain empty code touch"
pages=${PAGES:-$all}

build Styles ui.proto.apple-glass-styles
# Without this the keyboard starts with an introduction instead of its keys.
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
for page in $pages; do
  # Pages that need a finger are in StylesTouch.swift.
  if [ "$page" = touch ]; then continue; fi
  for scheme in light dark; do
    name="$page-$scheme"
    rm -f "$data/tmp/tree.jsonl"
    # A page that fails is written down and does not lose the others.
    frame "$name" -page "$page" -scheme $scheme &&
      cp "$data/tmp/tree.jsonl" "$out/$name.jsonl" || echo "$name: FAILED" >> "$out/environment.txt"
  done
done
if [[ " $pages " == *touch* ]]; then
  export TEST_RUNNER_FRAMES="$out"
  record_touch Styles touch StylesTouch/testOpen
fi
