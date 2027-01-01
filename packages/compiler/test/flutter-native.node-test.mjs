import { confirmedLifecycleCounter } from './fixtures/native-lifecycle.mjs';
import { NULLABLE_PROPS, NULLABLE_TEXT } from './fixtures/fallback-props.mjs';
// The native Flutter cohort is printed from the Dart syntax tree alone. With the SDK, every native
// golden is `dart format` output and `dart analyze` clean, and native widgets behave as the old
// emitter's widgets for the same programs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { readBaseline } from './golden/archive.mjs';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';
import { numberWords, numberWordsDart } from './fixtures/number-words.mjs';
import { listPosition, listPositionDart } from './fixtures/list-position.mjs';
import { plainValue, plainValueDart } from './fixtures/plain-value.mjs';
import { externBindings } from './golden/harness.mjs';

const baseline = readBaseline();
const programs = [...baseline]
  .filter(([name]) => name.endsWith('/ir.json.golden'))
  .map(([name, text]) => [name.slice(0, -'/ir.json.golden'.length), JSON.parse(text)]);
const program = (id) => programs.find(([name]) => name === id)[1];
/** latchedVersion's verify made to write, fail, then write again: a fallible entry with no
 * effects, so its body is unserialized and its writes are staged. */
function stagedFailure() {
  const ir = structuredClone(program('ir/gpui-v6-programs/latchedVersion'));
  const verify = ir.behaviors.find((fn) => fn.binding.id === 'verify');
  const source = verify.body[0].source;
  const num = (bits) => ({ kind: 'lit', value: { kind: 'number', bits } });
  verify.body = [
    { kind: 'set', target: 'count', value: { kind: 'ref', id: 'expected' }, source },
    {
      kind: 'if',
      test: {
        kind: 'bin',
        op: 'eq',
        left: { kind: 'ref', id: 'expected' },
        right: num('0000000000000000'),
      },
      then: [{ kind: 'fail', reason: 'zero', source }],
      else: [],
      source,
    },
    {
      kind: 'set',
      target: 'count',
      value: {
        kind: 'bin',
        op: 'add',
        left: { kind: 'state', id: 'count' },
        right: num('3ff0000000000000'),
      },
      source,
    },
  ];
  const info = analyzeComponent(ir, 'flutter').bodies.get(ir.id);
  assert.equal(info.serialized, false, 'the staged-failure probe is unserialized');
  assert.equal(info.behaviors.get('verify').execution.stageWrites, true, 'its entry stages writes');
  return ir;
}
/** The goldens record the warnings of each program. */
const onWarning = () => {};
/** Programs the native predicate admits; loaded late so the first test can guard its imports. */
async function cohort() {
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  return programs.filter(([, ir]) => {
    try {
      return supportsDartModule(analyzeComponent(ir, 'flutter', onWarning));
    } catch {
      return false;
    }
  });
}

test('all accepted Flutter programs print natively', async (t) => {
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const native = await cohort();
  assert.ok(native.length > 200, `${native.length} native programs`);
  const nativeIds = new Set(native.map(([name]) => name));
  // Lock legacy=0: every accepted Flutter golden in the baseline must be in the native cohort.
  for (const [name] of programs) {
    if (baseline.has(`${name}/flutter.dart.golden`)) {
      assert.ok(nativeIds.has(name), `${name} must take the native Flutter path (legacy = 0)`);
    }
  }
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
    'ir/backend-programs/contextProvider',
    'ir/backend-programs/contextReader',
    'source/authoring-feedback/feedback.OnlyContent',
    'virtual/react-ast/Content-3d3b8296',
    'virtual/react-ast/Reader-a5737087',
    'override/native-controls/Clock-6260844c',
    'source/authoring-controlled-switch/switch.ControlledSwitch',
    'override/ownership/Changed-297d530e',
    'source/authoring-ownership/owner.OwnershipButton',
    'source/authoring-pointer/pressable.Pressable',
    'ir/flutter-segment-programs/flutterGlobalPointerProbe',
    'override/producer-fail-closed/Panel-3306007b',
    'override/producer-context-read-order/default-f1b56837',
    'source/authoring-feedback/feedback.Wrapper',
    'source/authoring-presentation/presentation.Quiet',
    'virtual/producer/Panel-20117d5e',
    'override/domain-lowering/DomainPanel-6890aa76',
    'source/authoring-flutter-boundaries/boundaries.StateEditor',
    'source/authoring-context-commit/owner.SpanOwner',
    'source/authoring-context-note/owner.NoteOwner',
    'source/authoring-context-relay/owner.RelayOwner',
    'source/authoring-context/owner.LevelOwner',
    'source/authoring-pointer/panel.Panel',
    'source/authoring-shelf/shelf.Shelf',
    'source/authoring-sync-retirement/owner.SyncTree',
    'source/authoring-sync-retirement/owner.default~packages/compiler',
    'virtual/producer/Panel-8f6f8a7f',
    'override/native-controls/Countdown-faa985c5',
    'source/authoring-native-controls/controls.Countdown',
    'source/authoring-task-branches/branches.TaskBranches',
    'source/authoring-task-helper/task-helper.TaskHelperTransaction',
    'source/authoring-task-helper/task-helper.TaskHelperTransaction~packages/compiler',
    'ir/backend-programs/nativeTaskCounter',
    'ir/backend-programs/nativeTaskMultiAwait',
    'ir/backend-programs/nativeTaskResult',
    'ir/structured-task-flow/conditionalTaskFlow',
  ]) {
    assert.ok(nativeIds.has(expected), `${expected} should take the native Flutter path`);
  }
  for (const [name, ir] of native) {
    const bindings = externBindings(ir, 'flutter');
    const options = { onWarning, ...(Object.keys(bindings).length ? { bindings } : {}) };
    try {
      assert.match(emitFlutter(ir, options), new RegExp(`^class ${ir.name} extends`, 'm'), name);
    } catch (error) {
      // A name or extern binding Flutter cannot expose is rejected by admission itself.
      assert.ok(
        error.code === 'host-name' ||
          error.code === 'host-lowering' ||
          error.code === 'extern-unbound',
        `${name}: ${error.code}: ${error.message}`
      );
    }
  }
  // Control: unions whose cases share field names are now natively supported via switch expressions.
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
  assert.deepEqual([withUnion('data:1'), withUnion('data:0')], [true, true]);
  t.diagnostic(`${native.length} programs take the native Flutter path`);
});

