import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { SetupRun } from '../src/setup-run.ts';

SetupRun.limitMs = 2000;
const fileName = fileURLToPath(new URL('./fixtures/setup-call.proto.ts', import.meta.url));
const programFor = (source) =>
  createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });

test('setup member calls retain their receiver through parentheses and type wrappers', () => {
  for (const call of [
    'names.get()',
    '(names.get)()',
    '(names["get"])()',
    '(names.get as () => string)()',
    '(names.get!)()',
    '(names?.get)()',
    '(names?.["get"])()',
  ]) {
    const program = programFor(`
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'member-call', setup(def) {
        const names = { value: 'accepted', get() { return this.value; } };
        def.expose.event<string>(${call});
        return view => view.el('div', {}, []);
      } });
    `);
    const analysis = analyzeProtoProgram(program);
    assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
    const result = produceComponentIR(program, { fileName, publicName: 'Panel' });
    assert.equal(result.status, 'produced', `${call}: ${JSON.stringify(result.diagnostics)}`);
    assert.deepEqual(
      result.component.signals.map((signal) => signal.name),
      ['accepted']
    );
  }
});

test('setup list.unique preserves first occurrences and leaves the source unchanged', () => {
  const program = programFor(`
    import { definePrototype, list } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'unique-signals', setup(def) {
      const names = ['saved', 'changed', 'saved', 'opened', 'changed'];
      for (const name of list.unique(names)) def.expose.event<string>(name);
      if (names.length === 5) def.expose.event<string>('intact');
      return view => view.el('div', {}, []);
    } });
  `);
  const result = produceComponentIR(program, { fileName, publicName: 'Panel' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.signals.map((signal) => signal.name),
    ['saved', 'changed', 'opened', 'intact']
  );
});

function runnable(source) {
  const program = programFor(source);
  const run = new SetupRun(program);
  return { run, invoke: run.exportsOf(program.getSourceFile(fileName)).invoke };
}

test('promise cleanup preserves a primary throw and restores the enclosing setup phase', () => {
  const { run, invoke } = runnable(`
    export function invoke(mode: string, reason: unknown) {
      if (mode === 'read') return 'ready';
      const job = Promise.resolve(1);
      const constructor = mode.startsWith('range')
        ? { [Symbol.species]: function () { throw new RangeError('cleanup failed'); } }
        : null;
      Object.defineProperty(job, 'constructor', { value: constructor });
      if (mode.endsWith('throw')) throw reason;
    }
  `);
  for (const mode of ['throw', 'range-throw']) {
    for (const reason of [undefined, null, 0, false, '', new Error('primary')]) {
      assert.throws(
        () => run.call(invoke, mode, reason),
        (error) => Object.is(error, reason)
      );
      assert.equal(run.ended, false);
    }
  }
  assert.throws(() => run.call(invoke, 'return'), { name: 'TypeError' });
  assert.throws(() => run.call(invoke, 'range'), {
    name: 'RangeError',
    message: 'cleanup failed',
  });
  assert.equal(run.ended, false);
  assert.equal(run.call(invoke, 'read'), 'ready');
});

test('setup timeout restores the active call site and callee', () => {
  const { run, invoke } = runnable(`
    export function invoke(mode: string) {
      if (mode === 'read') return 'ready';
      const loop = () => { while (true) {} };
      return loop();
    }
  `);
  assert.throws(() => run.call(invoke, 'timeout'), /Script execution timed out/);
  assert.equal(run.site, undefined);
  assert.equal(run.callee, undefined);
  assert.equal(run.ended, false);
  assert.equal(run.call(invoke, 'read'), 'ready');
});

test('a caught unresolved global still refuses setup', () => {
  const program = programFor(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'missing-global', setup(def) {
      try { missingHostValue; } catch {}
      def.expose.event<string>('ready');
      return view => view.el('div');
    } });
  `);
  const result = produceComponentIR(program, { fileName, publicName: 'Panel' });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.diagnostics[0].capabilityKey, 'producer/setup');
  assert.match(result.diagnostics[0].message, /missingHostValue has no value/);
});

test('setup refuses runtime machine reads instead of sampling branches', () => {
  for (const [body, message] of [
    ['if (Math.random() > 0.5) {}', /cannot read the machine/],
    ['if (Date.now() > 0) {}', /cannot read the machine/],
    ['if (new Date().getTime() > 0) {}', /cannot read the machine/],
    ['Number(1).toLocaleString();', /cannot read the machine/],
    ['Intl.DateTimeFormat;', /cannot read the machine/],
    ['Function("return 1");', /cannot run code from a string/],
  ]) {
    const program = programFor(`
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'sampled', setup() {
        ${body}
        return view => view.el('div');
      } });`);
    const result = produceComponentIR(program, { fileName, publicName: 'Sampled' });
    assert.equal(result.status, 'unavailable', body);
    assert.equal(result.diagnostics[0].capabilityKey, 'producer/setup', body);
    assert.match(result.diagnostics[0].message, message, body);
  }
});

test('an erased external import still rejects authored accessors in its dependency', () => {
  const dep = fileURLToPath(new URL('./fixtures/erased-accessor.ts', import.meta.url));
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: {
      [fileName]: `
        import { definePrototype } from '@proto.ui/core/authoring';
        import type Types = require('./erased-accessor');
        export default definePrototype({ name: 'erased', setup(def) {
          def.expose.event<Types.Payload>('notify');
          return view => view.el('div');
        } });`,
      [dep]: 'export type Payload = string; export const hidden = { get value() { return 1; } };',
    },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'Erased' });
  assert.equal(result.status, 'unavailable');
  assert.match(result.diagnostics[0].message, /cannot run a getter/);
});

test('a type edge before a value re-export still prepares the whole barrel before execution', (t) => {
  const dep = fileURLToPath(new URL('./fixtures/setup-counter.ts', import.meta.url));
  const leaf = fileURLToPath(new URL('./fixtures/setup-leaf.ts', import.meta.url));
  const erased = fileURLToPath(new URL('./fixtures/setup-type.ts', import.meta.url));
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: {
      [fileName]: `
        import type { Count } from './setup-counter';
        import type { Label } from './setup-type';
        export { first, second } from './setup-counter';
      `,
      [dep]: `
        import { next } from './setup-leaf';
        export type Count = number;
        export const first = next(), second = next();
      `,
      [leaf]: 'let count = 0; export function next() { return ++count; }',
      [erased]: 'throw new Error("type import executed"); export type Label = string;',
    },
  });
  const run = new SetupRun(program);
  const call = run.call.bind(run);
  // Observe the boundary directly. Loading JS still happens lazily and in
  // require order. No sleep, machine-dependent timing or larger VM budget.
  let prepared;
  t.mock.method(run, 'call', (...args) => {
    prepared ??= [dep, leaf, erased].map((file) => run.modules.has(program.getSourceFile(file)));
    return call(...args);
  });
  const entry = run.exportsOf(program.getSourceFile(fileName));
  assert.deepEqual(prepared, [true, true, false]);
  assert.deepEqual([entry.first, entry.second], [1, 2]);
});

test('each compilation gets fresh module state while imports within one run share it', () => {
  const dep = fileURLToPath(new URL('./fixtures/setup-counter.ts', import.meta.url));
  const entrySource = `
    import { definePrototype } from '@proto.ui/core/authoring';
    import { next } from './setup-counter';
    import { next as again } from './setup-counter';
    const first = next(), second = again();
    export default definePrototype({ name: 'isolated', setup(def) {
      def.expose.event<string>(first);
      def.expose.event<string>(second);
      return view => view.el('div');
    } });`;
  const withCounter = (entry) =>
    createProtoProgram({
      rootNames: [fileName, dep],
      sourceOverrides: {
        [fileName]: entry,
        [dep]: `const labels = 'first,second'.split(','); export function next() { return labels.shift()!; }`,
      },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    });
  const program = withCounter(entrySource);
  const compile = () => {
    const result = produceComponentIR(program, { fileName, publicName: 'Panel' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(
      result.component.signals.map((signal) => signal.name),
      ['first', 'second']
    );
    return result.component;
  };
  const first = compile();
  // A counter used inside setup mutates a captured array after the recorder has read it.
  const changed = withCounter(`
    import { definePrototype } from '@proto.ui/core/authoring';
    import { next } from './setup-counter';
    import { next as again } from './setup-counter';
    export default definePrototype({ name: 'captured', setup(def) {
      def.expose.event<string>(next());
      def.expose.event<string>(again());
      return view => view.el('div');
    } });`);
  const rejected = produceComponentIR(changed, { fileName, publicName: 'Changed' });
  assert.equal(rejected.status, 'unavailable');
  assert.equal(rejected.diagnostics[0].capabilityKey, 'producer/setup');
  assert.match(rejected.diagnostics[0].message, /changes data after the compiler read it/);
  for (const [body, message, transient] of [
    ['try { Math.random(); } catch {}', /cannot read the machine/],
    ['try { Date.now(); } catch {}', /cannot read the machine/],
    ['throw 0;', /Setup threw: 0/],
    ['throw undefined;', /Setup threw: undefined/],
    ['while (true) {}', /did not finish within the time limit/, true],
  ]) {
    const other = programFor(`
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'interleaved', setup() {
        ${body}
        return view => view.el('span');
      } });`);
    const result = produceComponentIR(other, { fileName, publicName: 'Other' });
    assert.equal(result.status, 'unavailable', body);
    assert.equal(result.diagnostics[0].capabilityKey, 'producer/setup');
    assert.match(result.diagnostics[0].message, message);
    assert.equal(result.transient, transient, body);
    assert.deepEqual(compile(), first);
  }
});

test('a shared setup module keeps its own capture sites after a different entry runs first', () => {
  const entry = fileURLToPath(new URL('./fixtures/setup-forward.ts', import.meta.url));
  const program = createProtoProgram({
    rootNames: [entry, fileName],
    sourceOverrides: {
      [entry]: `export function extra() { return 'other'; } export { default } from './setup-call.proto.ts';`,
      [fileName]: `import { definePrototype } from '@proto.ui/core/authoring';
        const label = 'ready';
        export default definePrototype({ name: 'shared-entry', setup(def) {
          def.expose.event<string>(label);
          return view => view.el('span', {}, [label]);
        } });`,
    },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  for (const source of [entry, fileName, entry, fileName, fileName, entry]) {
    const result = produceComponentIR(program, { fileName: source, publicName: 'Panel' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(
      result.component.signals.map((signal) => signal.name),
      ['ready']
    );
  }
});

test('setup resolves a member once before arguments and retains the selected function', () => {
  const { run, invoke } = runnable(`
    export function invoke(receiver: () => { method(value: number): number }, key: () => 'method', input: () => number) {
      return receiver()[key()](input());
    }
  `);
  const order = [];
  const receiver = {
    get method() {
      order.push('get');
      return function (value) {
        assert.equal(this, receiver);
        order.push('call');
        return value;
      };
    },
  };
  assert.equal(
    run.call(
      invoke,
      () => {
        order.push('receiver');
        return receiver;
      },
      () => {
        order.push('key');
        return 'method';
      },
      () => {
        order.push('argument');
        return 17;
      }
    ),
    17
  );
  assert.deepEqual(order, ['receiver', 'key', 'get', 'argument', 'call']);
});

test('setup evaluates arguments before rejecting a non-callable direct reference', () => {
  const { run, invoke } = runnable(`
    export function invoke(fn: (value: number) => number, input: () => number) {
      return fn(input());
    }
  `);
  let calls = 0;
  assert.throws(
    () =>
      run.call(invoke, 0, () => {
        calls++;
        return 17;
      }),
    /not a function/
  );
  assert.equal(calls, 1);
});

test('setup rejects a missing member receiver before evaluating arguments', () => {
  const { run, invoke } = runnable(`
    export function invoke(receiver: { method(value: number): number }, input: () => number) {
      return receiver.method(input());
    }
  `);
  let calls = 0;
  assert.throws(
    () =>
      run.call(invoke, null, () => {
        calls++;
        return 17;
      }),
    /Cannot read/
  );
  assert.equal(calls, 0);
});

test('setup preserves super and private method receivers', () => {
  for (const call of ['super.name()', 'super["name"]()', 'this.#name()']) {
    const program = programFor(`
      import { definePrototype } from '@proto.ui/core/authoring';
      class Base {
        value = 'accepted';
        name() { return this === undefined ? 'lost-receiver' : this.value; }
      }
      class Names extends Base {
        #name() { return this.value; }
        get() { return ${call}; }
      }
      export default definePrototype({ name: 'native-member-call', setup(def) {
        def.expose.event<string>(new Names().get());
        return view => view.el('div', {}, []);
      } });
    `);
    const result = produceComponentIR(program, { fileName, publicName: 'Panel' });
    assert.equal(result.status, 'produced', `${call}: ${JSON.stringify(result.diagnostics)}`);
    assert.deepEqual(
      result.component.signals.map((signal) => signal.name),
      ['accepted'],
      call
    );
  }
});

test('a parenthesized optional member evaluates arguments after its chain short-circuits', () => {
  const { run, invoke } = runnable(`
    export function invoke(receiver: { nested: { method(value: number): number } } | null, input: () => number) {
      return (receiver?.nested.method)(input());
    }
  `);
  let calls = 0;
  assert.throws(() => run.call(invoke, null, () => ++calls), /not a function/);
  assert.equal(calls, 1);
});

test('restoring setup data cannot hide a different captured read', () => {
  for (const body of [
    `const xs = ['a']; xs.push('b'); const value = def.derive('value', () => xs.length); xs.pop();`,
    `const xs = ['a']; const register = (items: string[]) => def.derive('value', () => items.length); xs.push('b'); const value = register(xs); xs.pop();`,
    `const data = { items: ['a'] }; data.items.push('b'); const value = def.derive('value', () => data.items.length); data.items.pop();`,
  ]) {
    const program = programFor(`
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'restored-capture', setup(def) {
        ${body}
        def.expose.state('value', value);
        return view => view.el('div', {}, []);
      } });
    `);
    const result = produceComponentIR(program, { fileName, publicName: 'RestoredCapture' });
    assert.equal(result.status, 'unavailable', body);
    assert.ok(
      result.diagnostics.some((item) =>
        /changes data after the compiler read it/.test(item.message)
      ),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('shared source trees keep the captures and module bindings of their own Program', () => {
  const dep = fileURLToPath(new URL('./fixtures/title.ts', import.meta.url));
  const make = (name) =>
    createProtoProgram({
      rootNames: [fileName, dep],
      sourceOverrides: {
        [fileName]: `import { definePrototype } from '@proto.ui/core/authoring';
        import { title } from './title';
        export default definePrototype({ name: 'caption', setup(def) {
          const label = title;
          def.expose.event<string>(label);
          return view => view.el('div', {}, [label]);
        } });`,
        [dep]: `export const title: string = '${name}';`,
      },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    });
  const first = make('first'),
    second = make('second');
  assert.equal(first.getSourceFile(fileName), second.getSourceFile(fileName));
  for (const program of [first, second, second, first]) {
    const result = produceComponentIR(program, { fileName, publicName: 'Caption' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const label = program === first ? 'first' : 'second';
    assert.equal(result.component.signals[0].name, label);
    const text = result.component.view.children[0];
    const render = result.component.behaviors.find((fn) => fn.binding.id === text.value);
    assert.deepEqual(render.body[0].value, { kind: 'lit', value: { kind: 'text', value: label } });
  }
});
