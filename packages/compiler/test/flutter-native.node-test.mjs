// The native Flutter cohort is printed from the Dart syntax tree alone. With the SDK, every native
// golden is `dart format` output and `dart analyze` clean, and native widgets behave as the old
// emitter's widgets for the same programs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { readBaseline } from './golden/archive.mjs';

const baseline = readBaseline();
const programs = [...baseline]
  .filter(([name]) => name.endsWith('/ir.json.golden'))
  .map(([name, text]) => [name.slice(0, -'/ir.json.golden'.length), JSON.parse(text)]);
const program = (id) => programs.find(([name]) => name === id)[1];
/** Programs the native predicate admits; loaded late so the first test can guard its imports. */
async function cohort() {
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  return programs.filter(([, ir]) => {
    try {
      return supportsDartModule(analyzeComponent(ir, 'flutter'));
    } catch {
      return false;
    }
  });
}

test('programs in the native Flutter cohort print without the old emitter or CodeWriter', async (t) => {
  const legacy = new URL('../src/emit/flutter.ts', import.meta.url).href;
  const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
  const target = new URL('../src/targets/flutter.ts', import.meta.url).href;
  let targetWired = false;
  const trap = (name, body) =>
    'data:text/javascript,' +
    encodeURIComponent(
      `export let calls = 0;\n${body.replace('TRAP', `calls++; throw new Error('unexpected ${name}');`)}`
    );
  const shims = new Map([
    [legacy, trap('legacy Flutter emission', 'export function emitFlutterModule() { TRAP }')],
    [
      writer,
      trap(
        'CodeWriter',
        `export * from ${JSON.stringify(`${writer}?real`)};\nexport class CodeWriter { constructor() { TRAP } }`
      ),
    ],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const shim = shims.get(result.url);
      if (shim && ![...shims.values()].includes(context.parentURL)) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      if (result.url === `${writer}?real`) return { ...result, url: writer, shortCircuit: true };
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const old = await import(legacy);
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  assert.ok(targetWired, 'the guard intercepts the Flutter target import');
  const native = await cohort();
  assert.ok(native.length > 100, `${native.length} native programs`);
  const nativeIds = new Set(native.map(([name]) => name));
  for (const expected of [
    'ir/backend-programs/passiveSelection',
    'virtual/middle-end/Panel-16ec5bf1',
    'ir/backend-programs/dynamicSelection',
    'override/listener-errors-web/ListenerErrors-3e43d386',
    'source/authoring-flutter-boundaries/boundaries.ScopedEffects',
    'source/authoring-flutter-boundaries/boundaries.ControlledNumber',
    'virtual/producer/Panel-0dd2bb6a',
    'virtual/react-ast/Lifecycle-9709b1af',
    'override/producer-fail-closed/Panel-60e95c14',
    'source/authoring-flutter-boundaries/boundaries.CleanupOwner',
    'ir/backend-programs/lifecycleCounter',
  ]) {
    assert.ok(nativeIds.has(expected), `${expected} should take the native Flutter path`);
  }
  for (const [name, ir] of native) {
    try {
      assert.match(emitFlutter(ir), new RegExp(`^class ${ir.name} extends`, 'm'), name);
    } catch (error) {
      // A name Flutter cannot expose is rejected by the native host itself.
      assert.equal(error.code, 'host-name', `${name}: ${error.message}`);
    }
    assert.equal(old.calls, 0, `${name} reached the old emitter`);
  }
  // Control: a program outside the cohort still takes the old emitter, so the trap is live.
  const outside = programs.find(([, ir]) =>
    ir.connections?.some((c) => c.event !== 'press.commit')
  )[1];
  assert.throws(() => emitFlutter(outside), /unexpected legacy Flutter emission/);
  assert.equal(old.calls, 1);
  // Control: a union whose cases carry one field name needs a switch expression to read it, so
  // declaring one moves a native program out of the cohort; distinct names keep it in.
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  const nested = program('source/authoring-flutter-composite/nested-tagged.NestedTaggedProbe');
  const withUnion = (payload) => {
    const ir = structuredClone(nested);
    const [a, b] = ir.types[2].cases;
    ir.types.push({
      ...ir.types[2],
      cases: [
        { ...a, payload: 'data:0' },
        { ...b, payload },
      ],
    });
    return supportsDartModule(analyzeComponent(ir, 'flutter'));
  };
  assert.deepEqual([withUnion('data:1'), withUnion('data:0')], [true, false]);
  t.diagnostic(`${native.length} programs take the native Flutter path`);
});

const flutter = process.env.PUI_FLUTTER;
const sdk = (t) => {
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
    new URL('./consumers/flutter/pubspec.yaml', import.meta.url),
    path.join(dir, 'pubspec.yaml')
  );
  for (const file of ['proto_support.dart', 'proto_async.dart'])
    copyFileSync(
      new URL(`../support/flutter/${file}`, import.meta.url),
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

test('every native Flutter golden is dart format output and dart analyze clean', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const native = await cohort();
  const files = [];
  for (const [name] of native) {
    const text = baseline.get(`${name}/flutter.dart.golden`);
    if (!text) continue; // rejected by name
    const file = `lib/g${files.length}.dart`;
    writeFileSync(path.join(env.dir, file), text);
    files.push(file);
  }
  // Control: an old-emitter golden is not format-stable, so the check can fail.
  const [legacyName] =
    programs.find(
      ([name]) => !native.some(([n]) => n === name) && baseline.has(`${name}/flutter.dart.golden`)
    ) ?? [];
  mkdirSync(path.join(env.dir, 'control'));
  writeFileSync(
    path.join(env.dir, 'control/legacy.dart'),
    baseline.get(`${legacyName}/flutter.dart.golden`)
  );
  const format = (paths) =>
    env.run(env.dart, [
      'format',
      '--language-version=latest',
      '--output=none',
      '--set-exit-if-changed',
      ...paths,
    ]);
  const checked = format(files);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.notEqual(
    format(['control/legacy.dart']).status,
    0,
    `${legacyName} unexpectedly formatted`
  );
  env.ok(env.dart, ['analyze', '--fatal-infos', ...files]);
  t.diagnostic(`${files.length} native Flutter goldens are format-stable and analyze clean`);
});

test('native Flutter widgets render, commit, fail and dispose like the old emitter', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { emitFlutterModule } = await import('../src/emit/flutter.ts');
  const ids = {
    choice: 'override/source-switch/SwitchProbe-000bac0e',
    latched: 'ir/gpui-v6-programs/latchedVersion',
    badge: 'ir/gpui-v6-programs/readonlyBadge',
    nested: 'source/authoring-flutter-composite/nested-tagged.NestedTaggedProbe',
    union: 'override/source-switch/SwitchProbe-5b4c99c9',
    press: 'override/local-only-web/NativeLocal-d16d9049',
    record: 'override/producer-evaluation-provenance/Probe-c722035b',
  };
  const write = (mutate = (text) => text) => {
    for (const [key, id] of Object.entries(ids)) {
      const ir = program(id);
      const text = emitFlutter(ir);
      assert.ok(!text.includes('ProtoActionDispatcher'), `${id} is native`);
      writeFileSync(path.join(env.dir, `lib/native_${key}.dart`), mutate(text, key));
      const old = emitFlutterModule(analyzeComponent(ir, 'flutter'));
      writeFileSync(path.join(env.dir, `lib/legacy_${key}.dart`), old);
    }
  };
  const suite = (p) => `
  testWidgets('${p}: an action commits, repaints and returns its value', (tester) async {
    final key = GlobalKey<${p}c.SwitchProbeState>();
    await tester.pumpWidget(wrap(${p}c.SwitchProbe(key: key)));
    expect(find.text(''), findsOneWidget);
    final dispatch = key.currentState!.handle.choose();
    expect(dispatch.outcome!.value, 'c!');
    await tester.pump();
    expect(find.text('c!'), findsOneWidget);
    expect(key.currentState!.handle.log, 'c!');
  });
  testWidgets('${p}: a failed action throws and an ended state rejects its handle', (tester) async {
    final key = GlobalKey<${p}l.LatchedVersionState>();
    await tester.pumpWidget(wrap(${p}l.LatchedVersion(key: key, initial: 3)));
    final handle = key.currentState!.handle;
    expect(handle.count, 3.0);
    expect(handle.verify(3).outcome!.status, ProtoActionStatus.completed);
    expect(() => handle.verify(4), throwsA(isA<ProtoActionFailure>()));
    await tester.pumpWidget(const SizedBox());
    expect(() => handle.count, throwsStateError);
  });
  testWidgets('${p}: inputs repaint and project', (tester) async {
    final key = GlobalKey<${p}b.DeliveryBadgeState>();
    await tester.pumpWidget(wrap(${p}b.DeliveryBadge(key: key, connected: true, caption: 'Ready')));
    expect(find.text('Ready ✓'), findsOneWidget);
    await tester.pumpWidget(wrap(${p}b.DeliveryBadge(key: key, connected: false, caption: 'Ready')));
    expect(find.text('Offline'), findsOneWidget);
    expect(key.currentState!.handle.available, isFalse);
  });
  testWidgets('${p}: union values construct, compare and read their payload', (tester) async {
    final key = GlobalKey<${p}n.NestedTaggedProbeState>();
    await tester.pumpWidget(wrap(${p}n.NestedTaggedProbe(key: key)));
    final handle = key.currentState!.handle;
    expect([handle.value, handle.error, handle.aliasedValue, handle.missing], [7.0, '', 7.0, false]);
    handle.apply(const ${p}n.NestedTaggedProbeData2_err(${p}n.NestedTaggedProbeData1(error: 'x')));
    expect([handle.value, handle.error, handle.aliasedValue], [0.0, 'x', 0.0]);
    const ok = ${p}n.NestedTaggedProbeData2_ok(${p}n.NestedTaggedProbeData0(value: 1.0));
    expect(ok, const ${p}n.NestedTaggedProbeData2_ok(${p}n.NestedTaggedProbeData0(value: 1.0)));
    expect(ok == const ${p}n.NestedTaggedProbeData2_ok(${p}n.NestedTaggedProbeData0(value: 2.0)), isFalse);
  });
  testWidgets('${p}: a union match takes its case', (tester) async {
    final switchKey = GlobalKey<${p}u.SwitchProbeState>();
    await tester.pumpWidget(wrap(${p}u.SwitchProbe(key: switchKey)));
    final probe = switchKey.currentState!.handle;
    expect(probe.choose(const ${p}u.SwitchProbeData1_a(${p}u.SwitchProbeData0())).outcome!.value, 'a!');
    expect(probe.choose(const ${p}u.SwitchProbeData1_b(${p}u.SwitchProbeData0())).outcome!.value, '!');
  });
  testWidgets('${p}: a record copies its lists and compares and hashes their items', (tester) async {
    final recordKey = GlobalKey<${p}r.ProbeState>();
    await tester.pumpWidget(wrap(${p}r.Probe(key: recordKey)));
    final record = recordKey.currentState!.handle.exercise().outcome!.value!;
    final copy = ${p}r.ProbeData0(captured: ['text-red-500'], literal: ['p-2']);
    expect([record == copy, record.hashCode == copy.hashCode], [true, true]);
    expect(() => record.captured.add('x'), throwsUnsupportedError);
  });
  testWidgets('${p}: a press commits its entry until the root disables itself', (tester) async {
    await tester.pumpWidget(wrap(${p}p.NativeLocal()));
    final labels = <String>[];
    for (var i = 0; i < 6; i++) {
      labels.add(tester.widget<Text>(find.byType(Text)).data!);
      await tester.tap(find.byType(Text), warnIfMissed: false);
      await tester.pump();
    }
    expect(labels, [
      'zero:+0:copied:idle', 'one:-0:copied:active', 'two:NaN:copied:active',
      'three:NaN:copied:active', 'four:+0:copied:idle', 'four:+0:copied:idle',
    ]);
    expect(find.byWidgetPredicate((w) => w is Semantics && w.properties.button == true && w.properties.enabled == false), findsOneWidget);
    expect(tester.widget<GestureDetector>(find.byType(GestureDetector)).onTap, isNull);
  });`;
  const imports = ['native', 'legacy']
    .flatMap((p) =>
      Object.keys(ids).map((k) => `import 'package:ledger_probe/${p}_${k}.dart' as ${p}${k[0]};`)
    )
    .join('\n');
  writeFileSync(
    path.join(env.dir, 'test/native_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/proto_support.dart';
${imports}
Widget wrap(Widget child) => Directionality(textDirection: TextDirection.ltr, child: child);
void main() {${suite('native')}${suite('legacy')}
}
`
  );
  const flutterTest = () =>
    env.run(flutter, [
      '--suppress-analytics',
      'test',
      '--reporter',
      'expanded',
      'test/native_test.dart',
    ]);
  write();
  const passed = flutterTest();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  // Controls, one per widget, each failing its own test: without its repaint the native widget
  // keeps the old text; without its first case's body the union match answers like the other
  // cases; a wrong payload read answers the wrong error; a record comparing list identity loses
  // equality with a copy; and without its gate the disabled root still takes taps.
  const mutants = {
    choice: ['setState(() {});', ''],
    union: ["_log = 'a';", ''],
    nested: ['(current as NestedTaggedProbeData2_err).payload.error', "'?'"],
    record: ['sameTokens(captured, other.captured)', 'identical(captured, other.captured)'],
    press: ['_disabled_2() ? null : ', ''],
  };
  write((text, key) => {
    if (!mutants[key]) return text;
    assert.ok(text.includes(mutants[key][0]), `${key} mutant applies`);
    return text.replace(...mutants[key]);
  });
  const failed = flutterTest();
  assert.notEqual(failed.status, 0, 'the suite passed without the repaint');
  assert.match(failed.stdout, /native: an action commits, repaints and returns its value \[E\]/);
  assert.match(
    failed.stdout,
    /native: union values construct, compare and read their payload \[E\]/
  );
  assert.match(failed.stdout, /native: a union match takes its case \[E\]/);
  assert.match(
    failed.stdout,
    /native: a record copies its lists and compares and hashes their items \[E\]/
  );
  assert.match(
    failed.stdout,
    /native: a press commits its entry until the root disables itself \[E\]/
  );
  assert.doesNotMatch(failed.stdout, /legacy: [^\n]*\[E\]/);
});

test('native Flutter lowers transactional effects, pending helpers, observers, dynamic inputs and lifecycle', async () => {
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const {
    flutterLifecycleProbe,
    flutterLocalCounter,
    flutterTaskProbe,
    flutterTransactionProbe,
  } = await import('./fixtures/flutter-segment-programs.ts');

  const tx = flutterTransactionProbe();
  assert.equal(supportsDartModule(analyzeComponent(tx, 'flutter')), true);
  const txDart = emitFlutter(tx);
  assert.match(txDart, /late final _actions = ProtoActionDispatcher\(\(\) => mounted\);/);
  assert.match(txDart, /var pending_left = _left;/);
  assert.match(txDart, /var pending_right = _right;/);
  assert.match(txDart, /double read_sum\(\) \{/);
  assert.match(txDart, /final beforeCommit = _sum\(\);/);
  assert.match(txDart, /final afterCommit = _sum\(\);/);
  assert.match(txDart, /final observerChanged = !sameNumber\(beforeCommit, afterCommit\);/);
  assert.ok(
    txDart.indexOf('if (observerChanged)') < txDart.indexOf('_actions.effect(() {'),
    'commit observers must reserve before signal effects run'
  );
  assert.match(txDart, /void _observeInputs\(\) \{/);
  assert.match(txDart, /void didChangeDependencies\(\) \{\s*super\.didChangeDependencies\(\);\s*_observeInputs\(\);/);
  assert.match(txDart, /void didUpdateWidget\(covariant FlutterTransactionProbe oldWidget\) \{\s*super\.didUpdateWidget\(oldWidget\);\s*_observeInputs\(\);/);
  assert.match(
    txDart,
    /ProtoActionDispatch<void> _queuedFailure\(\) \{\s*return _actions\.run<void>\(\(\) \{\s*throw const ProtoActionFailure\('rejected-segment'\);\s*\}\);\s*\}/
  );

  const life = flutterLifecycleProbe();
  assert.equal(supportsDartModule(analyzeComponent(life, 'flutter')), true);
  const lifeDart = emitFlutter(life);
  assert.match(lifeDart, /WidgetsBinding\.instance\.addPostFrameCallback\(\(_\) \{/);
  assert.match(lifeDart, /ProtoViewEpoch\(/);
  assert.match(lifeDart, /void _beginView\(\) \{/);
  assert.match(lifeDart, /void _endView\(\[List<FlutterErrorDetails>\? parentErrors\]\) \{/);
  assert.match(lifeDart, /if \(!_viewRetiring\) \{\s*setState\(\(\) \{\}\);\s*\}/);
  assert.match(lifeDart, /double get value \{\s*if \(!_state\.mounted\) \{/);
  assert.match(
    lifeDart,
    /ProtoActionDispatch<void> change\(\) \{\s*if \(!_state\.mounted \|\| _state\._viewRetiring\) \{/
  );

  const prefixed = { ...flutterLifecycleProbe(), name: 'WidgetsBinding' };
  assert.equal(supportsDartModule(analyzeComponent(prefixed, 'flutter')), true);
  const prefixedDart = emitFlutter(prefixed);
  assert.match(prefixedDart, /import 'package:flutter\/widgets\.dart' as widgets;/);
  assert.match(prefixedDart, /widgets\.WidgetsBinding\.instance\.addPostFrameCallback/);
  assert.match(prefixedDart, /final widgets\.GlobalKey _viewKey = widgets\.GlobalKey\(\);/);
  assert.match(prefixedDart, /widgets\.FlutterErrorDetails\(/);
  assert.match(prefixedDart, /widgets\.FlutterError\.reportError\(error\);/);

  const span = { file: 'observer-multi.proto.ts', start: 0, end: 1 };
  const bind = (id, type, name = id) => ({ id, name, type, source: span });
  const multiObs = {
    version: 6,
    id: 'multi-observer',
    name: 'MultiObserver',
    source: span,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [
      { kind: 'state', binding: bind('count', 'number'), init: 'initCount' },
      { kind: 'state', binding: bind('tags', 'tokens'), init: 'initTags' },
      { kind: 'state', binding: bind('seen', 'number'), init: 'initCount' },
    ],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    observers: [{ watched: ['readCount', 'readTags'], fn: 'onChanged', source: span }],
    projections: [{ name: 'seen', fn: 'readSeen' }],
    actions: [{ name: 'bump', fn: 'bump' }],
    behaviors: [
      {
        binding: bind('initCount', 'number'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [{ kind: 'return', value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } }, source: span }],
      },
      {
        binding: bind('initTags', 'tokens'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [{ kind: 'return', value: { kind: 'lit', value: { kind: 'tokens', values: ['a'] } }, source: span }],
      },
      {
        binding: bind('readCount', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['count'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'count' }, source: span }],
      },
      {
        binding: bind('readTags', 'tokens'),
        phase: 'pure',
        params: [],
        dependencies: ['tags'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'tags' }, source: span }],
      },
      {
        binding: bind('readSeen', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['seen'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'seen' }, source: span }],
      },
      {
        binding: bind('onChanged', 'unit'),
        phase: 'action',
        params: [],
        dependencies: ['seen'],
        body: [
          {
            kind: 'set',
            target: 'seen',
            value: {
              kind: 'bin',
              op: 'add',
              left: { kind: 'state', id: 'seen' },
              right: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
            },
            source: span,
          },
          { kind: 'return', source: span },
        ],
      },
      {
        binding: bind('bump', 'unit'),
        phase: 'action',
        params: [],
        dependencies: ['count', 'tags'],
        body: [
          {
            kind: 'set',
            target: 'count',
            value: {
              kind: 'bin',
              op: 'add',
              left: { kind: 'state', id: 'count' },
              right: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
            },
            source: span,
          },
          {
            kind: 'set',
            target: 'tags',
            value: { kind: 'list', items: [{ kind: 'lit', value: { kind: 'text', value: 'b' } }] },
            source: span,
          },
          { kind: 'return', source: span },
        ],
      },
    ],
    view: { kind: 'element', tag: 'span', children: [], source: span },
  };
  assert.equal(supportsDartModule(analyzeComponent(multiObs, 'flutter')), true);
  const multiDart = emitFlutter(multiObs);
  assert.match(
    multiDart,
    /!sameNumber\(beforeCommit, afterCommit\) \|\|\s*!sameTokens\(beforeCommit_2, afterCommit_2\)/
  );

  // Negative admission controls: out-of-slice features stay off the native path.
  assert.equal(supportsDartModule(analyzeComponent(flutterLocalCounter(), 'flutter')), false);
  assert.equal(supportsDartModule(analyzeComponent(flutterTaskProbe('latest'), 'flutter')), false);
  const fixedCtrl = structuredClone(program('ir/backend-programs/passiveSelection'));
  delete fixedCtrl.controlled[0].local;
  fixedCtrl.props[0].controlMode = 'fixed-instance';
  assert.equal(supportsDartModule(analyzeComponent(fixedCtrl, 'flutter')), false);
  const withCap = structuredClone(program('ir/backend-programs/passiveSelection'));
  withCap.capabilities = [{ kind: 'focusScope', inputs: [], source: withCap.source }];
  assert.equal(supportsDartModule(analyzeComponent(withCap, 'flutter')), false);
});

test('native transactional, observer, controlled and lifecycle widgets match legacy in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { emitFlutterModule } = await import('../src/emit/flutter.ts');
  const ids = {
    scoped: 'source/authoring-flutter-boundaries/boundaries.ScopedEffects',
    controlled: 'source/authoring-flutter-boundaries/boundaries.ControlledNumber',
    cleanup: 'source/authoring-flutter-boundaries/boundaries.CleanupOwner',
    lifecycle: 'ir/backend-programs/lifecycleCounter',
  };
  const write = (mutate = (text) => text) => {
    for (const [key, id] of Object.entries(ids)) {
      const ir = program(id);
      const text = emitFlutter(ir);
      assert.match(text, /late final _actions = ProtoActionDispatcher\(\(\) => mounted\);/, id);
      writeFileSync(path.join(env.dir, `lib/native_${key}.dart`), mutate(text, key));
      const old = emitFlutterModule(analyzeComponent(ir, 'flutter'));
      writeFileSync(path.join(env.dir, `lib/legacy_${key}.dart`), old);
    }
  };
  const suite = (p) => `
  testWidgets('${p}: scoped effects preserve capture order before observers', (tester) async {
    final key = GlobalKey<${p}s.ScopedEffectsState>();
    final notices = <double>[];
    final observed = <double>[];
    final order = <String>[];
    await tester.pumpWidget(
      wrap(
        ${p}s.ScopedEffects(
          key: key,
          onNotice: (v) {
            notices.add(v);
            order.add('n');
          },
          onObserved: (v) {
            observed.add(v);
            order.add('o');
          },
        ),
      ),
    );
    final handle = key.currentState!.handle;
    expect(handle.run(2, true, false).outcome!.value, 3.0);
    expect(notices, [-1.0, 2.0, 3.0]);
    expect(observed, [3.0]);
    expect(order, ['n', 'n', 'n', 'o']);
    notices.clear();
    observed.clear();
    order.clear();
    expect(handle.run(4, false, true).outcome!.value, 15.0);
    expect(notices, [-1.0, 4.0, 14.0, 114.0, 15.0]);
    expect(observed, [15.0]);
    expect(order, ['n', 'n', 'n', 'n', 'n', 'o']);
  });
  testWidgets('${p}: dynamic controlled inputs sync, retain on withdrawal and observe signed zero', (tester) async {
    final key = GlobalKey<${p}c.ControlledNumberState>();
    final observed = <double>[];
    final requests = <double>[];
    Widget input(double? v) => wrap(
      ${p}c.ControlledNumber(
        key: key,
        value: v,
        onObserved: observed.add,
        onRequest: requests.add,
      ),
    );
    await tester.pumpWidget(input(1.0));
    final handle = key.currentState!.handle;
    expect(handle.local, 1.0);
    expect(observed, isEmpty);
    handle.change(9.0);
    expect(requests, [9.0]);
    expect(handle.local, 1.0);
    await tester.pumpWidget(input(2.0));
    expect(handle.local, 2.0);
    expect(observed, [2.0]);
    await tester.pumpWidget(input(null));
    expect(handle.local, 2.0);
    handle.change(3.0);
    expect(handle.local, 3.0);
    expect(observed, [2.0, 3.0]);
    await tester.pumpWidget(input(null));
    expect(observed, [2.0, 3.0]);
    await tester.pumpWidget(input(0.0));
    await tester.pumpWidget(input(-0.0));
    expect(handle.local.isNegative, isTrue);
    expect(observed.last.isNegative, isTrue);
  });
  testWidgets('${p}: lifecycle hooks commit on mount and clean up on unmount', (tester) async {
    final key = GlobalKey<${p}l.LifecycleCounterState>();
    final ended = <String>[];
    await tester.pumpWidget(wrap(${p}l.LifecycleCounter(key: key, onEnded: ended.add)));
    final handle = key.currentState!.handle;
    await tester.pump();
    expect(find.text('mounted'), findsOneWidget);
    expect(handle.count, 'mounted');
    await tester.pumpWidget(const SizedBox());
    expect(ended, ['ended']);
    expect(() => handle.count, throwsStateError);
  });
  testWidgets('${p}: cleanup runs every unmounted hook while rejecting action reentry', (tester) async {
    final key = GlobalKey<${p}k.CleanupOwnerState>();
    final notices = <String>[];
    late ${p}k.CleanupOwnerHandle handle;
    await tester.pumpWidget(
      wrap(
        ${p}k.CleanupOwner(
          key: key,
          onNotice: (event) {
            notices.add(event);
            expect(handle.value, 0.0);
            expect(() => handle.increment(), throwsStateError);
          },
        ),
      ),
    );
    handle = key.currentState!.handle;
    await tester.pumpWidget(const SizedBox());
    expect(notices, ['first', 'second']);
    expect(() => handle.value, throwsStateError);
  });`;
  const aliases = [
    ['scoped', 's'],
    ['controlled', 'c'],
    ['cleanup', 'k'],
    ['lifecycle', 'l'],
  ];
  const imports = ['native', 'legacy']
    .flatMap((p) =>
      aliases.map(([k, a]) => `import 'package:ledger_probe/${p}_${k}.dart' as ${p}${a};`)
    )
    .join('\n');
  writeFileSync(
    path.join(env.dir, 'test/tx_native_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
${imports}
Widget wrap(Widget child) => Directionality(textDirection: TextDirection.ltr, child: child);
void main() {${suite('native')}${suite('legacy')}
}
`
  );
  const flutterTest = () =>
    env.run(flutter, [
      '--suppress-analytics',
      'test',
      '--reporter',
      'expanded',
      'test/tx_native_test.dart',
    ]);
  write();
  const passed = flutterTest();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  // Control 1: dropping commit-time observer baseline sync causes a duplicate input notification.
  write((text, key) => (key === 'controlled' ? text.replace('_observed = afterCommit;', '') : text));
  const baselineFailed = flutterTest();
  assert.notEqual(baselineFailed.status, 0, 'the suite passed without observer baseline sync');
  assert.match(
    baselineFailed.stdout,
    /native: dynamic controlled inputs sync, retain on withdrawal and observe signed zero \[E\]/
  );
  // Control 2: dropping the _viewRetiring guard allows action reentry during unmount cleanup.
  write((text, key) =>
    key === 'cleanup'
      ? text.replace('if (!_state.mounted || _state._viewRetiring)', 'if (!_state.mounted)')
      : text
  );
  const retiringFailed = flutterTest();
  assert.notEqual(retiringFailed.status, 0, 'the suite passed without the retiring action guard');
  assert.match(
    retiringFailed.stdout,
    /native: cleanup runs every unmounted hook while rejecting action reentry \[E\]/
  );
});