test('native Flutter Context and slot lowering preserves key identity, lifecycle order and diagnostics', async () => {
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');

  // Key comparators, private vs exported keys, and unreferenced private key omission.
  const multiKey = structuredClone(program('ir/backend-programs/contextReader'));
  const span = multiKey.source;
  multiKey.types = [{ kind: 'presence', value: 'number', source: span }];
  multiKey.keys = [
    {
      binding: { id: 'kNum', name: 'NUM', type: 'number', source: span },
      debugName: 'num',
      exportName: 'NUM',
    },
    {
      binding: { id: 'kOpt', name: 'OPT_NUM', type: 'data:0', source: span },
      debugName: 'optNum',
      exportName: 'OPT_NUM',
    },
    {
      binding: { id: 'kTok', name: 'TOKENS', type: 'tokens', source: span },
      debugName: 'tokens',
      exportName: 'TOKENS',
    },
    { binding: { id: 'kPriv', name: 'PRIV', type: 'bool', source: span }, debugName: 'priv' },
    { binding: { id: 'kUnused', name: 'UNUSED', type: 'text', source: span }, debugName: 'unused' },
  ];
  multiKey.consumes = [
    { key: 'kPriv', binding: { id: 'flag', name: 'flag', type: 'bool', source: span } },
  ];
  multiKey.behaviors = [
    {
      binding: { id: 'visibleLevel', name: 'visibleLevel', type: 'text', source: span },
      phase: 'pure',
      params: [],
      dependencies: ['flag'],
      body: [
        {
          kind: 'return',
          source: span,
          value: {
            kind: 'cond',
            test: { kind: 'context', id: 'flag' },
            then: { kind: 'lit', value: { kind: 'text', value: 'on' } },
            else: { kind: 'lit', value: { kind: 'text', value: 'off' } },
          },
        },
      ],
    },
  ];
  const multiDart = emitFlutter(multiKey);
  assert.match(
    multiDart,
    /const NUM = ProtoContextKey<ContextReaderContext0, double>\(\s*'num',\s*sameNumber,?\s*\);/
  );
  assert.match(
    multiDart,
    /const OPT_NUM = ProtoContextKey<ContextReaderContext1, double\?>\(\s*'optNum',\s*sameOptNumber,?\s*\);/
  );
  assert.match(
    multiDart,
    /const TOKENS = ProtoContextKey<ContextReaderContext2, List<String>>\(\s*'tokens',\s*sameTokens,?\s*\);/
  );
  assert.match(multiDart, /final class _ContextMarker3 \{\n  const _ContextMarker3\._\(\);\n\}/);
  assert.match(
    multiDart,
    /const _contextKey3 = ProtoContextKey<_ContextMarker3, bool>\(\s*'priv',\s*sameValue,?\s*\);/
  );
  assert.doesNotMatch(multiDart, /_ContextMarker4|_contextKey4|unused/);

  // Consuming Context in a field initializer initializes readOnce before fields, and Handle reads `_state._ctx_*`.
  const captureInit = structuredClone(program('ir/backend-programs/contextReader'));
  captureInit.fields = [
    {
      kind: 'capture',
      binding: { id: 'initial', name: 'initial', type: 'text', source: captureInit.source },
      init: 'initInitial',
    },
  ];
  captureInit.projections = [
    { name: 'initial', fn: 'readInitial' },
    { name: 'current', fn: 'visibleLevel' },
  ];
  captureInit.behaviors.push(
    {
      binding: { id: 'initInitial', name: 'initInitial', type: 'text', source: captureInit.source },
      phase: 'init',
      params: [],
      dependencies: ['level'],
      body: [
        { kind: 'return', value: { kind: 'context', id: 'level' }, source: captureInit.source },
      ],
    },
    {
      binding: { id: 'readInitial', name: 'readInitial', type: 'text', source: captureInit.source },
      phase: 'pure',
      params: [],
      dependencies: ['initial'],
      body: [
        { kind: 'return', value: { kind: 'capture', id: 'initial' }, source: captureInit.source },
      ],
    }
  );
  const captureDart = emitFlutter(captureInit);
  const readOnceAt = captureDart.indexOf(
    "_ctx_level = LEVEL.readOnce(context, 'ContextReader.level');"
  );
  const fieldInitAt = captureDart.indexOf('_initial = _ctx_level.read();');
  assert.ok(
    readOnceAt >= 0 && fieldInitAt > readOnceAt,
    'readOnce must precede field initializers in initState'
  );
  assert.match(captureDart, /return _state\._ctx_level\.read\(\);/);
  assert.match(captureDart, /return _state\._initial;/);

  // An unread consumed Context still subscribes in initState/didChangeDependencies without an unused field.
  const unreadCtx = structuredClone(program('ir/backend-programs/contextReader'));
  unreadCtx.behaviors[0].dependencies = [];
  unreadCtx.behaviors[0].body = [
    {
      kind: 'return',
      value: { kind: 'lit', value: { kind: 'text', value: 'fixed' } },
      source: unreadCtx.source,
    },
  ];
  const unreadDart = emitFlutter(unreadCtx);
  assert.doesNotMatch(unreadDart, /ProtoContextSource/);
  assert.match(unreadDart, /LEVEL\.readOnce\(context, 'ContextReader\.level'\);/);
  assert.match(unreadDart, /LEVEL\.depend\(context, 'ContextReader\.level'\);/);
  assert.doesNotMatch(unreadDart, /class ContextReaderState extends State<ContextReader> \{\n\n/);

  // Multiple providers nest in declaration order and avoid colliding with an exported key named `p0`.
  const multiProv = structuredClone(program('ir/backend-programs/contextProvider'));
  const pSpan = multiProv.source;
  multiProv.keys = [
    {
      binding: { id: 'k0', name: 'p0', type: 'text', source: pSpan },
      debugName: 'outer',
      exportName: 'p0',
    },
    {
      binding: { id: 'k1', name: 'INNER', type: 'text', source: pSpan },
      debugName: 'inner',
      exportName: 'INNER',
    },
  ];
  multiProv.props.push({ id: 'other', name: 'other', type: 'text', source: pSpan });
  multiProv.provides = [
    { key: 'k0', fn: 'providedLevel', source: pSpan },
    { key: 'k1', fn: 'providedInner', source: pSpan },
  ];
  multiProv.behaviors.push({
    binding: { id: 'providedInner', name: 'providedInner', type: 'text', source: pSpan },
    phase: 'pure',
    params: [],
    dependencies: ['other'],
    body: [{ kind: 'return', value: { kind: 'prop', id: 'other' }, source: pSpan }],
  });
  const multiProvDart = emitFlutter(multiProv);
  assert.match(multiProvDart, /final p0_2 = widget\.value;/);
  assert.match(multiProvDart, /final p1 = widget\.other;/);
  const outerAt = multiProvDart.indexOf('p0.provideValue(');
  const innerAt = multiProvDart.indexOf('INNER.provideValue(');
  assert.ok(outerAt >= 0 && innerAt > outerAt, 'outer provider wraps inner provider');

  // An exported key named like a Flutter widget triggers the `widgets.` import prefix.
  const prefixedKey = structuredClone(program('ir/backend-programs/contextReader'));
  prefixedKey.keys[0].exportName = 'Text';
  const prefixedDart = emitFlutter(prefixedKey);
  assert.match(prefixedDart, /import 'package:flutter\/widgets\.dart' as widgets;/);
  assert.match(prefixedDart, /return widgets\.Text\(_ctx_level\.read\(\)\);/);

  // Host-name collisions reject natively without reaching the legacy emitter.
  for (const bad of ['class', 'sameValue', 'ContextReader']) {
    const invalidKey = structuredClone(program('ir/backend-programs/contextReader'));
    invalidKey.keys[0].exportName = bad;
    assert.throws(
      () => emitFlutter(invalidKey),
      (err) => err.code === 'host-name'
    );
  }
  const dupKey = structuredClone(program('ir/backend-programs/contextReader'));
  dupKey.keys.push({
    binding: { id: 'otherKey', name: 'LEVEL', type: 'text', source: dupKey.source },
    debugName: 'dup',
    exportName: 'LEVEL',
  });
  assert.throws(
    () => emitFlutter(dupKey),
    (err) => err.code === 'host-name'
  );

  const slotConflict = structuredClone(program('source/authoring-feedback/feedback.OnlyContent'));
  slotConflict.props.push({
    id: 'child',
    name: 'child',
    type: 'text',
    source: slotConflict.source,
  });
  assert.throws(
    () => emitFlutter(slotConflict),
    (err) => err.code === 'host-name'
  );

  // Admission negative controls stay outside native lowering.
  assert.equal(
    supportsDartModule(
      analyzeComponent(program('override/producer-context-read-order/default-9f654c05'), 'flutter')
    ),
    true,
    'Context consumer with staged-write actions takes the native path'
  );
  const provWithAction = structuredClone(program('ir/backend-programs/contextProvider'));
  provWithAction.actions = [{ name: 'ping', fn: 'pingAct' }];
  provWithAction.behaviors.push({
    binding: { id: 'pingAct', name: 'pingAct', type: 'unit', source: provWithAction.source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: provWithAction.source }],
  });
  assert.equal(
    supportsDartModule(analyzeComponent(provWithAction, 'flutter')),
    true,
    'Context provider with an action takes the native path'
  );
  const unitKey = structuredClone(program('ir/backend-programs/contextReader'));
  unitKey.keys[0].binding.type = 'unit';
  unitKey.consumes = [];
  unitKey.behaviors[0].dependencies = [];
  unitKey.behaviors[0].body = [
    {
      kind: 'return',
      value: { kind: 'lit', value: { kind: 'text', value: 'ok' } },
      source: unitKey.source,
    },
  ];
  assert.equal(
    supportsDartModule(analyzeComponent(unitKey, 'flutter')),
    false,
    'unit-typed Context key stays on legacy'
  );
});

