import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCompileCli } from '../src/compile-cli.mjs';
import { COMPILER_STATUS } from '../src/index.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import {
  authoredControlledSwitchSource,
  authoredFlutterCompositeSource,
  authoredSource,
} from './fixtures/authoring-source.mjs';
import { capturedPair } from './fixtures/native-semantics.ts';
import { compile, official, project } from './fixtures/flutter-parts.mjs';
import { createParts } from './fixtures/web-hosts.mjs';

const span = { file: 'flutter-probe.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source: span });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const ret = (value) => ({ kind: 'return', ...(value ? { value } : {}), source: span });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const readBeh = (id, type, dependencies, value, phase = 'pure') =>
  beh(id, type, phase, dependencies, [ret(value)]);
const bindings = { 'fixture.capture-step': { import: 'test_externs.dart', name: 'loadNextItem' } };
const missingHost = (error) =>
  error.code === 'host-lowering' && error.category === 'backend-missing';

function statelessRecordSummaryV6() {
  return {
    version: 6,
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
    props: [bind('entry', 'data:1')],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [{ name: 'entry', fn: 'readEntry' }],
    actions: [],
    behaviors: [
      readBeh('readEntry', 'data:1', ['entry'], { kind: 'prop', id: 'entry' }),
      beh(
        'renderLabel',
        'text',
        'pure',
        ['entry'],
        [
          {
            kind: 'match',
            mode: 'presence',
            value: { kind: 'prop', id: 'entry' },
            cases: [
              {
                tag: 'present',
                binding: bind('payload', 'data:0'),
                body: [
                  ret({ kind: 'field', value: { kind: 'ref', id: 'payload' }, field: 'label' }),
                ],
              },
              { tag: 'omitted', body: [ret(litText('none'))] },
            ],
            source: span,
          },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'renderLabel', source: span }],
      source: span,
    },
  };
}

function remainderProbe() {
  return {
    ...statelessRecordSummaryV6(),
    id: 'remainder-probe',
    name: 'RemainderProbe',
    types: [],
    props: [bind('left', 'number'), bind('right', 'number')],
    projections: [{ name: 'value', fn: 'readValue' }],
    behaviors: [
      readBeh('readValue', 'number', ['left', 'right'], {
        kind: 'bin',
        op: 'mod',
        left: { kind: 'prop', id: 'left' },
        right: { kind: 'prop', id: 'right' },
      }),
    ],
    view: { kind: 'element', tag: 'span', children: [], source: span },
  };
}

test('Flutter status identifies a probe and accepted pure widgets retain native value types', () => {
  assert.equal(COMPILER_STATUS.targets.flutter, 'probe');
  const badge = authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge');
  assert.equal(badge.status, 'produced', JSON.stringify(badge.diagnostics));
  const dart = emitFlutter(badge.component);
  assert.match(dart, /class TransportBadge extends StatefulWidget/);
  assert.match(dart, /TokenStyle\(\s*tokens:/);
  const record = emitFlutter(statelessRecordSummaryV6());
  assert.match(record, /final StatelessRecordSummaryData0\? entry;/);
  assert.match(record, /if \(widget\.entry case final \w+\?\)/);
  assert.doesNotMatch(record, /proto_support\.dart/);
  assert.match(emitFlutter(remainderProbe()), /\.remainder\(/);
});

test('Flutter realizes transactional controls and owned tasks from shared commits', () => {
  for (const control of [authoredControlledSwitchSource(), authoredFlutterCompositeSource()]) {
    assert.equal(control.status, 'produced', JSON.stringify(control.diagnostics));
    assert.match(emitFlutter(control.component), /ProtoActionDispatch/);
  }
  assert.match(emitFlutter(capturedPair(), { bindings }), /\.wait<String>/);
});

test('Flutter exposes a blur command through the focus node with disposal guard', () => {
  const component = createParts([], {
    'base/live-blur-probe': `
      import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'blur-probe',
        setup(def) {
          const focus = asFocusable();
          def.expose.method('blur', focus.blurSelf);
          return (r) => r.el('div', {}, ['Text']);
        },
      });
    `,
  });
  const dart = emitFlutter(component('base/live-blur-probe'));
  assert.match(dart, /void blur\(\)[\s\S]*?if \(!_state\.mounted[\s\S]*?\.unfocus\(\)/);
});

test('Flutter keeps extern diagnostics distinct from missing native lowering', () => {
  assert.throws(
    () => emitFlutter(capturedPair()),
    (error) => error.code === 'extern-unbound'
  );
  const unsupported = capturedPair();
  unsupported.externs[0].targets = ['gpui'];
  assert.throws(
    () => emitFlutter(unsupported, { bindings }),
    (error) => error.code === 'extern-unbound'
  );
  assert.throws(
    () =>
      emitFlutter(capturedPair(), {
        bindings: { 'fixture.capture-step': { import: 'bad.dart', name: 'class' } },
      }),
    (error) => error.code === 'extern-unbound'
  );
});

test('Flutter native names and unsupported value shapes fail explicitly', () => {
  const record = statelessRecordSummaryV6();
  record.projections[0].name = 'hashCode';
  assert.throws(
    () => emitFlutter(record),
    (error) => error.code === 'host-name'
  );
  for (const name of ['_private', 'class', 'toString']) {
    const invalid = statelessRecordSummaryV6();
    invalid.types[0].fields[0].name = name;
    invalid.behaviors = [invalid.behaviors[0]];
    invalid.view = { kind: 'element', tag: 'span', children: [], source: span };
    assert.throws(
      () => emitFlutter(invalid),
      (error) => error.code === 'host-name'
    );
  }
  const nested = statelessRecordSummaryV6();
  nested.types = [
    { kind: 'presence', value: 'bool', source: span },
    { kind: 'presence', value: 'data:0', source: span },
  ];
  nested.behaviors = [nested.behaviors[0]];
  nested.view = { kind: 'element', tag: 'span', children: [], source: span };
  assert.throws(() => emitFlutter(nested), missingHost);
});

test('CLI emits both pure Flutter widgets and realized transactional output', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-flutter-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'entry.proto.ts');
  const output = path.join(directory, 'badge.dart');
  await writeFile(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({ files: ['entry.proto.ts'] })
  );
  await writeFile(
    source,
    `import { definePrototype } from '@proto.ui/core/authoring';
export const Badge = definePrototype({ name: 'badge', setup(def) {
  const props = def.props.define({ caption: { type: 'string', default: 'ready' } });
  return r => r.el('span', {}, [r.get(props.caption)]);
}});`
  );
  const invoke = async (args) => {
    let stdout = '',
      stderr = '';
    const code = await runCompileCli(args, {
      stdout: {
        write: (text) => {
          stdout += text;
        },
      },
      stderr: {
        write: (text) => {
          stderr += text;
        },
      },
    });
    return { code, stdout, stderr };
  };
  const accepted = await invoke([
    source,
    '--export',
    'Badge',
    '--target',
    'flutter',
    '--out',
    output,
  ]);
  assert.equal(accepted.code, 0, accepted.stderr);
  assert.match(await readFile(output, 'utf8'), /class Badge extends StatefulWidget/);
  await writeFile(
    source,
    `import { definePrototype } from '@proto.ui/core/authoring';
export const Badge = definePrototype({ name: 'badge', setup(def) {
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const changed = def.expose.event<number>('changed');
  const act = def.action('act', run => { run.emit(changed, 1); run.set(count, 1); });
  def.expose.action('act', act);
  return r => r.el('span');
}});`
  );
  const transactional = await invoke([source, '--export', 'Badge', '--target', 'flutter']);
  assert.equal(transactional.code, 0, transactional.stderr);
  assert.match(transactional.stdout, /ProtoActionDispatch/);
  assert.equal(transactional.stderr, '');
});

test('accepted Flutter probes pass native numeric behavior when the SDK is available', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a Flutter executable for native SDK verification.');
    return;
  }
  const retained = process.env.PROTO_UI_FLUTTER_CONSUMER_DIR;
  const directory = await mkdtemp(path.join(retained || tmpdir(), 'proto-flutter-probe-'));
  if (!retained) t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'lib'));
  await mkdir(path.join(directory, 'test'));
  await writeFile(path.join(directory, 'lib/remainder_probe.dart'), emitFlutter(remainderProbe()));
  const summary = statelessRecordSummaryV6();
  summary.types[0].fields.push({ name: 'other', type: 'number', source: span });
  await writeFile(path.join(directory, 'lib/record_summary.dart'), emitFlutter(summary));
  await copyFile(
    new URL('./consumers/flutter/pubspec.yaml', import.meta.url),
    path.join(directory, 'pubspec.yaml')
  );
  await writeFile(
    path.join(directory, 'test/probe_test.dart'),
    `
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/remainder_probe.dart';
import 'package:ledger_probe/record_summary.dart';
void main() {
  test('record equality reads the receiver field named other', () {
    for (final (x, y) in <(double, double)>[
      (7.0, 7.0), (7.0, 8.0), (0.0, -0.0), (double.nan, double.nan),
    ]) {
      final a = StatelessRecordSummaryData0(label: 'ready', other: x);
      final b = StatelessRecordSummaryData0(label: 'ready', other: y);
      expect(a == b, x == y);
      if (x == y) expect(a.hashCode, b.hashCode);
    }
  });
  testWidgets('presence renders and updates accepted record values', (tester) async {
    final key = GlobalKey<StatelessRecordSummaryState>();
    await tester.pumpWidget(Directionality(textDirection: TextDirection.ltr,
      child: StatelessRecordSummary(key: key)));
    expect(find.text('none'), findsOneWidget);
    await tester.pumpWidget(Directionality(textDirection: TextDirection.ltr,
      child: StatelessRecordSummary(key: key, entry: const StatelessRecordSummaryData0(label: 'ready', other: 7.0))));
    expect(find.text('ready'), findsOneWidget);
  });
  testWidgets('remainder preserves IEEE values as native inputs change', (tester) async {
    final key = GlobalKey<RemainderProbeState>();
    const cases = <(double, double, double)>[
      (-5, 3, -2), (5, -3, 2), (-6, 3, -0.0),
      (5.5, 2, 1.5), (5, double.infinity, 5),
      (double.infinity, 3, double.nan), (1, 0, double.nan),
    ];
    for (final (left, right, expected) in cases) {
      await tester.pumpWidget(RemainderProbe(key: key, left: left, right: right));
      final actual = key.currentState!.handle.value;
      if (expected.isNaN) { expect(actual.isNaN, isTrue); }
      else {
        expect(actual, expected);
        if (expected == 0) expect(actual.isNegative, expected.isNegative);
      }
    }
  });
}
`
  );
  const run = (command, args) => {
    const result = spawnSync(command, args, {
      cwd: directory,
      env: { ...process.env, BOT: 'true', CI: 'true' },
      encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };
  const dart = path.join(path.dirname(flutter), 'dart');
  run(flutter, ['--suppress-analytics', 'pub', 'get']);
  run(dart, ['format', 'lib', 'test']);
  run(dart, ['analyze', '--fatal-infos']);
  t.diagnostic(
    run(flutter, ['--suppress-analytics', 'test', '--reporter', 'expanded', 'test/probe_test.dart'])
  );
});

