#!/bin/bash
# Films of the controls in motion, sourced by capture.sh: "flick" lets go of a moving knob, "motion" is
# everything else. Each at normal speed and ten times slower. motion-*.log holds the touches, the changes
# and the place of the knob in every frame, on the clock of the page.
record_motion() {
  local notes
  record_touch Motion "motion-$1" "$2" "$3"
  notes=$(xcrun simctl get_app_container "$device" ui.proto.apple-glass-touch.Motion data)/Documents/motion.txt
  mv "$notes" "$out/motion-$1.log" || echo "motion-$1: no log" >> "$out/environment.txt"
}
if [ "$set" = magnet ]; then
  # What a held part does when the finger pulls it away.
  for part in Buttons Controls Menu Alert Bars; do
    record_motion "magnet-$part" "MagnetTouch/test$part" film
  done
  exit
fi
if [ "$set" = pointer ]; then
  # What controls do under the pointer of an iPad.
  for part in Buttons Controls Menu Bars; do
    record_motion "ipad-pointer-$part" "PointerTouch/test$part" film
  done
  exit
fi
if [ "$set" != flick ]; then
  record_motion normal MotionTouch/testNormal film
  record_motion slow MotionTouch/testSlow film
  record_motion slow-pictures MotionTouch/testSlow pictures
fi
record_motion flick MotionTouch/testFlick film
record_motion flick-slow MotionTouch/testFlickSlow film
# The light that spreads in a pressed button and to its neighbours; the pictures keep every colour.
record_motion glow MotionTouch/testGlow film
record_motion glow-slow MotionTouch/testGlowSlow film
record_motion glow-pictures MotionTouch/testGlow pictures

# What the controls ask the haptic hardware for: the calls in motion-haptics.log, and what the system logged.
for name in com.apple.UIKit com.apple.CoreHaptics; do
  xcrun simctl spawn "$device" log config --mode level:debug --subsystem $name || true
done
record_motion haptics MotionTouch/testHaptics film
xcrun simctl spawn "$device" log show --last 15m --info --debug --style compact --predicate \
  'process == "Motion" AND (subsystem CONTAINS[c] "haptic" OR subsystem CONTAINS[c] "feedback" OR category CONTAINS[c] "haptic" OR category CONTAINS[c] "feedback")' \
  > "$out/motion-haptics-system.txt" || echo "motion-haptics-system: FAILED" >> "$out/environment.txt"
