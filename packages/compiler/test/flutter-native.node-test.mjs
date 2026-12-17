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

test('native Flutter widgets render, commit, fail, signal and dispose like the old emitter', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const { emitFlutterModule } = await import('../src/emit/flutter.ts');
  const { supportsDartModule } = await import('../src/emit/dart-local.ts');
  const ids = {
    choice: 'override/source-switch/SwitchProbe-000bac0e',
    latched: 'ir/gpui-v6-programs/latchedVersion',
    badge: 'ir/gpui-v6-programs/readonlyBadge',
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
  };
  const write = (mutate = (text) => text) => {
    for (const [key, id] of Object.entries(ids)) {
      const ir = program(id);
      const text = emitFlutter(ir);
      assert.ok(supportsDartModule(analyzeComponent(ir, 'flutter')), `${id} is native`);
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
  // Controls, one per behaviour, each failing its own test: without its repaint the native
  // widget keeps the old text; without its first case's body the union match answers like the
  // other cases; a wrong payload read answers the wrong error; a record comparing list identity
  // loses equality with a copy; without its gate the disabled root still takes taps; a staged
  // write made in place survives its failed entry, and a read of the field instead of its
  // pending local signals the old count; an activated root without its gate takes
  // taps while locked; an entry outside the dispatcher runs inside the publication it re-enters;
  // a signal delivered in place lets its throwing listener hide the next one; a missing presence
  // check accepts a switch; and a constant in place of the clock reads no elapsed time.
  const after = (marker, from, to) => (text) => {
    const at = text.indexOf(marker);
    return text.slice(0, at) + text.slice(at).replace(from, to);
  };
  const mutants = {
    choice: [['setState(() {});', '']],
    union: [["_log = 'a';", '']],
    nested: [['(current as NestedTaggedProbeData2_err).payload.error', "'?'"]],
    record: [['sameTokens(captured, other.captured)', 'identical(captured, other.captured)']],
    press: [['_disabled_2() ? null : ', '']],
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
  for (const name of [
    'a press commits its entry until the root disables itself',
    'a failed staged entry publishes nothing',
    'a commit signals its pending values in order once they are visible',
    'an activated root takes taps until it disables itself',
    'a listener that re-enters waits for the publication in progress',
    'a throwing listener does not hide the next signal',
    'a fixed input keeps its presence and the inputs it last accepted',
    'clock.now reads a monotonic clock in milliseconds',
  ])
    assert.ok(failed.stdout.includes(`native: ${name} [E]`), `${name} catches its mutant`);
  assert.doesNotMatch(failed.stdout, /legacy: [^\n]*\[E\]/);
});