test('Flutter range, meter, switch toggled, and polite live Semantics run in the SDK', (t) => {
  const switchFile = '/virtual/switch_state.proto.ts';
  const liveFile = '/virtual/polite_live.proto.ts';
  const files = compile(
    [
      ['BaseProgress', official('base/progress/root')],
      ['BaseMeter', official('base/meter/root')],
      ['SwitchStateProbe', switchFile, 'default'],
      ['PoliteLiveProbe', liveFile, 'default'],
    ],
    {
      onWarning: () => {},
      sources: {
        [switchFile]: `
import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'switch-state-probe',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'Toggle' }, checked: { type: 'boolean', default: false } });
    const flip = def.action('flip', () => {});
    const a = asAccessible();
    a.role('switch');
    a.name(props.label);
    a.state('checked', props.checked);
    a.action('activate', flip);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
        [liveFile]: `
import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'polite-live-probe',
  setup(def) {
    const props = def.props.define({
      label: { type: 'string', default: 'Notice' },
      live: { type: 'enum', options: ['off', 'polite'], default: 'polite' },
    });
    const a = asAccessible();
    a.name(props.label);
    a.state('live', props.live);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
      },
    }
  );
  project(
    t,
    'range_live_switch',
    files,
    `
void main() {
  Widget app(Widget child) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Directionality(
      textDirection: TextDirection.ltr,
      child: Center(child: child),
    ),
  );

  testWidgets('determinate progress exposes progressBar role and numeric range', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(app(const BaseProgress(value: 25.0, ariaLabel: 'Load')));
    await tester.pump();
    final data = tester.getSemantics(find.bySemanticsLabel('Load')).getSemanticsData();
    expect(data.role, SemanticsRole.progressBar);
    expect(double.tryParse(data.minValue ?? ''), 0.0);
    expect(double.tryParse(data.maxValue ?? ''), 100.0);
    expect(double.tryParse(data.value), closeTo(25.0, 0.001));
    handle.dispose();
  });

  testWidgets('indeterminate progress does not trip Flutter progressBar role checks', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(app(const BaseProgress(ariaLabel: 'Loading')));
    await tester.pump();
    final data = tester.getSemantics(find.bySemanticsLabel('Loading')).getSemanticsData();
    expect(data.role, SemanticsRole.none);
    expect(data.value, isEmpty);
    handle.dispose();
  });

  testWidgets('meter exposes numeric range values and text', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(app(const BaseMeter(value: 40.0, ariaLabel: 'Disk')));
    await tester.pump();
    final data = tester.getSemantics(find.bySemanticsLabel('Disk')).getSemanticsData();
    expect(double.tryParse(data.minValue ?? ''), 0.0);
    expect(double.tryParse(data.maxValue ?? ''), 100.0);
    expect(double.tryParse(data.value), closeTo(40.0, 0.001));
    handle.dispose();
  });

  testWidgets('switch sets toggled without checked, live toggles liveRegion', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(app(const SwitchStateProbe(checked: true)));
    await tester.pump();
    var data = tester.getSemantics(find.bySemanticsLabel('Toggle')).getSemanticsData();
    expect(data.hasFlag(SemanticsFlag.isToggled), isTrue);
    expect(data.hasFlag(SemanticsFlag.isChecked), isFalse);

    await tester.pumpWidget(app(const PoliteLiveProbe(live: 'polite')));
    await tester.pump();
    data = tester.getSemantics(find.bySemanticsLabel('Notice')).getSemanticsData();
    expect(data.hasFlag(SemanticsFlag.isLiveRegion), isTrue);

    await tester.pumpWidget(app(const PoliteLiveProbe(live: 'off')));
    await tester.pump();
    data = tester.getSemantics(find.bySemanticsLabel('Notice')).getSemanticsData();
    expect(data.hasFlag(SemanticsFlag.isLiveRegion), isFalse);
    handle.dispose();
  });
}
`
  );
});
