import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emitFlutter } from '../src/probes/flutter.ts';
import { authoredControlledSwitchSource, authoredSource } from './fixtures/authoring-source.mjs';
import { resumedFailure, settledLedger } from './fixtures/backend-programs.ts';

const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);
const badge = () => authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge').component;
const controlledSwitch = () => authoredControlledSwitchSource().component;

test('the Flutter probe isolates public members on state.handle, lowers optional controlled inputs, and refuses uncovered constructs', () => {
  const ledger = emitFlutter(settledLedger());
  // A widget for the configuration, a State for private fields/segments, and a typed Handle for public members.
  assert.match(ledger, /class Ledger extends StatefulWidget \{/);
  assert.match(
    ledger,
    /class LedgerState extends State<Ledger> \{\nlate final LedgerHandle handle = LedgerHandle\._\(this\);/
  );
  assert.match(ledger, /class LedgerHandle \{/);
  assert.match(ledger, /ActionDispatch apply\(\) => _state\._apply\(\);/);
  // A field the view reads is set inside setState; one it does not read is assigned.
  assert.match(ledger, /setState\(\(\) \{\n_value = value;\n_count = count;\n\}\);/);
  assert.match(ledger, /\n_shadow = noted;\n_count = _count \+ 1\.0;\n/);
  assert.match(ledger, /return const ActionFailed\('not-allowed'\);/);
  // An authored helper keeps its name and its early returns.
  assert.match(
    emitFlutter(badge()),
    /List<String> _badgeStyle\(String tone\) \{\nif \(tone == 'online'\) \{/
  );

  // `ControlledSwitch` exposes `activate` (a Flutter State lifecycle method) and an optional
  // fixed-instance `active` prop paired with `activeChange`. Handle isolation keeps `State.activate()`
  // untouched while printing nullable input, `didUpdateWidget` presence checks, and `ValueChanged<bool>?`.
  const printedSwitch = emitFlutter(controlledSwitch());
  assert.match(printedSwitch, /final bool\? active;/);
  assert.match(printedSwitch, /final ValueChanged<bool>\? onActiveChange;/);
  assert.match(printedSwitch, /void didUpdateWidget\(covariant ControlledSwitch oldWidget\)/);
  assert.match(printedSwitch, /ActionDispatch activate\(\) => _state\._activate\(\);/);
  assert.doesNotMatch(printedSwitch, /\nActionDispatch activate\(\) \{\n/);

  // Dart Object members on the Handle itself remain protected.
  const ledgerIr = settledLedger();
  const objectCollision = {
    ...ledgerIr,
    projections: [{ ...ledgerIr.projections[0], name: 'hashCode' }, ledgerIr.projections[1]],
  };
  assert.throws(
    () => emitFlutter(objectCollision),
    (error) => error.code === 'host-name' && /cannot expose "hashCode"/.test(error.message)
  );

  // `controlled-toggle.proto.ts.txt` passes public-name checks (`activate` lives on the handle)
  // and now stops only at its composite `{ active: boolean }` event payload.
  assert.throws(
    () =>
      emitFlutter(authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle').component),
    (error) =>
      error.category === 'backend-missing' && /does not print a composite type/.test(error.message)
  );
  assert.throws(
    () => emitFlutter(resumedFailure()),
    (error) => error.category === 'backend-missing' && /it declares a task/.test(error.message)
  );
});

test('the printed ledger and controlled switch pass the Dart analyzer and replay traces in a Flutter widget test', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a flutter executable to run this probe.');
    return;
  }
  const dart = path.join(path.dirname(flutter), 'dart');
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-probe-flutter-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const run = (command, ...args) => {
    const result = spawnSync(command, args, { cwd: directory, encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`
    );
    return result.stdout;
  };
  await mkdir(path.join(directory, 'lib'));
  await mkdir(path.join(directory, 'test'));
  await writeFile(path.join(directory, 'lib/ledger.dart'), emitFlutter(settledLedger()));
  await writeFile(path.join(directory, 'lib/badge.dart'), emitFlutter(badge()));
  await writeFile(
    path.join(directory, 'lib/controlled_switch.dart'),
    emitFlutter(controlledSwitch())
  );
  const asset = (name) => new URL(name, import.meta.url);
  await copyFile(
    asset('../support/flutter/proto_support.dart'),
    path.join(directory, 'lib/proto_support.dart')
  );
  await copyFile(asset('./consumers/flutter/pubspec.yaml'), path.join(directory, 'pubspec.yaml'));
  await copyFile(
    asset('./consumers/flutter/ledger_test.dart.in'),
    path.join(directory, 'test/ledger_test.dart')
  );
  await writeFile(path.join(directory, 'test/ledger_trace.json'), JSON.stringify(trace));

  // The host's formatter lays the file out, and it must already be stable.
  run(dart, 'format', 'lib/ledger.dart', 'lib/badge.dart', 'lib/controlled_switch.dart');
  run(dart, 'format', '--output=none', '--set-exit-if-changed', 'lib');
  const offline = spawnSync(flutter, ['pub', 'get', '--offline'], {
    cwd: directory,
    encoding: 'utf8',
  });
  if (offline.status !== 0) run(flutter, 'pub', 'get');
  run(dart, 'analyze', '--fatal-infos');
  run(flutter, 'test', '--no-pub');
  const seen = JSON.parse(await readFile(path.join(directory, 'test/ledger_seen.json'), 'utf8'));
  assert.deepEqual(seen, trace.expected);
});
