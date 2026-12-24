#!/bin/bash
# The set "stills", sourced by capture.sh: more controls of the system at rest, each with its view tree.
build Stills ui.proto.apple-glass-stills
for page in fields form disclosure progress date calendar toolbar search tabs menu; do
  for scheme in light dark; do
    for backdrop in plain demo; do
      name="stills-$page-$scheme-$backdrop"
      rm -f "$data/tmp/tree.jsonl"
      # A page that fails is written down and does not lose the others.
      frame "$name" -page $page -scheme $scheme -backdrop $backdrop -open 1 &&
        cp "$data/tmp/tree.jsonl" "$out/$name.jsonl" || echo "$name: FAILED" >> "$out/environment.txt"
    done
  done
done
record_touch Stills submenu StillsTouch/testSubmenu pictures