test('every native Flutter golden is dart format output and dart analyze clean', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const native = await cohort();
  const dartStubType = (type) =>
    type === 'unit'
      ? 'void'
      : type === 'bool'
        ? 'bool'
        : type === 'number'
          ? 'double'
          : type === 'tokens'
            ? 'List<String>'
            : type === 'text'
              ? 'String'
              : 'dynamic';
  const files = [];
  const externStubs = new Map();
  for (const [name, ir] of native) {
    const text = baseline.get(`${name}/flutter.dart.golden`);
    if (!text) continue; // rejected by name
    const file = `lib/g${files.length}.dart`;
    writeFileSync(path.join(env.dir, file), text);
    files.push(file);
    const bindings = externBindings(ir, 'flutter');
    for (const extern of ir.externs ?? []) {
      if (extern.intrinsic) continue;
      const binding = bindings[extern.name];
      if (!binding || binding.import !== 'proto_externs.dart' || externStubs.has(binding.name))
        continue;
      const params = (extern.params ?? [])
        .map((param, index) => `${dartStubType(param.type)} p${index}`)
        .join(', ');
      // The caller knows the shape of an object that it waits for, so the stub takes it from there.
      const ret = dartStubType(extern.binding.type);
      const generic = extern.async && ret === 'dynamic';
      const signature = generic
        ? `Future<T> ${binding.name}<T>`
        : `${extern.async ? `Future<${ret}>` : ret} ${binding.name}`;
      externStubs.set(binding.name, `${signature}(${params}) => throw UnimplementedError();`);
    }
  }
  if (externStubs.size) {
    writeFileSync(
      path.join(env.dir, 'lib/proto_externs.dart'),
      `${[...externStubs.values()].join('\n')}\n`
    );
  }
  // Control: an unformatted file is not format-stable, so the check can fail.
  mkdirSync(path.join(env.dir, 'control'));
  writeFileSync(path.join(env.dir, 'control/unformatted.dart'), 'class Unformatted{int x=1;}\n');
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
    format(['control/unformatted.dart']).status,
    0,
    'control/unformatted.dart unexpectedly formatted'
  );
  env.ok(env.dart, ['analyze', '--fatal-infos', ...files]);
  t.diagnostic(`${files.length} native Flutter goldens are format-stable and analyze clean`);
});

