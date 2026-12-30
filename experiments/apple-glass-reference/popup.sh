#!/bin/bash
# The set "popup", sourced by capture.sh: a pop-up button with a tick and section headers, closed and open.
build Stills ui.proto.apple-glass-stills
for scheme in light dark; do
  for backdrop in plain demo refraction; do
    for open in 0 1; do
      name="popup-$scheme-$backdrop-$open"
      rm -f "$data/tmp/tree.jsonl"
      frame "$name" -page popup -scheme $scheme -backdrop $backdrop -open $open &&
        cp "$data/tmp/tree.jsonl" "$out/$name.jsonl" || echo "$name: FAILED" >> "$out/environment.txt"
    done
  done
done
