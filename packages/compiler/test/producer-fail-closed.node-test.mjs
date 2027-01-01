import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { numberBits } from '../src/ir.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitReact } from '../src/targets/react.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const fileName = fileURLToPath(new URL('./fixtures/fail-closed.proto.ts', import.meta.url));
const produce = (body, declarations = '', checkInput = false) => {
  const source = `
    import {
      asAccessible, asControlLabel, asFocusable, asFocusScope,
      definePrototype, type Definition, type Renderer,
    } from '@proto.ui/core/authoring';
    ${declarations}
    export default definePrototype({ name: 'fail-closed', setup(def) {
      ${body}
    } });`;
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  if (checkInput) {
    const file = program.getSourceFile(fileName);
    assert.ok(file);
    assert.deepEqual(
      program.getSyntacticDiagnostics(file).map((d) => d.code),
      []
    );
    assert.deepEqual(
      program.getSemanticDiagnostics(file).map((d) => d.code),
      []
    );
  }
  return produceComponentIR(program, { fileName, publicName: 'Panel' });
};

for (const [name, body, diagnostic] of [
  [
    'void cannot erase an observable initializer when options are omitted',
    `const stop = () => { throw new Error('stop'); };
     return r => r.el('div', void stop() as undefined);`,
    'producer/void',
  ],
  [
    'an unsupported renderer binding cannot silently discard its initializer',
    `return r => { const [value] = ['read']; return r.el('div'); };`,
    'producer/decl',
  ],
  [
    'an extra svg argument cannot silently disappear',
    `return r => (r.svg.path as any)({ d: 'M0 0' }, r.svg.g());`,
    'arguments',
  ],
  [
    'extra clock operands cannot disappear when the call is asserted',
    `def.action('tick', run => (run.now as any)(run.now()) as number); return r => r.el('div');`,
    'arguments',
  ],
  [
    'an omitted write value is a diagnostic, not an undefined expression',
    `const s = def.state.define<number>('n', { initialize: () => 1 });
     def.action('change', run => { (run.set as any)(s); }); return r => r.el('div');`,
    'arguments',
  ],
  [
    'a runtime tag never silently becomes div',
    `const state = def.state.define<boolean>('flag', { initialize: () => true });
     return r => r.el(r.get(state) ? 'button' : 'span');`,
    'producer/view-tag',
  ],
  [
    'an unsupported literal tag does not enter portable IR',
    `return r => r.el('script');`,
    'producer/view-tag',
  ],
  [
    'the native sentinel requires its renderer operation',
    `return r => r.el('native-control');`,
    'producer/view-tag',
  ],
  [
    'unknown el options fail despite an any assertion',
    `return r => r.el('div', { unknown: true } as any);`,
    'options',
  ],
  [
    'unknown undefined el options are not silently discarded',
    `return r => r.el('div', { missing: undefined } as any);`,
    'options',
  ],
  [
    'unknown captured render options are checked',
    `const options = { tabIndex: 0, unexpected: true }; return r => r.el('div', options);`,
    'options',
  ],
  [
    'mounted rejects a callback instead of a declared action',
    `(def.lifecycle as any).onMounted(() => {}); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'mounted rejects a value-returning action',
    `const action = def.action<[], number>('read', () => 1);
     (def.lifecycle as any).onMounted(action); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'mounted rejects an action requiring parameters',
    `const action = def.action<[number], void>('write', (run, value) => {});
     (def.lifecycle as any).onMounted(action); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'unknown lifecycle names do not become onUnmounted',
    `const action = def.action('mount', () => {});
     (def.lifecycle as any).onMount(action); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'lifecycle rejects a non-action instead of omitting it',
    `(def.lifecycle as any).onCreated(() => {}); return r => r.el('div');`,
    'lifecycle',
  ],
  [
    'unknown prop types never become string',
    `def.props.define({ count: { type: 'integer', default: 1 } } as any); return r => r.el('div');`,
    'props',
  ],
  [
    'unknown property schema fields are diagnosed',
    `def.props.define({ count: { type: 'number', fallbak: 1 } } as any); return r => r.el('div');`,
    'options',
  ],
  [
    'a capability does not ignore another capability option',
    `def.view.scroll({ mode: 'vertical', lineMode: 'single' } as any); return r => r.el('div');`,
    'options',
  ],
  [
    'a surface tells its facts and takes no sample',
    `def.view.scroll({ mode: 'vertical', onSample: () => {} } as any); return r => r.el('div');`,
    'options',
  ],
  [
    'a capability callback cannot be forged with any',
    `def.view.geometry({ revision: 1, onSample: () => {} } as any); return r => r.el('div');`,
    'capability-callback',
  ],
  [
    'unknown context operations do not disappear',
    `(def.context as any).publish(null); return r => r.el('div');`,
    'context',
  ],
  [
    'unknown expose operations do not disappear',
    `(def.expose as any).unknown('wrong', null); return r => r.el('div');`,
    'expose',
  ],
  [
    'same-named methods do not manufacture a renderer capability',
    `const impostor = { el: (tag: string) => 'not a node' as any };
     return r => impostor.el('div');`,
    'producer/view',
  ],
]) {
  test(name, () => {
    // The facade can be bypassed. A TypeScript error cannot stand in for the
    // producer's arity diagnostic on an asserted call.
    const result = produce(body, '', diagnostic === 'arguments');
    assert.equal(result.status, 'unavailable', JSON.stringify(result));
    assert.equal(result.component, undefined);
    assert.ok(
      result.diagnostics.some((item) => item.capabilityKey === diagnostic),
      JSON.stringify(result.diagnostics)
    );
    assert.ok(result.diagnostics.every((item) => item.location?.line > 0));
  });
}