test('native Flutter widgets render, commit, fail, signal and dispose cleanly in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  const ids = {
    choice: 'override/source-switch/SwitchProbe-000bac0e',
    latched: 'ir/gpui-v6-programs/latchedVersion',
    badge: 'ir/gpui-v6-programs/readonlyBadge',
    provider: 'ir/backend-programs/contextProvider',
    reader: 'ir/backend-programs/contextReader',
    numreader: 'virtual/react-ast/Reader-a5737087',
    slot: 'source/authoring-feedback/feedback.OnlyContent',
    nested: 'source/authoring-flutter-composite/nested-tagged.NestedTaggedProbe',
    union: 'override/source-switch/SwitchProbe-5b4c99c9',
    press: 'override/local-only-web/NativeLocal-d16d9049',
    record: 'override/producer-evaluation-provenance/Probe-c722035b',
    // Serialized bodies: staged writes, signals, re-entry, activation, fixed inputs, clock.now.
    staged: 'ir/backend-programs/orderedSignalLedger',
    order: 'ir/backend-programs/orderedSignalLedger',
    queue: 'ir/gpui-v6-programs/orderedSignalLedger',
    effects: 'ir/vue-backend-programs/orderedSignalLedger',
    fixed: 'source/examples/controlled-toggle.ControlledToggle',
    time: 'override/producer-evaluation-provenance/Probe-0479870c',
    // Unserialized body: a fallible entry stages its writes without the dispatcher.
    atomic: stagedFailure(),
  };
  const write = (mutate = (text, _key) => text) => {
    const utf16 = program('source/authoring-utf16-order/order.Utf16Order');
    assert.ok(supportsDartModule(analyzeComponent(utf16, 'flutter')), 'Utf16Order is native');
    writeFileSync(path.join(env.dir, 'lib/native_utf16.dart'), mutate(emitFlutter(utf16), 'utf16'));
    for (const [key, id] of Object.entries(ids)) {
      const ir = typeof id === 'string' ? program(id) : id;
      const text = emitFlutter(ir);
      assert.ok(supportsDartModule(analyzeComponent(ir, 'flutter')), `${key} is native`);
      writeFileSync(path.join(env.dir, `lib/native_${key}.dart`), mutate(text, key));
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
  testWidgets('${p}: a provider exposes its context and renders its slot', (tester) async {
    late ProtoContextSource<String> captured;
    Widget host(String value) => wrap(${p}p.ContextProvider(
      value: value,
      child: Builder(builder: (context) {
        captured = ${p}p.LEVEL.depend(context, 'probe');
        return Text(captured.read());
      }),
    ));
    await tester.pumpWidget(host('alpha'));
    expect(find.text('alpha'), findsOneWidget);
    expect(captured.read(), 'alpha');
    await tester.pumpWidget(host('beta'));
    expect(find.text('beta'), findsOneWidget);
    expect(captured.read(), 'beta');
    await tester.pumpWidget(const SizedBox());
    expect(captured.read(), 'beta');
  });
  testWidgets('${p}: a reader tracks its context and fails when missing', (tester) async {
    await tester.pumpWidget(wrap(const ${p}r.ContextReader()));
    final missing = tester.takeException();
    expect(missing, isA<MissingProviderError>());
    expect((missing as MissingProviderError).code, 'missing-provider');
    expect(identical(missing.key, ${p}r.LEVEL), isTrue);
    final ctrl = ${p}r.LEVEL.createProvider('alpha');
    await tester.pumpWidget(wrap(${p}r.LEVEL.provide(
      provider: ctrl,
      child: const ${p}r.ContextReader(),
    )));
    expect(find.text('alpha'), findsOneWidget);
    ctrl.publish('beta');
    await tester.pump();
    expect(find.text('beta'), findsOneWidget);
  });
  testWidgets('${p}: a numeric context reader distinguishes values', (tester) async {
    final ctrl = ${p}n.LEVEL.createProvider(1.0);
    await tester.pumpWidget(wrap(${p}n.LEVEL.provide(
      provider: ctrl,
      child: const ${p}n.Reader(),
    )));
    expect(find.text('one'), findsOneWidget);
    ctrl.publish(2.0);
    await tester.pump();
    expect(find.text('many'), findsOneWidget);
  });
  testWidgets('${p}: a slot renders its child or shrinks when absent', (tester) async {
    await tester.pumpWidget(wrap(const ${p}s.OnlyContent()));
    expect(find.byType(SizedBox), findsOneWidget);
    await tester.pumpWidget(wrap(const ${p}s.OnlyContent(child: Text('slotted'))));
    expect(find.text('slotted'), findsOneWidget);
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
  });
  testWidgets('${p}: a failed staged entry publishes nothing', (tester) async {
    final key = GlobalKey<${p}s.LedgerState>();
    final events = <String>[];
    await tester.pumpWidget(wrap(${p}s.Ledger(key: key, allowed: 'ok', next: 'bad', locked: false, initial: 'start', onChanged: events.add)));
    final handle = key.currentState!.handle;
    expect(() => handle.apply(), throwsA(isA<ProtoActionFailure>()));
    expect([handle.value, handle.count, events], ['start', 0.0, isEmpty]);
  });
  testWidgets('${p}: a commit signals its pending values in order once they are visible', (tester) async {
    final key = GlobalKey<${p}o.LedgerState>();
    final events = <String>[];
    await tester.pumpWidget(wrap(${p}o.Ledger(key: key, allowed: 'ok', next: 'ok', locked: false, initial: 'start',
        onChanged: (v) => events.add('changed:\$v:\${key.currentState!.handle.count}'), onAudit: (n) => events.add('audit:\$n'))));
    expect(key.currentState!.handle.ordered().outcome!.status, ProtoActionStatus.completed);
    expect(events, ['changed:ok:1.0', 'audit:1.0']);
    await tester.pump();
    expect(find.text('ok'), findsOneWidget);
  });
  testWidgets('${p}: an activated root takes taps until it disables itself', (tester) async {
    final events = <String>[];
    Widget ledger(bool locked) => wrap(${p}s.Ledger(allowed: 'ok', next: 'tapped', locked: locked, initial: 'start', onChanged: events.add));
    await tester.pumpWidget(ledger(true));
    expect(tester.widget<GestureDetector>(find.byType(GestureDetector)).onTap, isNull);
    expect(find.byWidgetPredicate((w) => w is Semantics && w.properties.button == true && w.properties.enabled == false), findsOneWidget);
    await tester.pumpWidget(ledger(false));
    await tester.tap(find.text('start'));
    await tester.pump();
    expect([find.text('tapped').evaluate().length, events], [1, ['tapped']]);
  });
  testWidgets('${p}: a listener that re-enters waits for the publication in progress', (tester) async {
    final key = GlobalKey<${p}q.LedgerState>();
    final events = <String>[];
    ProtoActionDispatch<void>? nested;
    await tester.pumpWidget(wrap(${p}q.Ledger(key: key, allowed: 'ok', next: 'ok', locked: false, initial: 'start',
        onChanged: (v) { events.add('changed:\$v'); if (events.length == 1) nested = key.currentState!.handle.bump(); },
        onAudit: (n) => events.add('audit:\$n'))));
    final handle = key.currentState!.handle;
    handle.ordered();
    expect([nested!.queued, events, handle.count], [true, ['changed:ok', 'audit:1.0', 'changed:ok'], 2.0]);
  });
  testWidgets('${p}: a throwing listener does not hide the next signal', (tester) async {
    final key = GlobalKey<${p}e.LedgerState>();
    final audits = <double>[];
    await tester.pumpWidget(wrap(${p}e.Ledger(key: key, allowed: 'ok', next: 'ok', locked: false, initial: 'start',
        onChanged: (_) => throw StateError('listener'), onAudit: audits.add)));
    final handle = key.currentState!.handle;
    expect(() => handle.ordered(), throwsA(isA<ProtoPostCommitFailure>()));
    expect([handle.value, audits], ['ok', [1.0]]);
  });
  testWidgets('${p}: a fixed input keeps its presence and the inputs it last accepted', (tester) async {
    final key = GlobalKey<${p}f.ControlledToggleState>();
    final changes = <bool>[];
    await tester.pumpWidget(wrap(${p}f.ControlledToggle(key: key, onActiveChange: (c) => changes.add(c.active))));
    final handle = key.currentState!.handle;
    handle.activate();
    await tester.pump();
    expect([handle.active, find.text('On').evaluate().length, changes], [true, 1, [true]]);
    await tester.pumpWidget(wrap(${p}f.ControlledToggle(key: key, active: false, disabled: true)));
    expect(tester.takeException(), isArgumentError);
    expect([handle.active, handle.disabled], [true, false]);
  });
  testWidgets('${p}: clock.now reads a monotonic clock in milliseconds', (tester) async {
    final key = GlobalKey<${p}t.ProbeState>();
    await tester.pumpWidget(wrap(${p}t.Probe(key: key)));
    final handle = key.currentState!.handle;
    const input = ${p}t.ProbeData1_a(${p}t.ProbeData0());
    final first = handle.exercise(input).outcome!.value!;
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    final elapsed = handle.exercise(input).outcome!.value! - first;
    expect(elapsed >= 15 && elapsed < 10000, isTrue, reason: '\$elapsed');
  });
  testWidgets('${p}: an unserialized staged entry commits atomically and keeps nothing when it fails', (tester) async {
    final key = GlobalKey<${p}a.LatchedVersionState>();
    await tester.pumpWidget(wrap(${p}a.LatchedVersion(key: key, initial: 5)));
    final handle = key.currentState!.handle;
    expect(handle.verify(3).outcome!.status, ProtoActionStatus.completed);
    expect(handle.count, 4.0);
    expect(() => handle.verify(0), throwsA(isA<ProtoActionFailure>()));
    expect(handle.count, 4.0);
  });`;
  // Text relations belong to the native backend; legacy Dart emits unsupported String operators.
  const nativeTextOrder = `
  testWidgets('native: text relations follow UTF-16 code-unit order', (tester) async {
    final key = GlobalKey<nativeu.Utf16OrderState>();
    Future<String> order(String left, String right) async {
      await tester.pumpWidget(wrap(nativeu.Utf16Order(key: key, left: left, right: right)));
      return key.currentState!.handle.order;
    }
    // U+10000 begins with D800 in UTF-16, before the BMP code unit E000.
    expect(await order('\\u{10000}', '\\u{E000}'), '1100');
    expect(await order('\\u{E000}', '\\u{10000}'), '0011');
    expect(await order('\\u{10000}', '\\u{10000}'), '0101');
  });
`;
  const imports = Object.keys(ids)
    .map((k) => `import 'package:ledger_probe/native_${k}.dart' as native${k[0]};`)
    .concat("import 'package:ledger_probe/native_utf16.dart' as nativeu;")
    .join('\n');
  writeFileSync(
    path.join(env.dir, 'test/native_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/proto_support.dart';
${imports}
Widget wrap(Widget child) => Directionality(textDirection: TextDirection.ltr, child: child);
void main() {${suite('native')}${nativeTextOrder}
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
  // Controls, one per behaviour, each failing its own test: without its repaint the native
  // widget keeps the old text; without its first case's body the union match answers like the
  // other cases; a wrong payload read answers the wrong error; a record comparing list identity
  // loses equality with a copy; without its gate the disabled root still takes taps; a staged
  // write made in place survives its failed entry, and a read of the field instead of its
  // pending local signals the old count; an activated root without its gate takes
  // taps while locked; an entry outside the dispatcher runs inside the publication it re-enters;
  // a signal delivered in place lets its throwing listener hide the next one; a missing presence
  // check accepts a switch; a constant in place of the clock reads no elapsed time; and an
  // unserialized staged write made in place survives its failed entry.
  const after = (marker, from, to) => (text) => {
    const at = text.indexOf(marker);
    return text.slice(0, at) + text.slice(at).replace(from, to);
  };
  // Compare scalar values instead of UTF-16 code units in this one native module.
  // Dart must compile the mutant; the widget's handle assertion is what should reject it.
  const scalarOrder = (text) =>
    text.replaceAll('a.compareTo(b)', '_compareScalars(a, b)') +
    `
int _compareScalars(String a, String b) {
  final left = a.runes.toList();
  final right = b.runes.toList();
  for (var i = 0; i < left.length && i < right.length; i++) {
    final comparison = left[i].compareTo(right[i]);
    if (comparison != 0) return comparison;
  }
  return left.length.compareTo(right.length);
}
`;
  const mutants = {
    utf16: [['a.compareTo(b)', scalarOrder]],
    choice: [['setState(() {});', '']],
    provider: [['mounted ? widget.value : p0', "'stale'"]],
    reader: [["_ctx_level = LEVEL.depend(context, 'ContextReader.level');", '']],
    slot: [['widget.child ?? const SizedBox.shrink()', 'const SizedBox.shrink()']],
    union: [["_log = 'a';", '']],
    nested: [['(current as NestedTaggedProbeData2_err).payload.error', "'?'"]],
    record: [['sameTokens(captured, other.captured)', 'identical(captured, other.captured)']],
    press: [['_count >= 4.0 ? null : ', '']],
    staged: [
      ['      value = widget.next;\n', '      _value = value = widget.next;\n'],
      ['onTap: widget.locked ? null : _guarded', 'onTap: _guarded'],
    ],
    order: [
      [
        '_ordered() {',
        after('_ordered() {', 'pendingEffect_2 = (count,);', 'pendingEffect_2 = (_count,);'),
      ],
    ],
    queue: [
      [
        '_bump() {\n    return _actions.run<void>',
        '_bump() {\n    return ProtoActionDispatcher(() => mounted).run<void>',
      ],
    ],
    effects: [
      [
        '_ordered() {',
        after(
          '_ordered() {',
          /_actions\.effect\(\(\) \{\n\s*(widget\.onChanged\?\.call\(prepared\);)\n\s*\}\);/,
          '$1'
        ),
      ],
    ],
    fixed: [[/ *if \(\(oldWidget\.active == null\)[^]*?\n {4}\}\n/, '']],
    time: [['final operand = protoNow();', 'final operand = 0.0;']],
    atomic: [['    count = expected;\n', '    _count = count = expected;\n']],
  };
  write((text, key) => {
    for (const [from, to] of mutants[key] ?? []) {
      if (typeof to === 'function') {
        const next = to(text);
        assert.notEqual(next, text, `${key} mutant applies`);
        text = next;
        continue;
      }
      assert.ok(
        typeof from === 'string' ? text.includes(from) : from.test(text),
        `${key} mutant applies`
      );
      text = text.replace(from, to);
    }
    return text;
  });
  const failed = flutterTest();
  assert.notEqual(failed.status, 0, 'the suite passed with mutants applied');
  assert.match(failed.stdout, /native: text relations follow UTF-16 code-unit order \[E\]/);
  assert.match(failed.stdout, /native: an action commits, repaints and returns its value \[E\]/);
  assert.match(failed.stdout, /native: a provider exposes its context and renders its slot \[E\]/);
  assert.match(failed.stdout, /native: a reader tracks its context and fails when missing \[E\]/);
  assert.match(failed.stdout, /native: a slot renders its child or shrinks when absent \[E\]/);
  assert.match(
    failed.stdout,
    /native: union values construct, compare and read their payload \[E\]/
  );
  assert.match(failed.stdout, /native: a union match takes its case \[E\]/);
  assert.match(
    failed.stdout,
    /native: a record copies its lists and compares and hashes their items \[E\]/
  );
  for (const name of [
    'a press commits its entry until the root disables itself',
    'a failed staged entry publishes nothing',
    'a commit signals its pending values in order once they are visible',
    'an activated root takes taps until it disables itself',
    'a listener that re-enters waits for the publication in progress',
    'a throwing listener does not hide the next signal',
    'a fixed input keeps its presence and the inputs it last accepted',
    'clock.now reads a monotonic clock in milliseconds',
    'an unserialized staged entry commits atomically and keeps nothing when it fails',
  ])
    assert.ok(failed.stdout.includes(`native: ${name} [E]`), `${name} catches its mutant`);
});

test('native Flutter lowers transactional effects, pending helpers, observers, dynamic inputs and lifecycle', async () => {
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { flutterLifecycleProbe, flutterLocalCounter, flutterTaskProbe, flutterTransactionProbe } =
    await import('./fixtures/flutter-segment-programs.ts');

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
  assert.match(
    txDart,
    /void didChangeDependencies\(\) \{\s*super\.didChangeDependencies\(\);\s*_observeInputs\(\);/
  );
  assert.match(
    txDart,
    /void didUpdateWidget\(covariant FlutterTransactionProbe oldWidget\) \{\s*super\.didUpdateWidget\(oldWidget\);\s*_observeInputs\(\);/
  );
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
  assert.match(prefixedDart, /protoCleanup\(\(\) => /);
  assert.match(prefixedDart, /protoReportErrors\(errors\);/);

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
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
            source: span,
          },
        ],
      },
      {
        binding: bind('initTags', 'tokens'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'tokens', values: ['a'] } },
            source: span,
          },
        ],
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
            value: { kind: 'lit', value: { kind: 'tokens', values: ['b'] } },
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
  assert.equal(supportsDartModule(analyzeComponent(flutterLocalCounter(), 'flutter')), true);
  assert.equal(supportsDartModule(analyzeComponent(flutterTaskProbe('latest'), 'flutter')), true);
  const fixedCtrl = structuredClone(program('ir/backend-programs/passiveSelection'));
  delete fixedCtrl.controlled[0].local;
  fixedCtrl.props[0].controlMode = 'fixed-instance';
  assert.equal(supportsDartModule(analyzeComponent(fixedCtrl, 'flutter')), true);
  const withCap = structuredClone(program('ir/backend-programs/passiveSelection'));
  withCap.capabilities = [{ kind: 'focusScope', inputs: [], source: withCap.source }];
  assert.equal(supportsDartModule(analyzeComponent(withCap, 'flutter')), true);
  const withResponse = structuredClone(flutterLocalCounter());
  withResponse.connections[0].response = { kind: 'prevent-default', when: 'caption' };
  assert.equal(supportsDartModule(analyzeComponent(withResponse, 'flutter')), false);
});

test('native Flutter defines lifecycle calls and context reads used only by input observers', async () => {
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { flutterLifecycleProbe, flutterRecordObserverProbe } =
    await import('./fixtures/flutter-segment-programs.ts');

  const lifeDart = emitFlutter(flutterLifecycleProbe());
  assert.match(lifeDart, /ProtoActionDispatch<void> _created_2\(\) \{/);
  assert.match(lifeDart, /ProtoActionDispatch<void> _ended\(\) \{/);

  const ctxObs = structuredClone(program('ir/backend-programs/contextReader'));
  const span = ctxObs.source;
  ctxObs.view = { kind: 'element', tag: 'span', children: [], source: span };
  ctxObs.observers = [{ watched: ['visibleLevel'], fn: 'onCtx', source: span }];
  ctxObs.actions = [{ name: 'notify', fn: 'onCtx' }];
  ctxObs.behaviors.push({
    binding: { id: 'onCtx', name: 'onCtx', type: 'unit', source: span },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: span }],
  });
  const ctxDart = emitFlutter(ctxObs);
  assert.match(ctxDart, /late ProtoContextSource<String> _ctx_level;/);
  assert.match(ctxDart, /_ctx_level = LEVEL\.readOnce\(context, 'ContextReader\.level'\);/);
  assert.match(ctxDart, /_ctx_level = LEVEL\.depend\(context, 'ContextReader\.level'\);/);
  assert.match(ctxDart, /_observed = _ctx_level\.read\(\);/);

  const obsDart = emitFlutter(flutterRecordObserverProbe());
  assert.match(
    obsDart,
    /bool sameFlutterRecordObserverProbeData0\([\s\S]*?\) => sameNumber\(left\.value, right\.value\);/
  );
  assert.match(
    obsDart,
    /final observerChanged =\s*!sameFlutterRecordObserverProbeData0\(\s*beforeCommit,\s*afterCommit,?\s*\);/
  );
});

test('Flutter emits one confirmed view action after creation and before cleanup', async (t) => {
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const generated = emitFlutter(confirmedLifecycleCounter());
  const env = sdk(t);
  if (!env) return;
  writeFileSync(path.join(env.dir, 'lib/confirmed.dart'), generated);
  writeFileSync(
    path.join(env.dir, 'test/confirmed_test.dart'),
    `
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/confirmed.dart';
void main() {
  testWidgets('attach, repaint, detach, new owner', (tester) async {
    final log = <String>[];
    Widget view() => Directionality(textDirection: TextDirection.ltr,
      child: LifecycleCounter(onEnded: log.add));
    await tester.pumpWidget(view());
    await tester.pumpWidget(view());
    await tester.pump();
    expect(log, ['creation', 'confirmation']);
    await tester.pumpWidget(const SizedBox());
    expect(log, ['creation', 'confirmation', 'ended']);
    await tester.pumpWidget(view());
    expect(log, ['creation', 'confirmation', 'ended', 'creation', 'confirmation']);
  });
}
`
  );
  env.ok(flutter, ['--suppress-analytics', 'test', '--no-pub', 'test/confirmed_test.dart']);
});

test('native transactional, observer, controlled and lifecycle widgets pass in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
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
  const imports = aliases
    .map(([k, a]) => `import 'package:ledger_probe/native_${k}.dart' as native${a};`)
    .join('\n');
  writeFileSync(
    path.join(env.dir, 'test/tx_native_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
${imports}
Widget wrap(Widget child) => Directionality(textDirection: TextDirection.ltr, child: child);
void main() {${suite('native')}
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
  write((text, key) =>
    key === 'controlled' ? text.replace('_observed = afterCommit;', '') : text
  );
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

test('native Flutter C-PROPS-0009 fallback props analyze clean and distinguish missing from null/invalid in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { AUTHORING_DECLARATIONS, createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const repoRoot = path.resolve(import.meta.dirname, '../../..');
  const entry = path.join(import.meta.dirname, '__flutter_fallback_probe.proto.ts');
  const source = `
    import { definePrototype, text } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'fallback-probe',
      setup(def) {
        const props = def.props.define({
          size: {
            type: 'enum',
            options: ['xs', 'sm', 'base', 'lg', 'xl'],
            default: 'base',
            empty: 'fallback',
          },
          count: {
            type: 'number',
            default: 10,
            empty: 'fallback',
          },
          range: {
            type: 'number-list',
            default: [0, 1],
            constraints: { minLength: 2, sorted: 'asc' },
            empty: 'fallback',
          },
          scores: {
            type: 'number-list',
            default: [1, 2],
            empty: 'fallback',
          },
          ${NULLABLE_PROPS}
          tone: { type: 'enum', options: ['soft', 'loud'], optional: true, empty: 'fallback' },
          marks: {
            type: 'number-list',
            optional: true,
            constraints: { sorted: 'asc' },
            empty: 'fallback',
          },
        });
        const countChanges = def.state.define<number>('countChanges', { initialize: () => 0 });
        def.observe(
          props.count,
          def.action('onCountChange', (run) => {
            run.set(countChanges, run.get(countChanges) + 1);
          })
        );
        const toneText = def.derive<string>('toneText', (read) => {
          const tone = read.get(props.tone);
          return tone.kind === 'omitted' ? 'none' : tone.value;
        });
        ${NULLABLE_TEXT}
        def.expose.state('amounts', amounts);
        def.expose.state('toneText', toneText);
        def.expose.state('marks', props.marks);
        def.expose.state('size', props.size);
        def.expose.state('count', props.count);
        def.expose.state('range', props.range);
        def.expose.state('scores', props.scores);
        def.expose.state('countChanges', countChanges);
        return (r) => r.el('div', {}, [r.get(props.size)]);
      },
    });
  `;
  const prog = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(prog, {
    fileName: entry,
    publicName: 'FallbackProbe',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const dart = emitFlutter(produced.component);
  writeFileSync(path.join(env.dir, 'lib/fallback_probe.dart'), dart);
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib/fallback_probe.dart']);
  writeFileSync(
    path.join(env.dir, 'test/fallback_probe_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/fallback_probe.dart';

Widget wrap(Widget child) => Directionality(textDirection: TextDirection.ltr, child: child);

void main() {
  testWidgets('fallback props distinguish omitted from explicit null and invalid', (tester) async {
    final key = GlobalKey<FallbackProbeState>();
    await tester.pumpWidget(
      wrap(
        FallbackProbe(
          key: key,
          size: 'bogus',
          count: double.nan,
          range: const <double>[5.0, 1.0],
          scores: const <double>[double.nan],
          tone: 'bogus',
          marks: const <double>[2, 1],
          amount: double.nan,
          bound: 'x',
        ),
      ),
    );
    final handle = key.currentState!.handle;
    expect(handle.size, 'base');
    expect(handle.count, 10.0);
    expect(handle.range, [0.0, 1.0]);
    expect(handle.scores, [1.0, 2.0]);
    expect(handle.countChanges, 0.0);
    expect(handle.amounts, 'omitted|0');
    expect(handle.toneText, 'none');
    expect(handle.marks, null);

    // Int-backed and mutable lists convert to unmodifiable List<double> copies on updates
    final mutableRange = <int>[1, 2];
    final mutableScores = <num>[3, 4.5];
    await tester.pumpWidget(
      wrap(FallbackProbe(key: key, size: 'lg', count: 42, range: mutableRange, scores: mutableScores, tone: 'loud', marks: const <int>[1, 2], amount: 5, bound: 2)),
    );
    mutableRange.add(99);
    mutableScores.add(88);
    expect(handle.size, 'lg');
    expect(handle.count, 42.0);
    expect(handle.range, [1.0, 2.0]);
    expect(handle.scores, [3.0, 4.5]);
    expect(() => handle.range.add(3.0), throwsUnsupportedError);
    expect(() => handle.scores.add(5.0), throwsUnsupportedError);
    expect(handle.countChanges, 1.0);
    expect(handle.amounts, '5|2');
    expect(handle.toneText, 'loud');
    expect(handle.marks, [1.0, 2.0]);

    // An invalid value with the same shape as the old generic sentinel retains prevValid.
    await tester.pumpWidget(
      wrap(FallbackProbe(key: key, size: 'lg', count: const Object(), range: null, scores: null, tone: null, marks: null, amount: const Object(), bound: double.infinity)),
    );
    expect(handle.size, 'lg');
    expect(handle.count, 42.0);
    expect(handle.range, [1.0, 2.0]);
    expect(handle.scores, [3.0, 4.5]);
    expect(handle.countChanges, 1.0);
    expect(handle.amounts, '5|2');
    expect(handle.toneText, 'loud');
    expect(handle.marks, [1.0, 2.0]);

    // Explicit null retains prevValid and does not re-trigger observer
    await tester.pumpWidget(
      wrap(FallbackProbe(key: key, size: null, count: null, range: null, scores: null, tone: null, marks: null, amount: null, bound: null)),
    );
    expect(handle.size, 'lg');
    expect(handle.count, 42.0);
    expect(handle.range, [1.0, 2.0]);
    expect(handle.scores, [3.0, 4.5]);
    expect(handle.countChanges, 1.0);
    expect(handle.amounts, 'null|null');
    expect(handle.toneText, 'loud');
    expect(handle.marks, [1.0, 2.0]);

    // Invalid retains prevValid and does not re-trigger observer
    await tester.pumpWidget(
      wrap(
        FallbackProbe(
          key: key,
          size: 'invalid',
          count: double.nan,
          range: const [9, 1],
          scores: const <double>[double.infinity],
          tone: 'bogus',
          marks: const <double>[2, 1],
          amount: double.nan,
          bound: double.nan,
        ),
      ),
    );
    expect(handle.size, 'lg');
    expect(handle.count, 42.0);
    expect(handle.range, [1.0, 2.0]);
    expect(handle.scores, [3.0, 4.5]);
    expect(handle.countChanges, 1.0);
    expect(handle.amounts, 'null|null');
    expect(handle.toneText, 'loud');
    expect(handle.marks, [1.0, 2.0]);

    // Omitting props resets to declared default, clears prevValid, and triggers observer
    await tester.pumpWidget(wrap(FallbackProbe(key: key)));
    expect(handle.size, 'base');
    expect(handle.count, 10.0);
    expect(handle.range, [0.0, 1.0]);
    expect(handle.scores, [1.0, 2.0]);
    expect(handle.countChanges, 2.0);
    expect(handle.amounts, 'omitted|0');
    expect(handle.toneText, 'none');
    expect(handle.marks, null);

    // Explicit null after omission stays on default
    await tester.pumpWidget(
      wrap(FallbackProbe(key: key, size: null, count: null, range: null, scores: null, tone: null, marks: null)),
    );
    expect(handle.size, 'base');
    expect(handle.count, 10.0);
    expect(handle.range, [0.0, 1.0]);
    expect(handle.scores, [1.0, 2.0]);
    expect(handle.countChanges, 2.0);
    expect(handle.toneText, 'none');
    expect(handle.marks, null);
  });
}
`
  );
  const tested = env.run(flutter, [
    '--suppress-analytics',
    'test',
    '--reporter',
    'expanded',
    'test/fallback_probe_test.dart',
  ]);
  assert.equal(tested.status, 0, tested.stdout + tested.stderr);
  t.diagnostic(tested.stdout.trim().split('\n').at(-1));
});

