import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const span = { file: 'flutter-rejections.proto.ts', start: 0, end: 1 };

function produce(t, code, publicName) {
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
  const produced = produceComponentIR(program, {
    fileName: file,
    exportName: 'default',
    ...(publicName ? { publicName } : {}),
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

const SIMPLE_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'simple',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'hi' } });
    return (view) => view.get(props.label);
  },
});
`;

const HIT_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'hit-box',
  setup(def) {
    def.view.hitParticipation({ mode: 'passthrough' });
    return (view) => 'ok';
  },
});
`;

const TABINDEX_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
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

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'a11y-host-limit',
  setup(def) {
    ${body}
    return (view) => 'ok';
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
      [/Semantics\(\n      label: widget\.label,\n      child:/],
      [/SemanticsRole/],
    ],
    [
      `const props = def.props.define({ label: { type: 'string', default: 'Group' }, orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' } });
    const a = asAccessible(); a.role('group'); a.name(props.label); a.state('orientation', props.orientation);`,
      [['accessible orientation', 'Flutter Semantics has no orientation property.']],
      [/label: widget\.label/],
      [/orientation/],
    ],
    [
      `const props = def.props.define({ role: { type: 'enum', options: ['', 'separator'], default: 'separator' } });
    const a = asAccessible(); a.role(props.role); a.name('Sep');`,
      [['accessible separator role', 'Flutter Semantics has no separator role.']],
      [/label: 'Sep'/],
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'switch-root-probe',
  setup(def) {
    const props = def.props.define({ checked: { type: 'boolean', default: false }, disabled: { type: 'boolean', default: false } });
    const toggle = def.action('toggle', (run) => {});
    const a = asAccessible();
    a.role('switch');
    a.state('checked', props.checked);
    a.state('disabled', props.disabled);
    a.action('activate', toggle);
    return (view) => 'On';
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

const glassProto = ({
  source = `{ kind: 'in-app-backdrop' }`,
  content = '',
  rules = `def.rule({
      when: (read) => read.get(props.tinted),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) => !read.get(props.tinted),
      material: {
        intent: 'liquid-glass',
        variant: 'clear',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });`,
} = {}) => `import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'glass-probe',
  setup(def) {
    const props = def.props.define({ tinted: { type: 'boolean', default: false } });
    def.view.material({ source: ${source}${content} });
    def.rule({ when: () => true, style: tw('rounded-lg bg-primary') });
    ${rules}
    return (view) => 'glass';
  },
});
`;

const SLOT_LABEL_PROTO = `import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'slot-label-probe',
  setup() {
    asControlLabel().label({ naming: true, activation: true });
    return (view) => view.slot();
  },
});
`;

test('Flutter lowers in-app Liquid Glass material with tint, press, variant and style fallback', (t) => {
  const dart = emitFlutter(produce(t, glassProto()), { onWarning: () => {} });
  assert.equal((dart.match(/import 'proto_glass\.dart';/g) ?? []).length, 1);
  assert.match(dart, /import 'proto_support\.dart';/);
  assert.match(dart, /ProtoGlass\(/);
  assert.match(dart, /ProtoGlassVariant\.regular/);
  assert.match(dart, /ProtoGlassVariant\.clear/);
  assert.match(dart, /TokenTheme\.maybeOf\(puiGlassContext\)/);
  assert.match(dart, /puiGlassSurface\.scheme/);
  assert.match(dart, /puiGlassSurface\.radius/);
  assert.match(dart, /fallback: puiGlassFill/);
  assert.match(dart, /tint: [^\n]*\? puiGlassFill : null/);
  assert.match(dart, /pressed: /);
  assert.match(dart, /puiGlassSurface\.contentTokens/);
  assert.match(dart, /puiGlassSurface == null \|\| puiGlassFill == null/);
  assert.match(dart, /puiGlassMatches\.length != 1/);
  assert.doesNotMatch(dart, /BackdropFilter\(/);

  const plain = emitFlutter(
    produce(
      t,
      glassProto({
        rules:
          "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'liquid-glass', variant: 'regular' } });",
      })
    ),
    { onWarning: () => {} }
  );
  const start = plain.indexOf('return ProtoGlass(');
  assert.notEqual(start, -1);
  const head = plain.slice(start, plain.indexOf('contentTokens', start));
  assert.match(head, /variant: ProtoGlassVariant\.regular/);
  assert.doesNotMatch(head, /\btint:/);
  assert.doesNotMatch(head, /\bpressed:/);
  assert.doesNotMatch(head, /ProtoGlassVariant\.clear/);

  const unrulled = emitFlutter(produce(t, glassProto({ rules: '' })), { onWarning: () => {} });
  assert.doesNotMatch(unrulled, /ProtoGlass\(/);
});

test('Flutter refuses non-in-app sources and unsupported material candidates at their source', (t) => {
  // The slot is template content, not the material owner: the explicit surface draws glass.
  const slotted = produce(t, glassProto());
  slotted.view = { kind: 'slot', source: span };
  const slottedDart = emitFlutter(slotted);
  assert.match(slottedDart, /ProtoGlass\(/);
  assert.match(slottedDart, /widget\.child/);

  for (const [label, ir, reason] of [
    [
      'behind-window source',
      produce(t, glassProto({ source: `{ kind: 'behind-window' }` })),
      /glass cannot show what is behind the window/,
    ],
    [
      'owned-scene source',
      produce(t, glassProto({ source: `{ kind: 'owned-scene', slot: 'hero' }` })),
      /not a named owned scene/,
    ],
    [
      'follows-glass content',
      produce(t, glassProto({ content: `, content: 'follows-glass'` })),
      /does not turn its content with its appearance/,
    ],
    [
      'adaptive-blur candidate',
      produce(
        t,
        glassProto({
          rules:
            "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'adaptive-blur' } });",
        })
      ),
      /adaptive blur is not drawn by the Liquid Glass model/,
    ],
    [
      'lens candidate',
      produce(
        t,
        glassProto({
          rules:
            "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'liquid-glass', variant: 'lens' } });",
        })
      ),
      /lens of a held control is not drawn/,
    ],
    [
      'fade candidate',
      produce(
        t,
        glassProto({
          rules:
            "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'liquid-glass', variant: 'regular', fade: { in: { response: 0.2, damping: 1 }, out: { response: 0.3, damping: 1 } } } });",
        })
      ),
      /do not fade into each other/,
    ],
    [
      'clear style-fill tint',
      produce(
        t,
        glassProto({
          rules:
            "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'liquid-glass', variant: 'clear', tint: 'style-fill' } });",
        })
      ),
      /style-fill tint requires the regular glass variant/,
    ],
    [
      'minify candidate',
      produce(
        t,
        glassProto({
          rules:
            "def.rule({ when: (read) => read.get(props.tinted), material: { intent: 'liquid-glass', variant: 'lens', minify: { x: 0.8, y: 0.8, rest: 0.5 } } });",
        })
      ),
      /glass does not shrink what it shows/,
    ],
    [
      'material callback',
      (() => {
        const ir = produce(t, glassProto());
        ir.behaviors.push({
          binding: { id: 'sampleCb', name: 'sampleCb', type: 'unit', source: span },
          phase: 'action',
          params: [],
          dependencies: [],
          body: [{ kind: 'return', source: span }],
        });
        ir.capabilities = ir.capabilities.map((cap) =>
          cap.kind === 'material' ? { ...cap, callback: 'sampleCb' } : cap
        );
        return ir;
      })(),
      /does not implement material callbacks/,
    ],
  ]) {
    assert.throws(
      () => emitFlutter(ir, { onWarning: () => {} }),
      (error) =>
        ((error?.code === 'host-lowering' && error?.category === 'backend-missing') ||
          error?.code === 'ir-shape') &&
        reason.test(error.message) &&
        Boolean(error.source?.file),
      `emitFlutter should refuse ${label}`
    );
  }
});

const axisSource = ({
  axis = `mode: props.axisMode, disabled: props.disabled, readOnly: props.readOnly, reverse: props.reverse, direction: props.direction, epoch`,
  setup = '',
  callback = `def.action<[AxisSample], void>('onAxis', (run, sample) => {
      run.set(log, sample.phase + sample.reason);
    })`,
} = {}) => `import { asAccessible, createAnatomyFamily, definePrototype, type AxisSample } from '@proto.ui/core/authoring';
const family = createAnatomyFamily('axis-probe', { roles: { root: {}, thumb: {} } });
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'axis-probe',
  setup(def) {
    const props = def.props.define({
      axisMode: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' },
      disabled: { type: 'boolean', default: false },
      readOnly: { type: 'boolean', default: false },
      reverse: { type: 'boolean', default: false },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
      checked: { type: 'boolean', default: false },
    });
    const log = def.state.define<string>('log', { initialize: () => '' });
    const epoch = def.state.define<number>('epoch', { initialize: () => 0 });
    ${setup}
    def.view.axis({ ${axis}, onSample: ${callback} });
    return (view) => view.get(log);
  },
});
`;

test('Flutter lowers axis options and the AxisSample callback record natively', (t) => {
  const dart = emitFlutter(produce(t, axisSource()));
  assert.match(dart, /import 'proto_support\.dart';/);
  assert.match(dart, /final ProtoAxisController _\w+ = ProtoAxisController\(\);/);
  assert.match(dart, /ProtoAxis\(/);
  assert.match(dart, /controller: _\w+/);
  assert.match(dart, /mode: 'horizontal'/);
  assert.match(dart, /modeValue: \(\) => widget\.axisMode/);
  assert.match(dart, /reverse: \(\) => widget\.reverse/);
  assert.match(dart, /disabled: \(\) => widget\.disabled/);
  assert.match(dart, /readOnly: \(\) => widget\.readOnly/);
  assert.match(dart, /direction: \(\) => widget\.direction/);
  assert.match(dart, /epoch: \(\) => _/);
  assert.match(dart, /activation: ProtoAxisActivation\.immediate/);
  assert.match(dart, /contactBasis: ProtoAxisContactBasis\.preserveStart/);
  assert.match(
    dart,
    /onSample: \(ProtoAxisSample sample\) \{\s*\w+\(\s*\w+Data\d+\(\s*deltaX: sample\.deltaX,\s*deltaY: sample\.deltaY,\s*generation: sample\.generation,\s*phase: sample\.phase,\s*ratioX: sample\.ratioX,\s*ratioY: sample\.ratioY,\s*reason: sample\.reason,\s*revision: sample\.revision,\s*totalX: sample\.totalX,\s*totalY: sample\.totalY,?\s*\),?\s*\);?\s*\}/
  );
});

test('Flutter directional axis suppresses pointer press, honors travel, and leaves accessible activation alone', (t) => {
  const dart = emitFlutter(
    produce(
      t,
      axisSource({
        axis: `mode: props.axisMode, activation: 'directional', contactBasis: 'cancel-on-extent-change', family, inputRole: 'root', geometryRole: 'root', travelRole: 'thumb', disabled: props.disabled, reverse: false, epoch`,
        setup: `def.anatomy.claim(family, { role: 'root' });
    const toggle = def.action('toggle', (run) => { run.set(log, run.get(log) + ' press'); });
    const activate = def.action('activate', (run) => { run.set(log, run.get(log) + ' activate'); });
    def.event.on('press.commit', toggle);
    const a = asAccessible();
    a.role('switch');
    a.state('checked', props.checked);
    a.action('activate', activate);`,
        callback: `def.action<[AxisSample], void>('onAxis', (run, sample) => { run.set(log, sample.phase); })`,
      })
    )
  );
  assert.match(dart, /activation: ProtoAxisActivation\.directional/);
  assert.match(dart, /contactBasis: ProtoAxisContactBasis\.cancelOnExtentChange/);
  assert.match(dart, /travel: \(\) => [^\n]*\.onlyContext\(\)/);
  assert.match(dart, /onSample: \(ProtoAxisSample sample\) \{\s*\w+\(\s*\w+Data\d+\(/);
  assert.match(dart, /if \(!_axis\.pressSuppressed\)/);
  const semantics = dart.match(/Semantics\([\s\S]*?child:/)?.[0] ?? '';
  assert.match(semantics, /toggled:/);
  assert.match(semantics, /onTap:/);
  assert.doesNotMatch(semantics, /pressSuppressed/);
});

test('Flutter refuses axis configurations it cannot express without losing behavior', (t) => {
  const directional = `mode: props.axisMode, activation: 'directional', contactBasis: 'cancel-on-extent-change', family, inputRole: 'root', geometryRole: 'root', travelRole: 'thumb', disabled: props.disabled, reverse: false, epoch`;
  for (const [label, source, message] of [
    [
      'directional both',
      axisSource({
        axis: `mode: 'both', activation: 'directional', disabled: props.disabled, epoch`,
      }),
      /an axis policy for one axis on both/,
    ],
    [
      'cancel basis both',
      axisSource({
        axis: `mode: 'both', contactBasis: 'cancel-on-extent-change', disabled: props.disabled, epoch`,
      }),
      /an axis policy for one axis on both/,
    ],
    [
      'travel both',
      axisSource({
        axis: `mode: 'both', family, inputRole: 'root', geometryRole: 'root', travelRole: 'thumb', disabled: props.disabled, epoch`,
        setup: `def.anatomy.claim(family, { role: 'root' });`,
      }),
      /an axis policy for one axis on both/,
    ],
    [
      'input role',
      axisSource({
        axis: `mode: props.axisMode, family, inputRole: 'thumb', geometryRole: 'root', disabled: props.disabled, epoch`,
        setup: `def.anatomy.claim(family, { role: 'root' });`,
      }),
      /an axis that listens to or measures another part/,
    ],
    [
      'geometry role',
      axisSource({
        axis: `mode: props.axisMode, family, inputRole: 'root', geometryRole: 'thumb', disabled: props.disabled, epoch`,
        setup: `def.anatomy.claim(family, { role: 'root' });`,
      }),
      /an axis that listens to or measures another part/,
    ],
    [
      'missing family claim',
      axisSource({
        axis: `mode: props.axisMode, family, inputRole: 'root', geometryRole: 'root', disabled: props.disabled, epoch`,
      }),
      /axis regions require a family the root joins/,
    ],
  ])
    assert.throws(
      () => emitFlutter(produce(t, source)),
      (error) =>
        error?.code === 'host-lowering' &&
        error?.category === 'backend-missing' &&
        message.test(error.message) &&
        Boolean(error.source?.file),
      `emitFlutter should refuse ${label}`
    );

  const directionalSetup = `def.anatomy.claim(family, { role: 'root' });
    const toggle = def.action('toggle', (run) => { run.set(log, run.get(log) + ' press'); });`;
  const track = (mutate) => {
    const ir = produce(
      t,
      axisSource({
        axis: directional,
        setup: directionalSetup,
      })
    );
    mutate(
      ir,
      ir.capabilities.find((cap) => cap.kind === 'axis')
    );
    return ir;
  };
  for (const [label, mutate, message] of [
    [
      'two callback parameters',
      (ir, cap) => {
        const cb = ir.behaviors.find((fn) => fn.binding.id === cap.callback);
        cb.params.push(
          { id: 'first', name: 'first', type: 'number', source: span },
          { id: 'second', name: 'second', type: 'number', source: span }
        );
      },
      /accepts at most one AxisSample parameter/,
    ],
    [
      'non-sample callback payload',
      (ir, cap) => {
        cap.callback = 'zeroArg';
        ir.behaviors.push({
          binding: { id: 'zeroArg', name: 'zeroArg', type: 'unit', source: span },
          phase: 'action',
          params: [{ id: 'sample', name: 'sample', type: 'text', source: span }],
          dependencies: [],
          body: [{ kind: 'return', source: span }],
        });
      },
      /parameter must be an AxisSample record/,
    ],
  ])
    assert.throws(
      () => emitFlutter(track(mutate)),
      (error) =>
        error?.code === 'host-lowering' &&
        error?.category === 'backend-missing' &&
        message.test(error.message) &&
        Boolean(error.source?.file),
      `emitFlutter should refuse ${label}`
    );
  // An activated template child is not the directional Root Surface's own activation.
  const childActivation = track((ir) => {
    assert.equal(ir.view.kind, 'fragment');
    ir.view = {
      kind: 'element',
      tag: 'button',
      children: ir.view.children,
      activate: ir.behaviors.find((fn) => fn.binding.name === 'toggle').binding.id,
      source: ir.view.source,
    };
  });
  const childDart = emitFlutter(childActivation);
  assert.match(
    childDart,
    /onTap: \(\) \{\n                if \(!_axis\.pressSuppressed\) \{\n                  _toggle\(\);\n                \}\n              \},/
  );
  assert.match(childDart, /ProtoAxis\(/);
});

test('Flutter names a slot control label from its built child text', (t) => {
  const dart = emitFlutter(produce(t, SLOT_LABEL_PROTO));
  assert.match(dart, /protoWidgetText\(/);
  assert.match(dart, /ProtoControlLabel\(/);
});

test('Flutter lowers text-control inputs, edit facts, and reset', () => {
  const fileName = path.join(repository, 'packages/prototypes/base/src/input/root.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: path.join(repository, 'tsconfig.json'),
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'Part' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const warnings = [];
  const dart = emitFlutter(produced.component, {
    onWarning: ({ message }) => warnings.push(message),
  });
  assert.ok(warnings.some((message) => message.includes('without its minLength')));
  assert.match(
    dart,
    /ProtoTextController\(\s*text: widget\.value \?\? _prop_defaultValue,\s*defaultValue: [\w.]+,\s*controlled: widget\.value != null,?\s*\)/s
  );
  assert.match(dart, /_textCtrl\.listen\(/);
  assert.match(dart, /type: eventType,/);
  assert.match(dart, /value: eventValue,/);
  assert.match(dart, /PartData\d+_none\(PartData\d+\(\)\)/);
  assert.match(dart, /PartData\d+_some\(PartData\d+\(value: eventData\)\)/);
  assert.match(
    dart,
    /PartData\d+\(\s*direction: eventSelection\.direction,\s*end: eventSelection\.end,\s*start: eventSelection\.start,?\s*\)/s
  );
  assert.match(dart, /isRequired: _prop_required,/);
  assert.match(dart, /identifier: _prop_name,/);
  assert.match(dart, /autofillHints: protoAutofillHints\(_prop_autoComplete\)/);
  assert.match(dart, /keyboardType: protoKeyboardType\(_prop_inputMode, false\)/);
  assert.match(
    dart,
    /textInputAction: protoTextInputAction\(\n                  _prop_enterKeyHint,\n                  false,\n                \)/
  );
  assert.match(dart, /bool resetValue\(\[String\? value\]\)/);
  assert.match(dart, /_state\._textCtrl\.resetValue\(value\)/);
  assert.doesNotMatch(dart, /_textCtrl\.text != nextText/);
  assert.equal(dart.match(/_textCtrl\.applyText\(nextText\);/g)?.length, 2);
});

const EDIT_PROBE_PROTO = `import { definePrototype, type TextEditFacts } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'input' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
  name: 'edit-probe',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true, controlMode: 'dynamic' },
      defaultValue: { type: 'string', default: 'seed' },
      maxLength: { type: 'number', default: -1 },
    });
    const last = def.state.define<string>('last', { initialize: () => '' });
    const lastType = def.state.define<string>('lastType', { initialize: () => '' });
    const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
      run.set(last, facts.value);
      run.set(lastType, facts.type);
    });
    const control = def.native.textControl({
      lineMode: 'single',
      value: props.value,
      defaultValue: props.defaultValue,
      maxLength: props.maxLength,
      onEdit,
    });
    def.expose.state('last', last);
    def.expose.state('lastType', lastType);
    def.expose.method('resetValue', control.resetValue);
    return (r) => null;
  },
});
`;

test('Flutter part identity, maxLength and text controller honor the editing contract in the SDK', (t) => {
  const component = produce(t, EDIT_PROBE_PROTO, 'EditProbe');
  const emitted = emitFlutter(component, { onWarning: () => {} });
  assert.match(emitted, /bool resetValue\(\[String\? value\]\)/);
  const env = sdk(t);
  if (!env) return;
  writeFileSync(path.join(env.dir, 'lib/edit_probe.dart'), emitted);
  env.ok(env.dart, ['format', 'lib/edit_probe.dart']);
  const baseInputFile = path.join(repository, 'packages/prototypes/base/src/input/root.proto.ts');
  const baseProgram = createProtoProgram({
    rootNames: [baseInputFile],
    project: path.join(repository, 'tsconfig.json'),
  });
  const baseProduced = produceComponentIR(baseProgram, {
    fileName: baseInputFile,
    publicName: 'Part',
  });
  assert.equal(baseProduced.status, 'produced', JSON.stringify(baseProduced.diagnostics));
  const baseDart = emitFlutter(baseProduced.component, { onWarning: () => {} });
  assert.doesNotMatch(baseDart, /_textCtrl\.text != nextText/);
  writeFileSync(path.join(env.dir, 'lib/base_input_part.dart'), baseDart);
  env.ok(env.dart, ['format', 'lib/base_input_part.dart']);
  writeFileSync(
    path.join(env.dir, 'test/editing_contract_test.dart'),
    String.raw`import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/base_input_part.dart' show Part, PartState;
import 'package:ledger_probe/edit_probe.dart';
import 'package:ledger_probe/proto_support.dart';

final class FakePart {
  FakePart(this.label);
  final String label;
}

void main() {
  test('protoMaxLength keeps zero, truncates fractions and drops negative or non-finite bounds', () {
    expect(protoMaxLength(0), 0);
    expect(protoMaxLength(8), 8);
    expect(protoMaxLength(6.75), 6);
    expect(protoMaxLength(-1), isNull);
    expect(protoMaxLength(-0.5), isNull);
    expect(protoMaxLength(double.nan), isNull);
    expect(protoMaxLength(double.infinity), isNull);
    expect(protoMaxLength(double.negativeInfinity), isNull);
  });

  test('part identity helpers accept typed non-null parts', () {
    final a = FakePart('a');
    final b = FakePart('b');
    final parts = <FakePart>[a, b];
    expect(protoPartId(a), protoPartId(a));
    expect(protoPartId(a), isNot(protoPartId(b)));
    expect(protoPartsIndexOfId(parts, protoPartId(b)), 1.0);
    final missing = protoPartId(FakePart('c'));
    expect(protoPartsIndexOfId(parts, missing), -1.0);
  });

  testWidgets(
    'controlled applyText defers during composition and preserves bounded selection',
    (tester) async {
      final events = <String>[];
      final c = ProtoTextController(text: 'owner', defaultValue: 'seed', controlled: true)
        ..listen((type, value, composing, data, inputType, selection) {
          events.add(type);
        });
      c.value = const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      );
      events.clear();
      c.applyText('owner');
      expect(c.value.text, 'owner\u5019');
      expect(c.value.composing, const TextRange(start: 5, end: 6));
      expect(events, isEmpty);

      c.value = const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange.empty,
      );
      tester.binding.scheduleFrame();
      await tester.pump();
      expect(c.value.text, 'owner');
      expect(c.value.composing.isValid, isFalse);

      final accepted = ProtoTextController(text: 'owner', defaultValue: 'seed', controlled: true);
      accepted.value = const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      );
      accepted.applyText('owner');
      accepted.applyText('owner\u5019');
      accepted.value = const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange.empty,
      );
      tester.binding.scheduleFrame();
      await tester.pump();
      expect(accepted.value.text, 'owner\u5019');
      accepted.dispose();

      c.value = const TextEditingValue(
        text: 'abcdef',
        selection: TextSelection(baseOffset: 5, extentOffset: 3),
      );
      c.applyText('abc');
      expect(c.value.text, 'abc');
      expect(c.value.selection.baseOffset, inInclusiveRange(0, 3));
      expect(c.value.selection.extentOffset, inInclusiveRange(0, 3));
      c.dispose();
    }
  );

  test('resetValue follows ownership and retires composition without input or change', () {
    final controlledEvents = <String>[];
    final controlled = ProtoTextController(text: 'owner', defaultValue: 'seed', controlled: true)
      ..listen((type, value, composing, data, inputType, selection) {
        controlledEvents.add(type);
      });
    controlled.value = const TextEditingValue(
      text: 'owner\u5019',
      selection: TextSelection.collapsed(offset: 6),
      composing: TextRange(start: 5, end: 6),
    );
    controlled.applyText('owner');
    controlledEvents.clear();
    expect(controlled.resetValue('ignored'), isFalse);
    expect(controlled.value.text, 'owner');
    expect(controlled.value.composing.isValid, isFalse);
    expect(controlledEvents, ['reset']);

    final uncontrolledEvents = <String>[];
    final uncontrolled = ProtoTextController(text: 'seed', defaultValue: 'seed')
      ..listen((type, value, composing, data, inputType, selection) {
        uncontrolledEvents.add(type);
      });
    uncontrolled.defaultValue = 'latest';
    expect(uncontrolled.resetValue(), isTrue);
    expect(uncontrolled.value.text, 'latest');
    expect(uncontrolled.resetValue('explicit'), isTrue);
    expect(uncontrolled.value.text, 'explicit');
    expect(uncontrolledEvents, ['reset', 'reset']);
    controlled.dispose();
    uncontrolled.dispose();
  });

  Widget wrap(Widget child) => MaterialApp(home: Scaffold(body: child));

  testWidgets('positive maxLength projects to TextField and detached handle rejects after dispose',
      (tester) async {
    final key = GlobalKey<EditProbeState>();
    await tester.pumpWidget(wrap(EditProbe(key: key, maxLength: 20)));
    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.maxLength, 20);
    final handle = key.currentState!.handle;
    await tester.pumpWidget(const SizedBox());
    expect(() => handle.resetValue(), throwsStateError);
  });

  testWidgets('uncontrolled resetValue adopts explicit value and latest defaultValue', (tester) async {
    final key = GlobalKey<EditProbeState>();
    Future<void> pumpWithDefault(String def) =>
        tester.pumpWidget(wrap(EditProbe(key: key, defaultValue: def)));
    await pumpWithDefault('seed');
    final handle = key.currentState!.handle;

    expect(handle.resetValue('typed'), isTrue);
    await tester.pump();
    final ctrl = tester.widget<TextField>(find.byType(TextField)).controller!;
    expect(ctrl.text, 'typed');
    expect(handle.lastType, 'reset');
    expect(handle.last, 'typed');

    await pumpWithDefault('next-default');
    expect(handle.resetValue(), isTrue);
    await tester.pump();
    expect(ctrl.text, 'next-default');
  });

  testWidgets('controlled IME composition survives owner sync and reset refuses cleanly', (tester) async {
    final key = GlobalKey<EditProbeState>();
    await tester.pumpWidget(wrap(EditProbe(key: key, value: 'owner')));
    final handle = key.currentState!.handle;
    final fieldFinder = find.byType(TextField);
    final tfController = tester.widget<TextField>(fieldFinder).controller!;
    await tester.tap(fieldFinder);
    await tester.pump();

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      ),
    );
    await tester.pump();
    await tester.pump();
    expect(tfController.text, 'owner\u5019');
    expect(tfController.value.composing, const TextRange(start: 5, end: 6));

    expect(handle.resetValue('ignored'), isFalse);
    expect(tfController.text, 'owner');
    expect(tfController.value.composing.isValid, isFalse);
    expect(handle.lastType, 'reset');
    expect(handle.last, 'owner');
    await tester.pump();
    expect(tfController.text, 'owner');

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'ownerX',
        selection: TextSelection.collapsed(offset: 6),
      ),
    );
    await tester.pump();
    await tester.pump();
    expect(tfController.text, 'owner');
  });

  testWidgets('Base Input owner accepting onCompositionEnd keeps accepted candidate', (tester) async {
    final partKey = GlobalKey<PartState>();
    await tester.pumpWidget(
      wrap(
        OwnerHost(
          partKey: partKey,
          initial: 'owner',
          acceptOnCompositionEnd: true,
        ),
      ),
    );
    final tf = tester.widget<TextField>(find.byType(TextField)).controller!;
    final fieldFinder = find.byType(TextField);
    await tester.tap(fieldFinder);
    await tester.pump();

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019');

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange.empty,
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019');
    expect(tf.value.composing.isValid, isFalse);

    final handle = partKey.currentState!.handle;
    expect(handle.resetValue(), isFalse);
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019');
    expect(handle.value, 'owner\u5019');
  });

  testWidgets('Base Input owner accepting on final valueChange keeps committed candidate', (tester) async {
    final partKey = GlobalKey<PartState>();
    await tester.pumpWidget(
      wrap(
        OwnerHost(
          partKey: partKey,
          initial: 'owner',
          acceptOnValueChange: true,
        ),
      ),
    );
    final tf = tester.widget<TextField>(find.byType(TextField)).controller!;
    final fieldFinder = find.byType(TextField);
    await tester.tap(fieldFinder);
    await tester.pump();

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019');

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019\u9009',
        selection: TextSelection.collapsed(offset: 7),
        composing: TextRange.empty,
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019\u9009');
    expect(tf.value.composing.isValid, isFalse);
  });

  testWidgets('Base Input owner rejecting composition end restores owner text', (tester) async {
    final partKey = GlobalKey<PartState>();
    await tester.pumpWidget(
      wrap(
        OwnerHost(
          partKey: partKey,
          initial: 'owner',
        ),
      ),
    );
    final tf = tester.widget<TextField>(find.byType(TextField)).controller!;
    final fieldFinder = find.byType(TextField);
    await tester.tap(fieldFinder);
    await tester.pump();

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange(start: 5, end: 6),
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner\u5019');

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: 'owner\u5019',
        selection: TextSelection.collapsed(offset: 6),
        composing: TextRange.empty,
      ),
    );
    await pumpFrames(tester);
    expect(tf.text, 'owner');
    expect(tf.value.composing.isValid, isFalse);
  });
}

final class OwnerHost extends StatefulWidget {
  const OwnerHost({
    required this.partKey,
    required this.initial,
    this.acceptOnCompositionEnd = false,
    this.acceptOnValueChange = false,
    super.key,
  });

  final GlobalKey<PartState> partKey;
  final String initial;
  final bool acceptOnCompositionEnd;
  final bool acceptOnValueChange;

  @override
  State<OwnerHost> createState() => OwnerHostState();
}

final class OwnerHostState extends State<OwnerHost> {
  late String ownerValue = widget.initial;

  @override
  Widget build(BuildContext context) {
    return Part(
      key: widget.partKey,
      value: ownerValue,
      onCompositionEnd: (event) {
        if (widget.acceptOnCompositionEnd) {
          setState(() => ownerValue = event.value);
        }
      },
      onValueChange: (event) {
        if (!event.composing && widget.acceptOnValueChange) {
          setState(() => ownerValue = event.value);
        }
      },
    );
  }
}

Future<void> pumpFrames(WidgetTester tester) async {
  for (var i = 0; i < 5; i++) {
    tester.binding.scheduleFrame();
    await tester.pump();
  }
}
`
  );
  env.ok(env.dart, [
    'analyze',
    '--fatal-infos',
    'lib/edit_probe.dart',
    'lib/base_input_part.dart',
    'lib/proto_support.dart',
    'test/editing_contract_test.dart',
  ]);
  env.ok(flutter, [
    'test',
    '--suppress-analytics',
    '-r',
    'expanded',
    'test/editing_contract_test.dart',
  ]);
});

const motionSource = (
  size,
  { mode = 'transition', style = '', touch = true } = {}
) => `import { definePrototype, tw } from "@proto.ui/core/authoring";
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: "motion-probe",
  setup(def) {
    const p = def.props.define({
      factor: { type: "number", default: 1 },
      level: { type: "number", default: 1 },
      alpha: { type: "number", default: 1 },
      period: { type: "number", default: 0.37 },
      ratio: { type: "number", default: 0.34 },
      shown: { type: "boolean", default: true },
    });
    ${style ? `def.rule({ when: () => true, style: tw("${style}") });` : ''}
    def.view.presence({ mode: "${mode}", present: p.shown, until: "motion" });
    def.view.motion({ ${size}, response: p.period, damping: p.ratio, opacity: p.alpha${touch ? ', pull: 1, light: p.level' : ''} });
    return view => view.slot();
  },
});`;

test('Flutter emits root motion inputs and keeps a leaving child until the spring settles', (t) => {
  const warnings = [];
  const dart = emitFlutter(produce(t, motionSource('grow: p.factor, growAcross: 4'), 'GrowProbe'), {
    onWarning: (warning) => warnings.push(warning),
  });
  assert.deepEqual(warnings, []);
  assert.match(dart, /ProtoRootMotion\(/);
  assert.match(dart, /grow: widget.factor/);
  assert.match(dart, /growAcross: 4/);
  assert.match(dart, /present: widget.shown/);
  assert.doesNotMatch(dart, /ProtoPresenceTransition/);
  const immediate = emitFlutter(
    produce(t, motionSource('scale: p.factor', { mode: 'immediate' }), 'ImmediateProbe')
  );
  assert.match(immediate, /widget\.shown\s*\?/);
  assert.doesNotMatch(immediate, /present: widget.shown|ProtoPresenceTransition/);
});

test('Flutter root motion follows the shared spring table, contact and preferences in the SDK', (t) => {
  const env = sdk(t);
  if (!env) return;
  const dart = emitFlutter(produce(t, motionSource('scale: p.factor'), 'MotionProbe'));
  writeFileSync(path.join(env.dir, 'lib/motion_probe.dart'), dart);
  const immediate = emitFlutter(
    produce(t, motionSource('scale: p.factor', { mode: 'immediate' }), 'ImmediateProbe')
  );
  writeFileSync(path.join(env.dir, 'lib/immediate_probe.dart'), immediate);
  const styled = emitFlutter(
    produce(
      t,
      motionSource('scale: p.factor', { style: 'opacity-50 bg-primary shadow-lg' }),
      'StyledProbe'
    )
  );
  writeFileSync(path.join(env.dir, 'lib/styled_probe.dart'), styled);
  const fade = motionSource('scale: p.factor', { style: 'opacity-50', touch: false });
  writeFileSync(
    path.join(env.dir, 'lib/fade_probe.dart'),
    emitFlutter(produce(t, fade, 'FadeProbe'))
  );
  const samples = JSON.parse(
    readFileSync(path.join(repository, 'packages/core/test/fixtures/spring-values.json'), 'utf8')
  );
  const frames = samples
    .filter((s) => s.start.velocity === 0 && s.seconds > 0 && s.seconds <= 0.25)
    .map(
      (s) =>
        `(${s.start.position}, ${s.target}, ${s.spring.response}, ${s.spring.damping}, ${s.seconds * 1000000}, ${s.position})`
    );
  writeFileSync(
    path.join(env.dir, 'test/motion_test.dart'),
    String.raw`import "dart:ui" as ui;
import "package:flutter/rendering.dart" show RenderTransform, TransformLayer, RenderRepaintBoundary;
import "package:flutter/widgets.dart";
import "package:ledger_probe/immediate_probe.dart";
import "package:ledger_probe/styled_probe.dart";
import "package:ledger_probe/fade_probe.dart";
import "package:flutter_test/flutter_test.dart";
import "package:ledger_probe/motion_probe.dart";
import "package:ledger_probe/proto_support.dart";

const box = SizedBox(key: ValueKey("body"), width: 100, height: 40, child: RepaintBoundary());
Widget host(Widget child, {bool reduce = false, bool contrast = false}) => MediaQuery(
  data: MediaQueryData(disableAnimations: reduce, highContrast: contrast),
  child: Directionality(textDirection: TextDirection.ltr, child: Center(child: RepaintBoundary(child: child))),
);
final root = find.byType(ProtoRootMotion);
final body = find.byKey(box.key!);
Finder under(Type type) => find.descendant(of: root, matching: find.byType(type));
// 两层独立绘制边界让缩放矩阵以根的左上角为原点，直接读取实际合成层。
Matrix4 matrix(WidgetTester t) {
  final transform = t.renderObject<RenderTransform>(find.descendant(
    of: root, matching: find.byElementPredicate((e) =>
        e is RenderObjectElement && e.renderObject is RenderTransform),
  ));
  return (transform.debugLayer as TransformLayer?)?.transform ?? Matrix4.identity();
}
double pull(WidgetTester t) => MatrixUtils.transformPoint(matrix(t), const Offset(50, 20)).dx - 50;

CustomPainter? spot(WidgetTester t) => t.widget<CustomPaint>(under(CustomPaint)).painter;

void main() {
  testWidgets('immediate presence removes the moving root on the same frame', (t) async {
    await t.pumpWidget(host(const ImmediateProbe(child: box)));
    expect(body, findsOneWidget);
    await t.pumpWidget(host(const ImmediateProbe(shown: false, alpha: 0, factor: 0.5, child: box)));
    expect(body, findsNothing);
    expect(root, findsNothing);
  });

  testWidgets('paint changes while descendant semantics and hits keep their bounds', (t) async {
    var hits = 0;
    final target = find.bySemanticsLabel('control');
    Widget scene(double scale) => host(MotionProbe(factor: scale, child: SizedBox(
      width: 100, height: 40, child: Align(alignment: Alignment.centerLeft,
        child: Semantics(container: true, label: 'control', child: Listener(
          behavior: HitTestBehavior.opaque, onPointerDown: (_) => hits++,
          child: const RepaintBoundary(child: SizedBox(width: 12, height: 16)),
        )),
      ),
    )));
    Rect bounds() {
      var node = t.getSemantics(target);
      var rect = node.rect;
      while (node.parent != null) {
        if (node.transform != null) rect = MatrixUtils.transformRect(node.transform!, rect);
        node = node.parent!;
      }
      return rect;
    }
    await t.pumpWidget(scene(1));
    final initial = bounds();
    final point = t.getCenter(target);
    expect(initial.size, t.getSize(target) * t.view.devicePixelRatio);
    await t.pumpWidget(scene(1.6));
    await t.pumpAndSettle();
    expect(matrix(t)[0], 1.6);
    expect(bounds(), initial);
    final held = await t.startGesture(point);
    expect(hits, 1);
    await held.moveBy(const Offset(64, 0));
    await t.pumpAndSettle();
    expect(pull(t), greaterThan(0));
    expect(bounds(), initial);
    expect(t.getCenter(target), point);
    await held.up();
    await t.pumpAndSettle();
  });

  testWidgets('without light only the root theme yields its fade', (t) async {
    Widget scene(double alpha) => host(TokenTheme(
      style: (tokens, child) => Opacity(opacity: 0.5, child: child),
      child: FadeProbe(alpha: alpha, child: const TokenStyle(tokens: ['opacity-50'], child: box)),
    ));
    for (final alpha in [0.5, 0.8, 1.0]) {
      await t.pumpWidget(scene(alpha));
      await t.pumpAndSettle();
      final opacity = t.widgetList<Opacity>(find.ancestor(of: body, matching: find.byType(Opacity)))
        .fold<double>(1, (value, layer) => value * layer.opacity);
      expect(opacity, (alpha == 1 ? 0.5 : alpha) * 0.5);
    }
  });

  testWidgets('themed opacity under a root decoration yields during active and settled fades', (t) async {
    Widget scene(double alpha) => host(TokenTheme(
      style: (tokens, child) => DecoratedBox(
        decoration: const BoxDecoration(color: Color(0xff000000)),
        child: Opacity(opacity: 0.5, child: child),
      ),
      child: FadeProbe(alpha: alpha, child: box),
    ));
    double effective() => t.widgetList<Opacity>(find.ancestor(of: body, matching: find.byType(Opacity)))
      .fold<double>(1, (value, layer) => value * layer.opacity);
    await t.pumpWidget(scene(1));
    expect(effective(), 0.5);
    await t.pumpWidget(scene(0.5));
    await t.pump(const Duration(milliseconds: 40));
    final active = t.widget<Opacity>(under(Opacity).first).opacity;
    expect(active, inExclusiveRange(0.5, 1));
    expect(effective(), active);
    await t.pumpAndSettle();
    expect(effective(), 0.5);
    await t.pumpWidget(scene(1));
    await t.pumpAndSettle();
    expect(effective(), 0.5);
  });

  testWidgets('an opaque theme wrapper cannot silently multiply a motion fade', (t) async {
    await t.pumpWidget(host(TokenTheme(
      style: (tokens, child) => Builder(builder: (_) => Opacity(opacity: 0.5, child: child)),
      child: const FadeProbe(alpha: 0.5, child: box),
    )));
    expect(t.takeException(), isA<FlutterError>().having(
      (error) => error.toString(), 'diagnostic', contains('TokenTheme must expose root opacity')));
  });

  testWidgets('growth release selects its spring by layout without pointer contact', (t) async {
    Future<double> release(double width, {bool reference = false}) async {
      final long = reference && width >= 120;
      Widget scene(double grow) => host(ProtoRootMotion(
        grow: grow, pull: reference ? null : 1,
        response: long ? 0.38 : 0.42, damping: long ? 0.6 : 0.36,
        child: SizedBox(width: width, height: 40, child: const RepaintBoundary()),
      ));
      await t.pumpWidget(scene(16));
      await t.pumpWidget(scene(0));
      await t.pump(const Duration(milliseconds: 100));
      final extra = (matrix(t)[0] - 1) * width;
      await t.pumpWidget(const SizedBox());
      return extra;
    }
    for (final width in [119.0, 120.0, 240.0]) {
      final expected = await release(width, reference: true);
      expect(expected, isNot(0));
      expect(await release(width), closeTo(expected, 1e-7));
    }
  });

  testWidgets('underdamped growth paints nothing below zero and resumes on the same spring', (t) async {
    final boundary = GlobalKey();
    Widget scene(double grow) => host(RepaintBoundary(key: boundary,
      child: ProtoRootMotion(grow: grow, response: 0.42, damping: 0.2,
        child: const RepaintBoundary(child: ColoredBox(color: Color(0xff000000),
          child: SizedBox.square(dimension: 100))),
      ),
    ));
    await t.pumpWidget(scene(400));
    expect(matrix(t)[0], 5);
    await t.pumpWidget(scene(0));
    await t.pump(const Duration(milliseconds: 100));
    expect(matrix(t)[0], closeTo(1.912920, 1e-5));
    for (var i = 0; i < 3; i++) {
      await t.pump(const Duration(milliseconds: 50));
      final render = boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await t.runAsync(() => render.toImage());
      final bytes = await t.runAsync(() => image!.toByteData(format: ui.ImageByteFormat.rawRgba));
      image!.dispose();
      expect(bytes!.getUint8((50 * 100 + 50) * 4 + 3), 0, reason: 'collapsed growth');
    }
    await t.pump(const Duration(milliseconds: 50));
    expect(matrix(t)[0], closeTo(0.178443, 1e-5));
    await t.pumpAndSettle();
    expect(matrix(t)[0], 1);
  });

  testWidgets('light follows rounded static and animated decorations without a resolver', (t) async {
    final boundary = GlobalKey();
    const decoration = BoxDecoration(color: Color(0xff000000),
      borderRadius: BorderRadius.all(Radius.circular(20)));
    const part = StyledProbe(child: SizedBox(width: 44, height: 20));
    for (final animated in [false, true]) {
      final theme = animated
        ? TokenTheme.animated(animated: (_, transition, child) => AnimatedContainer(
            duration: transition.duration, decoration: decoration, padding: const EdgeInsets.symmetric(horizontal: 78, vertical: 50), child: child), child: part)
        : TokenTheme(style: (_, child) => Container(decoration: decoration, padding: const EdgeInsets.symmetric(horizontal: 78, vertical: 50), child: child), child: part);
      await t.pumpWidget(host(RepaintBoundary(key: boundary, child: theme)));
      final held = await t.startGesture(t.getCenter(root));
      await t.pump();
      final render = boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await t.runAsync(() => render.toImage());
      final bytes = await t.runAsync(() => image!.toByteData(format: ui.ImageByteFormat.rawRgba));
      final width = image!.width;
      image.dispose();
      int red(int x) => bytes!.getUint8((60 * width + x) * 4);
      expect(width, 200);
      expect(red(140), greaterThan(10), reason: 'light reaches beyond the content slot');
      expect(red(100), greaterThan(red(140)), reason: 'peak stays at the root contact');
      expect(bytes!.getUint8((width + 1) * 4 + 3), 0, reason: 'transparent corner');
      await held.up();
      await t.pumpAndSettle();
    }
  });

  testWidgets('opaque light leaves the theme shadow intact and reaches inside the padding', (t) async {
    final boundary = GlobalKey();
    const fill = Color(0xff000000);
    const shadow = BoxShadow(color: Color(0xff00ff00), offset: Offset(0, 6));
    Widget scene(double? level) => host(RepaintBoundary(key: boundary,
      child: Padding(padding: const EdgeInsets.all(10), child: TokenTheme(
        style: (tokens, child) => Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: tokens.contains('bg-primary') ? fill : null,
            boxShadow: tokens.contains('shadow-lg') ? const [shadow] : null,
          ), child: child),
        surface: (tokens) => const TokenSurface(fill: fill, radius: 0,
          scheme: Brightness.dark, contentTokens: ['opacity-50']),
        child: level == null
            ? const TokenStyle(tokens: ['opacity-50', 'bg-primary', 'shadow-lg'], child: box)
            : StyledProbe(level: level, child: box),
      )),
    ));
    Future<void> check({bool pressed = false}) async {
      final render = boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await t.runAsync(() => render.toImage());
      final bytes = await t.runAsync(() => image!.toByteData(format: ui.ImageByteFormat.rawRgba));
      final width = image!.width;
      image.dispose();
      int green(int y) => bytes!.getUint8((y * width + width ~/ 2) * 4 + 1);
      expect(green(69), 255, reason: 'shadow below the 56px root');
      expect(green(14), pressed ? greaterThan(10) : equals(0), reason: 'top padding');
    }
    await t.pumpWidget(scene(null));
    await check();
    await t.pumpWidget(scene(0));
    await check();
    await t.pumpWidget(scene(1));
    await check();
    final held = await t.startGesture(t.getTopLeft(root) + const Offset(58, 4));
    await t.pump();
    await check(pressed: true);
    await held.up();
    await t.pumpAndSettle();
    await check();
  });

  testWidgets('fade replaces only authored root opacity and restores the whole surface', (t) async {
    final boundary = GlobalKey();
    const ink = Color(0xffff0000);
    const fill = Color(0xff000000);
    Widget scene(double alpha, {bool dark = true}) => host(RepaintBoundary(key: boundary,
      child: TokenTheme(
        style: (tokens, child) => Opacity(opacity: tokens.contains('opacity-50') ? 0.5 : 1,
          child: tokens.contains('bg-primary') ? ColoredBox(color: fill, child: child) : child),
        surface: (tokens) => TokenSurface(fill: fill, radius: 0,
          scheme: dark ? Brightness.dark : Brightness.light,
          contentTokens: tokens.where((v) => v != 'bg-primary').toList()),
        child: StyledProbe(alpha: alpha, child: const SizedBox(width: 100, height: 40,
          child: Row(children: [
            ColoredBox(color: ink, child: SizedBox(width: 48, height: 40)),
            Opacity(opacity: 0.4, child: ColoredBox(color: ink, child: SizedBox(width: 4, height: 40))),
          ]),
        )),
      ),
    ));
    Future<List<int>> pixels() async {
      final render = boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await t.runAsync(() => render.toImage());
      final bytes = await t.runAsync(() => image!.toByteData(format: ui.ImageByteFormat.rawRgba));
      final offset = image!.width * 20 * 4;
      image.dispose();
      return bytes!.buffer.asUint8List(offset, 400);
    }
    for (final alpha in [1.0, 0.5, 0.8, 1.0]) {
      await t.pumpWidget(scene(alpha));
      await t.pumpAndSettle();
      final row = await pixels();
      final expected = (alpha == 1 ? 0.5 : alpha) * 255;
      expect(row[40 * 4], closeTo(expected, 2));
      expect(row[50 * 4], closeTo(expected * 0.4, 2));
      expect(row[55 * 4 + 3], closeTo(expected, 2));
    }
    final gesture = await t.startGesture(t.getCenter(find.byKey(boundary)));
    await t.pump();
    final row = await pixels();
    expect(row[55 * 4 + 1], greaterThan(5));
    expect(row[40 * 4 + 1], 0);
    await t.pumpWidget(scene(1, dark: false));
    expect(t.widgetList<Opacity>(under(Opacity)).map((o) => o.opacity), contains(0.75));
    await gesture.up();
    await t.pumpAndSettle();
  });

  testWidgets("elapsed time determines scale with no change to layout", (t) async {
    for (final (from, to, response, damping, us, expected) in <(double,double,double,double,int,double)>[${frames.join(',\n')}]) {
      Widget sample(double value) => host(MotionProbe(factor: value, period: response, ratio: damping, child: box));
      await t.pumpWidget(sample(from));
      expect(matrix(t)[0], from);
      await t.pumpWidget(sample(to));
      await t.pump(Duration(microseconds: us));
      expect(matrix(t)[0], closeTo(expected, 1e-7));
      expect(t.getSize(body), const Size(100, 40));
      await t.pumpWidget(const SizedBox());
    }
  });

  testWidgets('retargeting keeps velocity and invalid runtime inputs snap', (t) async {
    await t.pumpWidget(host(const MotionProbe(child: box)));
    await t.pumpWidget(host(const MotionProbe(factor: 1.5, child: box)));
    await t.pump(const Duration(milliseconds: 50));
    final rising = matrix(t)[0];
    await t.pumpWidget(host(const MotionProbe(ratio: 1, child: box)));
    expect(matrix(t)[0], rising);
    await t.pump(const Duration(milliseconds: 5));
    expect(matrix(t)[0], greaterThan(rising));
    await t.pumpWidget(host(const MotionProbe(factor: -5, period: 0, child: box)));
    expect(matrix(t)[0], 1);
    expect(t.hasRunningAnimations, isFalse);
  });

  testWidgets("growth uses actual sides on first paint and settles back", (t) async {
    Widget grow(double along, double? across) => host(ProtoRootMotion(grow: along, growAcross: across, response: 0.3, damping: 1, child: box));
    Size painted() {
      expect(t.getRect(body), const Rect.fromLTWH(350, 280, 100, 40));
      final paint = matrix(t);
      return Size(100 * paint[0], 40 * paint[5]);
    }
    await t.pumpWidget(grow(20, 4));
    expect(painted(), const Size(120, 44));
    await t.pumpWidget(grow(0, 0));
    await t.pump(const Duration(milliseconds: 60));
    expect(painted().width, inExclusiveRange(100, 120));
    await t.pumpAndSettle();
    expect(painted(), const Size(100, 40));
    await t.pumpWidget(grow(20, null));
    await t.pumpAndSettle();
    expect(painted(), const Size(120, 48));
  });

  testWidgets("only the holding pointer pulls, stretches and lights the body", (t) async {
    await t.pumpWidget(host(const MotionProbe(child: box)));
    final start = t.getCenter(body);
    expect(spot(t), isNull);
    final first = await t.startGesture(start);
    await t.pump();
    final initial = spot(t)!;
    final second = await t.startGesture(start);
    await second.moveBy(const Offset(20, 0));
    await second.up();
    await t.pumpAndSettle();
    expect(pull(t), 0);
    expect(spot(t), isNotNull);
    await first.moveBy(const Offset(70, 0));
    await t.pumpAndSettle();
    expect(pull(t), closeTo(82 * (50 * 0.000094 + 20 * 0.00041), 1e-7));
    expect(matrix(t)[0], greaterThan(1));
    expect(matrix(t)[0] * matrix(t)[5], closeTo(1, 1e-8));
    expect(spot(t)!.shouldRepaint(initial), isTrue);
    expect(t.renderObject(under(CustomPaint)), paints..rrect());
    await first.cancel();
    await t.pumpAndSettle();
    expect(spot(t), isNull);
    expect(pull(t), 0);
    expect(matrix(t)[0], 1);
  });

  testWidgets("reduced motion snaps size, keeps fade and light, contrast hides light", (t) async {
    await t.pumpWidget(host(const MotionProbe(child: box)));
    final held = await t.startGesture(t.getCenter(body));
    await held.moveBy(const Offset(35, 0));
    await t.pumpAndSettle();
    expect(pull(t), greaterThan(0));
    const target = MotionProbe(factor: 1.2, alpha: 0.4, child: box);
    await t.pumpWidget(host(target, reduce: true));
    expect(matrix(t)[0], 1.2);
    expect(pull(t), 0);
    expect(spot(t), isNotNull);
    await t.pump(const Duration(milliseconds: 50));
    expect(t.widget<Opacity>(under(Opacity).first).opacity, inExclusiveRange(0.4, 1));
    await t.pumpWidget(host(target, reduce: true, contrast: true));
    expect(spot(t), isNull);
    await held.up();
    await t.pumpAndSettle();
    expect(t.widget<Opacity>(under(Opacity).first).opacity, 0.4);
    await t.pumpWidget(host(const MotionProbe(alpha: 0, shown: false, child: box), reduce: true));
    expect(body, findsOneWidget);
    await t.pumpAndSettle();
    expect(body, findsNothing);
  });
}
`
  );
  const files = [
    'lib/motion_probe.dart',
    'lib/immediate_probe.dart',
    'lib/styled_probe.dart',
    'lib/fade_probe.dart',
    'lib/proto_support.dart',
    'test/motion_test.dart',
  ];
  env.ok(env.dart, ['analyze', '--fatal-infos', ...files]);
  env.ok(flutter, [
    '--suppress-analytics',
    'test',
    '--reporter',
    'expanded',
    'test/motion_test.dart',
  ]);
});
