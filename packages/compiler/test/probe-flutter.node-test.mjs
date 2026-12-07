import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emitFlutter } from '../src/probes/flutter.ts';
import {
  authoredContextSource,
  authoredControlledSwitchSource,
  authoredCreatedSource,
  authoredFlutterCompositeSource,
  authoredKeyedTaskSource,
  authoredSource,
  authoredSyncRetirementSource,
  authoredTaskPolicySource,
} from './fixtures/authoring-source.mjs';
import { orderedSignalLedger, resumedFailure, settledLedger } from './fixtures/backend-programs.ts';

const { copyFile, mkdir, mkdtemp, readFile, writeFile } = fsPromises;
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);
const badge = () => authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge').component;
const controlledSwitch = () => authoredControlledSwitchSource().component;
const controlledToggle = () =>
  authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle').component;
const compositeProbe = () => authoredFlutterCompositeSource().component;
const levelOwner = () => authoredContextSource().component;
const syncTree = () => authoredSyncRetirementSource().component;
const synchronousCreated = () => authoredCreatedSource().component;
const policyReader = () => authoredTaskPolicySource().component;
const keyedTaskOwner = () => authoredKeyedTaskSource().component;
const asyncTabsOwner = () =>
  authoredSource('context-owned-async-tabs.proto.ts.txt', 'AsyncTabsOwner').component;

const testBindings = {
  'fixture.load-keyed-item': { import: 'test_externs.dart', name: 'loadKeyedItem' },
  'authoring.load-tab': { import: 'test_externs.dart', name: 'loadTab' },
};

const span = { file: 'packages/compiler/test/probe-flutter.node-test.mjs', start: 0, end: 0 };

function blockedActionProbe() {
  return {
    version: 5,
    id: 'blocked-action-probe',
    name: 'BlockedActionProbe',
    source: span,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [{ id: 'allow', name: 'allow', type: 'bool', source: span }],
    consumes: [],
    provides: [],
    fields: [
      {
        kind: 'state',
        binding: { id: 'label', name: 'label', type: 'text', source: span },
        init: 'initLabel',
      },
    ],
    signals: [{ id: 'noted', name: 'noted', type: 'text', source: span }],
    tasks: [],
    created: [],
    projections: [{ name: 'label', fn: 'readLabel' }],
    actions: [{ name: 'step', fn: 'stepAction' }],
    behaviors: [
      {
        binding: { id: 'initLabel', name: 'initLabel', type: 'text', source: span },
        phase: 'init',
        params: [],
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: 'start' }, source: span },
          },
        ],
      },
      {
        binding: { id: 'readLabel', name: 'readLabel', type: 'text', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['label'],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'state', id: 'label' }, source: span },
          },
        ],
      },
      {
        binding: { id: 'helperEmit', name: 'helperEmit', type: 'unit', source: span },
        phase: 'action',
        params: [{ id: 'tag', name: 'tag', type: 'text', source: span }],
        dependencies: ['allow'],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [
              { kind: 'emit', target: 'noted', value: { kind: 'local', id: 'tag' }, source: span },
            ],
            end: {
              kind: 'branch',
              condition: { kind: 'prop', id: 'allow' },
              yes: { block: 'ok', args: [] },
              no: { block: 'bad', args: [] },
              source: span,
            },
          },
          { id: 'ok', params: [], instructions: [], end: { kind: 'return', source: span } },
          {
            id: 'bad',
            params: [],
            instructions: [],
            end: { kind: 'fail', reason: 'helper-blocked', source: span },
          },
        ],
      },
      {
        binding: { id: 'stepAction', name: 'stepAction', type: 'unit', source: span },
        phase: 'action',
        params: [{ id: 'next', name: 'next', type: 'text', source: span }],
        dependencies: ['allow'],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [
              {
                kind: 'write',
                target: 'label',
                value: { kind: 'text', value: 'staging' },
                source: span,
              },
              {
                kind: 'invoke',
                fn: 'helperEmit',
                args: [{ kind: 'local', id: 'next' }],
                source: span,
              },
              {
                kind: 'write',
                target: 'label',
                value: { kind: 'local', id: 'next' },
                source: span,
              },
            ],
            end: { kind: 'return', source: span },
          },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readLabel', source: span }],
      source: span,
    },
  };
}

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