for (const [name, body, capabilityKey] of [
  [
    'a non-text accessible role is not silently removed',
    `asAccessible().role(44 as any);`,
    'trait-argument',
  ],
  [
    'an undefined accessible role is not an omitted declaration',
    `asAccessible().role(undefined as any);`,
    'trait-argument',
  ],
  [
    'an undefined accessible name is not an omitted declaration',
    `asAccessible().name(undefined as any);`,
    'trait-argument',
  ],
  [
    'content naming rejects extra arguments',
    `(asAccessible().nameFromContent as any)(false);`,
    'trait-argument',
  ],
  [
    'an unknown accessible state key is diagnosed',
    `const flag = def.state.define<boolean>('flag', { initialize: () => false });
     asAccessible().state('unknown' as any, flag);`,
    'trait-argument',
  ],
  [
    'accessible states reject a read handle of the wrong type',
    `const count = def.state.define<number>('count', { initialize: () => 0 });
     asAccessible().state('pressed', count as any);`,
    'trait-argument',
  ],
  [
    'accessible states require the declared read handle',
    `asAccessible().state('pressed', false as any);`,
    'trait-argument',
  ],
  [
    'an unknown accessible action key is not treated as activate',
    `const action = def.action('activate', () => {});
     asAccessible().action('unknown' as any, action);`,
    'trait-argument',
  ],
  [
    'accessible actions reject a plain callback',
    `asAccessible().action('activate', (() => {}) as any);`,
    'capability-callback',
  ],
  [
    'accessible actions require a zero-argument action',
    `const action = def.action('activate', (_run, value: number) => {});
     asAccessible().action('activate', action as any);`,
    'capability-callback',
  ],
  [
    'accessible actions require a unit result',
    `const action = def.action('activate', () => 1);
     asAccessible().action('activate', action as any);`,
    'capability-callback',
  ],
  [
    'accessible actions reject a missing handle',
    `(asAccessible().action as any)('activate');`,
    'trait-argument',
  ],
  [
    'control label targets reject a pure read handle',
    `const read = def.derive<boolean>('flag', () => false);
     asControlLabel().target(read as any);`,
    'capability-callback',
  ],
  [
    'control label targets reject undefined handles',
    `asControlLabel().target(undefined as any);`,
    'capability-callback',
  ],
  [
    'control label naming does not coerce text to true',
    `asControlLabel().label({ naming: 'false', activation: true } as any);`,
    'trait-argument',
  ],
  [
    'control label activation does not coerce numbers to false',
    `asControlLabel().label({ naming: true, activation: 0 } as any);`,
    'trait-argument',
  ],
  [
    'control labels require both declared boolean options',
    `asControlLabel().label({ naming: true } as any);`,
    'trait-argument',
  ],
  [
    'control labels reject unknown options even when undefined',
    `asControlLabel().label({ naming: true, activation: false, unknown: undefined } as any);`,
    'options',
  ],
  [
    'control labels require a plain options record',
    `asControlLabel().label(null as any);`,
    'options',
  ],
  [
    'focus configuration rejects unknown options even when undefined',
    `asFocusable().configure({ disabled: false, unknown: undefined } as any);`,
    'options',
  ],
  [
    'focus configuration requires its disabled input',
    `asFocusable().configure({} as any);`,
    'trait-argument',
  ],
  [
    'focus configuration rejects a text disabled value',
    `asFocusable().configure({ disabled: 'false' } as any);`,
    'trait-argument',
  ],
  [
    'positioning rejects a viewport point with only one coordinate',
    `def.view.positioning({ x: 1 } as any);`,
    'capability-input',
  ],
]) {
  test(name, () => {
    const result = produce(`${body} return r => r.el('div');`);
    assert.equal(result.status, 'unavailable', JSON.stringify(result));
    assert.equal(result.component, undefined);
    assert.ok(
      result.diagnostics.some(
        (item) => item.category === 'source-invalid' && item.capabilityKey === capabilityKey
      ),
      JSON.stringify(result.diagnostics)
    );
    assert.ok(result.diagnostics.every((item) => item.location?.line > 0));
  });
}

