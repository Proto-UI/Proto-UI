import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { flutterArchiveProgram } from './fixtures/flutter-archive-program.mjs';

// Intercept only the target -> host lowering import edge so every declined program is proven to
// fail in admitFlutter before lowerFlutterLibrary runs, while direct imports of
// lowerFlutterLibrary verify fail-closed negative controls and absence of emit/flutter.ts proves
// legacy retirement.
const host = new URL('../src/hosts/flutter.ts', import.meta.url).href;
const target = new URL('../src/targets/flutter.ts', import.meta.url).href;
let targetWired = false;
const shim =
  'data:text/javascript,' +
  encodeURIComponent(`
    import { lowerFlutterLibrary as realLower } from ${JSON.stringify(`${host}?real`)};
    export let calls = 0;
    export function lowerFlutterLibrary(...args) {
      calls++;
      return realLower(...args);
    }
  `);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url === host && context.parentURL === target) {
      targetWired = true;
      return { url: shim, shortCircuit: true };
    }
    if (result.url === `${host}?real`) return { ...result, url: host, shortCircuit: true };
    return result;
  },
});

const trap = await import(shim);
const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
const { lowerFlutterLibrary } = await import('../src/hosts/flutter.ts');
const { analyzeComponent } = await import('../src/middle.ts');
const { AUTHORING_DECLARATIONS, createProtoProgram } = await import('../src/frontend.ts');
const { produceComponentIR } = await import('../src/producer.ts');
const { CSS_NAMED_COLORS } = await import('../src/svg-drawing.ts');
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
  assert.ok(targetWired, 'guard intercepts targets/flutter.ts -> hosts/flutter.ts');
  assert.equal(
    existsSync(new URL('../src/emit/flutter.ts', import.meta.url)),
    false,
    'legacy emit/flutter.ts is deleted'
  );
  let checked = 0;
  for (const [rel, text] of baseline) {
    if (!rel.endsWith('/flutter.rejected.json.golden')) continue;
    checked++;
    const dir = rel.slice(0, -'flutter.rejected.json.golden'.length);
    const { entered, error } = rejected(
      flutterArchiveProgram(baseline.get(`${dir}ir.json.golden`))
    );
    assert.equal(entered, false, `${dir} entered the Dart printer`);
    const { code, category, message } = error;
    assert.equal(`${JSON.stringify({ code, category, message }, null, 2)}\n`, text, dir);
  }
  assert.ok(checked > 0, 'the baseline records Flutter rejections');
});

test('unrecorded Flutter admission classes decline before the Dart printer with exact codes', () => {
  const localResponse = flutterLocalCounter();
  localResponse.connections[0].event = 'pointer.down';
  localResponse.behaviors.push({
    binding: { id: 'prevent', name: 'prevent', type: 'bool', source: localResponse.source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'bool', value: true } },
        source: localResponse.source,
      },
    ],
  });
  localResponse.connections[0].response = { kind: 'prevent-default', when: 'prevent' };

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
    rootSurface: {
      source: localResponse.source,
      resolution: { kind: 'host' },
      layout: { kind: 'neutral' },
    },
    id: 'Leaf',
    name: 'Leaf',
    source: localResponse.source,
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
    view: { kind: 'element', tag: 'span', children: [], source: localResponse.source },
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
    [localResponse, undefined, 'host-lowering', /default of a key event only/],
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

