#!/bin/bash
# Films of the controls in motion, sourced by capture.sh: at normal speed, ten times slower, and the
# slow pass again as lossless pictures. motion-*.log holds the touches and changes on the clock of the page.
for pass in "normal testNormal film" "slow testSlow film" "slow-pictures testSlow pictures"; do
  read -r name test kind <<< "$pass"
  record_touch Motion "motion-$name" "MotionTouch/$test" "$kind"
  notes=$(xcrun simctl get_app_container "$device" ui.proto.apple-glass-touch.Motion data)/Documents/motion.txt
  mv "$notes" "$out/motion-$name.log" || echo "motion-$name: no log" >> "$out/environment.txt"
done
