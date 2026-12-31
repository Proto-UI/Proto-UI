import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const root = new URL('./fixtures/evaluation-provenance/', import.meta.url);
const entry = fileURLToPath(new URL('main.ts', root));
function sourceProgram(source, files = {}) {
  return createProtoProgram({
    rootNames: [entry],
    sourceOverrides: Object.fromEntries([
      [entry, source],
      ...Object.entries(files).map(([name, text]) => [fileURLToPath(new URL(name, root)), text]),
    ]),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
}
function produce(source, files) {
  return produceComponentIR(sourceProgram(source, files), { fileName: entry, publicName: 'Probe' });
}
function author(body, prelude = '') {
  return `import { definePrototype, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    ${prelude}
    export default definePrototype({ name: 'evaluation-probe', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const exercise = def.action('exercise', ${body});
      def.expose.action('exercise', exercise);
      def.expose.state('count', count);
      return view => view.el('span', {}, []);
    } });`;
}

async function mount(t, result, clock = performance, { bindings, modules = {}, source } = {}) {
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'Node',
    'navigator',
    'MutationObserver',
  ];
  const before = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  before.set(
    'IS_REACT_ACT_ENVIRONMENT',
    Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT')
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  const { act, createElement, createRef } = require('react');
  const { createRoot } = require('react-dom/client');
  const output = ts.transpileModule(source ?? emitReact(result.component, { bindings }), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'performance', output)(
    (name) => (Object.hasOwn(modules, name) ? modules[name] : require(name)),
    module,
    module.exports,
    clock
  );
  const host = window.document.body.appendChild(window.document.createElement('main'));
  const mounted = createRoot(host),
    ref = createRef();
  t.after(async () => {
    await act(() => mounted.unmount());
    await window.happyDOM.close();
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  await act(() => mounted.render(createElement(module.exports.Probe, { ref })));
  return { ref, act };
}

const writeHelper = `const KEY: string = 'n';
  function write(run: ActionContext, count: StateHandle<number>): number {
    run.set(count, 1);
    return 7;
  }`;
for (const [name, initializer] of [
  ['overwritten property', `const value = { n: write(run, count), [KEY]: 3 };`],
  ['empty record projection', `const value: {} = { lost: write(run, count) };`],
  ['computed key argument', `const value = { [key(write(run, count))]: 3 };`],
  ['inline property projection', `const value = ({ lost: write(run, count), kept: 3 }).kept;`],
]) {
  test(`an unsupported effectful initializer diagnoses before ${name} can erase it`, () => {
    const body = `(run): number => { ${initializer} return run.get(count); }`;
    const helpers = `${writeHelper}\nfunction key(value: number): string { return 'n'; }`;
    const ordinary = ts.transpileModule(`${helpers}\nconst action = ${body};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const count = Symbol('count');
    let value = 0;
    const action = new Function('count', `${ordinary}\nreturn action;`)(count);
    assert.equal(
      action({
        get: () => value,
        set: (_handle, next) => {
          value = next;
        },
      }),
      1
    );
    const result = produce(author(body, helpers));
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.category === 'compiler-missing' &&
          diagnostic.capabilityKey === 'producer/effectful-result' &&
          diagnostic.location
      )
    );
  });
}

test('record construction evaluates retained, overwritten and projected operands in source order', async (t) => {
  let reads = 0;
  const result = produce(
    author(
      `(run) => {
    const first = { z: run.now(), a: run.now() };
    const projected: {} = { lost: run.now() };
    const last = { n: run.now(), [KEY]: run.now() };
    return { z: first.z, a: first.a, n: last.n, after: run.now() };
  }`,
      `const KEY: string = 'n';`
    )
  );
  const { ref } = await mount(t, result, { now: () => ++reads });
  const outcome = ref.current.exercise();
  assert.equal(outcome.status, 'committed');
  assert.deepEqual(outcome.value, { z: 1, a: 2, n: 5, after: 6 });
  assert.equal(reads, 6);
});

for (const name of ['NaN', 'Infinity']) {
  test(`a module's ambient ${name} cannot supply the prelude value`, () => {
    const result = produce(author(`(run): number => ${name}`, `declare const ${name}: number;`));
    assert.equal(result.status, 'unavailable');
    assert.ok(result.diagnostics.some((d) => d.capabilityKey === 'producer/identifier'));
  });
}

test('numeric prelude constants and same-named action parameters keep distinct values', async (t) => {
  const result = produce(
    author(
      `(run, Infinity: number) => ({ local: Infinity, nan: NaN, global: positive() })`,
      `function positive(): number { return Infinity; }`
    )
  );
  const { ref } = await mount(t, result);
  assert.deepEqual(ref.current.exercise(23), {
    status: 'committed',
    value: { local: 23, nan: NaN, global: Infinity },
  });
});

test('re-exported factory closures preserve shorthand captures despite a shadowing parameter', async (t) => {
  const result = produce(
    author(
      `(run, value: number) => {
        const one = first();
        const two = second();
        return { first: one.value, second: two.value, alias: alias().value, local: value };
      }`,
      `import { make, first as alias } from './barrel';
       import { first } from './factory';
       const second = make(22);`
    ),
    {
      'factory.ts': `export function make(value: number) { return () => ({ value }); }
        export const first = make(11);`,
      'barrel.ts': `export { make, first } from './factory';`,
    }
  );
  const { ref } = await mount(t, result);
  for (const local of [33, 44]) {
    assert.deepEqual(ref.current.exercise(local), {
      status: 'committed',
      value: { first: 11, second: 22, alias: 11, local },
    });
  }
});

const lookupHelpers = `
  function key(stamp: number): 'selected' { return 'selected'; }
  function identity(value: number): number { return value; }
  function choose(stamp: number) { return identity; }
  const values = { selected: 10 };
  const functions = { selected: identity };`;

function ordinaryAction(body, prelude) {
  const js = ts.transpileModule(`${prelude}\nconst action = ${body};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(`${js}\nreturn action;`)();
}

for (const [name, expression, expected] of [
  ['projected index', 'values[key(run.now())] + run.now()', 12],
  ['computed callee', 'functions[key(run.now())](run.now())', 2],
  ['returned callee', 'choose(run.now())(run.now())', 2],
]) {
  test(`${name} cannot erase an earlier clock read or failure`, () => {
    const body = `(run): number => ${expression}`;
    const action = ordinaryAction(body, lookupHelpers);
    let reads = 0;
    assert.equal(action({ now: () => ++reads }), expected);
    assert.equal(reads, 2);
    const failure = new Error('lookup failed');
    reads = 0;
    assert.throws(
      () =>
        action({
          now() {
            reads++;
            throw failure;
          },
        }),
      (error) => error === failure
    );
    assert.equal(reads, 1);
    const result = produce(author(body, lookupHelpers));
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (item) =>
          item.capabilityKey === 'producer/runtime-reference' && item.location?.file === entry
      ),
      JSON.stringify(result.diagnostics)
    );
  });
}

test('bound lookups, short circuiting and conditional arguments preserve the JavaScript trace', async (t) => {
  const body = `(run, enabled: boolean): number => {
    const selected = key(run.now());
    const take = enabled && run.now() > 0;
    const skip = take || run.now() > 0;
    return values[selected] + functions[selected](take ? run.now() : (skip ? 5 : run.now())) + run.now();
  }`;
  const action = ordinaryAction(body, lookupHelpers);
  let reads = 0;
  const { ref } = await mount(t, produce(author(body, lookupHelpers)), { now: () => ++reads });
  for (const enabled of [true, false]) {
    let expectedReads = 0;
    const value = action({ now: () => ++expectedReads }, enabled);
    reads = 0;
    assert.deepEqual(ref.current.exercise(enabled), { status: 'committed', value });
    assert.equal(reads, expectedReads);
  }
});

test('text rest length retains every argument read and keeps defaults out of the tail', async (t) => {
  const helpers = `function countLabels(...labels: string[]): number { return labels.length; }
    function score(ctx: ActionContext, base: number = 10, ...labels: string[]): number {
      return base + labels.length;
    }`;
  const body = `(run): number => {
    const size = countLabels(run.now() > 0 ? 'a' : 'b', run.now() > 1 ? 'c' : 'd');
    return size + countLabels() + score(run) + score(run, void 0, 'x') + score(run, 0, 'y', 'z');
  }`;
  let expectedReads = 0;
  const value = ordinaryAction(body, helpers)({ now: () => ++expectedReads });
  let reads = 0;
  const { ref } = await mount(t, produce(author(body, helpers)), { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value });
  assert.equal(reads, expectedReads);
});

test('a computed undefined runs once before later arguments and selects the literal default', async (t) => {
  const helpers = `function missing(stamp: number): undefined { return undefined; }
    function score(ctx: ActionContext, base = 7, stamp: number, ...labels: string[]): number {
      return base * 100 + stamp * 10 + labels.length;
    }`;
  const body = `(run): number => score(run, missing(run.now()), run.now(), 'a', 'b')`;
  let expectedReads = 0;
  const value = ordinaryAction(body, helpers)({ now: () => ++expectedReads });
  let reads = 0;
  const { ref } = await mount(t, produce(author(body, helpers)), { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value });
  assert.equal(reads, expectedReads);
});

test('a singleton text default survives an evaluated argument and an aliased call', async (t) => {
  const helpers = `function missing(stamp: number): undefined { return undefined; }
    function score(this: void, label: 'ok' = 'ok', stamp = 9): number {
      return label === 'ok' ? stamp : 0;
    }
    const alias = score;`;
  const body = `(run): number => {
    const label = 4;
    const omitted = score();
    const explicit = alias(undefined, label);
    const computed = alias(missing(run.now()), run.now());
    return omitted * 100 + explicit * 10 + computed;
  }`;
  let reads = 0;
  const { ref } = await mount(t, produce(author(body, helpers)), { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 942 });
  assert.equal(reads, 2);
});

test('specializing a Context helper retains its declared singleton for supplied values', async (t) => {
  const helpers = `function label(ctx: ActionContext, value: 'ok' = 'ok'): string { return value; }
    function broad(ctx: ActionContext, value: string): string { return value; }
    function valid(): 'ok' { return 'ok'; }
    function missing(): undefined { return undefined; }`;
  rejectsCheckedSource(
    author(`(run): string => label(run, 'bad' as 'ok')`, helpers),
    'producer/checked-ir/type-mismatch'
  );
  const body = `(run): string => label(run, valid()) + label(run, missing()) + broad(run, 'other')`;
  const { ref } = await mount(t, produce(author(body, helpers)));
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 'okokother' });
});

test('nested Context helpers cannot widen restricted numeric defaults', async (t) => {
  const source = (domain) =>
    author(
      `(run): number => outer(run)`,
      `function inner(ctx: ActionContext, n: ${domain} = 2 as 1): number { return n; }
       function outer(ctx: ActionContext): number { return inner(ctx); }`
    );
  rejectsCheckedSource(source('1'), 'producer/value-type');
  rejectsCheckedSource(source('1 | 3'), 'producer/value-type');
  const { ref } = await mount(t, produce(source('number')));
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 2 });
});

test('boolean helper defaults retain their domain and evaluate a missing argument once', async (t) => {
  const source = (domain) =>
    author(
      `(run): boolean => flag(run, missing(run.now()))`,
      `function missing(stamp: number): undefined { return undefined; }
       function flag(ctx: ActionContext, enabled: ${domain} = true): boolean { return enabled; }`
    );
  rejectsCheckedSource(source('true'), 'producer/value-type');
  let reads = 0;
  const { ref } = await mount(t, produce(source('boolean')), { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: true });
  assert.equal(reads, 1);
});

test('specialized helpers check every tagged arm and preserve computed payloads', async (t) => {
  const helpers = (domain) => `type Input = { kind: 'empty' } | { kind: 'value'; n: ${domain} };
    function tag(ctx: ActionContext, input: Input): string { return input.kind; }`;
  rejectsCheckedSource(
    author(`(run): string => tag(run, { kind: 'empty' })`, helpers('1 | 2')),
    'producer/value-type'
  );
  const body = `(run): string =>
    tag(run, { kind: 'empty' }) +
    tag(run, run.now() > 0 ? { kind: 'value', n: run.now() } : { kind: 'empty' }) +
    tag(run, make(run.now()))`;
  const source = author(
    body,
    `${helpers('number')}
     function make(n: number): Input { return { kind: 'value', n }; }`
  );
  let reads = 0;
  const { ref } = await mount(t, produce(source), { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 'emptyvaluevalue' });
  assert.equal(reads, 3);
});

test('an unused parameter cannot hide a default triggered by computed undefined', () => {
  const helpers = `function missing(): undefined { return undefined; }
    function score(ctx: ActionContext, base = ctx.now(), ...labels: string[]): number {
      return labels.length;
    }`;
  const body = `(run): number => score(run, missing(), 'a') + run.now()`;
  let reads = 0;
  assert.equal(ordinaryAction(body, helpers)({ now: () => ++reads }), 3);
  rejectsCheckedSource(author(body, helpers), 'producer/parameter-default');
});

test('numeric rest length is diagnosed at the unsupported property read', () => {
  const result = produce(
    author(
      `(run): number => size(run.now())`,
      `function size(...items: number[]): number { return items.length; }`
    )
  );
  assert.equal(result.status, 'unavailable');
  assert.equal(result.diagnostics[0].capabilityKey, 'producer/list-length');
  assert.equal(result.diagnostics[0].location.length, 'items.length'.length);
});

test('specialized helpers cannot discard a void operand or a surplus clock read', () => {
  const helper = `function read(ctx: ActionContext, base: number = 10): number { return base; }`;
  rejectsCheckedSource(
    author(`(run): number => read(run, void run.now())`, helper),
    'producer/void'
  );
  rejectsCheckedSource(
    author(`(run): number => (read as any)(run, undefined, run.now())`, helper),
    'producer/helper-arguments'
  );
});

test('the JavaScript trace detects swapped clock reads even when the sum is unchanged', async (t) => {
  const body = `(run) => {
    const first = run.now();
    const second = run.now();
    return { first, second, sum: first + second };
  }`;
  let reads = 0;
  const expected = ordinaryAction(body, '')({ now: () => ++reads });
  assert.deepEqual(expected, { first: 1, second: 2, sum: 3 });
  const result = produce(author(body));
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const source = emitReact(result.component);

  async function exercise(t, source) {
    let count = 0;
    const { ref } = await mount(t, result, { now: () => ++count }, { source });
    const outcome = ref.current.exercise();
    assert.equal(outcome.status, 'committed');
    assert.equal(count, reads);
    assert.equal(outcome.value.sum, expected.sum);
    return outcome.value;
  }

  const checkTrace = (value) => assert.deepEqual(value, expected);
  await t.test('original output', async (t) => {
    checkTrace(await exercise(t, source));
  });
  await t.test('reordered output', async (t) => {
    // Move entire declarations so each clock read stays attached to its original binding.
    const read = /const\s+[\w$]+\s*=\s*performance\.now\(\);/;
    const pair = new RegExp(`(${read.source})(\\s+)(${read.source})`);
    const swapped = source.replace(pair, '$3$2$1');
    assert.notEqual(swapped, source);
    const value = await exercise(t, swapped);
    assert.deepEqual(value, { first: 2, second: 1, sum: 3 });
    assert.throws(() => checkTrace(value), assert.AssertionError);
  });
});

const tokenHelper = `const KEY: string = 'n';
  function token(value: number): string { return 'text-red-500'; }
  function pair(first: number, second: number): string { return 'text-red-500'; }`;
for (const [name, initializer, count] of [
  ['direct argument', `const value = tw(token(run.now()));`, 2],
  ['multiple helper arguments', `const value = tw(pair(run.now(), run.now()));`, 3],
  ['empty record projection', `const value: {} = { lost: tw(token(run.now())) };`, 2],
  [
    'overwritten property',
    `const value = { n: tw(token(run.now())), [KEY]: tw(token(run.now())) };`,
    3,
  ],
  [
    'inline property projection',
    `const value = ({ lost: tw(token(run.now())), kept: 3 }).kept;`,
    2,
  ],
]) {
  test(`static tw tokens retain runtime evaluation through ${name}`, async (t) => {
    const body = `(run): number => { ${initializer} return run.now(); }`;
    const ordinary = ts.transpileModule(`${tokenHelper}\nconst action = ${body};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const action = new Function('tw', `${ordinary}\nreturn action;`)((...values) =>
      values.flatMap((value) => value.split(/\s+/))
    );
    let referenceReads = 0;
    assert.equal(action({ now: () => ++referenceReads }), count);
    assert.equal(referenceReads, count);
    let reads = 0;
    const { ref } = await mount(
      t,
      produce(author(body, `import { tw } from '@proto.ui/core/authoring';\n${tokenHelper}`)),
      { now: () => ++reads }
    );
    assert.deepEqual(ref.current.exercise(), { status: 'committed', value: count });
    assert.equal(reads, referenceReads);
  });
}

test('literal and captured static tw arguments stay direct token literals', async (t) => {
  const result = produce(
    author(
      `(run) => ({ literal: tw('p-2'), captured: tw(TOKEN) })`,
      `import { tw } from '@proto.ui/core/authoring'; const TOKEN = 'text-red-500';`
    )
  );
  const { ref } = await mount(t, result);
  assert.deepEqual(ref.current.exercise(), {
    status: 'committed',
    value: { literal: ['p-2'], captured: ['text-red-500'] },
  });
  const action = result.component.behaviors.find(
    (behavior) => behavior.binding.name === 'exercise'
  );
  assert.equal(action.body[0].value.kind, 'record');
  for (const field of action.body[0].value.fields) {
    assert.equal(field.value.kind, 'lit');
    assert.equal(field.value.value.kind, 'tokens');
  }
  assert.equal(
    result.component.behaviors.some((behavior) => behavior.binding.name === 'tokensValue'),
    false
  );
});

test('tw cannot hide an unsupported effectful argument inside a discarded property', () => {
  const result = produce(
    author(
      `(run): number => { const value: {} = { lost: tw(token(write(run, count))) }; return run.get(count); }`,
      `import { tw } from '@proto.ui/core/authoring';\n${writeHelper}
      function token(value: number): string { return 'text-red-500'; }`
    )
  );
  assert.equal(result.status, 'unavailable');
  assert.ok(
    result.diagnostics.some(
      (diagnostic) => diagnostic.capabilityKey === 'producer/effectful-result'
    )
  );
});

for (const selection of ['input.kind', "'a'"]) {
  test(`switch case computations are diagnosed before losing their evaluation for ${selection}`, () => {
    const helper = `function tag(value: number): string { return 'a'; }`;
    const body = `(run, input: { kind: 'a' } | { kind: 'b' }): number => {
      switch (${selection}) { case tag(run.now()): return run.now(); default: return run.now(); }
    }`;
    const ordinary = ts.transpileModule(`${helper}\nconst action = ${body};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const action = new Function(`${ordinary}\nreturn action;`)();
    let reads = 0;
    assert.equal(action({ now: () => ++reads }, { kind: 'a' }), 2);
    assert.equal(reads, 2);
    const result = produce(author(body, helper));
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.category === 'compiler-missing' &&
          diagnostic.capabilityKey === 'producer/switch' &&
          diagnostic.location
      )
    );
  });
}

test('switch cases accept captured and already evaluated local constants without repeating initializers', async (t) => {
  const result = produce(
    author(
      `(run, input: { kind: 'a' } | { kind: 'b' }): number => {
    const local = tag(run.now());
    switch (input.kind) { case local: return run.now(); case CAPTURED: return run.now(); }
  }`,
      `const CAPTURED = 'b'; function tag(value: number): string { return 'a'; }`
    )
  );
  let reads = 0;
  const { ref } = await mount(t, result, { now: () => ++reads });
  assert.deepEqual(ref.current.exercise({ kind: 'a' }), { status: 'committed', value: 2 });
  assert.equal(reads, 2);
});

function anatomySource(body, prelude) {
  return `import { definePrototype, createAnatomyFamily } from '@proto.ui/core/authoring';
    const family = createAnatomyFamily('evaluation-family', { roles: {
      root: {}, member: { states: { label: 'string' }, actions: { activate: [] } }
    } });
    ${prelude}
    export default definePrototype({ name: 'anatomy-evaluation', setup(def) {
      def.anatomy.claim(family, { role: 'root' });
      def.expose.action('exercise', def.action('exercise', ${body}));
      return view => view.el('span', {}, []);
    } });`;
}
for (const [name, value, statement] of [
  ['partsOf', 'member', `const selected = run.anatomy.order.partsOf(family, name(run.now()));`],
  ['where', 'label', `const selected = parts.where(name(run.now()), 'x');`],
  ['indexOfState', 'label', `const selected = parts.indexOfState(name(run.now()), 'x');`],
  ['get', 'label', `const selected = parts.at(0).get(name(run.now()));`],
  ['call', 'activate', `parts.at(0).call(name(run.now()));`],
]) {
  test(`anatomy ${name} diagnoses name computations instead of erasing their evaluation`, () => {
    const helper = `function name(value: number): ${JSON.stringify(value)} { return ${JSON.stringify(value)}; }`;
    const body = `(run): number => {
      const parts = run.anatomy.order.partsOf(family, 'member');
      ${statement} return run.now();
    }`;
    const ordinary = ts.transpileModule(`${helper}\nconst action = ${body};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const action = new Function('family', `${ordinary}\nreturn action;`)(Symbol('family'));
    const part = { get: () => 'x', call: () => {} };
    const parts = { where: () => parts, indexOfState: () => 0, at: () => part };
    let reads = 0;
    assert.equal(action({ now: () => ++reads, anatomy: { order: { partsOf: () => parts } } }), 2);
    assert.equal(reads, 2);
    const result = produce(anatomySource(body, helper));
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.category === 'compiler-missing' &&
          diagnostic.capabilityKey === 'producer/anatomy' &&
          diagnostic.location
      )
    );
  });
}

test('immediate getExpose calls use declared role actions and reject unknown names', () => {
  const exercise = (name) =>
    produce(
      anatomySource(
        `run => {
    const parts = run.anatomy.order.partsOf(family,'member');
    if (parts.length > 0) parts.at(0).getExpose<() => void>('${name}')?.();
  }`,
        ''
      )
    );
  const valid = exercise('activate');
  assert.equal(valid.status, 'produced', JSON.stringify(valid.diagnostics));
  const method = valid.component.actions.find((item) => item.name === 'exercise');
  const body = valid.component.behaviors.find((fn) => fn.binding.id === method.fn).body;
  const call = body.find((stmt) => stmt.kind === 'if').then[0];
  assert.equal(call.cap, 'anatomy');
  assert.equal(call.op, 'call');
  assert.equal(call.args[1].value.value, 'activate');
  assert.equal(exercise('undeclared').status, 'unavailable');
});

test('anatomy accepts captured and already evaluated local names without repeating initializers', async (t) => {
  const result = produce(
    anatomySource(
      `(run): number => {
    const role = name(run.now());
    const state = STATE;
    const action = ACTION;
    const parts = run.anatomy.order.partsOf(family, role);
    const selected = parts.where(state, 'x');
    const index = parts.indexOfState(state, 'x');
    if (parts.length > 0) { const value = parts.at(0).get(state); parts.at(0).call(action); }
    return run.now();
  }`,
      `const STATE = 'label'; const ACTION = 'activate';
    function name(value: number): 'member' { return 'member'; }`
    )
  );
  let reads = 0;
  const { ref } = await mount(t, result, { now: () => ++reads });
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 2 });
  assert.equal(reads, 2);
});

const focusPrelude = `const KEY: string = 'reason';
  const CAPTURED = { reason: 'keyboard' as const, preventScroll: false };
  function reason(value: number): 'keyboard' { return 'keyboard'; }`;
for (const [name, before, options, count] of [
  ['computed inline', '', `{ reason: reason(run.now()), preventScroll: false }`, 2],
  [
    'overwritten inline',
    '',
    `{ reason: reason(run.now()), [KEY]: 'keyboard' as const, preventScroll: false }`,
    2,
  ],
  ['projected inline', '', `({ lost: reason(run.now()) } as {})`, 2],
  ['literal', '', `{ reason: 'keyboard', preventScroll: false }`, 1],
  ['captured', '', 'CAPTURED', 1],
  [
    'already evaluated local',
    `const options = { reason: reason(run.now()), preventScroll: false };`,
    'options',
    2,
  ],
]) {
  test(`focusSelf preserves ${name} configuration evaluation`, async (t) => {
    const body = `(run): number => {
      ${before}
      run.anatomy.order.partsOf(family, 'root').at(0).focusSelf(${options});
      return run.now();
    }`;
    const ordinary = ts.transpileModule(`${focusPrelude}\nconst action = ${body};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const action = new Function('family', `${ordinary}\nreturn action;`)(Symbol('family'));
    let referenceReads = 0,
      focuses = 0;
    const part = { focusSelf: () => focuses++ };
    assert.equal(
      action({
        now: () => ++referenceReads,
        anatomy: { order: { partsOf: () => ({ at: () => part }) } },
      }),
      count
    );
    assert.equal(referenceReads, count);
    assert.equal(focuses, 1);
    const result =
      produce(`import { definePrototype, createAnatomyFamily, asFocusable } from '@proto.ui/core/authoring';
      const family = createAnatomyFamily('focus-evaluation', { roles: { root: { focusSelf: true } } });
      ${focusPrelude}
      export default definePrototype({ name: 'focus-evaluation', setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.action('exercise', def.action('exercise', ${body}));
        return view => view.el('button', {}, []);
      } });`);
    let reads = 0;
    const { ref, act } = await mount(t, result, { now: () => ++reads });
    let outcome;
    await act(() => {
      outcome = ref.current.exercise();
    });
    assert.deepEqual(outcome, { status: 'committed', value: count });
    assert.equal(reads, referenceReads);
    assert.equal(document.activeElement.tagName, 'BUTTON');
  });
}

for (const name of [
  'ReadContext',
  'ActionContext',
  'TaskContext',
  'InputReadContext',
  'Renderer',
]) {
  test(`ordinary ${name} object does not acquire a Proto capability by its type name`, () => {
    const source = `import { definePrototype, type StateHandle } from '@proto.ui/core/authoring';
      interface ${name} { get(handle: StateHandle<number>): number }
      const fake: ${name} = { get: _handle => 99 };
      function readCustom(ctx: ${name}, handle: StateHandle<number>): number { return ctx.get(handle); }
      export default definePrototype({ name: 'fake-context', setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const exercise = def.action('exercise', run => { run.set(count, readCustom(fake, count)); });
        def.expose.action('exercise', exercise);
        def.expose.state('count', count);
        return view => view.el('span', {}, []);
      } });`;
    const result = produce(source);
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (diagnostic) => diagnostic.category === 'compiler-missing' && diagnostic.location
      )
    );
  });
}

test('an assertion of the genuine Context type cannot turn a fake object into a capability', () => {
  const source = author(
    `(run): number => readCustom(fake, count)`,
    `
    import type { ReadContext } from '@proto.ui/core/authoring';
    const fake = { get: () => 99 } as unknown as ReadContext;
    function readCustom(ctx: ReadContext, handle: StateHandle<number>): number { return ctx.get(handle); }`
  );
  const result = produce(source);
  assert.equal(result.status, 'unavailable');
  assert.ok(
    result.diagnostics.some(
      (diagnostic) => diagnostic.capabilityKey === 'producer/context-argument'
    )
  );
});

test('an ordinary data type named ReadContext remains an ordinary function argument', async (t) => {
  const source = author(
    `(run): number => ordinary({ offset: 99 })`,
    `
    interface ReadContext { offset: number }
    function ordinary(value: ReadContext): number { return value.offset; }`
  );
  const { ref } = await mount(t, produce(source));
  assert.deepEqual(ref.current.exercise(), { status: 'committed', value: 99 });
});

test('genuine Context aliases and multiple forwarded Context parameters preserve function behavior', async (t) => {
  const source = `import { definePrototype } from './api.ts';
    import { readBoth, write } from './helpers.ts';
    export default definePrototype({ name: 'aliased-context', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 3 });
      const exercise = def.action('exercise', (run, extra: number): number => {
        const alias = run;
        write(alias, count, readBoth(run, alias, count) + extra);
        return readBoth(alias, run, count);
      });
      def.expose.action('exercise', exercise);
      def.expose.state('count', count);
      return view => view.el('span', {}, []);
    } });`;
  const { ref, act } = await mount(
    t,
    produce(source, {
      'api.ts': `export { definePrototype } from '@proto.ui/core/authoring';
      export type { ReadContext as Reader, ActionContext as Writer, StateHandle as Cell } from '@proto.ui/core/authoring';`,
      'helpers.ts': `import type { Reader, Writer, Cell } from './api.ts';
      export function readBoth(first: Reader, second: Reader, handle: Cell<number>): number {
        return first.get(handle) + second.get(handle);
      }
      export function write(run: Writer, handle: Cell<number>, value: number): void { run.set(handle, value); }`,
    })
  );
  let outcome;
  await act(() => {
    outcome = ref.current.exercise(4);
  });
  assert.deepEqual(outcome, { status: 'committed', value: 20 });
  assert.equal(ref.current.count, 10);
});

function taskSource(prelude, body, overrides = {}) {
  const fields = {
    effect: "'after-state-commit'",
    lifetime: "'task'",
    async: 'true',
    targets: "['react']",
    ...overrides,
  };
  const contract = Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
  return `import { definePrototype, declareExtern, type TaskContext } from '@proto.ui/core/authoring';
  const load = declareExtern<[], string>({ name: 'fixture.context-alias-load', ${contract} });
  ${prelude}
    export default definePrototype({ name: 'task-context-provenance', setup(def) {
      const value = def.state.define<string>('value', { initialize: () => 'initial' });
      const work = def.task<[], void>('work', { policy: 'latest' }, async task => { ${body} });
      def.expose.action('begin', def.action('begin', run => { const actual = run; actual.start(work); }));
      def.expose.state('value', value);
      return view => view.el('span', {}, [view.get(value)]);
    } });`;
}

// An unchecked caller can defeat the facade's tuple or declaration type. Prove
// that it reached the producer, and that it never received a partial component.
function rejectsCheckedSource(source, capability) {
  const program = sourceProgram(source);
  const file = program.getSourceFile(entry);
  assert.ok(file);
  assert.deepEqual(
    program.getSyntacticDiagnostics(file).map((d) => d.code),
    []
  );
  assert.deepEqual(
    program.getSemanticDiagnostics(file).map((d) => d.code),
    []
  );
  const result = produceComponentIR(program, { fileName: entry, publicName: 'Probe' });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.component, undefined);
  assert.equal(result.diagnostics[0].capabilityKey, capability, JSON.stringify(result.diagnostics));
  assert.equal(result.diagnostics[0].location.file, entry);
}

test('an asserted await cannot drop an argument outside the extern tuple', () => {
  const call = 'task.await(load, task.now())';
  const ordinary = taskSource('', `await ${call};`);
  const program = sourceProgram(ordinary);
  const errors = program.getSemanticDiagnostics(program.getSourceFile(entry));
  assert.equal(errors.length, 1);
  const start = ordinary.indexOf(call);
  assert.ok(errors[0].start >= start && errors[0].start < start + call.length);
  rejectsCheckedSource(taskSource('', `await (task.await as any)(load, task.now());`), 'arguments');
});

for (const [name, change] of [
  ['unknown target among valid targets', { targets: "['react', 'unsupported' as any]" }],
  ['wrong phase', { effect: "'immediate' as any" }],
  ['wrong lifetime', { lifetime: "'global' as any" }],
  ['synchronous command', { async: 'false as any' }],
]) {
  test(`an awaited extern never silently rewrites its contract: ${name}`, () => {
    const body = `const answer = await task.await(load); task.set(value, answer);`;
    rejectsCheckedSource(taskSource('', body, change), 'producer/extern');
  });
}

for (const [name, assertion, call] of [
  ['ordinary object result', '', `const answer = await fake.await(load); task.set(value, answer);`],
  ['ordinary object discarded result', '', `await fake.await(load); task.set(value, 'after');`],
  [
    'asserted genuine TaskContext',
    ' as unknown as TaskContext',
    `const answer = await fake.await(load); task.set(value, answer);`,
  ],
]) {
  test(`${name} cannot acquire task.await by its member name`, async () => {
    const fake = `const fake = { await: (_command: unknown): Promise<string> => Promise.resolve('fake-result') }${assertion};`;
    // Ordinary JavaScript calls the receiver's method. It never executes the command.
    let calls = 0;
    const ordinary = ts.transpileModule(
      `${fake}\nasync function exercise() { return await fake.await(load); }`,
      {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      }
    ).outputText;
    const exercise = new Function('load', `${ordinary}\nreturn exercise;`)(() => {
      calls++;
    });
    assert.equal(await exercise(), 'fake-result');
    assert.equal(calls, 0);
    const result = produce(taskSource(fake, call));
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.category === 'compiler-missing' &&
          diagnostic.capabilityKey === 'producer/await' &&
          diagnostic.location
      )
    );
  });
}

test('actual task Context aliases await the declared operation and retain read/write behavior', async (t) => {
  const result = produce(
    taskSource(
      '',
      `
    const first = task;
    const actual = first;
    const before = actual.get(value);
    const answer = await actual.await(load);
    actual.set(value, before + '>' + answer);
  `
    )
  );
  let calls = 0,
    resolve;
  const { ref, act } = await mount(t, result, performance, {
    bindings: { 'fixture.context-alias-load': { module: 'context-alias-loader', export: 'load' } },
    modules: {
      'context-alias-loader': {
        load: () => {
          calls++;
          return new Promise((complete) => {
            resolve = complete;
          });
        },
      },
    },
  });
  await act(() => assert.equal(ref.current.begin().status, 'committed'));
  assert.equal(calls, 1);
  assert.equal(ref.current.value, 'initial');
  await act(async () => resolve('real-result'));
  assert.equal(ref.current.value, 'initial>real-result');
  assert.equal(calls, 1);
});