test('a malformed helper call is diagnosed at its authored use before any target runs', () => {
  // The caller's type permits omission. The actual function body still
  // requires two values, so TypeScript alone cannot validate this lowering.
  const helper = `const add = ((a: number, b: number): number => a + b) as
    (a: number, b?: number) => number;`;
  const compile = (args) =>
    produce(
      `const props = def.props.define({ n: { type: 'number', default: 1 } });
       const total = def.derive('total', r => add(${args}));
       return r => r.el('span', {}, [r.get(total) === 11 ? 'y' : 'n']);`,
      helper
    );
  const declined = compile('r.get(props.n)');
  assert.equal(declined.status, 'unavailable');
  assert.equal(declined.component, undefined);
  assert.equal(declined.sourceClosure.complete, true);
  const [diagnostic] = declined.diagnostics;
  assert.equal(diagnostic.category, 'compiler-missing');
  assert.equal(diagnostic.ruleId, 'proto/checked-ir');
  assert.equal(diagnostic.code, 'wrong-arity');
  assert.equal(diagnostic.location.file, fileName);
  assert.equal(diagnostic.location.length, 'add(r.get(props.n))'.length);
  assert.match(diagnostic.message, /expects 2 arguments, received 1/);
  assert.ok(diagnostic.callChain.length > 0);
  const valid = compile('r.get(props.n), 10');
  assert.equal(valid.status, 'produced', JSON.stringify(valid.diagnostics));
  assert.deepEqual(validateComponent(valid.component), []);
});

test('a default that reads an earlier parameter cannot capture a same-named caller binding', () => {
  const result = produce(
    `const a = 22;
     const total = def.derive('total', () => add(1));
     return r => r.el('span', {}, [r.get(total) === 11 ? 'y' : 'n']);`,
    'function add(a: number, b: number = a + 9): number { return a + b; }'
  );
  assert.equal(result.status, 'unavailable');
  assert.equal(result.diagnostics[0].capabilityKey, 'producer/parameter-default');
  assert.equal(result.diagnostics[0].location.length, 'a + 9'.length);
});

test('a literal void operand can still denote absent options and children', () => {
  const result = produce(`return r => r.el('span', void 0, undefined);`);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.view.tag, 'span');
  assert.deepEqual(result.component.view.children, []);
});