test('a number is written and read in a format in Dart as on the Web', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  writeFileSync(path.join(env.dir, 'lib/number_words.dart'), emitFlutter(numberWords()));
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib']);
  writeFileSync(path.join(env.dir, 'test/number_words_test.dart'), numberWordsDart());
  env.ok(flutter, ['--suppress-analytics', 'test', 'test/number_words_test.dart']);
});

test('list operations by position report in Dart what they report on every target', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  writeFileSync(
    path.join(env.dir, 'lib/list_position.dart'),
    emitFlutter(listPosition().component)
  );
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib']);
  writeFileSync(path.join(env.dir, 'test/list_position_test.dart'), listPositionDart());
  env.ok(flutter, ['--suppress-analytics', 'test', 'test/list_position_test.dart']);
});

test('a value of every kind a form can hold reports in Dart what it reports on every target', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  writeFileSync(path.join(env.dir, 'lib/plain_value.dart'), emitFlutter(plainValue().component));
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib']);
  writeFileSync(path.join(env.dir, 'test/plain_value_test.dart'), plainValueDart());
  env.ok(flutter, ['--suppress-analytics', 'test', 'test/plain_value_test.dart']);
});

test('a control label names its Flutter target and runs its action in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { authoredSource } = await import('./fixtures/authoring-source.mjs');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const traits = new URL('./fixtures/authoring-native-traits/traits.proto.ts.txt', import.meta.url);
  for (const [file, name] of [
    ['labelled_button', 'LabelledButton'],
    ['labelled_focus', 'LabelledFocus'],
    ['field_label', 'FieldLabel'],
  ])
    writeFileSync(
      path.join(env.dir, `lib/${file}.dart`),
      emitFlutter(authoredSource(traits, name, name).component)
    );
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib']);
  writeFileSync(
    path.join(env.dir, 'test/control_label_test.dart'),
    `import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/field_label.dart';
import 'package:ledger_probe/labelled_button.dart';
import 'package:ledger_probe/labelled_focus.dart';
import 'package:ledger_probe/proto_support.dart';

final button = GlobalKey<LabelledButtonState>();
final a = ControlLabelRef();
final b = ControlLabelRef();
InstanceAssociations on(ControlLabelRef ref) => InstanceAssociations(controlLabel: ref);
Widget label(ControlLabelRef ref, {String text = 'Alerts', bool naming = true, bool activation = true}) =>
    FieldLabel(text: text, naming: naming, activation: activation, instanceAssociations: on(ref));
Widget target(ControlLabelRef? ref, {String name = '', bool disabled = false}) => LabelledButton(
      key: button,
      name: name,
      disabled: disabled,
      instanceAssociations: ref == null ? null : on(ref),
    );
Future<void> show(WidgetTester tester, List<Widget> children) => tester.pumpWidget(
      Directionality(textDirection: TextDirection.ltr, child: Column(children: children)),
    );
String name(WidgetTester tester) => tester.getSemantics(find.byType(LabelledButton)).label;
double get count => button.currentState!.handle.count;

void main() {
  testWidgets('names, renames and activates', (tester) async {
    final semantics = tester.ensureSemantics();
    await show(tester, [target(a), label(a)]);
    expect(name(tester), 'Alerts');
    await tester.tap(find.text('Alerts'));
    expect(count, 1);
    await show(tester, [target(a), label(a, text: 'News')]);
    expect(name(tester), 'News');
    await show(tester, [target(a, name: 'Own'), label(a)]);
    expect(name(tester), startsWith('Own'));
    expect(name(tester), isNot(contains('Alerts')));
    await show(tester, [target(a, disabled: true), label(a)]);
    await tester.tap(find.text('Alerts'));
    expect(count, 1);
    expect(name(tester), 'Alerts');
    await show(tester, [target(a), label(a)]);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.tap(find.text('Alerts'));
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    expect(count, 1);
    await show(tester, [target(a), label(a, activation: false)]);
    await tester.tap(find.text('Alerts'));
    expect(count, 1);
    expect(name(tester), 'Alerts');
    await show(tester, [target(a), label(a, naming: false)]);
    expect(name(tester), 'Content');
    await tester.tap(find.text('Alerts'));
    expect(count, 2);
    semantics.dispose();
  });

  testWidgets('follows the only mounted pair', (tester) async {
    final semantics = tester.ensureSemantics();
    await show(tester, [target(a), label(b)]);
    expect(name(tester), 'Content');
    await tester.tap(find.text('Alerts'));
    expect(count, 0);
    await show(tester, [target(b), label(b)]);
    expect(name(tester), 'Alerts');
    await tester.tap(find.text('Alerts'));
    expect(count, 1);
    await show(tester, [target(null), label(b)]);
    expect(name(tester), 'Content');
    await show(tester, [target(b), label(b), label(b, text: 'Second')]);
    expect(name(tester), 'Content');
    await tester.tap(find.text('Second'));
    expect(count, 1);
    await show(tester, [target(b), label(b)]);
    expect(name(tester), 'Alerts');
    await show(tester, [target(b)]);
    expect(name(tester), 'Content');
    await show(tester, [target(b), label(b)]);
    expect(name(tester), 'Alerts');
    semantics.dispose();
  });

  testWidgets('focuses a focusable target before its action', (tester) async {
    final key = GlobalKey<LabelledFocusState>();
    await show(tester, [
      LabelledFocus(key: key, instanceAssociations: on(a)),
      label(a),
    ]);
    await tester.tap(find.text('Alerts'));
    await tester.pump();
    expect(key.currentState!.handle.count, 1);
    expect(Focus.of(tester.element(find.text('Content'))).hasPrimaryFocus, isTrue);
  });
}
`
  );
  env.ok(flutter, ['--suppress-analytics', 'test', '--no-pub', 'test/control_label_test.dart']);
  // Negative controls: each support mutant fails the cases that rely on it.
  const support = path.join(env.dir, 'lib/proto_support.dart');
  const source = readFileSync(support, 'utf8');
  for (const [from, to] of [
    ['_labels.length != 1 ||', '_labels.isEmpty ||'],
    ['for (final target in _targets) target.markNeedsSemanticsUpdate();', ''],
    ['keys.isShiftPressed)) {', 'false)) {'],
  ]) {
    assert.equal(source.split(from).length, 2, from);
    writeFileSync(support, source.replace(from, to));
    const result = env.run(flutter, [
      '--suppress-analytics',
      'test',
      '--no-pub',
      'test/control_label_test.dart',
    ]);
    assert.equal(result.status, 1, `${from}\n${result.stdout}`);
  }
});

