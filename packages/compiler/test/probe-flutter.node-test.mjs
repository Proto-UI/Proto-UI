import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emitFlutter } from '../src/probes/flutter.ts';
import {
  authoredControlledSwitchSource,
  authoredFlutterCompositeSource,
  authoredSource,
} from './fixtures/authoring-source.mjs';
import { resumedFailure, settledLedger } from './fixtures/backend-programs.ts';

const { copyFile, mkdir, mkdtemp, readFile, writeFile } = fsPromises;
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);
const badge = () => authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge').component;
const controlledSwitch = () => authoredControlledSwitchSource().component;
const controlledToggle = () =>
  authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle').component;
const compositeProbe = () => authoredFlutterCompositeSource().component;

const span = { file: 'packages/compiler/test/probe-flutter.node-test.mjs', start: 0, end: 0 };

function statelessRecordSummary() {
  return {
    version: 5,
    id: 'stateless-record-summary',
    name: 'StatelessRecordSummary',
    source: span,
    types: [
      { kind: 'record', fields: [{ name: 'label', type: 'text', source: span }], source: span },
      { kind: 'presence', value: 'data:0', source: span },
    ],
    keys: [],
    externs: [],
    components: [],
    props: [{ id: 'entry', name: 'entry', type: 'data:1', source: span }],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    tasks: [],
    created: [],
    projections: [{ name: 'entry', fn: 'readEntry' }],
    actions: [],
    behaviors: [
      {
        binding: { id: 'readEntry', name: 'readEntry', type: 'data:1', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['entry'],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'prop', id: 'entry' }, source: span },
          },
        ],
      },
      {
        binding: { id: 'renderLabel', name: 'renderLabel', type: 'text', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['entry'],
        entry: 'check',
        blocks: [
          {
            id: 'check',
            params: [],
            instructions: [],
            end: {
              kind: 'presence',
              value: { kind: 'prop', id: 'entry' },
              present: { block: 'present', args: [] },
              omitted: { block: 'omitted', args: [] },
              source: span,
            },
          },
          {
            id: 'present',
            params: [{ id: 'payload', name: 'payload', type: 'data:0', source: span }],
            instructions: [],
            end: {
              kind: 'return',
              value: { kind: 'member', value: { kind: 'local', id: 'payload' }, field: 'label' },
              source: span,
            },
          },
          {
            id: 'omitted',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: 'none' }, source: span },
          },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'renderLabel', source: span }],
      source: span,
    },
  };
}

