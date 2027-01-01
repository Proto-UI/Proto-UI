import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { validateComponent, ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { capturedPair } from './fixtures/native-semantics.ts';

const source = { file: 'analysis-cache.node-test.mjs', start: 4, end: 12 };

function localComponent() {
  const component = capturedPair();
  component.tasks = [];
  component.externs = [];
  component.behaviors = component.behaviors.filter(
    (fn) => fn.phase === 'pure' || fn.phase === 'init'
  );
  component.behaviors.push({
    binding: { id: 'noop', name: 'noop', type: 'unit', source: component.source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: component.source }],
  });
  component.actions = [{ name: 'noop', fn: 'noop' }];
  return component;
}

const withFreshRoot = (ir) =>
  Object.create(Object.getPrototypeOf(ir), Object.getOwnPropertyDescriptors(ir));

function assertDiagnostic(error, expected = {}) {
  assert.ok(error instanceof ComponentIRDiagnostic, `expected ComponentIRDiagnostic, got ${error}`);
  assert.equal(error.name, 'ComponentIRDiagnostic');
  if (expected.code !== undefined) assert.equal(error.code, expected.code);
  if (expected.category !== undefined) assert.equal(error.category, expected.category);
  if (expected.source !== undefined) assert.deepEqual(error.source, expected.source);
  if (expected.message !== undefined) assert.match(error.message, expected.message);
  return true;
}

function captureThrow(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected function to throw');
}

test('analysis cache reuses unchanged content and recomputes after nested in-place edits', () => {
  const ir = capturedPair();
  ir.tasks = [];
  ir.externs = [];
  ir.behaviors = ir.behaviors.filter((fn) => fn.phase !== 'task');
  ir.projections = ir.projections.filter((p) => p.fn === 'readFirst');
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin');
  const writeFirst = (count) => {
    begin.body = ['left', 'right'].slice(0, count).map((id) => ({
      kind: 'set',
      target: 'first',
      value: { kind: 'ref', id },
      source: ir.source,
    }));
  };

  writeFirst(1);
  const initial = analyzeComponent(ir, 'vue2');
  assert.equal(analyzeComponent(ir, 'vue2'), initial);
  assert.equal(initial.bodies.get(ir.id).behaviors.get('begin').execution.stageWrites, false);

  writeFirst(2);
  const updated = analyzeComponent(ir, 'vue2');
  assert.notEqual(updated, initial);
  assert.equal(updated.bodies.get(ir.id).behaviors.get('begin').execution.stageWrites, true);
  assert.equal(analyzeComponent(ir, 'vue2'), updated);

  const otherTarget = analyzeComponent(ir, 'react');
  assert.notEqual(otherTarget, updated);
  assert.equal(otherTarget.target, 'react');
  assert.equal(analyzeComponent(ir, 'vue2'), updated);
});

test('cross-target pre-host lowering sees edits made after another target analysis', () => {
  const ir = capturedPair();
  ir.tasks = [];
  ir.externs = [];
  ir.behaviors = ir.behaviors.filter((fn) => fn.phase !== 'task');
  ir.projections = ir.projections.filter((p) => p.fn === 'readFirst');
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin');
  const writeFirst = (count) => {
    begin.body = ['left', 'right'].slice(0, count).map((id) => ({
      kind: 'set',
      target: 'first',
      value: { kind: 'ref', id },
      source: ir.source,
    }));
  };

  writeFirst(1);
  const react = analyzeComponent(ir, 'react');
  assert.equal(react.bodies.get(ir.id).behaviors.get('begin').execution.stageWrites, false);

  writeFirst(2);
  const vue = analyzeComponent(ir, 'vue2');
  assert.equal(vue.bodies.get(ir.id).behaviors.get('begin').execution.stageWrites, true);
  const fresh = analyzeComponent(structuredClone(ir), 'vue2');
  assert.deepEqual(vue.ir, fresh.ir);
  assert.deepEqual(
    [...vue.bodies.get(ir.id).behaviors.keys()],
    [...fresh.bodies.get(ir.id).behaviors.keys()]
  );
});

test('equal view replacement cannot keep a detached tag alive in any target', () => {
  const ir = localComponent();
  const original = ir.view;
  const react = emitReact(ir);
  const vue = analyzeComponent(ir, 'vue2');
  ir.view = structuredClone(original);
  assert.equal(analyzeComponent(ir, 'vue2'), vue);
  original.tag = original.tag === 'section' ? 'main' : 'section';
  assert.equal(emitReact(ir), react);
  assert.deepEqual(analyzeComponent(ir, 'vue2').ir.view, ir.view);
});