const svgProbe = `
import { definePrototype, type SvgFactories, type SvgNode } from '@proto.ui/core/authoring';

const arms: Record<'left' | 'right', (svg: SvgFactories) => SvgNode> = {
  left: (svg) => svg.rect({ x: 30, y: 10, width: 5, height: 10, fill: '#00f' }),
  right: (svg) => svg.rect({ x: 35, y: 10, width: 5, height: 10, fill: '#00f' }),
};
export default definePrototype({
  name: 'svg-probe',
  setup(def) {
    const props = def.props.define({
      ink: { type: 'string', default: 'none' },
      side: { type: 'enum', options: ['left', 'right'], default: 'left' },
    });
    return (view) =>
      view.svg.root({ viewBox: '0 0 40 30', width: 80, height: 80 }, [
        view.svg.rect({ width: 10, height: 10, fill: 'red' }),
        view.svg.rect({ x: 5, width: 5, height: 10, fill: 'blue' }),
        view.svg.path({ d: 'M10 0H20V10H10ZM13 3H17V7H13Z', fillRule: 'evenodd', fill: 'red' }),
        view.svg.rect({ width: 10, height: 4, fill: 'red', transform: 'matrix(0 1 -1 0 30 0)' }),
        view.svg.path({ d: 'M35 1A4 2 90 0 1 35 9Z', fill: 'red' }),
        view.svg.g({ opacity: 0.5 }, [
          view.svg.rect({ y: 10, width: 10, height: 10, fill: 'red' }),
          view.svg.rect({ y: 10, width: 10, height: 10, fill: 'blue' }),
        ]),
        view.svg.rect({ x: 10, y: 10, width: 10, height: 10, fill: 'currentColor' }),
        view.svg.rect({ x: 20, y: 10, width: 10, height: 10, fill: view.get(props.ink) }),
        arms[view.get(props.side)](view.svg),
        view.svg.line({ x1: 5, y1: 25, x2: 15, y2: 25, stroke: 'red', strokeWidth: 4 }),
        view.svg.line({
          x1: 25, y1: 25, x2: 35, y2: 25, stroke: 'red', strokeWidth: 4, strokeLinecap: 'round',
        }),
      ]);
  },
});
`;