test('canonical Dart reserved names reject programs before duplicate support declarations', () => {
  const cases = [
    [
      'ProtoContextSource',
      fallbackSupportCase('ProtoContextSource', 'text'),
      fallbackSupportCase('AllowedContextReader', 'text'),
      /late ProtoContextSource<String> _ctx_level;/,
    ],
    [
      'sameValue',
      fallbackSupportCase('sameValue', 'text'),
      fallbackSupportCase('AllowedSameValue', 'text'),
      /ProtoContextKey<AllowedSameValueContext0, String>\([\s\S]*?'level',[\s\S]*?sameValue/,
    ],
    [
      'sameNumber',
      fallbackSupportCase('sameNumber', 'number'),
      fallbackSupportCase('AllowedSameNumber', 'number'),
      /ProtoContextKey<AllowedSameNumberContext0, double>\([\s\S]*?'level',[\s\S]*?sameNumber/,
    ],
    [
      'sameOptNumber',
      fallbackSupportCase('sameOptNumber', 'data:0', true),
      fallbackSupportCase('AllowedSameOptNumber', 'data:0', true),
      /ProtoContextKey<AllowedSameOptNumberContext0, double\?>\([\s\S]*?'level',[\s\S]*?sameOptNumber/,
    ],
  ];
  for (const [name, ir, allowed, generatedSupport] of cases) {
    const emitted = emitFlutter(allowed);
    assert.match(emitted, generatedSupport, `${name} must exercise its generated support symbol`);

    const { entered, error } = rejected(ir);
    assert.equal(entered, false, `${name} reached lowerFlutterLibrary`);
    assert.equal(error.code, 'host-name');
    assert.match(error.message, /Reserved Dart name/);
    assert.match(error.message, new RegExp(name));
  }
});

test('an admitted program takes the native Flutter path through lowerFlutterLibrary', () => {
  const before = trap.calls;
  const output = emitFlutter(flutterTransactionProbe());
  assert.equal(trap.calls, before + 1, 'native Flutter path must lower through hosts/flutter.ts');
  assert.match(output, /class FlutterTransactionProbe extends StatefulWidget/);
});

test('negative control: unadmitted shapes fail closed with zero legacy fallback', () => {
  const emptyAdmitted = { claimed: new Set(), externBindings: new Map(), drawings: new Map() };

  // 1. Unsupported native lowering shape fails closed in emitFlutter with host-lowering.
  {
    const unsupported = fallbackSupportCase('UnitKeyFallback', 'unit');
    const { entered, error } = rejected(unsupported);
    assert.equal(entered, false, 'unsupported shape must fail before lowerFlutterLibrary');
    assert.equal(error.code, 'host-lowering');
    assert.match(error.message, /does not lower this component/);
  }

  // 2. text.fold and unknown text.* capOp must fail closed (never fall through to .contains).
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
      () => lowerFlutterLibrary(unit, emptyAdmitted),
      new RegExp(`text\\.${op} is not admitted to Dart lowering`)
    );
  }

  // 3. The printer consumes the planned native carrier, not the original template.
  // An SVG inserted after admission has no drawing plan and must still fail closed.
  {
    const unit = analyzeComponent(flutterLocalCounter(), 'flutter');
    unit.bodies.get(unit.ir.id).nativeRootView.children = [
      {
        kind: 'svg',
        tag: 'svg',
        attributes: [],
        children: [],
        source: unit.ir.source,
      },
    ];
    assert.throws(
      () => lowerFlutterLibrary(unit, emptyAdmitted),
      /svg views are not admitted to Flutter/
    );
  }
});

test('Flutter draws static SVG and diagnoses each attribute it cannot keep dynamic or parse', () => {
  const entry = path.join(import.meta.dirname, '__flutter_svg_case.proto.ts');
  const source = (body, props = '') => {
    const text = `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'svg-case', setup(def) {
        const props = def.props.define({ d: { type: 'string', default: 'M0 0' }, n: { type: 'number', default: 1 } });
        return (view) => view.svg.root({ viewBox: '0 0 8 8', width: 8, height: 8${props} }, [${body}]);
      } });`;
    const { component, status, diagnostics } = produceComponentIR(
      createProtoProgram({
        rootNames: [entry],
        currentDirectory: path.resolve(import.meta.dirname, '../../..'),
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
        sourceOverrides: { [entry]: text },
      }),
      { fileName: entry, publicName: 'SvgCase', exportName: 'default' }
    );
    assert.equal(status, 'produced', JSON.stringify(diagnostics));
    return () => emitFlutter(component);
  };
  assert.match(source(`view.svg.path({ d: 'M1 1L2 2H1Z' })`)(), /canvas\.drawPath\(/);
  const chosen = source(
    `view.svg.path({ d: view.get(props.n) > 0 ? 'M1 1L2 2H1Z' : 'M2 1L1 2H2Z' })`
  )();
  assert.match(chosen, /switch \(/);
  assert.match(chosen, /M1 1L2 2H1Z/);
  assert.match(chosen, /M2 1L1 2H2Z/);
  for (const [body, message] of [
    ['view.svg.path({ d: view.get(props.d) })', /SVG path d must be a constant/],
    ['view.svg.circle({ cx: 1, cy: 1, r: view.get(props.n) })', /SVG circle r must be a constant/],
    [`view.svg.path({ d: 'M1 1X' })`, /Unsupported SVG path d "M1 1X"/],
    [`view.svg.rect({ width: 1, height: 1, fill: 'url(#a)' })`, /Unsupported SVG rect fill/],
  ])
    assert.throws(
      source(body),
      (error) => error.code === 'host-lowering' && message.test(error.message),
      body
    );
  assert.throws(source('', `, transform: 'scale(2)'`), /Apply an SVG transform inside the root/);
});

test('Flutter resolves run-time SVG color names as the compiler resolves constant ones', () => {
  const dart = readFileSync(
    new URL('../support/flutter/proto_support.dart', import.meta.url),
    'utf8'
  );
  const table = dart.slice(dart.indexOf('const _namedColors'));
  const runtime = new Map(
    [...table.matchAll(/'([a-z]+)': 0x([0-9A-F]{8}),/g)].map(([, name, argb]) => [
      name,
      parseInt(argb, 16),
    ])
  );
  assert.deepEqual(runtime, new Map(CSS_NAMED_COLORS));
});
