#!/bin/bash
# The set "droplets", sourced by capture.sh: two pieces of glass that come close, and the lens of a tab bar.
build Reference ui.proto.apple-glass-reference
# Light glass on black and dark glass on white show the outline. The gap between the two pieces is in points.
for spacing in 20 40; do
  for look in "000000 light" "ffffff dark"; do
    read -r color scheme <<< "$look"
    number=0
    for gaps in "0 2 4 6 8" "10 12 14 16 18" "20 22 24 26 28" "30 32 34 36 38" "40 44 48 54 60"; do
      circles="" capsules=""
      for gap in $gaps; do
        circles+="56,56,28,gap=$gap "
        capsules+="140,44,22,gap=$gap "
      done
      page "pair-circles-$spacing-$scheme-$number" $color "$circles" -variant regular -scheme $scheme -spacing $spacing
      page "pair-capsules-$spacing-$scheme-$number" $color "$capsules" -variant regular -scheme $scheme -spacing $spacing
      number=$((number + 1))
    done
  done
done
# The same gaps in motion, 60 points to 0 and back, and over a picture that shows the refraction.
launch -film merge -items "000000,56,56,28 000000,140,44,22 waves,56,56,28 ramp-x,56,56,28" -variant regular -spacing 40
xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/merge.mp4" 2> /dev/null &
recorder=$!
sleep 42
kill -INT $recorder
wait $recorder || true
test -s "$out/merge.mp4" || echo "merge: FAILED" >> "$out/environment.txt"
page pair-waves waves "56,56,28,gap=4 56,56,28,gap=12 56,56,28,gap=20 56,56,28,gap=30" -variant regular -spacing 40
record_motion tabs MagnetTouch/testTabs film
