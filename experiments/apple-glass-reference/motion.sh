#!/bin/bash
# Films of the controls in motion, sourced by capture.sh: "flick" lets go of a moving knob, "motion" is
# everything else. Each at normal speed and ten times slower. motion-*.log holds the touches, the changes
# and the place of the knob in every frame, on the clock of the page.
record_motion() {
  local notes
  record_touch Motion "motion-$1" "MotionTouch/$2" "$3"
  notes=$(xcrun simctl get_app_container "$device" ui.proto.apple-glass-touch.Motion data)/Documents/motion.txt
  mv "$notes" "$out/motion-$1.log" || echo "motion-$1: no log" >> "$out/environment.txt"
}
if [ "$set" != flick ]; then
  record_motion normal testNormal film
  record_motion slow testSlow film
  record_motion slow-pictures testSlow pictures
fi
record_motion flick testFlick film
record_motion flick-slow testFlickSlow film
# The light that spreads in a pressed button and to its neighbours; the pictures keep every colour.
record_motion glow testGlow film
record_motion glow-slow testGlowSlow film
record_motion glow-pictures testGlowSlow pictures

# What the controls ask the haptic hardware for: the calls in motion-haptics.log, and what the system logged.
for name in com.apple.UIKit com.apple.CoreHaptics; do
  xcrun simctl spawn "$device" log config --mode level:debug --subsystem $name || true
done
record_motion haptics testHaptics film
xcrun simctl spawn "$device" log show --last 15m --info --debug --style compact --predicate \
  'process == "Motion" AND (subsystem CONTAINS[c] "haptic" OR subsystem CONTAINS[c] "feedback" OR category CONTAINS[c] "haptic" OR category CONTAINS[c] "feedback")' \
  > "$out/motion-haptics-system.txt" || echo "motion-haptics-system: FAILED" >> "$out/environment.txt"
