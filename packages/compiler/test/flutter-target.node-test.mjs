import assert from 'node:assert/strict';
import {
  checkInvertedGuard,
  checkTrace,
  expectedTrace,
  replayFile,
} from './consumers/shared/tabs-replay.mjs';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCompileCli } from '../src/compile-cli.mjs';
import { createProtoProgram } from '../src/frontend.ts';
import { COMPILER_STATUS } from '../src/index.ts';
import { produceComponentIR } from '../src/producer.ts';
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

test('Flutter keeps the authored parameter order when a default stands before a required parameter', () => {
  const component = createParts([], {
    'base/parameter-order-probe': `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'parameter-order-probe',
        setup(def) {
          const total = def.state.define<number>('total', { initialize: () => 0 });
          def.expose.action('early', def.action('early', (run, step: number = 1, by: number) => run.set(total, step + by)));
          def.expose.action('late', def.action('late', (run, by: number, step: number = 1) => run.set(total, step + by)));
          return (r) => r.el('div', {}, ['Text']);
        },
      });
    `,
  });
  const dart = emitFlutter(component('base/parameter-order-probe'));
  assert.match(dart, /> early\(double step, double by\)/);
  assert.match(dart, /> late\(double by, \[double step = 1(?:\.0)?\]\)/);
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
test('official Liquid Glass button compiles to ProtoGlass and passes Flutter SDK checks', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a Flutter executable for native SDK verification.');
    return;
  }
  const root = path.resolve(import.meta.dirname, '../../..');
  const fileName = path.join(root, 'packages/prototypes/liquid-glass/src/button/button.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: path.join(root, 'tsconfig.json'),
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'Part' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const dartModule = emitFlutter(produced.component, { onWarning: () => {} });
  assert.match(dartModule, /ProtoRootMotion\(/);
  assert.match(dartModule, /ProtoGlass\(/);
  assert.match(dartModule, /import 'proto_glass\.dart';/);

  const retained = process.env.PROTO_UI_FLUTTER_CONSUMER_DIR;
  const directory = await mkdtemp(path.join(retained || tmpdir(), 'proto-flutter-glass-'));
  if (!retained) t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'lib'), { recursive: true });
  await mkdir(path.join(directory, 'test'), { recursive: true });
  await mkdir(path.join(directory, 'shaders'), { recursive: true });
  await writeFile(path.join(directory, 'lib/glass_button.dart'), dartModule);
  const support = path.join(root, 'packages/compiler/support/flutter');
  for (const name of [
    'proto_support.dart',
    'proto_async.dart',
    'proto_glass.dart',
    'proto_optics.dart',
  ])
    await copyFile(path.join(support, name), path.join(directory, 'lib', name));
  for (const name of ['proto_glass.frag', 'proto_optics.glsl'])
    await copyFile(path.join(support, name), path.join(directory, 'shaders', name));
  const pubspec = await readFile(
    new URL('./consumers/flutter/pubspec.yaml', import.meta.url),
    'utf8'
  );
  await writeFile(
    path.join(directory, 'pubspec.yaml'),
    `${pubspec.trimEnd()}\nflutter:\n  shaders:\n    - shaders/proto_glass.frag\n`
  );
  await writeFile(
    path.join(directory, 'test/glass_material_test.dart'),
    `
import 'dart:ui' as ui;
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/glass_button.dart';
import 'package:ledger_probe/proto_glass.dart';
import 'package:ledger_probe/proto_support.dart';

const Color fallbackFill = Color(0xFFCBD5E1);
const Color primaryFill = Color(0xFF2563EB);

Color? fillFor(List<String> tokens) {
  var hasBg = false;
  for (final token in tokens) {
    if (!token.startsWith('bg-')) continue;
    hasBg = true;
    if (token == 'bg-primary' || token == 'bg-primary-strong') return primaryFill;
    if (token.contains('destructive')) return const Color(0xFFDC2626);
  }
  return hasBg ? fallbackFill : null;
}

double radiusFor(List<String> tokens) => tokens.contains('rounded-full') ? 24 : 12;

List<String> contentTokens(List<String> tokens) => tokens
    .where((token) => !token.startsWith('bg-') && !token.startsWith('shadow'))
    .toList();

Widget styleBox(List<String> tokens, Widget child) {
  final fill = fillFor(tokens);
  return Container(
    constraints: const BoxConstraints(minWidth: 140, minHeight: 48),
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
    decoration: fill == null
        ? null
        : BoxDecoration(
            color: fill,
            borderRadius: BorderRadius.circular(radiusFor(tokens)),
          ),
    alignment: Alignment.center,
    child: child,
  );
}

TokenSurface surfaceFor(List<String> tokens, {bool dark = false}) => TokenSurface(
  fill: fillFor(tokens),
  radius: radiusFor(tokens),
  scheme: dark ? Brightness.dark : Brightness.light,
  contentTokens: contentTokens(tokens),
);

void main() {
  final impeller = ui.ImageFilter.isShaderFilterSupported;
  final boundaryKey = GlobalKey();

  Widget app(
    Widget part, {
    bool reduced = false,
    bool contrast = false,
    bool withSurface = true,
    bool withTheme = true,
    bool dark = false,
  }) {
    Widget scoped = Stack(
      children: [
        const Positioned.fill(child: ColoredBox(color: Color(0xFF9BE7C4))),
        Center(child: part),
      ],
    );
    if (withTheme)
      scoped = TokenTheme(
        style: styleBox,
        surface: withSurface ? (tokens) => surfaceFor(tokens, dark: dark) : null,
        child: scoped,
      );
    final scene = RepaintBoundary(
      key: boundaryKey,
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: MediaQuery(
          data: MediaQueryData(highContrast: contrast, platformBrightness: dark ? Brightness.dark : Brightness.light),
          child: BackdropGroup(
            child: ProtoGlassPreferences(reducedTransparency: reduced, child: scoped),
          ),
        ),
      ),
    );
    return scene;
  }

  Future<Color> sample(WidgetTester tester, Offset point) async {
    final ratio = tester.view.devicePixelRatio;
    final image = await tester.runAsync(
      () => (boundaryKey.currentContext!.findRenderObject()! as RenderRepaintBoundary)
          .toImage(pixelRatio: ratio),
    );
    final data = await tester.runAsync(
      () => image!.toByteData(format: ui.ImageByteFormat.rawRgba),
    );
    final x = point.dx.round().clamp(0, image!.width - 1);
    final y = point.dy.round().clamp(0, image.height - 1);
    final i = (y * image.width + x) * 4;
    return Color.fromARGB(255, data!.getUint8(i), data.getUint8(i + 1), data.getUint8(i + 2));
  }

  Offset probePoint(WidgetTester tester) {
    final rect = tester.getRect(find.byType(Part));
    return Offset(rect.left + 24, rect.top + 5);
  }

  bool near(Color a, Color b) =>
      (a.r - b.r).abs() < 0.02 && (a.g - b.g).abs() < 0.02 && (a.b - b.b).abs() < 0.02;

  void view(WidgetTester tester) {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(800, 600);
    addTearDown(tester.view.reset);
  }

  testWidgets('opaque fallback renders without a surface resolver, without glass rules or on Skia', (
    tester,
  ) async {
    view(tester);
    if (impeller) await tester.runAsync(ProtoGlass.load);

    await tester.pumpWidget(app(const Part(child: Text('Glass')), withSurface: false));
    await tester.pump();
    expect(find.byType(ProtoGlass), findsNothing);
    expect(find.text('Glass'), findsOneWidget);
    expect(near(await sample(tester, probePoint(tester)), fallbackFill), isTrue);

    await tester.pumpWidget(
      app(const Part(material: 'opaque', child: Text('Glass'))),
    );
    await tester.pump();
    expect(find.byType(ProtoGlass), findsNothing);
    expect(near(await sample(tester, probePoint(tester)), fallbackFill), isTrue);

    await tester.pumpWidget(app(const Part(child: Text('Glass')), reduced: true, contrast: true));
    await tester.pump();
    expect(find.byType(ProtoGlass), findsOneWidget);
    expect(near(await sample(tester, probePoint(tester)), fallbackFill), isTrue);
  });

  testWidgets('plain material retains the same shadow as the unlit theme', (tester) async {
    view(tester);
    const shadow = Color(0xff006622);
    Widget style(List<String> tokens, Widget child) => DecoratedBox(
      decoration: BoxDecoration(color: fillFor(tokens),
        boxShadow: fillFor(tokens) == null ? null : const [BoxShadow(color: shadow, offset: Offset(0, 8))]),
      child: child,
    );
    const content = SizedBox(width: 140, height: 48);
    for (final widget in const <Widget>[
      TokenStyle(tokens: ['bg-secondary'], child: content),
      Part(material: 'opaque', child: content),
    ]) {
      await tester.pumpWidget(app(TokenTheme(style: style, surface: surfaceFor, child: widget),
        withTheme: false));
      await tester.pumpAndSettle();
      expect(find.byType(ProtoGlass), findsNothing);
      final below = tester.getRect(find.byWidget(content)).bottomCenter + const Offset(0, 4);
      expect(near(await sample(tester, below), shadow), isTrue);
    }
  });

  testWidgets('plain material lights the fill beneath opaque content', (tester) async {
    view(tester);
    const ink = Color(0xFF220000);
    const mark = SizedBox(width: 44, height: 20, child: Align(alignment: Alignment.centerLeft,
      child: ColoredBox(color: ink, child: SizedBox(width: 22, height: 20))));
    for (final resolved in [true, false]) {
      await tester.pumpWidget(app(const Part(material: 'opaque', child: mark),
        withSurface: resolved, dark: true));
      await tester.pumpAndSettle();
      expect(find.byType(ProtoGlass), findsNothing);
      final center = tester.getCenter(find.byWidget(mark));
      final label = center - const Offset(6, 0);
      final background = center + const Offset(6, 0);
      expect(near(await sample(tester, label), ink), isTrue);
      final rest = await sample(tester, background);
      final gesture = await tester.startGesture(center);
      await tester.pump();
      expect((await sample(tester, background)).r, greaterThan(rest.r));
      expect(near(await sample(tester, label), ink), isTrue);
      await gesture.up();
      await tester.pumpAndSettle();
    }
  });

  testWidgets('tint and press candidates select on the lowered ProtoGlass', (tester) async {
    view(tester);
    if (impeller) await tester.runAsync(ProtoGlass.load);
    await tester.pumpWidget(app(const Part(child: Text('Glass'))));
    await tester.pump();
    if (impeller) {
      expect(find.byType(ProtoGlass), findsOneWidget);
      final rest = tester.widget<ProtoGlass>(find.byType(ProtoGlass));
      expect(rest.variant, ProtoGlassVariant.regular);
      expect(rest.tint, isNull);
      expect(rest.pressed, isFalse);
      final restPixel = await sample(tester, probePoint(tester));
      expect(near(restPixel, fallbackFill), isFalse);
    }

    await tester.pumpWidget(app(const Part(variant: 'prominent', child: Text('Glass'))));
    await tester.pump();
    if (impeller) {
      final tinted = tester.widget<ProtoGlass>(find.byType(ProtoGlass));
      expect(tinted.tint, primaryFill);
      final tintedPixel = await sample(tester, probePoint(tester));
      expect(near(tintedPixel, primaryFill), isFalse);
    }

    final gesture = await tester.press(find.byType(Part));
    await tester.pump();
    final motion = tester.widget<ProtoRootMotion>(find.byType(ProtoRootMotion));
    expect(motion.grow, 16);
    expect(motion.pull, 1);
    expect(motion.light, 1);
    expect(tester.widget<ProtoGlass>(find.byType(ProtoGlass)).motionLight, isTrue);
    if (impeller)
      expect(tester.widget<ProtoGlass>(find.byType(ProtoGlass)).pressed, isTrue);
    await gesture.up();
    await tester.pump();
  });
}
`
  );
  const run = (command, args) => {
    const result = spawnSync(command, args, {
      cwd: directory,
      env: { ...process.env, BOT: 'true', CI: 'true' },
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };
  const dart = path.join(path.dirname(flutter), 'dart');
  run(flutter, ['--suppress-analytics', 'pub', 'get']);
  run(dart, ['format', 'lib', 'test']);
  run(dart, ['format', '--output=none', '--set-exit-if-changed', 'lib', 'test']);
  run(dart, ['analyze', '--fatal-infos']);
  for (const extra of [[], ['--enable-impeller']]) {
    t.diagnostic(
      run(flutter, [
        '--suppress-analytics',
        'test',
        '--reporter',
        'expanded',
        ...extra,
        'test/glass_material_test.dart',
      ])
    );
  }
});

test('Flutter axis gestures lower to ProtoAxis and run in the SDK', (t) => {
  const immediateFile = '/virtual/axis_immediate.proto.ts';
  const directionalFile = '/virtual/axis_directional.proto.ts';
  const files = compile(
    [
      ['AxisImmediate', immediateFile, 'default'],
      ['AxisDirectional', directionalFile, 'default'],
    ],
    {
      sources: {
        [immediateFile]: `
import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'axis-immediate',
  setup(def) {
    const props = def.props.define({
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
      reverse: { type: 'boolean', default: false },
    });
    const phase = def.expose.event<string>('phase');
    const reason = def.expose.event<string>('reason');
    const ratioX = def.expose.event<number>('ratioX');
    const ratioY = def.expose.event<number>('ratioY');
    const deltaX = def.expose.event<number>('deltaX');
    const deltaY = def.expose.event<number>('deltaY');
    const totalX = def.expose.event<number>('totalX');
    const totalY = def.expose.event<number>('totalY');
    const contact = def.expose.event<number>('contact');
    const speed = def.expose.event<number>('speed');
    const pointer = def.expose.event<string>('pointer');
    def.view.axis({
      mode: 'both',
      direction: props.direction,
      reverse: props.reverse,
      onSample: def.action<[AxisSample], void>('onAxis', (run, sample) => {
        run.emit(phase, sample.phase);
        run.emit(reason, sample.reason);
        run.emit(ratioX, sample.ratioX);
        run.emit(ratioY, sample.ratioY);
        run.emit(deltaX, sample.deltaX);
        run.emit(deltaY, sample.deltaY);
        run.emit(totalX, sample.totalX);
        run.emit(totalY, sample.totalY);
        run.emit(pointer, sample.pointerType);
        run.emit(contact, sample.x);
        run.emit(contact, sample.y);
        run.emit(contact, sample.distanceX);
        run.emit(contact, sample.distanceY);
        run.emit(contact, sample.pressCount);
        run.emit(contact, sample.shiftKey ? 1 : 0);
        run.emit(speed, sample.velocityX);
        run.emit(speed, sample.velocityY);
      }),
    });
    return (view) => view.el('div', {}, []);
  },
});
`,
        [directionalFile]: `
import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'axis-directional',
  setup(def) {
    const props = def.props.define({
      disabled: { type: 'boolean', default: false },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
    });
    const log = def.expose.event<string>('log');
    def.event.on('press.commit', def.action('toggle', (run) => { run.emit(log, 'press'); }));
    def.view.axis({
      mode: 'horizontal',
      activation: 'directional',
      contactBasis: 'cancel-on-extent-change',
      disabled: props.disabled,
      direction: props.direction,
      onSample: def.action<[AxisSample], void>('onAxis', (run, sample) => {
        run.emit(log, sample.phase);
      }),
    });
    return (view) => view.el('div', {}, []);
  },
});
`,
      },
    }
  );
  project(
    t,
    'axis',
    files,
    `
import 'package:ledger_probe/proto_support.dart';

void main() {
  Widget app(Widget child) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Center(child: child),
  );

  testWidgets('immediate both-axis samples preserve root coordinates and RTL flips', (tester) async {
    final phases = <String>[];
    final reasons = <String>[];
    final ratioX = <double>[];
    final ratioY = <double>[];
    final deltaX = <double>[];
    final deltaY = <double>[];
    final totalX = <double>[];
    final totalY = <double>[];
    final contact = <double>[];
    final speed = <double>[];
    final pointer = <String>[];
    Widget probe({String direction = 'ltr'}) => app(SizedBox(
      width: 200,
      height: 50,
      child: AxisImmediate(
        direction: direction,
        onPhase: phases.add,
        onReason: reasons.add,
        onRatioX: ratioX.add,
        onRatioY: ratioY.add,
        onDeltaX: deltaX.add,
        onDeltaY: deltaY.add,
        onTotalX: totalX.add,
        onTotalY: totalY.add,
        onContact: contact.add,
        onSpeed: speed.add,
        onPointer: pointer.add,
      ),
    ));
    await tester.pumpWidget(probe());
    await tester.pump();
    final rect = tester.getRect(find.byType(AxisImmediate));
    final gesture = await tester.startGesture(rect.topLeft + const Offset(20, 10));
    await tester.pump();
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await gesture.moveBy(const Offset(60, 20));
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.pump();
    await gesture.up();
    await tester.pump();
    expect(phases, ['start', 'move', 'end']);
    expect(reasons, ['', '', '']);
    expect(ratioX.map((value) => value.toStringAsFixed(2)), ['0.10', '0.40', '0.40']);
    expect(ratioY.map((value) => value.toStringAsFixed(2)), ['0.20', '0.60', '0.60']);
    expect(deltaX.map((value) => value.toStringAsFixed(2)), ['0.00', '0.30', '0.00']);
    expect(deltaY.map((value) => value.toStringAsFixed(2)), ['0.00', '0.40', '0.00']);
    expect(totalX.map((value) => value.toStringAsFixed(2)), ['0.00', '0.30', '0.30']);
    expect(totalY.map((value) => value.toStringAsFixed(2)), ['0.00', '0.40', '0.40']);

    expect(contact, [20, 10, 0, 0, 1, 0, 80, 30, 60, 20, 1, 1, 80, 30, 60, 20, 1, 0]);
    expect(pointer, ['touch', 'touch', 'touch']);

    for (final list in [phases, reasons, ratioX, ratioY, deltaX, deltaY, totalX, totalY, contact]) {
      list.clear();
    }
    await tester.pumpWidget(probe(direction: 'rtl'));
    await tester.pump();
    final rtl = tester.getRect(find.byType(AxisImmediate));
    final flipped = await tester.startGesture(rtl.topLeft + const Offset(20, 10));
    await tester.pump();
    await flipped.moveBy(const Offset(60, 0));
    await tester.pump();
    await flipped.up();
    await tester.pump();
    expect(phases, ['start', 'move', 'end']);
    expect(ratioX.map((value) => value.toStringAsFixed(2)), ['0.90', '0.60', '0.60']);
    expect(ratioY.map((value) => value.toStringAsFixed(2)), ['0.20', '0.20', '0.20']);
    expect(deltaX.map((value) => value.toStringAsFixed(2)), ['0.00', '-0.30', '0.00']);
    expect(totalX.map((value) => value.toStringAsFixed(2)), ['0.00', '-0.30', '-0.30']);
    expect(contact, [20, 10, 0, 0, 2, 0, 80, 10, 60, 0, 2, 0, 80, 10, 60, 0, 2, 0]);

    for (final rest in [8, 200]) {
      speed.clear();
      Duration at(int ms) => Duration(milliseconds: ms);
      final thrown = await tester.startGesture(rtl.topLeft + const Offset(20, 10));
      await thrown.moveBy(const Offset(10, 0), timeStamp: at(1400));
      await thrown.moveBy(const Offset(20, 5), timeStamp: at(1420));
      await thrown.moveBy(const Offset(20, 5), timeStamp: at(1440));
      await thrown.up(timeStamp: at(1440 + rest));
      expect(speed.take(8), everyElement(0));
      expect(speed[8], closeTo(rest == 8 ? -5 : 0, 1e-9));
      expect(speed[9], closeTo(rest == 8 ? 5 : 0, 1e-9));
      expect(speed, hasLength(10));
    }
  });

  testWidgets('directional axis rejects cross-axis drags, drags along its axis and leaves press alone', (tester) async {
    final log = <String>[];
    Widget box({bool disabled = false}) => app(SizedBox(
      width: 200,
      height: 50,
      child: AxisDirectional(onLog: log.add, disabled: disabled),
    ));
    await tester.pumpWidget(box());
    await tester.pump();
    final rect = tester.getRect(find.byType(AxisDirectional));

    // A short cross-axis move yields before Flutter's tap slop, so only axis
    // press suppression keeps this release from committing a press.
    final yieldGesture = await tester.startGesture(rect.topLeft + const Offset(20, 20));
    await yieldGesture.moveBy(const Offset(1, 5));
    await yieldGesture.up();
    await tester.pump();
    expect(log, isEmpty);

    await tester.tap(find.byType(AxisDirectional));
    await tester.pump();
    expect(log, ['press']);
    log.clear();

    final drag = await tester.startGesture(rect.topLeft + const Offset(20, 20));
    await drag.moveBy(const Offset(60, 0));
    await tester.pump();
    await drag.up();
    await tester.pump();
    expect(log, ['start', 'move', 'end']);
    log.clear();

    await tester.tap(find.byType(AxisDirectional));
    await tester.pump();
    expect(log, ['press']);
    log.clear();

    await tester.pumpWidget(box(disabled: true));
    await tester.pump();
    await tester.tap(find.byType(AxisDirectional));
    await tester.pump();
    expect(log, ['press']);
    log.clear();
    final disabledRect = tester.getRect(find.byType(AxisDirectional));
    final disabledDrag = await tester.startGesture(disabledRect.topLeft + const Offset(20, 20));
    await disabledDrag.moveBy(const Offset(60, 0));
    await disabledDrag.up();
    await tester.pump();
    expect(log, isEmpty);
  });

  testWidgets('ProtoAxis travel follows the handle and cancels when its extent changes', (tester) async {
    final controller = ProtoAxisController();
    final samples = <String>[];
    final thumbKey = GlobalKey();
    var thumbWidth = 20.0;
    late StateSetter setOuter;
    await tester.pumpWidget(Directionality(
      textDirection: TextDirection.ltr,
      child: Center(
        child: StatefulBuilder(builder: (_, setState) {
          setOuter = setState;
          return ProtoAxis(
            controller: controller,
            mode: 'horizontal',
            activation: ProtoAxisActivation.directional,
            contactBasis: ProtoAxisContactBasis.cancelOnExtentChange,
            travel: () => [thumbKey.currentContext!],
            onSample: (sample) => samples.add(
              '\${sample.phase}:\${sample.totalX.toStringAsFixed(2)}:\${sample.reason}',
            ),
            child: SizedBox(
              width: 100,
              height: 20,
              child: Stack(children: [
                SizedBox(key: thumbKey, width: thumbWidth, height: 20),
              ]),
            ),
          );
        }),
      ),
    ));
    final rect = tester.getRect(find.byType(ProtoAxis));
    final gesture = await tester.startGesture(rect.topLeft + const Offset(10, 10));
    await gesture.moveBy(const Offset(40, 0));
    await tester.pump();
    expect(samples, ['start:0.00:', 'move:0.50:']);
    expect(controller.pressSuppressed, isTrue);
    setOuter(() => thumbWidth = 40);
    await tester.pump();
    expect(samples.last, 'cancel:0.50:basis-changed');
    expect(samples, hasLength(3));
    await gesture.up();
    await tester.pump();
    expect(samples, hasLength(3));
  });

  testWidgets('ProtoAxis travel goes between the outer parts of a scaled row', (tester) async {
    final samples = <String>[];
    final parts = [GlobalKey(), GlobalKey(), GlobalKey()];
    var gap = 0.0;
    late StateSetter setOuter;
    await tester.pumpWidget(Directionality(
      textDirection: TextDirection.ltr,
      child: Center(
        child: Transform.scale(
          scale: 2,
          child: StatefulBuilder(builder: (_, setState) {
            setOuter = setState;
            return ProtoAxis(
              controller: ProtoAxisController(),
              mode: 'horizontal',
              activation: ProtoAxisActivation.directional,
              contactBasis: ProtoAxisContactBasis.cancelOnExtentChange,
              travel: () => [for (final part in parts.reversed) part.currentContext!],
              onSample: (sample) => samples.add(
                '\${sample.phase}:\${sample.totalX.toStringAsFixed(2)}:\${sample.reason}',
              ),
              child: Padding(
                padding: const EdgeInsets.only(left: 10),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  SizedBox(key: parts[0], width: 40, height: 20),
                  SizedBox(key: parts[1], width: 40, height: 20),
                  SizedBox(width: gap),
                  SizedBox(key: parts[2], width: 40, height: 20),
                ]),
              ),
            );
          }),
        ),
      ),
    ));
    // The middles are at 30 and 110 of the layout, so at 60 and 220 of the screen.
    final left = tester.getTopLeft(find.byType(ProtoAxis));
    final gesture = await tester.startGesture(left + const Offset(60, 20));
    await gesture.moveBy(const Offset(120, 0));
    await tester.pump();
    expect(samples, ['start:0.00:', 'move:0.75:']);
    setOuter(() => gap = 10);
    await tester.pump();
    expect(samples.last, 'cancel:0.75:basis-changed');
    await gesture.up();
  });

  testWidgets('ProtoAxis tells the part of a contact and moves in shares of the named parts', (tester) async {
    final samples = <String>[];
    final panes = [GlobalKey(), GlobalKey()];
    List<BuildContext> contexts() => [for (final pane in panes) pane.currentContext!];
    await tester.pumpWidget(Directionality(
      textDirection: TextDirection.ltr,
      child: Center(
        child: ProtoAxis(
          controller: ProtoAxisController(),
          mode: 'horizontal',
          origin: contexts,
          deltaBasis: contexts,
          onSample: (sample) => samples.add(
            '\${sample.phase}:\${sample.originIndex}:\${sample.totalX}',
          ),
          child: SizedBox(
            width: 100,
            height: 20,
            child: Row(children: [
              SizedBox(key: panes[0], width: 20, height: 20),
              SizedBox(key: panes[1], width: 30, height: 20),
            ]),
          ),
        ),
      ),
    ));
    final left = tester.getTopLeft(find.byType(ProtoAxis));
    for (final (from, origin) in [(10.0, 0.0), (30.0, 1.0), (70.0, -1.0)]) {
      samples.clear();
      final gesture = await tester.startGesture(left + Offset(from, 10));
      await gesture.moveBy(const Offset(25, 0));
      await gesture.up();
      expect(samples, ['start:\$origin:0.0', 'move:\$origin:0.5', 'end:\$origin:0.5']);
    }
  });
}
`
  );
});

test('the Flutter widget replays the shared async Tabs recording', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const source = authoredSource(
    'context-owned-async-tabs.proto.ts.txt',
    'AsyncTabPanel',
    'AsyncTabPanel'
  );
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const dart = emitFlutter(source.component, {
    bindings: { 'authoring.load-tab': { import: 'tabs_loader.dart', name: 'loadTab' } },
  });
  const panel = path.join(env.dir, 'lib/async_tab_panel.dart');
  await writeFile(panel, dart);
  await copyFile(replayFile, path.join(env.dir, 'tabs-replay.json'));
  for (const [folder, file] of [
    ['lib', 'tabs_loader.dart'],
    ['test', 'tabs_replay_test.dart'],
  ])
    await copyFile(
      new URL(`./consumers/flutter/${file}.in`, import.meta.url),
      path.join(env.dir, folder, file)
    );
  env.ok(env.dart, ['analyze', '--fatal-infos']);
  const run = async () => {
    const observations = path.join(env.dir, 'tabs-observed.json');
    await rm(observations, { force: true });
    env.ok(flutter, [
      '--suppress-analytics',
      'test',
      '--no-pub',
      '-r',
      'expanded',
      'test/tabs_replay_test.dart',
    ]);
    return JSON.parse(await readFile(observations, 'utf8'));
  };
  const expected = expectedTrace();
  checkTrace('Flutter', await run(), expected);
  const guard = 'if (current != requested)';
  assert.equal(dart.split(guard).length, 2);
  await writeFile(panel, dart.replace(guard, 'if (current == requested)'));
  try {
    checkInvertedGuard('Flutter', await run(), expected);
  } finally {
    await writeFile(panel, dart);
  }
});