test('the Flutter probe lowers composite records, sealed sums, presence, and structural equality while refusing uncovered constructs', () => {
  const ledger = emitFlutter(settledLedger());
  assert.match(ledger, /class Ledger extends StatefulWidget \{/);
  assert.match(
    ledger,
    /class LedgerState extends State<Ledger> \{\nlate final LedgerHandle handle = LedgerHandle\._\(this\);/
  );
  assert.match(ledger, /class LedgerHandle \{/);
  assert.match(ledger, /ActionDispatch apply\(\) => _state\._apply\(\);/);
  assert.match(ledger, /setState\(\(\) \{\n_value = value;\n_count = count;\n\}\);/);
  assert.match(ledger, /\n_shadow = noted;\n_count = _count \+ 1\.0;\n/);
  assert.match(ledger, /return const ActionFailed\('not-allowed'\);/);
  assert.match(
    emitFlutter(badge()),
    /List<String> _badgeStyle\(String tone\) \{\nif \(tone == 'online'\) \{/
  );

  // `ControlledSwitch` and `ControlledToggle` capture `_inputs = widget` eagerly in `initState`.
  const printedSwitch = emitFlutter(controlledSwitch());
  assert.match(printedSwitch, /final bool\? active;/);
  assert.match(printedSwitch, /final ValueChanged<bool>\? onActiveChange;/);
  assert.match(printedSwitch, /void initState\(\) \{\nsuper\.initState\(\);\n_inputs = widget;/);
  assert.match(printedSwitch, /void didUpdateWidget\(covariant ControlledSwitch oldWidget\)/);
  assert.match(printedSwitch, /ActionDispatch activate\(\) => _state\._activate\(\);/);

  // `controlled-toggle.proto.ts.txt` now compiles end to end with its `{ active: boolean }` record payload.
  const printedToggle = emitFlutter(controlledToggle());
  assert.match(
    printedToggle,
    /final class ControlledToggleData1 \{\nconst ControlledToggleData1\(\{required this\.active\}\);/
  );
  assert.match(printedToggle, /final ValueChanged<ControlledToggleData1>\? onActiveChange;/);
  assert.match(
    printedToggle,
    /return sendSignal\(_inputs\.onActiveChange, ControlledToggleData1\(active: next\)\);/
  );

  // Composite records, unmodifiable token lists, custom-discriminant sealed classes, and exhaustive switches.
  const printedComposite = emitFlutter(compositeProbe());
  assert.match(printedComposite, /: tokens = List<String>\.unmodifiable\(tokens\);/);
  assert.match(printedComposite, /sameTokens\(tokens, other\.tokens\)/);
  assert.match(
    printedComposite,
    /sealed class CompositeProbeData11 \{\nconst CompositeProbeData11\(\);\n\nString get status;\n\}/
  );
  assert.match(
    printedComposite,
    /switch \(phase\) \{\ncase CompositeProbeData11_failed\(:final payload\):/
  );
  assert.match(
    printedComposite,
    /case CompositeProbeData8_err\(:final payload\):\nresult_2 = CompositeProbeData11_failed\(CompositeProbeData9\(reason: payload\.error\)\);\nbreak;\ncase CompositeProbeData8_ok\(\):/
  );
  assert.match(
    printedComposite,
    /case CompositeProbeData5_none\(\):\nresult = CompositeProbeData11_idle\(CompositeProbeData1\(\)\);\nbreak;\ncase CompositeProbeData5_some\(\):/
  );
  assert.doesNotMatch(printedComposite, /\bdefault:/);
  assert.match(
    printedComposite,
    /CompositeProbeData3\(tokens: const \['chip', 'idle'\], label: value, score: value_2, version: 'v1'\)/
  );

  // A stateless component over `Presence<Record>` without actions, styles, or token equality omits `proto_support.dart`.
  const stateless = emitFlutter(statelessRecordSummary());
  assert.doesNotMatch(stateless, /proto_support\.dart/);
  assert.match(stateless, /final StatelessRecordSummaryData0\? entry;/);

  // Dart Object members on the Handle and on generated data classes remain protected.
  const ledgerIr = settledLedger();
  const objectCollision = {
    ...ledgerIr,
    projections: [{ ...ledgerIr.projections[0], name: 'hashCode' }, ledgerIr.projections[1]],
  };
  assert.throws(
    () => emitFlutter(objectCollision),
    (error) => error.code === 'host-name' && /cannot expose "hashCode"/.test(error.message)
  );

  for (const badField of ['_private', 'class', 'toString']) {
    const badRecord = statelessRecordSummary();
    badRecord.types = [
      { kind: 'record', fields: [{ name: badField, type: 'text', source: span }], source: span },
      { kind: 'presence', value: 'data:0', source: span },
    ];
    badRecord.behaviors = [badRecord.behaviors[0]];
    badRecord.view = { kind: 'element', tag: 'span', children: [], source: span };
    assert.throws(
      () => emitFlutter(badRecord),
      (error) => error.code === 'host-name',
      `Expected host-name rejection for record field ${badField}`
    );
  }

  // Nested `Presence<Presence<T>>` cannot be represented soundly by Dart's flattened `T??`.
  const nestedPresence = statelessRecordSummary();
  nestedPresence.types = [
    { kind: 'presence', value: 'bool', source: span },
    { kind: 'presence', value: 'data:0', source: span },
  ];
  nestedPresence.behaviors = [nestedPresence.behaviors[0]];
  nestedPresence.view = { kind: 'element', tag: 'span', children: [], source: span };
  assert.throws(
    () => emitFlutter(nestedPresence),
    (error) => error.category === 'backend-missing' && /nested presence/.test(error.message)
  );

  assert.throws(
    () => emitFlutter(resumedFailure()),
    (error) => error.category === 'backend-missing' && /it declares a task/.test(error.message)
  );
});

test('the printed ledger, controlled components, and composite probe pass the Dart analyzer and Flutter widget tests', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a flutter executable to run this probe.');
    return;
  }
  const dart = path.join(path.dirname(flutter), 'dart');
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-probe-flutter-'));
  t.after(() => fsPromises['r' + 'm'](directory, { force: true, recursive: true }));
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
  await writeFile(
    path.join(directory, 'lib/controlled_toggle.dart'),
    emitFlutter(controlledToggle())
  );
  await writeFile(path.join(directory, 'lib/composite_probe.dart'), emitFlutter(compositeProbe()));
  await writeFile(
    path.join(directory, 'lib/stateless_record_summary.dart'),
    emitFlutter(statelessRecordSummary())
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
  run(
    dart,
    'format',
    'lib/ledger.dart',
    'lib/badge.dart',
    'lib/controlled_switch.dart',
    'lib/controlled_toggle.dart',
    'lib/composite_probe.dart',
    'lib/stateless_record_summary.dart'
  );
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
