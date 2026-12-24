#!/bin/bash
# The set "refraction", sourced by capture.sh: controls and glass over refraction.png.
build Controls ui.proto.apple-glass-controls
for page in text label icon roles others popover alert sheet; do
  for scheme in light dark; do
    frame "refraction-$page-$scheme" -page $page -scheme $scheme -backdrop refraction
    cp "$data/tmp/measures.jsonl" "$out/refraction-$page-$scheme.jsonl"
  done
done
record_touch Controls held ControlsTouch/testHeld pictures
record_touch Controls rows ControlsTouch/testRows pictures

# A panel and a capsule that move by one point: what moves with them is the shape, what stays is the page.
build Reference ui.proto.apple-glass-reference
frame refraction-page -items "refraction,240,120,24" -glass 0
for look in "regular light" "regular dark" "clear light"; do
  read -r variant scheme <<< "$look"
  for move in 0 1 2 3 4 5 6 7 8 9; do
    frame "refraction-move-$variant-$scheme-$move" -variant $variant -scheme $scheme \
      -items "refraction,240,120,24,move=$move refraction,91,50,25,move=$move refraction,34,34,17,move=$move refraction,240,56,28,move=$move refraction,200,140,34,move=$move"
  done
done

build Stills ui.proto.apple-glass-stills
for page in toolbar search tabs menu form fields; do
  for scheme in light dark; do
    frame "refraction-$page-$scheme" -page $page -scheme $scheme -backdrop refraction -open 1 ||
      echo "refraction-$page-$scheme: FAILED" >> "$out/environment.txt"
  done
done
