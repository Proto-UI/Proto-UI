#!/bin/bash
# The native macOS 26 full-spectrum probe: probe-mac.sh OUTPUT_DIRECTORY compiles ProbeMac.swift directly
# with swiftc (no Xcode project or simulator) and runs every page in light and dark over plain and
# refraction.png backdrops. Saves <page>-<scheme>-<backdrop>-rest.png, -hover-<control>.png,
# -pressed-<control>.png, -dragged-<control>.png, .jsonl boxes, .layers.log 60 Hz layer telemetry, and a
# 60 fps video per page (.mov), then can run fit/analyze_probe.py when numpy and Pillow are importable.
# PAGES restricts the pages (default: fields buttons controls navigation overlays).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: probe-mac.sh OUTPUT_DIRECTORY}
all="fields buttons controls navigation overlays"
pages=${PAGES:-$all}
mkdir -p "$out"
{ sw_vers; xcodebuild -version; system_profiler SPDisplaysDataType; } > "$out/environment.txt"

app=$(mktemp -d)/ProbeMac.app/Contents
mkdir -p "$app/MacOS"
xcrun --sdk macosx swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
  "$here/ProbeMac.swift" -o "$app/MacOS/ProbeMac"
plutil -create xml1 "$app/Info.plist"
for entry in "CFBundleIdentifier ui.proto.apple-glass-probe-mac" "CFBundleExecutable ProbeMac" \
  "CFBundleName ProbeMac" "CFBundlePackageType APPL" "LSMinimumSystemVersion 26.0"; do
  plutil -insert "${entry%% *}" -string "${entry#* }" "$app/Info.plist"
done
plutil -insert NSHighResolutionCapable -bool YES "$app/Info.plist"
plutil -insert NSSupportsAutomaticTermination -bool NO "$app/Info.plist"

finish() {
  rm -f "$out"/*.done 2> /dev/null || true
  if grep -q FAILED "$out/environment.txt"; then
    grep FAILED "$out/environment.txt" >&2
    mkdir -p "$out/crashes"
    cp ~/Library/Logs/DiagnosticReports/*.ips "$out/crashes" 2> /dev/null || true
    exit 1
  fi
}

for page in $pages; do
  for scheme in light dark; do
    for backdrop in plain refraction; do
      name="$page-$scheme-$backdrop"
      rm -f "$out/$name.done"
      vid=""
      # 60 fps screen video of the real cursor pass on each page; stopped with SIGINT when the app finishes.
      if [ "$scheme" = light ] && [ "$backdrop" = refraction ]; then
        screencapture -V 420 -x "$out/$name.mov" >> "$out/video.log" 2>&1 &
        vid=$!
      fi
      "$app/MacOS/ProbeMac" -out "$out" -page "$page" -scheme "$scheme" -backdrop "$backdrop" \
        -backdropImage "$here/refraction.png" -ApplePersistenceIgnoreState YES >> "$out/log.txt" 2>&1 &
      process=$!
      ok=no
      for try in {1..840}; do
        if [ -e "$out/$name.done" ]; then ok=yes; break; fi
        if ! kill -0 $process 2> /dev/null; then break; fi
        sleep 0.5
      done
      if [ -n "$vid" ]; then
        kill -INT $vid 2> /dev/null || true
        for try in {1..16}; do
          if ! kill -0 $vid 2> /dev/null; then break; fi
          sleep 0.25
        done
        kill -9 $vid 2> /dev/null || true
        wait $vid 2> /dev/null || true
      fi
      kill -9 $process 2> /dev/null || true
      wait $process 2> /dev/null || true
      shots=$( (ls "$out/$name"-hover-*.png 2> /dev/null || true) | wc -l | tr -d ' ' )
      if [ "$ok" = yes ] && [ -s "$out/$name-rest.png" ] && [ "$shots" -gt 0 ] && [ -s "$out/$name.jsonl" ]; then
        echo "$name: recorded ($shots hover targets)" >> "$out/environment.txt"
      else
        echo "$name: FAILED" >> "$out/environment.txt"
      fi
    done
  done
done

# Quantitative summary (needs numpy + Pillow; the workflow prepares them in a venv or via ANALYZER_PYTHON).
if [ "${SKIP_ANALYZE:-0}" != 1 ]; then
  py=${ANALYZER_PYTHON:-python3}
  if "$py" -c 'import numpy, PIL' > /dev/null 2>&1; then
    "$py" "$here/fit/analyze_probe.py" "$out" >> "$out/environment.txt" 2>&1 ||
      echo "analyze_probe: FAILED" >> "$out/environment.txt"
  else
    echo "analyze_probe: skipped (numpy/Pillow missing)" >> "$out/environment.txt"
  fi
fi

finish