test('native Flutter SVG paints authored geometry, follows ambient color and repaints only on change in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { AUTHORING_DECLARATIONS, createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const entry = path.join(import.meta.dirname, '__flutter_svg_probe.proto.ts');
  const produced = produceComponentIR(
    createProtoProgram({
      rootNames: [entry],
      currentDirectory: path.resolve(import.meta.dirname, '../../..'),
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      sourceOverrides: { [entry]: svgProbe },
    }),
    { fileName: entry, publicName: 'SvgProbe', exportName: 'default' }
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const dart = emitFlutter(produced.component);
  const file = path.join(env.dir, 'lib/svg_probe.dart');
  writeFileSync(file, dart);
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib/svg_probe.dart']);
  writeFileSync(
    path.join(env.dir, 'test/svg_probe_test.dart'),
    `import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/svg_probe.dart';

const red = 0xFFFF0000, blue = 0xFF0000FF, green = 0xFF008000, none = 0;
const boundary = Key('boundary');

Widget scene(Widget child) => Directionality(
  textDirection: TextDirection.ltr,
  child: Center(child: RepaintBoundary(key: boundary, child: child)),
);

/// Colors at viewBox points: the box is drawn at twice its size, centered in 80 by 80.
Future<List<int>> colors(WidgetTester tester, List<(double, double)> points) async {
  final render = tester.renderObject<RenderRepaintBoundary>(find.byKey(boundary));
  expect(render.size, const Size(80, 80));
  final data = await tester.runAsync(() async {
    final image = await render.toImage();
    return image.toByteData(format: ui.ImageByteFormat.rawStraightRgba);
  });
  final bytes = data!.buffer.asUint8List();
  return [
    for (final (x, y) in points)
      () {
        final at = ((y * 2 + 10).floor() * 80 + (x * 2).floor()) * 4;
        return bytes[at + 3] << 24 | bytes[at] << 16 | bytes[at + 1] << 8 | bytes[at + 2];
      }(),
  ];
}

CustomPainter painter(WidgetTester tester) =>
    tester.widget<CustomPaint>(find.byType(CustomPaint)).painter!;

void main() {
  testWidgets('geometry, order, transforms and strokes', (tester) async {
    await tester.pumpWidget(scene(const SvgProbe()));
    expect(await colors(tester, [(2, 5), (7, 5)]), [red, blue], reason: 'document order');
    expect(await colors(tester, [(11, 5), (15, 5)]), [red, none], reason: 'even-odd hole');
    expect(await colors(tester, [(28, 8), (22, 2)]), [red, none], reason: 'matrix');
    expect(await colors(tester, [(36, 5), (34, 5), (38.5, 5)]), [red, none, none], reason: 'arc');
    expect(await colors(tester, [(10, 26.5), (10, 28), (4, 25), (24, 25)]), [red, none, none, red],
        reason: 'stroke width and caps');
  });
  testWidgets('group opacity composites one picture', (tester) async {
    await tester.pumpWidget(scene(const SvgProbe()));
    final [pixel] = await colors(tester, [(5, 15)]);
    expect(pixel & 0xFFFFFF, 0x0000FF);
    expect(pixel >>> 24, closeTo(128, 1));
  });
  testWidgets('dynamic paint and geometry', (tester) async {
    await tester.pumpWidget(scene(const SvgProbe()));
    expect(await colors(tester, [(25, 15), (32, 15), (38, 15)]), [none, blue, none]);
    await tester.pumpWidget(scene(const SvgProbe(ink: 'green', side: 'right')));
    expect(await colors(tester, [(25, 15), (32, 15), (38, 15)]), [green, none, blue]);
  });
  testWidgets('currentColor is the nearest ambient color', (tester) async {
    const at = [(15.0, 15.0)];
    Widget text(Color color, Widget child) =>
        DefaultTextStyle(style: TextStyle(color: color), child: child);
    Widget icon(Color color, Widget child) =>
        IconTheme(data: IconThemeData(color: color), child: child);
    await tester.pumpWidget(scene(const SvgProbe()));
    expect(await colors(tester, at), [0xFF000000]);
    await tester.pumpWidget(scene(text(const Color(red), icon(const Color(blue), const SvgProbe()))));
    expect(await colors(tester, at), [blue]);
    await tester.pumpWidget(scene(icon(const Color(blue), text(const Color(red), const SvgProbe()))));
    expect(await colors(tester, at), [red]);
  });
  testWidgets('repaints only when a painted value changes', (tester) async {
    await tester.pumpWidget(scene(const SvgProbe(ink: 'red')));
    final first = painter(tester);
    await tester.pumpWidget(scene(SvgProbe(key: UniqueKey(), ink: 'red')));
    expect(painter(tester), isNot(same(first)));
    expect(painter(tester).shouldRepaint(first), isFalse);
    await tester.pumpWidget(scene(const SvgProbe(ink: 'blue')));
    expect(painter(tester).shouldRepaint(first), isTrue);
  });
}
`
  );
  const flutterTest = () =>
    env.run(flutter, [
      '--suppress-analytics',
      'test',
      '--reporter',
      'expanded',
      'test/svg_probe_test.dart',
    ]);
  const passed = flutterTest();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  // Each control breaks one rule of the painter; exactly the tests that rely on it must notice.
  const controls = [
    [/\.\.fillType = PathFillType\.evenOdd/, '', ['geometry, order, transforms and strokes']],
    [/canvas\.saveLayer\([^;]*;/, 'canvas.save();', ['group opacity composites one picture']],
    [
      /bool shouldRepaint\([^;]*;/,
      (text) => text.replace(/=>[^;]*/, '=> false'),
      ['dynamic paint and geometry', 'repaints only when a painted value changes'],
    ],
  ];
  for (const [from, to, names] of controls) {
    const mutant = dart.replace(from, to);
    assert.notEqual(mutant, dart, `${names[0]} mutant applies`);
    writeFileSync(file, mutant);
    const failed = flutterTest();
    assert.notEqual(failed.status, 0, `the suite passed with a mutant for: ${names[0]}`);
    assert.deepEqual(
      [...new Set([...failed.stdout.matchAll(/: ([^:\n]+) \[E\]/g)].map((match) => match[1]))],
      names
    );
  }
});

test('the official Button takes taps and keys, and prevents only its own Space in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const root = path.resolve(import.meta.dirname, '../../..');
  const entry = path.join(root, 'packages/prototypes/base/src/button/button.proto.ts');
  const listener = path.join(import.meta.dirname, '__flutter_keys_probe.proto.ts');
  const hidden = path.join(import.meta.dirname, '__flutter_hidden_probe.proto.ts');
  const program = createProtoProgram({
    rootNames: [entry, listener, hidden],
    project: path.join(root, 'tsconfig.json'),
    sourceOverrides: {
      [listener]: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'keys-probe',
  setup(def) {
    const key = def.expose.event<string>('key');
    const code = def.expose.event<string>('code');
    const report = def.action('report', (run, facts: { key: string; code: string; repeat: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
      run.emit(key, facts.key);
      run.emit(code, facts.code);
    });
    def.event.on('key.down', report);
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});
`,
      [hidden]: `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'hidden-probe',
  setup(def) {
    const props = def.props.define({ hidden: { type: 'boolean', empty: 'fallback', default: true } });
    asAccessible().tree({ hidden: props.hidden });
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});
`,
    },
  });
  const outputs = {};
  for (const [file, publicName] of [
    [entry, 'Button'],
    [listener, 'KeysProbe'],
    [hidden, 'HiddenProbe'],
  ]) {
    const produced = produceComponentIR(program, { fileName: file, publicName });
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    outputs[publicName] = emitFlutter(produced.component);
  }
  const button = path.join(env.dir, 'lib/button.dart');
  writeFileSync(button, outputs.Button);
  writeFileSync(path.join(env.dir, 'lib/keys_probe.dart'), outputs.KeysProbe);
  writeFileSync(path.join(env.dir, 'lib/hidden_probe.dart'), outputs.HiddenProbe);
  env.ok(env.dart, [
    'analyze',
    '--fatal-infos',
    ...['button', 'keys_probe', 'hidden_probe'].map((name) => `lib/${name}.dart`),
  ]);
  writeFileSync(
    path.join(env.dir, 'test/button_test.dart'),
    `import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/button.dart';
import 'package:ledger_probe/hidden_probe.dart';
import 'package:ledger_probe/keys_probe.dart';

void main() {
  late List<String> log;
  setUp(() => log = []);

  /// An app whose own shortcuts stand for the defaults of Space and X.
  Widget app({bool disabled = false, FocusNode? other}) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.space): () => log.add('default space'),
        const SingleActivator(LogicalKeyboardKey.keyX): () => log.add('default x'),
      },
      child: KeysProbe(
        onKey: (key) => log.add('key $key'),
        onCode: (code) => log.add('code $code'),
        child: Column(
          children: [
            Button(
              disabled: disabled,
              onClick: () => log.add('click'),
              child: const SizedBox(width: 40, height: 40),
            ),
            Focus(focusNode: other, child: const SizedBox(width: 40, height: 40)),
          ],
        ),
      ),
    ),
  );
  ButtonState state(WidgetTester tester) => tester.state<ButtonState>(find.byType(Button));

  testWidgets('a tap and the activation keys press', (tester) async {
    await tester.pumpWidget(app());
    await tester.tap(find.byType(Button));
    expect(log, ['click']);
    state(tester).handle.focusSelf();
    await tester.pump();
    expect(state(tester).handle.focused, isTrue);
    log.clear();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(log, ['key Enter', 'code Enter', 'click']);
  });
  testWidgets('a focused button presses on Space and drops its default', (tester) async {
    await tester.pumpWidget(app());
    state(tester).handle.focusSelf();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    expect(log, ['key  ', 'code Space', 'click']);
    log.clear();
    await tester.sendKeyEvent(LogicalKeyboardKey.keyX);
    expect(log, ['key x', 'code KeyX', 'default x']);
  });
  testWidgets('focus elsewhere keeps the default of Space', (tester) async {
    final other = FocusNode();
    addTearDown(other.dispose);
    await tester.pumpWidget(app(other: other));
    other.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    expect(log, ['key  ', 'code Space', 'default space']);
  });
  testWidgets('a disabled button takes neither', (tester) async {
    await tester.pumpWidget(app(disabled: true));
    state(tester).handle.focusSelf();
    await tester.pump();
    expect(state(tester).handle.focused, isFalse);
    await tester.tap(find.byType(Button));
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(log.where((entry) => entry == 'click'), isEmpty);
  });
  testWidgets('a part hidden from assistive technology hides its slot', (tester) async {
    for (final hidden in [true, false]) {
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: HiddenProbe(hidden: hidden, child: const Text('inside')),
        ),
      );
      expect(find.bySemanticsLabel('inside'), hidden ? findsNothing : findsOneWidget);
    }
  });
  testWidgets('an unmounted button leaves no key listener', (tester) async {
    await tester.pumpWidget(app());
    state(tester).handle.focusSelf();
    await tester.pumpWidget(const SizedBox());
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    expect(tester.takeException(), isNull);
    expect(log, isEmpty);
  });
}
`
  );
  const flutterTest = () =>
    env.run(flutter, ['--suppress-analytics', 'test', '-r', 'expanded', 'test/button_test.dart']);
  const passed = flutterTest();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  for (const [from, to, names] of [
    [
      'onPress: _activate',
      'onPress: null',
      [
        'a tap and the activation keys press',
        'a focused button presses on Space and drops its default',
      ],
    ],
    [
      'return prevented;',
      'return false;',
      ['a focused button presses on Space and drops its default'],
    ],
  ]) {
    const mutant = outputs.Button.replace(from, to);
    assert.notEqual(mutant, outputs.Button, `${from} mutant applies`);
    writeFileSync(button, mutant);
    const failed = flutterTest();
    assert.deepEqual(
      [...new Set([...failed.stdout.matchAll(/: ([^:\n]+) \[E\]/g)].map((match) => match[1]))],
      names
    );
  }
});