test('a new target does not reuse a lowering that kept a replaced view', () => {
  const ir = localComponent();
  const original = ir.view;
  analyzeComponent(ir, 'react');
  ir.view = structuredClone(original);
  analyzeComponent(ir, 'vue2');
  original.tag = original.tag === 'section' ? 'main' : 'section';
  assert.deepEqual(analyzeComponent(ir, 'vue2').ir.view, ir.view);
});

test('each target tracks the actual view it retained across equal replacements', () => {
  const ir = localComponent();
  const vue = analyzeComponent(ir, 'vue2');
  const detached = (ir.view = structuredClone(ir.view));
  const expected = emitReact(ir);
  ir.view = structuredClone(detached);
  detached.tag = detached.tag === 'section' ? 'main' : 'section';
  assert.equal(analyzeComponent(ir, 'vue2'), vue);
  assert.equal(emitReact(ir), expected);
  assert.deepEqual(analyzeComponent(ir, 'react').ir.view, ir.view);
});

test('reused IR with a post-emission forward type reference fails like a fresh clone', () => {
  const ir = localComponent();
  const emitted = emitReact(ir);
  assert.equal(emitReact(ir), emitted);

  const base = ir.types.length;
  const forward = `data:${base + 1}`;
  ir.types.push(
    { kind: 'record', fields: [{ name: 'later', type: forward, source }], source },
    { kind: 'record', fields: [{ name: 'flag', type: 'bool', source }], source }
  );
  const forwardTypeDiagnostic = (error) => {
    assertDiagnostic(error, {
      category: 'invalid-ir',
      message: new RegExp(`Invalid or forward type reference ${forward}\\.`),
    });
    assert.equal(error.source?.file, source.file);
    return true;
  };
  let reusedError;
  assert.throws(
    () => emitReact(ir),
    (error) => {
      forwardTypeDiagnostic(error);
      reusedError = error;
      return true;
    }
  );
  assert.throws(
    () => emitReact(structuredClone(ir)),
    (error) => {
      forwardTypeDiagnostic(error);
      assert.equal(error.message, reusedError.message);
      return true;
    }
  );
});

