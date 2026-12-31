import assert from 'node:assert/strict';
import test from 'node:test';
import { data } from '@proto.ui/core/authoring';
import { admitData } from '../src/support/values.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const list = { list: { oneOf: ['string', 'number'] } };
const fields = {
  value: { oneOf: ['null', 'boolean', 'number', 'string', list] },
  flag: { optional: 'boolean' },
};
for (const [host, admit] of [
  ['core', data.admit],
  ['Web', admitData],
]) {
  test(`${host} 保留有限标量和 Unicode，拒绝隐式转换`, () => {
    for (const [value, shape] of [
      [null, 'null'],
      [false, 'boolean'],
      [-0, 'number'],
      [' 😃 ', 'string'],
    ]) {
      assert.equal(admit(value, shape), value);
      assert.equal(admit(undefined, shape), undefined);
    }
    for (const n of [NaN, Infinity, -Infinity, '2']) assert.equal(admit(n, 'number'), undefined);
    assert.equal(admit('\ud800', 'string'), undefined);
    assert.equal(admit('b', { enum: ['a', 'b'] }), 'b');
    assert.equal(admit('B', { enum: ['a', 'b'] }), undefined);
  });
  test(`${host} 只读自有稠密索引，按首个匹配分支保持同质`, () => {
    for (const v of [[1, '2'], Array(1), new Uint8Array(2), { length: 1, 0: 'x' }])
      assert.equal(admit(v, list), undefined);
    assert.deepEqual(admit([], list), []);
    const coercible = { valueOf: () => assert.fail('length coercion') };
    for (const length of [-1, 0.5, 2 ** 32, NaN, Infinity, '1', coercible]) {
      let reads = 0;
      const invalid = new Proxy(['x'], {
        get(_, key) {
          assert.equal(key, 'length');
          reads++;
          return length;
        },
      });
      assert.equal(admit(invalid, list), undefined);
      assert.equal(reads, 1);
    }
    assert.equal(admit(['a', 'b'], { list: { oneOf: [{ enum: ['a'] }, 'string'] } }), undefined);
    const source = Object.freeze(
      Object.defineProperties([1, -0], {
        [Symbol.iterator]: { get: () => assert.fail('iterator') },
        extra: { get: () => assert.fail('extra') },
      })
    );
    let lengths = 0;
    const copy = admit(
      new Proxy(source, {
        get(a, k) {
          if (k === 'length') lengths++;
          return a[k];
        },
      }),
      list
    );
    assert.equal(lengths, 1);
    assert.notEqual(copy, source);
    copy.push(3);
    assert.deepEqual(copy, [1, -0, 3]);
    const seq = ['x', 'y'];
    Object.setPrototypeOf(seq, {
      get 1() {
        assert.fail('inherited');
      },
    });
    let reads = 0;
    Object.defineProperty(seq, 0, {
      get() {
        reads++;
        delete seq[1];
        return 'ok';
      },
    });
    assert.equal(admit(seq, list), undefined);
    assert.equal(reads, 1);
  });
  test(`${host} 记录先查键，再按声明顺序读，异常和重入保持身份`, () => {
    for (const shape of [{ record: fields }, { plain: fields }]) {
      assert.equal(
        admit(
          {
            get value() {
              assert.fail('early');
            },
            other: 1,
          },
          shape
        ),
        undefined
      );
      for (const raw of [{}, { value: undefined }, { value: 1, flag: 'bad' }])
        assert.equal(admit(raw, shape), undefined);
      const err = new Error('getter');
      assert.throws(
        () =>
          admit(
            {
              get value() {
                throw err;
              },
            },
            shape
          ),
        (e) => e === err
      );
      let reads = 0;
      const raw = {
        get flag() {
          assert.fail('deleted');
        },
        get value() {
          reads++;
          delete this.flag;
          assert.deepEqual(admit({ value: false }, shape), { value: false });
          return ['x'];
        },
      };
      assert.deepEqual(admit(raw, shape), { value: ['x'] });
      assert.equal(reads, 1);
      const src = Object.freeze(
        Object.assign(Object.create(null), { value: Object.freeze(['a']), flag: undefined })
      );
      const result = admit(src, shape);
      assert.deepEqual(result, { value: ['a'] });
      assert.notEqual(result.value, src.value);
      assert.notEqual(result, src);
    }
    const inherited = Object.assign(
      Object.create({
        get flag() {
          assert.fail('inherited');
        },
      }),
      { value: true }
    );
    const array = Object.assign([], { value: null });
    for (const value of [
      inherited,
      array,
      { value: 1, [Symbol()]: true },
      Object.defineProperty({ value: 1 }, 'x', {
        get() {
          assert.fail('hidden');
        },
      }),
    ]) {
      assert.deepEqual(admit(value, { record: fields }), { value: value.value });
      assert.equal(admit(value, { plain: fields }), undefined);
    }
    const special = { ['__proto__']: 'ok' };
    assert.deepEqual(admit(special, { plain: { ['__proto__']: 'string' } }), special);
  });
}

const entry = new URL('./fixtures/authoring-bidi-text/text.proto.ts.txt', import.meta.url);
const compile = (shape) =>
  authoredSource(
    entry,
    'Admitted',
    'default',
    () => `
  import { data, definePrototype } from '@proto.ui/core/authoring';
  const allowed = { enum: ['yes','no'] } as const;
  export default definePrototype({ name: 'admitted', setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'yes', empty: 'fallback' } });
    const label = def.derive<string>('label', (read) => {
      const result = data.admit(read.get(props.label), ${shape});
      return typeof result !== 'undefined' ? 'pass' : 'fail';
    });
    def.expose.state('label',label);
    return (view) => view.el('span', {}, [view.get(label)]);
  }});`
  );

test('静态准入描述符生成 Web 代码，原生目标明确拒绝，IR 独立校验', () => {
  const result = compile(`{oneOf: [allowed, {plain: {label: { optional: 'string' }}}]}`);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  validateComponent(result.component);
  for (const [target, emit] of Object.entries(emitters)) {
    const code = emit(result.component);
    assert.match(code, /admitData/);
    assert.doesNotMatch(code, /JSON\.parse/);
    typecheckNativeModule([code], target);
  }
  for (const emit of [emitFlutter, emitGpui])
    assert.throws(
      () => emit(result.component),
      (e) => e.code === 'host-lowering' && /data\.admit/.test(e.message)
    );
  const forged = structuredClone(result.component);
  forged.types.find((t) => t.kind === 'admission').shape = '{"optional":"boolean"}';
  assert.throws(() => validateComponent(forged), /optional/);
});

test('producer 拒绝动态、错误或需要多次读取的描述符', () => {
  for (const [shape, reason] of [
    ['read.get(props.label) as any', /static literal/],
    ["{bad:'string'} as any", /Unknown data shape/],
    ["{record:{x:'bad'}} as any", /Invalid data shape/],
    ["{optional:'string'} as any", /optional/],
    ["{oneOf:[{list:'string'},'number']}", /structured branch/],
    ['{oneOf:[{plain:{}},{record:{}}]}', /structured branch/],
  ]) {
    const result = compile(shape);
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some((d) => d.location && reason.test(d.message)),
      JSON.stringify(result.diagnostics)
    );
  }
});
