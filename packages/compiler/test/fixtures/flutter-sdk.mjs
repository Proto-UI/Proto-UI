/** A throwaway Flutter package with the support library, for tests that need the real SDK. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const flutter = process.env.PUI_FLUTTER;

export const sdk = (t) => {
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a Flutter executable for native SDK verification.');
    return undefined;
  }
  const retained = process.env.PROTO_UI_FLUTTER_CONSUMER_DIR;
  const dir = mkdtempSync(path.join(retained || os.tmpdir(), 'proto-flutter-native-'));
  if (!retained) t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'lib'));
  mkdirSync(path.join(dir, 'test'));
  copyFileSync(
    new URL('../consumers/flutter/pubspec.yaml', import.meta.url),
    path.join(dir, 'pubspec.yaml')
  );
  for (const file of [
    'proto_support.dart',
    'proto_async.dart',
    'proto_overlay.dart',
    'proto_scroll.dart',
    'proto_text.dart',
    'proto_number.dart',
  ])
    copyFileSync(
      new URL(`../../support/flutter/${file}`, import.meta.url),
      path.join(dir, 'lib', file)
    );
  const run = (command, args) =>
    spawnSync(command, args, {
      cwd: dir,
      env: { ...process.env, BOT: 'true', CI: 'true' },
      encoding: 'utf8',
    });
  const ok = (command, args) => {
    const result = run(command, args);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };
  ok(flutter, ['--suppress-analytics', 'pub', 'get']);
  return { dir, run, ok, dart: path.join(path.dirname(flutter), 'dart') };
};