test('the Flutter probe lowers composite data, ChildView composition, nominal Context, created hooks, and owned async tasks', () => {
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
  assert.doesNotMatch(printedComposite, /\bdefault:/);

  // Stateless component over `Presence<Record>` without actions, styles, Context, or tasks omits `proto_support.dart`.
  const stateless = emitFlutter(statelessRecordSummary());
  assert.doesNotMatch(stateless, /proto_support\.dart/);
  assert.match(stateless, /final StatelessRecordSummaryData0\? entry;/);

  // Nominal Context + ChildView composition (`LevelOwner` + `LevelReader` and multi-level `SyncTree`).
  const printedContext = emitFlutter(levelOwner());
  assert.match(
    printedContext,
    /const OTHER = ProtoContextKey<LevelOwnerContext0, String>\('level',/
  );
  assert.match(
    printedContext,
    /const LEVEL = ProtoContextKey<LevelOwnerContext1, String>\('level',/
  );
  assert.match(printedContext, /LevelReader\(key: ValueKey<String>\('stable'\)\)/);
  assert.match(printedContext, /LEVEL\.readOnce\(context,/);
  assert.match(printedContext, /LEVEL\.depend\(context,/);

  const printedSyncTree = emitFlutter(syncTree());
  assert.match(printedSyncTree, /class SyncTree extends StatefulWidget \{/);
  assert.match(printedSyncTree, /class SyncBranch extends StatefulWidget \{/);
  assert.match(printedSyncTree, /class SyncLeaf extends StatefulWidget \{/);
  assert.match(
    printedSyncTree,
    /SyncBranch\(key: ValueKey<String>\(widget\.first\), id: widget\.first\)/
  );

  // `created` hook runs once in `didChangeDependencies` and ordered post-commit effects use `sendSignals`.
  const printedCreated = emitFlutter(synchronousCreated());
  assert.match(
    printedCreated,
    /if \(!_created\) \{\n_created = true;\nobserveNativeAction\(_boot\(\)\);\nobserveNativeAction\(_settle\(\)\);\n\}/
  );
  const printedOrdered = emitFlutter(orderedSignalLedger());
  assert.match(printedOrdered, /return sendSignals\(this, \[/);
  const printedBlocked = emitFlutter(blockedActionProbe());
  assert.match(printedBlocked, /String\? _helperEmit\(/);

  // Reached externs require explicit Flutter host bindings; once bound, tasks lower to `OwnedTaskGroup` + `Future.sync`.
  assert.throws(
    () => emitFlutter(resumedFailure()),
    (error) =>
      error.code === 'extern-unbound' &&
      error.category === 'extern-unbound' &&
      /fixture\.load-keyed-item/.test(error.message)
  );
  const printedFailure = emitFlutter(resumedFailure(), { bindings: testBindings });
  assert.match(printedFailure, /import 'dart:async';/);
  assert.match(printedFailure, /import 'test_externs\.dart' as \$ext0;/);
  assert.match(printedFailure, /OwnedTaskGroup<void>\(this, TaskPolicy\.serial\)/);
  assert.match(printedFailure, /TaskStepWait<void, String>/);
  assert.match(printedFailure, /return const TaskStepFailed\('document-changed'\);/);

  const voidExtern = resumedFailure();
  voidExtern.externs[0].binding.type = 'unit';
  const voidTask = voidExtern.behaviors.find((behavior) => behavior.phase === 'task');
  const voidResume = voidTask.blocks.find((block) => block.id === 'resume');
  voidResume.params[0].type = 'unit';
  voidResume.instructions = [];
  voidResume.end = { kind: 'return', source: voidResume.end.source };
  const printedVoidExtern = emitFlutter(voidExtern, { bindings: testBindings });
  assert.match(printedVoidExtern, /TaskStepWait<void, Null>/);
  assert.match(
    printedVoidExtern,
    /Future<void>\.sync\(\(\) => \$ext0\.\w+\(.*\)\)\.then<Null>\(\(_\) => null\)/
  );
  assert.doesNotMatch(printedVoidExtern, /=>\s*\{/);

  const printedTabs = emitFlutter(asyncTabsOwner(), { bindings: testBindings });
  assert.match(
    printedTabs,
    /const TAB_SELECTION = ProtoContextKey<AsyncTabsOwnerContext0, AsyncTabsOwnerData0>/
  );
  assert.match(printedTabs, /OwnedTaskGroup<void>\(this, TaskPolicy\.latest\)/);
  assert.match(printedTabs, /AsyncTabPanel\(key: ValueKey<String>\('panel'\)\)/);

  // Child parent topology across distinct host element parents is rejected cleanly.
  const treeIr = syncTree();
  const splitParentTree = {
    ...treeIr,
    view: {
      ...treeIr.view,
      children: [
        { kind: 'element', tag: 'div', children: [treeIr.view.children[0]], source: span },
        { kind: 'element', tag: 'div', children: [treeIr.view.children[1]], source: span },
      ],
    },
  };
  assert.throws(
    () => emitFlutter(splitParentTree),
    (error) => error.code === 'child-parent-topology'
  );

  for (const names of [
    ['FooState', 'Foo', 'Other'],
    ['Foo', 'FooState', 'Other'],
  ]) {
    const collision = syncTree();
    collision.name = names[0];
    collision.components[0].name = names[1];
    collision.components[1].name = names[2];
    assert.throws(
      () => emitFlutter(collision),
      (error) =>
        error.code === 'host-name' &&
        /FooState.*already uses this top-level Dart name|already uses this top-level Dart name.*FooState/.test(
          error.message
        ),
      `generated State/Handle names must collide independently of component order: ${names.join(', ')}`
    );
  }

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

  // Nested `Presence<Presence<T>>` and root pointer connections remain cleanly rejected.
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

  const connectedLedger = {
    ...ledgerIr,
    connections: [{ event: 'pointer.down', fn: 'guarded', source: span }],
  };
  assert.throws(
    () => emitFlutter(connectedLedger),
    (error) => error.category === 'backend-missing' && /connects pointer events/.test(error.message)
  );
});

test('the printed Flutter widgets, Context scopes, child trees, and async tasks pass the Dart analyzer and Flutter widget tests', async (t) => {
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
  const emittedFiles = [
    ['lib/ledger.dart', emitFlutter(settledLedger())],
    ['lib/ordered_ledger.dart', emitFlutter(orderedSignalLedger())],
    ['lib/badge.dart', emitFlutter(badge())],
    ['lib/controlled_switch.dart', emitFlutter(controlledSwitch())],
    ['lib/controlled_toggle.dart', emitFlutter(controlledToggle())],
    ['lib/composite_probe.dart', emitFlutter(compositeProbe())],
    ['lib/stateless_record_summary.dart', emitFlutter(statelessRecordSummary())],
    ['lib/blocked_action_probe.dart', emitFlutter(blockedActionProbe())],
    ['lib/level_owner.dart', emitFlutter(levelOwner())],
    ['lib/sync_tree.dart', emitFlutter(syncTree())],
    ['lib/synchronous_created.dart', emitFlutter(synchronousCreated())],
    ['lib/policy_reader.dart', emitFlutter(policyReader(), { bindings: testBindings })],
    ['lib/keyed_task_owner.dart', emitFlutter(keyedTaskOwner(), { bindings: testBindings })],
    ['lib/failure_reader.dart', emitFlutter(resumedFailure(), { bindings: testBindings })],
    ['lib/async_tabs_owner.dart', emitFlutter(asyncTabsOwner(), { bindings: testBindings })],
  ];
  for (const [file, code] of emittedFiles) {
    await writeFile(path.join(directory, file), code);
  }
  const asset = (name) => new URL(name, import.meta.url);
  await copyFile(
    asset('../support/flutter/proto_support.dart'),
    path.join(directory, 'lib/proto_support.dart')
  );
  await copyFile(
    asset('./consumers/flutter/test_externs.dart.in'),
    path.join(directory, 'lib/test_externs.dart')
  );
  await copyFile(asset('./consumers/flutter/pubspec.yaml'), path.join(directory, 'pubspec.yaml'));
  await copyFile(
    asset('./consumers/flutter/ledger_test.dart.in'),
    path.join(directory, 'test/ledger_test.dart')
  );
  await writeFile(path.join(directory, 'test/ledger_trace.json'), JSON.stringify(trace));

  // The host's formatter lays the files out, and they must already be stable.
  run(dart, 'format', 'lib', 'test');
  run(dart, 'format', '--output=none', '--set-exit-if-changed', 'lib', 'test');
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
