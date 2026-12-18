import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Intercept only the target -> printer import edge so every declined program is proven to
// fail before emitFlutterModule runs, while direct imports of emitFlutterModule verify the
// printer's fail-closed negative controls.
const printer = new URL('../src/emit/flutter.ts', import.meta.url).href;
const target = new URL('../src/targets/flutter.ts', import.meta.url).href;
let targetWired = false;
const shim =
  'data:text/javascript,' +
  encodeURIComponent(`
    export let calls = 0;
    export function emitFlutterModule() {
      calls++;
      throw new Error('Flutter printer entered');
    }
  `);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url === printer && context.parentURL === target) {
      targetWired = true;
      return { url: shim, shortCircuit: true };
    }
    return result;
  },
});

const trap = await import(shim);
const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
const { emitFlutterModule } = await import('../src/emit/flutter.ts');
const { analyzeComponent } = await import('../src/middle.ts');
const { inputFields } = await import('../src/ir.ts');
const { baselineDir, readBaseline } = await import('./golden/archive.mjs');
const { externBindings } = await import('./golden/harness.mjs');
const { contextReader } = await import('./fixtures/backend-programs.ts');
const { flutterLocalCounter, flutterTransactionProbe } =
  await import('./fixtures/flutter-segment-programs.ts');
const { capturedPair } = await import('./fixtures/native-semantics.ts');

const baseline = readBaseline(baselineDir);
const rejected = (ir, overrideBindings) => {
  const before = trap.calls;
  const bindings = overrideBindings ?? externBindings(ir, 'flutter');
  try {
    emitFlutter(ir, Object.keys(bindings).length ? { bindings } : {});
  } catch (error) {
    return { entered: trap.calls > before, error };
  }
  assert.fail('Flutter accepted a declined program');
};

const fallbackSupportCase = (name, type, optional = false) => {
  const ir = contextReader();
  ir.id = name;
  ir.name = name;
  if (optional) ir.types = [{ kind: 'presence', value: 'number', source: ir.source }];
  ir.keys[0].binding.type = type;
  ir.consumes[0].binding.type = type;
  ir.behaviors[0].binding.type = type;
  if (type !== 'text') ir.view = { kind: 'element', tag: 'span', children: [], source: ir.source };
  ir.actions = [{ name: 'run', fn: 'run' }];
  ir.behaviors.push({
    binding: { id: 'run', name: 'run', type: 'unit', source: ir.source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: ir.source }],
  });
  return ir;
};

test('every recorded Flutter rejection is decided before the Dart printer', () => {
  assert.ok(targetWired, 'guard intercepts targets/flutter.ts -> emit/flutter.ts');
  let checked = 0;
  for (const [rel, text] of baseline) {
    if (!rel.endsWith('/flutter.rejected.json.golden')) continue;
    checked++;
    const dir = rel.slice(0, -'flutter.rejected.json.golden'.length);
    const { entered, error } = rejected(JSON.parse(baseline.get(`${dir}ir.json.golden`)));
    assert.equal(entered, false, `${dir} entered the Dart printer`);
    const { code, category, message } = error;
    assert.equal(`${JSON.stringify({ code, category, message }, null, 2)}\n`, text, dir);
  }
  assert.ok(checked >= 84, `expected at least 84 Flutter rejected goldens, saw ${checked}`);
});

