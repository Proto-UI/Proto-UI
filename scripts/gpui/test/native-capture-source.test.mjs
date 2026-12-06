import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Privacy boundary guard for macOS native capture (must stay current-process only).
const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const native = 'native/gpui/crates/proto-ui-gpui/';
const capture = read(`${native}tests/support/native_capture.rs`);
const runner = read(`${native}tests/accesskit_macos.rs`);

test('capture queries only current-process content without desktop-wide ScreenCaptureKit APIs', () => {
  assert.match(capture, /getCurrentProcessShareableContentWithCompletionHandler/);
  assert.doesNotMatch(
    capture,
    /getShareableContentWithCompletionHandler|getShareableContentExcludingDesktopWindows|CGWindowListCreateImage|CGRequestScreenCaptureAccess|captureImageInRect/
  );
  assert.doesNotMatch(runner, /render_to_image\(\)/);
});

test('asynchronous ScreenCaptureKit callbacks do not perform filesystem writes', () => {
  const callbacks = capture.slice(
    capture.indexOf('unsafe fn start'),
    capture.indexOf('pub async fn capture')
  );
  assert.doesNotMatch(callbacks, /OpenOptions|write_all|std::fs::|File::/);
});
