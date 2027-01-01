#!/bin/bash
# Films of the controls in motion, sourced by capture.sh: "flick" lets go of a moving knob, "motion" is
# everything else. Each at normal speed and ten times slower. motion-*.log holds the touches, the changes
# and the place of the knob in every frame, on the clock of the page.
if [ "$set" = probe-ios ]; then
  # Full-spectrum iOS 26 pages: rest + refraction pairs, glide glow and magnetic pulls on fields, all button styles and overlays.
  export TEST_RUNNER_FRAMES="$out"
  record_motion probe-stills ProbeAllTouch/testTranslucencyStills none
  record_motion probe-fields ProbeAllTouch/testFieldsGlowAndMagnet film
  record_motion probe-buttons-all ProbeAllTouch/testButtonsAllGlowAndMagnet film
  record_motion probe-overlays ProbeAllTouch/testOverlaysAllMagnet film
  exit
fi
if [ "$set" = probe-ipados ]; then
  # iPadOS 26 pointer hover, finger-equivalent cross sweeps and press-and-drag on fields, buttons, controls and overlays.
  export TEST_RUNNER_FRAMES="$out"
  record_motion ipad-probe-fields ProbeAllPointerTouch/testPointerFields film
  record_motion ipad-probe-buttons ProbeAllPointerTouch/testPointerButtonsAll film
  record_motion ipad-probe-controls ProbeAllPointerTouch/testPointerControlsAndOverlays film
  exit
fi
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
if [ "$set" = panels ]; then
  # How popovers, menus, alerts and sheets open and close, then the same with "reduce motion".
  record_motion panels PanelsTouch/testNormal film
  record_motion panels-slow PanelsTouch/testSlow film
  xcrun simctl spawn "$device" defaults write com.apple.Accessibility ReduceMotionEnabled -bool true
  record_motion panels-reduced PanelsTouch/testNormal film
  record_motion panels-reduced-slow PanelsTouch/testSlow film
  exit
fi
if [ "$set" = sheets ]; then
  # Sheets that follow a finger and lie on each other, and notifications, the nearest thing that iOS has to a toast.
  record_motion sheets PanelsTouch/testSheets film
  record_motion banners PanelsTouch/testBanners film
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