test('trait declarations retain valid roles, typed reads and nominal action handles', () => {
  const result = produce(`
    const flag = def.state.define<boolean>('flag', { initialize: () => false });
    const name = def.derive<'Control'>('name', () => 'Control');
    const action = def.action('activate', () => {});
    asFocusable().configure({ disabled: false });
    const accessible = asAccessible();
    accessible.role('heading');
    accessible.name(name);
    accessible.state('disabled', flag);
    accessible.action('activate', action);
    asControlLabel().target(action);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { capabilities, behaviors } = result.component;
  const accessible = capabilities.find((cap) => cap.kind === 'accessible');
  const label = capabilities.find((cap) => cap.kind === 'control-label');
  assert.equal(accessible.meta.role, 'heading');
  assert.equal(accessible.callback, label.callback);
  assert.deepEqual(
    accessible.inputs.map((input) => input.name),
    ['name', 'disabled']
  );
  const focus = capabilities.find((cap) => cap.kind === 'focus');
  assert.deepEqual(
    behaviors.find((behavior) => behavior.binding.id === focus.inputs[0].fn).body[0].value,
    { kind: 'lit', value: { kind: 'bool', value: false } }
  );
});

test('label false values and an explicit empty accessible name remain meaningful', () => {
  const result = produce(`
    asControlLabel().label({ naming: false, activation: false });
    asAccessible().name('');
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { capabilities, behaviors } = result.component;
  assert.deepEqual(capabilities.find((cap) => cap.kind === 'control-label').meta, {
    kind: 'label',
    naming: false,
    activation: false,
  });
  const name = capabilities.find((cap) => cap.kind === 'accessible').inputs[0];
  assert.deepEqual(behaviors.find((behavior) => behavior.binding.id === name.fn).body[0].value, {
    kind: 'lit',
    value: { kind: 'text', value: '' },
  });
});

test('transparent wrappers retain the clock, write and SVG operations at valid arity', () => {
  const result = produce(`
    const s = def.state.define<number>('n', { initialize: () => 1 });
    const tick = def.action('tick', run => { (run.set!)(s, (run.now!)()); });
    def.expose.action('tick', tick);
    return r => (r.svg.root!)({ viewBox: '0 0 4 4' }, [(r.svg.path!)({ d: 'M0 0h4' })]);
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const write = result.component.behaviors.find((fn) => fn.phase === 'action').body[0];
  assert.equal(write.kind, 'set');
  assert.equal(write.value.op, 'now');
  assert.equal(result.component.view.children[0].tag, 'path');
});

test('focus scope keeps its optional configuration defaults', () => {
  for (const options of [
    '{}',
    '{ entry: undefined, restore: undefined, trap: undefined, loop: undefined }',
  ]) {
    const result = produce(`asFocusScope(${options}); return r => r.el('div');`);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const scope = result.component.capabilities.find((cap) => cap.kind === 'focusScope');
    assert.deepEqual(scope.inputs, []);
    assert.equal(scope.policies, undefined);
  }
});

test('positioning retains both viewport coordinates', () => {
  const result = produce(`def.view.positioning({ x: 1, y: 2 }); return r => r.el('div');`);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { capabilities, behaviors } = result.component;
  const point = capabilities.find((cap) => cap.kind === 'positioning');
  assert.deepEqual(
    point.inputs.map((input) => [
      input.name,
      behaviors.find((behavior) => behavior.binding.id === input.fn).body[0].value.value.bits,
    ]),
    [
      ['x', numberBits(1)],
      ['y', numberBits(2)],
    ]
  );
});

test('constant captured tags resolve to their own value', () => {
  const result = produce(
    `const tags = ['span', 'button']; const tag = tags[1]; return r => r.el(tag);`
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.view.tag, 'button');
});

test('recorded closure values preserve NaN, negative zero and distinct factory calls', () => {
  const result = produce(`
    function value(captured: number) { return () => captured; }
    const first = def.derive<number>('first', value(-0));
    const second = def.derive<number>('second', value(NaN));
    const third = def.derive<number>('third', value(Infinity));
    def.expose.state('first', first); def.expose.state('second', second); def.expose.state('third', third);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.behaviors.map((behavior) => behavior.body[0].value.value.bits),
    [numberBits(-0), numberBits(NaN), numberBits(Infinity)]
  );
});

test('render helper factories retain their separate captured tag and text values', () => {
  const result = produce(
    `
    const first = make('button', 'a'), second = make('span', 'b');
    return r => r.el('section', {}, [first(r), second(r)]);
  `,
    `function make(tag: string, text: string) { return (r: Renderer) => r.el(tag, {}, [text]); }`
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.view.children.map((child) => child.tag),
    ['button', 'span']
  );
  const reads = new Map(
    result.component.behaviors.map((behavior) => [behavior.binding.id, behavior])
  );
  assert.deepEqual(
    result.component.view.children.map(
      (child) => reads.get(child.children[0].value).body[0].value.value.value
    ),
    ['a', 'b']
  );
});

test('lifecycle registrations retain their declared phase', () => {
  const result = produce(`
    const created = def.action('created', () => {}), disposed = def.action('disposed', () => {});
    def.lifecycle.onCreated(created); def.lifecycle.onMounted(def.action('mounted', () => {})); def.lifecycle.onUnmounted(disposed);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const names = new Map(
    result.component.behaviors.map((behavior) => [behavior.binding.id, behavior.binding.name])
  );
  assert.deepEqual(
    result.component.created.map((id) => names.get(id)),
    ['created']
  );
  assert.deepEqual(
    result.component.mounted.map((id) => names.get(id)),
    ['mounted']
  );
  assert.deepEqual(
    result.component.unmounted.map((id) => names.get(id)),
    ['disposed']
  );
});

test('action return types are inferred from the actual callback', () => {
  const result = produce(`
    const read = def.action('read', () => 7);
    def.expose.action('read', read);
    return r => r.el('div');
  `);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.behaviors[0].binding.type, 'number');
});

test('a host may omit an argument that has a literal default', () => {
  const action = (initial) =>
    produce(`
    const open = def.action<[reason?: string], void>('open', (run, reason = ${initial}) => {});
    def.expose.action('open', open);
    return r => r.el('div');
  `);
  const { status, component, diagnostics } = action("'method'");
  assert.equal(status, 'produced', JSON.stringify(diagnostics));
  assert.deepEqual(component.behaviors[0].params[0].default, { kind: 'text', value: 'method' });
  for (const emit of [emitReact, emitVue3, emitVue2, emitWebComponents]) {
    const output = emit(component);
    assert.match(output, /open\(reason\?: string\): ActionDispatch<void>/);
    assert.match(output, /open\(reason: string = "method"\)/);
  }
  assert.match(emitFlutter(component), /open\(\[String reason = 'method'\]\)/);
  assert.equal(action('String(Date.now())').status, 'unavailable');
});