test('GPUI re-emission rejects press.start after a cached press.commit on the same IR', () => {
  const component = localComponent();
  const connection = (event) => ({ event, fn: 'noop', source: component.source });
  component.connections = [connection('press.commit')];
  const emitted = emitGpui(component);
  assert.match(emitted, /node = p::on_press\(/);
  assert.equal(emitGpui(component), emitted);

  component.connections = [connection('press.start')];
  let reusedError;
  assert.throws(
    () => emitGpui(component),
    (error) => {
      assert.equal(error.name, 'ComponentIRDiagnostic');
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.match(error.message, /The native press\.start lifecycle is not implemented\./);
      reusedError = error;
      return true;
    }
  );
  assert.throws(
    () => emitGpui(structuredClone(component)),
    (error) => {
      assert.equal(error.message, reusedError.message);
      return true;
    }
  );
});

test('cached analysis never conflates empty arrays with symbol, function, or undefined elements', () => {
  for (const bad of [Symbol('f01'), () => 'fn', undefined]) {
    const ir = localComponent();
    ir.created = [];
    const emitted = emitReact(ir);
    assert.equal(emitReact(ir), emitted);

    const fresh = localComponent();
    fresh.created = [bad];
    const expectedError = captureThrow(() => emitReact(fresh));
    assertDiagnostic(expectedError, { code: 'ir-shape', category: 'invalid-ir' });

    ir.created = [bad];
    assert.throws(
      () => emitReact(ir),
      (error) => {
        assertDiagnostic(error, {
          code: expectedError.code,
          category: expectedError.category,
          source: expectedError.source,
        });
        assert.equal(error.message, expectedError.message);
        return true;
      }
    );
  }
});

test('analysis content keys distinguish non-JSON element and value collisions', () => {
  const pairs = [
    [[], [Symbol('x')]],
    [[], [() => {}]],
    [[Symbol('a')], [Symbol('b')]],
    [[[Symbol('nested')]], [[]]],
    [{ value: Symbol('x') }, { value: function named() {} }],
    [{ value: Symbol('a') }, { value: Symbol('b') }],
    [{}, new Map([['k', 'v']])],
    [{}, new Set(['v'])],
    [0, -0],
    [Number.NaN, null],
    ['NaN', Number.NaN],
    [[], [undefined]],
    [new Array(1), [undefined]],
    [{ a: undefined }, { b: undefined }],
    [{ 'a,b': 'c' }, { a: 'b,c' }],
    [{ 'x":1,"y': '1' }, { x: 1, y: 1 }],
  ];
  for (const [before, after] of pairs) {
    const ir = localComponent();
    ir.extra = before;
    const first = analyzeComponent(ir, 'react');
    ir.extra = after;
    const second = analyzeComponent(ir, 'react');
    assert.notEqual(second, first, 'mutating IR content must not return a stale cached unit');
  }
});

test('prototype-visible optional fields cannot bypass validation on a reused IR', () => {
  const ir = localComponent();
  delete ir.unmounted;
  const proto = Object.create(Object.getPrototypeOf(ir));
  Object.setPrototypeOf(ir, proto);
  const emitted = emitReact(ir);
  assert.equal(emitReact(ir), emitted);

  proto.unmounted = 123;
  assert.throws(
    () => emitReact(ir),
    (error) => assertDiagnostic(error, { code: 'ir-shape', category: 'invalid-ir' })
  );
  assert.throws(
    () => emitReact(withFreshRoot(ir)),
    (error) => assertDiagnostic(error, { code: 'ir-shape', category: 'invalid-ir' })
  );

  // Recovery after repairing the prototype field still re-validates and emits fresh output.
  proto.unmounted = ['noop'];
  const repaired = emitReact(ir);
  assert.equal(repaired, emitReact(withFreshRoot(ir)));
});

test('prototype-visible nested fields cannot bypass validation on a reused IR', () => {
  const ir = localComponent();
  ir.connections = [{ event: 'press.commit', fn: 'noop', source: ir.source }];
  const connection = ir.connections[0];
  const connectionProto = Object.create(Object.getPrototypeOf(connection));
  Object.setPrototypeOf(connection, connectionProto);
  const emitted = emitReact(ir);
  assert.equal(emitReact(ir), emitted);

  connectionProto.scope = 'weird-scope';
  assert.throws(
    () => emitReact(ir),
    (error) =>
      assertDiagnostic(error, {
        code: 'ir-shape',
        category: 'invalid-ir',
        message: /Unknown connection scope weird-scope\./,
      })
  );

  connectionProto.scope = 'global';
  assert.equal(emitReact(ir), emitReact(withFreshRoot(ir)));
});

test('global Object.prototype fields cannot bypass cached validation', () => {
  const ir = localComponent();
  delete ir.unmounted;
  emitReact(ir);
  try {
    Object.prototype.unmounted = 123;
    assert.throws(
      () => emitReact(ir),
      (error) => assertDiagnostic(error, { code: 'ir-shape', category: 'invalid-ir' })
    );
  } finally {
    delete Object.prototype.unmounted;
  }
  assert.equal(typeof emitReact(ir), 'string');
});

test('mutating a reused IR with BigInt surfaces the located validation diagnostic', () => {
  const mutations = [
    (ir) => {
      ir.version = 6n;
    },
    (ir) => {
      ir.id = 7n;
    },
    (ir) => {
      ir.behaviors[0].binding.id = 8n;
    },
    (ir) => {
      ir.connections = [{ event: 9n, fn: 'noop', source: ir.source }];
    },
  ];
  for (const mutate of mutations) {
    const ir = localComponent();
    emitReact(ir); // seed a valid cached entry first
    mutate(ir);
    const directError = captureThrow(() => validateComponent(ir));
    assertDiagnostic(directError, { category: 'invalid-ir' });
    assert.ok(directError.source, 'expected validator to attach a source span');
    assert.throws(
      () => emitReact(ir),
      (error) => {
        assertDiagnostic(error, {
          code: directError.code,
          category: directError.category,
          source: directError.source,
        });
        assert.equal(error.message, directError.message);
        assert.ok(
          error.message.startsWith(
            `${directError.source.file}:${directError.source.start}-${directError.source.end}: `
          )
        );
        return true;
      }
    );
  }
});

test('BigInt values outside validated fields never crash key generation or hit stale entries', () => {
  const ir = localComponent();
  const baseline = analyzeComponent(ir, 'react');
  ir.extra = 1n;
  const first = analyzeComponent(ir, 'react');
  assert.notEqual(first, baseline);
  ir.extra = 2n;
  const second = analyzeComponent(ir, 'react');
  assert.notEqual(second, first);
});

test('cyclic invalid IR surfaces the located validation diagnostic instead of RangeError', () => {
  for (const mode of ['view-cycle', 'self-component']) {
    const ir = localComponent();
    emitReact(ir); // seed a valid cached entry first
    if (mode === 'view-cycle') {
      const cycleSource = { ...source, start: 40, end: 64 };
      const cycle = { kind: 'svg', tag: 'svg', attributes: [], children: [], source: cycleSource };
      cycle.children.push(cycle);
      ir.view = cycle;
    } else {
      ir.components.push(ir);
    }

    const directError = captureThrow(() => validateComponent(ir));
    assertDiagnostic(directError, { code: 'ir-shape', category: 'invalid-ir' });
    assert.ok(directError.source, 'expected validator to attach a source span');
    for (const run of [() => analyzeComponent(ir, 'react'), () => emitReact(ir)]) {
      assert.throws(run, (error) => {
        assertDiagnostic(error, {
          code: 'ir-shape',
          category: 'invalid-ir',
          source: directError.source,
        });
        assert.equal(error.message, directError.message);
        assert.ok(
          error.message.startsWith(
            `${directError.source.file}:${directError.source.start}-${directError.source.end}: `
          )
        );
        return true;
      });
    }
  }
});

test('cycles in non-validated extra data do not poison cache or crash analysis', () => {
  const ir = localComponent();
  const cached = analyzeComponent(ir, 'react');
  const loop = {};
  loop.self = loop;
  ir.extra = loop;
  const uncachedRun = analyzeComponent(ir, 'react');
  assert.equal(uncachedRun.target, 'react');
  assert.notEqual(uncachedRun, cached);
  assert.equal(typeof emitReact(ir), 'string');
  delete ir.extra;
  const restored = analyzeComponent(ir, 'react');
  assert.notEqual(restored, uncachedRun);
  assert.equal(restored, analyzeComponent(ir, 'react'));
});

test('oversized sparse arrays and deep extra nesting stay bounded and uncached', () => {
  const ir = localComponent();
  ir.extra = new Array(10_000_000);
  const sparseUnit = analyzeComponent(ir, 'react');
  assert.equal(sparseUnit.target, 'react');
  assert.equal(ir.extra.length, 10_000_000);

  let deep = 'leaf';
  for (let i = 0; i < 400; i++) deep = [deep];
  ir.extra = deep;
  const deepUnit = analyzeComponent(ir, 'react');
  assert.equal(deepUnit.target, 'react');
  assert.notEqual(deepUnit, sparseUnit);
});

test('analysis content keys include own data descriptor flags on objects and arrays', () => {
  for (const flag of ['enumerable', 'writable', 'configurable']) {
    const ir = localComponent();
    ir.extra = { nested: { a: 1, b: 2 } };
    const initial = analyzeComponent(ir, 'react');
    assert.equal(analyzeComponent(ir, 'react'), initial);
    Object.defineProperty(ir.extra.nested, 'a', { [flag]: false });
    const changed = analyzeComponent(ir, 'react');
    assert.notEqual(
      changed,
      initial,
      `${flag} change on nested data property must invalidate cache`
    );
    assert.equal(analyzeComponent(ir, 'react'), changed);

    const arrIr = localComponent();
    arrIr.extra = [10, 20];
    const arrInitial = analyzeComponent(arrIr, 'react');
    assert.equal(analyzeComponent(arrIr, 'react'), arrInitial);
    Object.defineProperty(arrIr.extra, '0', { [flag]: false });
    const arrChanged = analyzeComponent(arrIr, 'react');
    assert.notEqual(
      arrChanged,
      arrInitial,
      `${flag} change on array element must invalidate cache`
    );
    assert.equal(analyzeComponent(arrIr, 'react'), arrChanged);
  }

  const nullProtoIr = localComponent();
  nullProtoIr.extra = Object.assign(Object.create(null), { a: 1 });
  const nullProtoInitial = analyzeComponent(nullProtoIr, 'react');
  Object.defineProperty(nullProtoIr.extra, 'a', { writable: false });
  assert.notEqual(analyzeComponent(nullProtoIr, 'react'), nullProtoInitial);

  // Ordinary data objects with default flags stay canonical across key insertion order.
  const orderIr = localComponent();
  orderIr.extra = { b: 2, a: 1 };
  const ordered = analyzeComponent(orderIr, 'react');
  orderIr.extra = { a: 1, b: 2 };
  assert.equal(analyzeComponent(orderIr, 'react'), ordered);
});

test('analysis content keys account for array length and extra own properties', () => {
  const ir = localComponent();
  ir.extra = [1, 2, 3];
  const initial = analyzeComponent(ir, 'react');

  Object.defineProperty(ir.extra, 'length', { writable: false });
  assert.equal(ir.extra.length, 3);
  const lengthChanged = analyzeComponent(ir, 'react');
  assert.notEqual(lengthChanged, initial);

  ir.extra.tag = 'first';
  const extraAdded = analyzeComponent(ir, 'react');
  assert.notEqual(extraAdded, lengthChanged);

  ir.extra.tag = 'second';
  const extraValueChanged = analyzeComponent(ir, 'react');
  assert.notEqual(extraValueChanged, extraAdded);

  Object.defineProperty(ir.extra, 'hidden', {
    value: 'x',
    enumerable: false,
    writable: true,
    configurable: true,
  });
  const nonEnumerableAdded = analyzeComponent(ir, 'react');
  assert.notEqual(nonEnumerableAdded, extraValueChanged);

  Object.defineProperty(ir.extra, '-0', {
    value: 'named',
    enumerable: true,
    writable: true,
    configurable: true,
  });
  const nonIndexKeyAdded = analyzeComponent(ir, 'react');
  assert.notEqual(nonIndexKeyAdded, nonEnumerableAdded);

  delete ir.extra.tag;
  delete ir.extra.hidden;
  delete ir.extra['-0'];
  const cleaned = analyzeComponent(ir, 'react');
  assert.notEqual(cleaned, nonIndexKeyAdded);

  const extraA = ['x'];
  extraA.second = 2;
  extraA.first = 1;
  ir.extra = extraA;
  const firstOrder = analyzeComponent(ir, 'react');
  const extraB = ['x'];
  extraB.first = 1;
  extraB.second = 2;
  ir.extra = extraB;
  assert.equal(analyzeComponent(ir, 'react'), firstOrder);
});

test('enumerable descriptor changes on cached IR policies cannot return stale target analysis', () => {
  const ir = localComponent();
  ir.capabilities.push({
    kind: 'positioning',
    inputs: [],
    policies: { strategy: 'absolute' },
    source: ir.source,
  });
  const policies = ir.capabilities[0].policies;
  Object.defineProperty(policies, 'strategy', { enumerable: false });

  const hidden = analyzeComponent(ir, 'gpui');
  assert.equal(analyzeComponent(ir, 'gpui'), hidden);

  // Only the enumerable flag changes; property names and values stay identical.
  Object.defineProperty(policies, 'strategy', { enumerable: true });
  const expectedError = captureThrow(() => analyzeComponent(withFreshRoot(ir), 'gpui'));
  assertDiagnostic(expectedError, { code: expectedError.code, category: expectedError.category });
  assert.throws(
    () => analyzeComponent(ir, 'gpui'),
    (error) => {
      assertDiagnostic(error, {
        code: expectedError.code,
        category: expectedError.category,
        source: expectedError.source,
      });
      assert.equal(error.message, expectedError.message);
      return true;
    }
  );
});

test('array accessors and symbol keys fail closed without invoking getters or caching', () => {
  const ir = localComponent();
  ir.extra = ['safe'];
  const cached = analyzeComponent(ir, 'react');
  assert.equal(analyzeComponent(ir, 'react'), cached);

  let indexGetterCalls = 0;
  Object.defineProperty(ir.extra, '0', {
    get() {
      indexGetterCalls++;
      return 'safe';
    },
    enumerable: true,
    configurable: true,
  });
  const indexUncachedA = analyzeComponent(ir, 'react');
  const indexUncachedB = analyzeComponent(ir, 'react');
  assert.equal(indexUncachedA.target, 'react');
  assert.notEqual(indexUncachedA, cached);
  assert.notEqual(indexUncachedB, indexUncachedA);
  assert.equal(indexGetterCalls, 0);

  delete ir.extra[0];
  ir.extra[0] = 'safe';
  let extraGetterCalls = 0;
  Object.defineProperty(ir.extra, 'extraProp', {
    get() {
      extraGetterCalls++;
      return 1;
    },
    enumerable: true,
    configurable: true,
  });
  const extraUncachedA = analyzeComponent(ir, 'react');
  const extraUncachedB = analyzeComponent(ir, 'react');
  assert.notEqual(extraUncachedA, extraUncachedB);
  assert.equal(extraGetterCalls, 0);

  delete ir.extra.extraProp;
  ir.extra[Symbol('array-symbol')] = 'value';
  const symbolUncachedA = analyzeComponent(ir, 'react');
  const symbolUncachedB = analyzeComponent(ir, 'react');
  assert.notEqual(symbolUncachedA, symbolUncachedB);
});
