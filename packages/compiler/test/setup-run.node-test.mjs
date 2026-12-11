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

function runnable(source) {
  const program = programFor(source),
    checker = program.getTypeChecker();
  const run = new SetupRun(
    checker,
    (node) => checker.getSymbolAtLocation(node),
    () => undefined
  );
  return { run, invoke: run.exportsOf(program.getSourceFile(fileName)).invoke };
}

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