test('unrecorded Flutter admission classes decline before the Dart printer with exact codes', () => {
  const keyPayload = flutterLocalCounter();
  keyPayload.connections[0].event = 'key.down';
  keyPayload.types = [
    {
      kind: 'record',
      fields: Object.entries(inputFields('key.down')).map(([name, type]) => ({
        name,
        type,
        source: keyPayload.source,
      })),
      source: keyPayload.source,
    },
  ];
  keyPayload.connections[0].payload = 'data:0';
  keyPayload.behaviors.find((b) => b.binding.id === 'increment').params = [
    { id: 'keyEvent', name: 'keyEvent', type: 'data:0', source: keyPayload.source },
  ];

  const nestedPresence = flutterLocalCounter();
  nestedPresence.types = [
    { kind: 'presence', value: 'bool', source: nestedPresence.source },
    { kind: 'presence', value: 'data:0', source: nestedPresence.source },
  ];
  nestedPresence.props.push({
    id: 'nested',
    name: 'nested',
    type: 'data:1',
    source: nestedPresence.source,
  });

  const childLeaf = {
    id: 'Leaf',
    name: 'Leaf',
    source: keyPayload.source,
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: { kind: 'element', tag: 'span', children: [], source: keyPayload.source },
  };
  const splitParents = flutterLocalCounter();
  splitParents.components = [childLeaf];
  splitParents.behaviors.push(
    {
      binding: { id: 'k1', name: 'k1', type: 'text', source: splitParents.source },
      phase: 'pure',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'text', value: 'a' } },
          source: splitParents.source,
        },
      ],
    },
    {
      binding: { id: 'k2', name: 'k2', type: 'text', source: splitParents.source },
      phase: 'pure',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'text', value: 'b' } },
          source: splitParents.source,
        },
      ],
    }
  );
  splitParents.view = {
    kind: 'element',
    tag: 'div',
    source: splitParents.source,
    children: [
      {
        kind: 'element',
        tag: 'div',
        source: splitParents.source,
        children: [
          { kind: 'child', component: 'Leaf', key: 'k1', props: [], source: splitParents.source },
        ],
      },
      {
        kind: 'element',
        tag: 'div',
        source: splitParents.source,
        children: [
          { kind: 'child', component: 'Leaf', key: 'k2', props: [], source: splitParents.source },
        ],
      },
    ],
  };

  const reservedTop = flutterLocalCounter();
  reservedTop.name = 'Widget';

  const duplicateHandle = flutterTransactionProbe();
  duplicateHandle.actions[0].name = 'toString';

  const cases = [
    [keyPayload, undefined, 'host-lowering', /portable key and code/],
    [
      nestedPresence,
      undefined,
      'host-lowering',
      /Nested presence types are not supported on Flutter/,
    ],
    [splitParents, undefined, 'child-parent-topology', /spans distinct parent elements/],
    [reservedTop, undefined, 'host-name', /Reserved Dart name/],
    [duplicateHandle, undefined, 'host-name', /Reserved Object member/],
    [
      capturedPair(),
      { 'fixture.capture-step': { import: 'bad.dart', name: 'class' } },
      'extern-unbound',
      /Invalid Dart extern "class"/,
    ],
  ];
  for (const [ir, bindings, code, pattern] of cases) {
    const { entered, error } = rejected(ir, bindings);
    assert.equal(entered, false, error.message);
    assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`);
    assert.match(error.message, pattern);
  }
});

test('canonical Dart reserved names reject fallback programs before duplicate support declarations', () => {
  const cases = [
    [
      'ProtoContextSource',
      fallbackSupportCase('ProtoContextSource', 'text'),
      /late ProtoContextSource<String> _ctx_level;/,
    ],
    [
      'sameValue',
      fallbackSupportCase('sameValue', 'text'),
      /const LEVEL = ProtoContextKey<sameValueContext0, String>\('level', sameValue\);/,
    ],
    [
      'sameNumber',
      fallbackSupportCase('sameNumber', 'number'),
      /const LEVEL = ProtoContextKey<sameNumberContext0, double>\('level', sameNumber\);/,
    ],
    [
      'sameOptNumber',
      fallbackSupportCase('sameOptNumber', 'data:0', true),
      /const LEVEL = ProtoContextKey<sameOptNumberContext0, double\?>\('level', sameOptNumber\);/,
    ],
  ];
  for (const [name, ir, generatedSupport] of cases) {
    const unit = analyzeComponent(ir, 'flutter');
    const fallback = emitFlutterModule(unit, { claimed: new Set(), externBindings: new Map() });
    assert.match(fallback, generatedSupport, `${name} must exercise its generated support symbol`);
    assert.match(fallback, new RegExp(`class ${name} extends`), `${name} fallback declaration`);

    const { entered, error } = rejected(ir);
    assert.equal(entered, false, `${name} reached the Dart printer`);
    assert.equal(error.code, 'host-name');
    assert.match(error.message, /Reserved Dart name/);
    assert.match(error.message, new RegExp(name));
  }
});

test('an admitted program takes the native Flutter path without entering the legacy printer', () => {
  const before = trap.calls;
  const output = emitFlutter(flutterTransactionProbe());
  assert.equal(trap.calls, before, 'native Flutter path must not enter the legacy printer');
  assert.match(output, /class FlutterTransactionProbe extends StatefulWidget/);
});

test('negative control: bypassing admission causes emitFlutterModule to fail closed with zero silent fallback', () => {
  const emptyAdmitted = { claimed: new Set(), externBindings: new Map() };

  // 1. text.fold and unknown text.* capOp must fail closed (never fall through to .contains).
  for (const op of ['fold', 'bogus']) {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    const caption = unit.ir.behaviors.find((b) => b.binding.id === 'caption');
    caption.body = [
      {
        kind: 'return',
        source: unit.ir.source,
        value: {
          kind: 'capOp',
          cap: 'text',
          op,
          args: [
            { kind: 'lit', value: { kind: 'text', value: 'a' } },
            { kind: 'lit', value: { kind: 'text', value: 'b' } },
          ],
        },
      },
    ];
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      new RegExp(`Flutter admission did not decline capability operation text\\.${op}\\.`)
    );
  }

  // 2. Unadmitted svg view node must fail closed.
  {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    unit.ir.view = {
      kind: 'svg',
      tag: 'svg',
      attributes: [],
      children: [],
      source: unit.ir.source,
    };
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      /Flutter admission did not decline svg view node\./
    );
  }

  // 3. Unadmitted tabIndex must fail closed.
  {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    unit.ir.view = {
      kind: 'element',
      tag: 'div',
      tabIndex: 'zero',
      children: [],
      source: unit.ir.source,
    };
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      /Flutter admission did not decline focus tabIndex\./
    );
  }

  // 4. Unsupported native-control must fail closed.
  {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    unit.ir.view = {
      kind: 'element',
      tag: 'native-control',
      children: [],
      source: unit.ir.source,
    };
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      /Flutter admission did not decline unsupported native-control\./
    );
  }

  // 5. Nested presence type must fail closed.
  {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    unit.ir.types.push(
      { kind: 'presence', value: 'bool', source: unit.ir.source },
      { kind: 'presence', value: 'data:0', source: unit.ir.source }
    );
    unit.ir.props.push({ id: 'p', name: 'p', type: 'data:1', source: unit.ir.source });
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      /Flutter admission did not decline nested presence type data:1\./
    );
  }

  // 6. Commit capability effect must fail closed.
  {
    const unit = analyzeComponent(flutterTransactionProbe(), 'flutter');
    const mark = unit.ir.behaviors.find((b) => b.binding.id === 'mark');
    const run = unit.ir.behaviors.find((b) => b.binding.id === 'run');
    const commit =
      mark.body.find((s) => s.kind === 'commit') ?? run.body.find((s) => s.kind === 'commit');
    assert.ok(commit, 'expected analyzed commit statement');
    commit.effects.push({
      kind: 'call',
      fn: 'cap',
      args: [],
      effect: 'cap',
      cap: 'anatomy',
      op: 'focusSelf',
      source: unit.ir.source,
    });
    assert.throws(
      () => emitFlutterModule(unit, emptyAdmitted),
      /Flutter admission did not decline capability effect anatomy\.focusSelf\./
    );
  }
});
