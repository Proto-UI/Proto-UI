import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const span = { file: 'flutter-rejections.proto.ts', start: 0, end: 1 };

function produce(t, code) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-flutter-rejections-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'node_modules/@proto.ui'), { recursive: true });
  symlinkSync(
    path.join(repository, 'packages/core'),
    path.join(dir, 'node_modules/@proto.ui/core'),
    'dir'
  );
  const file = path.join(dir, 'sample.proto.ts');
  writeFileSync(file, code);
  const program = createProtoProgram({ rootNames: [file], currentDirectory: dir });
  const produced = produceComponentIR(program, { fileName: file, exportName: 'default' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

const SIMPLE_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'simple',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'hi' } });
    return (view) => view.el('div', {}, [view.get(props.label)]);
  },
});
`;

const HIT_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'hit-box',
  setup(def) {
    def.view.hitParticipation({ mode: 'passthrough' });
    return (view) => view.el('div', {}, ['ok']);
  },
});
`;

const TABINDEX_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'tabindex-box',
  setup() {
    return (view) => view.el('div', { tabIndex: 0 }, ['ok']);
  },
});
`;

test('Flutter target refuses unsupported capabilities and tabIndex instead of silently dropping them', (t) => {
  for (const [label, ir, message] of [
    ['view.hitParticipation', produce(t, HIT_PROTO), /hitParticipation/],
    ['view.tabIndex', produce(t, TABINDEX_PROTO), /tabIndex/i],
  ]) {
    assert.throws(
      () => emitFlutter(ir),
      (err) => err?.code === 'host-lowering' && message.test(err.message),
      `emitFlutter should refuse ${label}`
    );
  }
});

test('Flutter rejects invalid capability operations while lowering valid public effects', (t) => {
  const action = (ir, id, type, body) => {
    ir.behaviors.push({
      binding: { id, name: id, type, source: span },
      phase: 'action',
      params: [],
      dependencies: [],
      body,
    });
    ir.actions.push({ name: id, fn: id });
  };
  const capOp = produce(t, SIMPLE_PROTO);
  action(capOp, 'invalidLength', 'number', [
    {
      kind: 'return',
      value: { kind: 'capOp', cap: 'anatomy', op: 'length', args: [], source: span },
      source: span,
    },
  ]);
  assert.throws(
    () => emitFlutter(capOp),
    (error) => error.code === 'type-mismatch' && error.category === 'invalid-ir'
  );

  const capCall = produce(t, SIMPLE_PROTO);
  action(capCall, 'invalidCall', 'unit', [
    {
      kind: 'call',
      effect: 'cap',
      cap: 'clock',
      op: 'now',
      fn: 'now',
      args: [],
      source: span,
    },
  ]);
  assert.throws(
    () => emitFlutter(capCall),
    (error) => error.code === 'ir-shape' && error.category === 'invalid-ir'
  );

  const effectful = produce(t, SIMPLE_PROTO);
  effectful.signals.push({ id: 'changed', name: 'changed', type: 'text', source: span });
  action(effectful, 'publish', 'unit', [
    {
      kind: 'emit',
      target: 'changed',
      value: { kind: 'lit', value: { kind: 'text', value: 'changed' } },
      source: span,
    },
  ]);
  const dart = emitFlutter(effectful);
  assert.match(dart, /widget\.onChanged\?\.call\(/);
  assert.match(dart, /ProtoActionDispatch<void> publish\(/);
});

const accessibleProto = (
  body
) => `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'a11y-host-limit',
  setup(def) {
    ${body}
    return (view) => view.el('div', {}, ['ok']);
  },
});
`;

test('Flutter warns host-limit for unexpressed accessible facts and keeps native Semantics', (t) => {
  for (const [body, facts, kept, dropped] of [
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Load' }, disabled: { type: 'boolean', default: false }, busy: { type: 'boolean', default: false } });
    const a = asAccessible(); a.role('button'); a.name(props.label); a.state('disabled', props.disabled); a.state('busy', props.busy);`,
      [['accessible busy', 'Flutter Semantics has no busy property.']],
      [/button: true/, /label: widget\.label/, /enabled:\s*!widget\.disabled/],
      [/busy:/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Menu' }, expanded: { type: 'boolean', default: false } });
    const hp = def.state.define<'menu'>('hp', { initialize: () => 'menu' });
    const a = asAccessible(); a.role('button'); a.name(props.label); a.state('expanded', props.expanded); a.state('hasPopup', hp);`,
      [['accessible hasPopup', 'Flutter Semantics has no hasPopup property.']],
      [/label: widget\.label/, /expanded: widget\.expanded/],
      [/hasPopup/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Group' }, selected: { type: 'boolean', default: false }, atomic: { type: 'boolean', default: true } });
    const a = asAccessible(); a.role('group'); a.name(props.label); a.state('selected', props.selected); a.state('atomic', props.atomic);`,
      [['accessible atomic', 'Flutter Semantics has no atomic property.']],
      [/label: widget\.label/, /selected: widget\.selected/],
      [/\batomic:/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Info' }, help: { type: 'string', default: 'help-1' } });
    const a = asAccessible(); a.role('group'); a.name(props.label); a.relation('describedBy', { target: props.help });`,
      [['accessible describedBy', 'Flutter Semantics has no describedBy relation.']],
      [/container: true/, /label: widget\.label/],
      [/describedBy/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Group' }, nameId: { type: 'string', default: 'l-1' } });
    const a = asAccessible(); a.role('group'); a.name(props.label); a.relation('labelledBy', { target: props.nameId });`,
      [['accessible labelledBy', 'Flutter Semantics has no labelledBy relation.']],
      [/container: true/, /label: widget\.label/],
      [/labelledBy/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Sep' }, orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' } });
    const a = asAccessible(); a.role('separator'); a.name(props.label); a.state('orientation', props.orientation);`,
      [
        ['accessible orientation', 'Flutter Semantics has no orientation property.'],
        ['accessible separator role', 'Flutter Semantics has no separator role.'],
      ],
      [/Semantics\(label: widget\.label/],
      [/SemanticsRole/],
    ],
  ]) {
    const warnings = [];
    const dart = emitFlutter(produce(t, accessibleProto(body)), {
      onWarning: (warning) => warnings.push(warning),
    });
    assert.deepEqual(
      warnings.map(({ code, category }) => [code, category]),
      facts.map(() => ['host-unexpressed', 'host-limit'])
    );
    assert.deepEqual(
      warnings.map((warning) => warning.message.replace(/^\S+ /, '')),
      facts.map(([fact, reason]) => `flutter compiles this part without its ${fact}. ${reason}`)
    );
    const semantics = dart.match(/Semantics\([\s\S]*?child:/)?.[0] ?? '';
    for (const pattern of kept) assert.match(semantics, pattern);
    for (const pattern of dropped) assert.doesNotMatch(semantics, pattern);
  }

  for (const [body, message] of [
    [
      `const props = def.props.define({ live: { type: 'enum', options: ['off', 'polite', 'assertive'], default: 'polite' } });
    asAccessible().state('live', props.live);`,
      /liveRegion is polite only and cannot express accessible live assertive/,
    ],
  ]) {
    assert.throws(
      () => emitFlutter(produce(t, accessibleProto(body))),
      (error) => error?.code === 'host-lowering' && message.test(error.message)
    );
  }
});

test('Flutter lowers polite live, value range, and switch toggled natively and fails closed otherwise', (t) => {
  // Polite/off live props map to Semantics.liveRegion without host-limit warnings.
  const liveWarnings = [];
  const liveDart = emitFlutter(
    produce(
      t,
      accessibleProto(`const props = def.props.define({ live: { type: 'enum', options: ['off', 'polite'], default: 'polite' } });
    asAccessible().state('live', props.live);`)
    ),
    { onWarning: (warning) => liveWarnings.push(warning) }
  );
  assert.deepEqual(liveWarnings, []);
  assert.match(liveDart, /liveRegion:\s*widget\.live == 'polite'/);

  // Progress range maps minValue/maxValue strings and finite valueNow fallback, with progressBar role.
  const progressWarnings = [];
  const progressDart = emitFlutter(
    produce(
      t,
      accessibleProto(`const props = def.props.define({ min: { type: 'number', default: 0 }, max: { type: 'number', default: 100 }, value: { type: 'number', default: 25 } });
    const a = asAccessible(); a.role('progressbar'); a.state('valueMin', props.min); a.state('valueMax', props.max); a.state('valueNow', props.value);`)
    ),
    { onWarning: (warning) => progressWarnings.push(warning) }
  );
  assert.deepEqual(progressWarnings, []);
  assert.match(
    progressDart,
    /Semantics\([\s\S]*?SemanticsRole\.progressBar[\s\S]*?minValue:\s*widget\.min\.toString\(\)[\s\S]*?maxValue:\s*widget\.max\.toString\(\)[\s\S]*?value:\s*\w+\.isFinite\s*\?\s*\w+\.toString\(\)\s*:\s*null/
  );

  // Meter has no SemanticsRole: warn host-limit and still lower its numeric range.
  const meterWarnings = [];
  const meterDart = emitFlutter(
    produce(
      t,
      accessibleProto(`const props = def.props.define({ min: { type: 'number', default: 0 }, max: { type: 'number', default: 100 }, value: { type: 'number', default: 50 } });
    const a = asAccessible(); a.role('meter'); a.state('valueMin', props.min); a.state('valueMax', props.max); a.state('valueNow', props.value);`)
    ),
    { onWarning: (warning) => meterWarnings.push(warning.message.replace(/^\S+ /, '')) }
  );
  assert.deepEqual(meterWarnings, [
    'flutter compiles this part without its accessible meter role. Flutter Semantics has no meter role.',
  ]);
  assert.match(meterDart, /minValue:\s*widget\.min\.toString\(\)/);
  assert.doesNotMatch(meterDart, /SemanticsRole/);

  // Switch role emits toggled from checked (never checked/mixed) plus enabled and onTap.
  const switchDart = emitFlutter(
    produce(
      t,
      `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'switch-root-probe',
  setup(def) {
    const props = def.props.define({ checked: { type: 'boolean', default: false }, disabled: { type: 'boolean', default: false } });
    const toggle = def.action('toggle', (run) => {});
    const a = asAccessible();
    a.role('switch');
    a.state('checked', props.checked);
    a.state('disabled', props.disabled);
    a.action('activate', toggle);
    return (view) => view.el('div', {}, ['On']);
  },
});
`
    )
  );
  const switchSemantics = switchDart.match(/Semantics\([\s\S]*?child:/)?.[0] ?? '';
  assert.match(switchSemantics, /toggled:\s*widget\.checked/);
  assert.match(switchSemantics, /enabled:\s*!widget\.disabled/);
  assert.match(switchSemantics, /onTap:\s*/);
  assert.doesNotMatch(switchSemantics, /\bchecked:|\bmixed:|SemanticsRole/);

  // Fail closed on progressbar without range inputs or switch without checked.
  for (const [body, message] of [
    [
      `const a = asAccessible(); a.role('progressbar');`,
      /A Flutter progressbar needs valueNow, valueMin, valueMax\./,
    ],
    [
      `const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    asAccessible().role('switch'); asAccessible().state('disabled', props.disabled);`,
      /A Flutter switch needs a boolean checked state\./,
    ],
  ]) {
    assert.throws(
      () => emitFlutter(produce(t, accessibleProto(body))),
      (error) => error?.code === 'host-lowering' && message.test(error.message)
    );
  }
});
