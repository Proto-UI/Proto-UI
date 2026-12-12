import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { inputFields, walkStmts } from '../src/ir.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { settledLedger } from './fixtures/backend-programs.ts';
import { capturedPair } from './fixtures/native-semantics.ts';
import { authoredControlledSwitchSource, authoredSource } from './fixtures/authoring-source.mjs';
import {
  flutterTaskProbe,
  flutterTransactionProbe,
  flutterDelayProbe,
  flutterFocusProbe,
  flutterRecordObserverProbe,
  flutterLocalCounter,
  flutterLifecycleProbe,
  flutterListBoundaryProbe,
  flutterPresenceProbe,
  flutterViewTaskProbe,
  flutterGlobalPointerProbe,
} from './fixtures/flutter-segment-programs.ts';

const bindings = {
  'fixture.flutter-read': { import: 'segment_externs.dart', name: 'readValue' },
  'fixture.capture-step': { import: 'segment_externs.dart', name: 'loadNextItem' },
  'fixture.flutter-list': { import: 'segment_externs.dart', name: 'readList' },
};
function authoredBoundary(name) {
  const result = authoredSource(
    new URL('./fixtures/authoring-flutter-boundaries/boundaries.proto.ts.txt', import.meta.url),
    name,
    name
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
const programs = () =>
  new Map([
    ['ledger', settledLedger()],
    ['transaction', flutterTransactionProbe()],
    ['latest', flutterTaskProbe('latest')],
    ['serial', flutterTaskProbe('serial')],
    ['parallel', flutterTaskProbe('parallel')],
    ['captured_pair', capturedPair()],
    ['delay', flutterDelayProbe()],
    ['focus', flutterFocusProbe()],
    ['record_observer', flutterRecordObserverProbe()],
    ['local_counter', flutterLocalCounter()],
    ['lifecycle', flutterLifecycleProbe()],
    ['list_boundary', flutterListBoundaryProbe()],
    ['presence', flutterPresenceProbe()],
    ['view_tasks', flutterViewTaskProbe()],
    ['global_pointer', flutterGlobalPointerProbe()],
    ['controlled_switch', authoredControlledSwitchSource().component],
    ['cleanup_owner', authoredBoundary('CleanupOwner')],
    ['controlled_number', authoredBoundary('ControlledNumber')],
    ['state_editor', authoredBoundary('StateEditor')],
    ['scoped_effects', authoredBoundary('ScopedEffects')],
  ]);

test('Flutter accepts shared action/task commits and uses the shared suspension storage plan', () => {
  for (const [name, program] of programs()) {
    const unit = analyzeComponent(program, 'flutter');
    const dart = emitFlutter(program, { bindings });
    assert.match(dart, /class \w+ extends StatefulWidget/);
    for (const behavior of unit.ir.behaviors) {
      if (behavior.phase !== 'task') continue;
      const plan = unit.bodies.get(unit.ir.id).behaviors.get(behavior.binding.id).task;
      walkStmts(behavior.body, (statement) => {
        if (statement.kind !== 'commit') return;
        assert.ok(plan.publicationIndex.has(statement), `${name} must consume realized commits`);
      });
    }
    assert.doesNotMatch(dart, /List<.*(?:Effect|Signal)|\$effects|\$dirty/);
  }
  const local = flutterLocalCounter();
  assert.equal(analyzeComponent(local, 'flutter').bodies.get(local.id).localOnly, true);
  assert.doesNotMatch(emitFlutter(local), /proto_support|ProtoAction|OwnedTask|Handle|owner/);
  const viewOwned = flutterTaskProbe('latest');
  viewOwned.tasks[0].lifetime = 'view';
  assert.doesNotThrow(() => emitFlutter(viewOwned, { bindings }));
  const folded = flutterLocalCounter();
  folded.behaviors.find((behavior) => behavior.binding.id === 'caption').body = [
    {
      kind: 'return',
      source: folded.source,
      value: {
        kind: 'capOp',
        cap: 'text',
        op: 'fold',
        args: [{ kind: 'lit', value: { kind: 'text', value: 'É' } }],
      },
    },
  ];
  assert.throws(
    () => emitFlutter(folded),
    (error) => error.code === 'host-lowering' && /NFKD/.test(error.message)
  );
});

test('Flutter accepts nullary keys and rejects unavailable portable keyboard facts', () => {
  for (const event of ['key.down', 'key.up']) {
    const program = flutterLocalCounter();
    program.connections[0].event = event;
    assert.doesNotThrow(() => emitFlutter(program));
    program.types = [
      {
        kind: 'record',
        fields: Object.entries(inputFields(event)).map(([name, type]) => ({
          name,
          type,
          source: program.source,
        })),
        source: program.source,
      },
    ];
    program.connections[0].payload = 'data:0';
    program.behaviors.find((behavior) => behavior.binding.id === 'increment').params = [
      {
        id: 'keyEvent',
        name: 'keyEvent',
        type: 'data:0',
        source: program.source,
      },
    ];
    assert.throws(
      () => emitFlutter(program),
      (error) => error.code === 'host-lowering' && /portable key and code/.test(error.message)
    );
  }
});

test('Flutter executes atomic actions, owned tasks, observers and native outcomes in the real SDK', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to run the real Flutter SDK consumer.');
    return;
  }
  const retained = process.env.PROTO_UI_FLUTTER_CONSUMER_DIR;
  const directory =
    process.env.PUI_FLUTTER_SEGMENT_DIR ??
    (await mkdtemp(path.join(retained || tmpdir(), 'proto-flutter-segments-')));
  if (!retained && !process.env.PUI_FLUTTER_SEGMENT_DIR) {
    t.after(() => rm(directory, { recursive: true, force: true }));
  }
  await mkdir(path.join(directory, 'lib'), { recursive: true });
  await mkdir(path.join(directory, 'test'), { recursive: true });
  await copyFile(
    new URL('./consumers/flutter/pubspec.yaml', import.meta.url),
    path.join(directory, 'pubspec.yaml')
  );
  for (const file of ['proto_support.dart', 'proto_async.dart']) {
    await copyFile(
      new URL(`../support/flutter/${file}`, import.meta.url),
      path.join(directory, 'lib', file)
    );
  }
  for (const [name, program] of programs()) {
    await writeFile(
      path.join(directory, 'lib', `${name}.dart`),
      emitFlutter(program, { bindings })
    );
  }
  await copyFile(
    new URL('./consumers/flutter/segment_externs.dart.in', import.meta.url),
    path.join(directory, 'lib/segment_externs.dart')
  );
  await copyFile(
    new URL('./consumers/flutter/segments_test.dart.in', import.meta.url),
    path.join(directory, 'test/segments_test.dart')
  );
  await copyFile(
    new URL('./fixtures/ledger-trace.json', import.meta.url),
    path.join(directory, 'test/ledger-trace.json')
  );
  const environment = { ...process.env, BOT: 'true', CI: 'true' };
  const run = (command, args) => {
    const result = spawnSync(command, args, {
      cwd: directory,
      env: environment,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };
  const dart = path.join(path.dirname(flutter), 'dart');
  run(flutter, ['--suppress-analytics', 'pub', 'get']);
  run(dart, ['format', 'lib', 'test']);
  const analysis = spawnSync(dart, ['analyze', '--format=machine', '--fatal-infos'], {
    cwd: directory,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(analysis.error);
  const diagnostics = (analysis.stdout + analysis.stderr).trim().split('\n').filter(Boolean);
  const unexpected = [];
  for (const diagnostic of diagnostics) {
    // Flutter 3.50 retains the public Material library but asks consumers to move
    // to a separate package. Keep this SDK-independent consumer on Flutter's
    // existing API; only that import's migration hint is permitted.
    const migration = diagnostic.match(
      /^INFO\|HINT\|DEPRECATED_MEMBER_USE\|([^|]+)\|(\d+)\|1\|\d+\|'package:flutter\/material\.dart' is deprecated and shouldn't be used\. Use package:material_ui\/material_ui\.dart instead\./
    );
    const sourceLine = migration
      ? (await readFile(migration[1], 'utf8')).split('\n')[Number(migration[2]) - 1]
      : '';
    if (sourceLine?.startsWith("import 'package:flutter/material.dart'")) {
      t.diagnostic(diagnostic);
    } else {
      unexpected.push(diagnostic);
    }
  }
  assert.ok(analysis.status === 0 || analysis.status === 1, analysis.stdout + analysis.stderr);
  assert.deepEqual(unexpected, [], unexpected.join('\n'));
  t.diagnostic(
    run(flutter, [
      '--suppress-analytics',
      'test',
      '--no-pub',
      '--reporter',
      'expanded',
      'test/segments_test.dart',
    ])
  );
});
