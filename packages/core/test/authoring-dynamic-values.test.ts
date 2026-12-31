import { expect, expectTypeOf, it } from 'vitest';
import { createAnatomyFamily, data, equals } from '../src/authoring';
import { createAnatomyOrder } from '../src/authoring-capabilities';
import { snapshot } from '../src/authoring-values';
import {
  captureRecord,
  exportRecord,
  normalizeDynamicShape,
  openKeys,
  readDynamic,
} from '../src/dynamic-values';

const choice = {
  oneOf: ['null', 'boolean', 'string', 'number', { list: 'string' }, { list: 'number' }],
} as const;
type Choice = null | boolean | string | number | readonly string[] | readonly number[];
const family = createAnatomyFamily('choice', {
  roles: { root: {}, item: { states: { value: { dynamic: choice }, label: 'string' } } },
});

it('动态状态按角色声明读取只读值，且不会重复读取同一数组项', () => {
  let reads = 0;
  const input = [1];
  Object.defineProperty(input, 0, { get: () => ++reads });
  let state: unknown = { get: () => input };
  const part = { id: 'a', getExpose: () => state };
  const order = createAnatomyOrder({
    getAnatomy: () => ({ order: { partsOf: () => [part] } }) as never,
    check() {},
    stage() {
      throw new Error('unexpected delivery');
    },
    isCleanup: () => false,
    claimedRoles: new Map([[family, 'root']]),
    bindReply: () => () => {},
    snapshot,
  });
  const items = order.partsOf(family, 'item');
  const value = items.at(0).get('value');
  expectTypeOf(value).toEqualTypeOf<Choice>();
  expectTypeOf(items.at(0).get('label')).toEqualTypeOf<string>();
  expect(value).toEqual([1]);
  expect(reads).toBe(1);
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(input)).toBe(false);
  state = { get: () => [1, 'bad'] };
  expect(() => items.at(0).get('value')).toThrow(/value/);
  state = undefined;
  expect(() => items.at(0).get('value')).toThrow(/missing dynamic state value/);
  const empty = items.where('label', 'missing');
  expect(empty.length).toBe(0);
  // @ts-expect-error 动态状态只能从单个部件读取，空集合也要拒绝。
  expect(() => empty.where('value', 'x')).toThrow(/individual part read/);
  // @ts-expect-error 动态状态不能用于有序标量搜索。
  expect(() => empty.indexOfState('value', 0)).toThrow(/individual part read/);
});

it('非法分支和数据在进入状态前被拒绝', () => {
  for (const branch of [{ enum: ['a'] }, { plain: {} }, { record: {} }, { oneOf: [] }, 'date']) {
    expect(() => normalizeDynamicShape({ oneOf: ['null', branch] }, 'shape')).toThrow(
      /shape.oneOf\[1\]/
    );
  }
  const cyclic: unknown[] = [];
  cyclic.push(cyclic);
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    [Infinity],
    [1, 'a'],
    Array(2),
    '\ud800',
    ['\udfff'],
    cyclic,
    family,
    () => 0,
    new Date(),
    undefined,
  ]) {
    expect(() => readDynamic(value, 'input', choice)).toThrow(/input/);
    expect(() => captureRecord({ nested: value }, 'payload', choice)).toThrow(/nested/);
  }
  expect(() => captureRecord(new Date(), 'payload', choice)).toThrow(/payload/);
  expect(() => captureRecord(family, 'payload', choice)).toThrow(/payload/);
  expect(() => data.withKey({}, '\ud800', true)).toThrow(/key/);
  expect(() => data.withKey({ stale: Infinity }, 'stale', 1)).toThrow(/stale/);
  const marker = new Error('read');
  const raw = Object.defineProperty({}, 'name', {
    enumerable: true,
    get() {
      throw marker;
    },
  });
  let thrown: unknown;
  try {
    data.withKey(raw, 'name', 'new');
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBe(marker);
});

it('按首次插入排序，特殊键与整数键保留自有属性，导出副本可独立修改', () => {
  const source = ['first'];
  const empty = data.emptyRecord<Choice>();
  const first = data.withKey(empty, '__proto__', source);
  source[0] = 'later';
  const next = data.withKey(data.withKey(first, '20', null), '3', false);
  const final = data.withKey(data.withKey(next, 'constructor', 2), '20', -0);
  expect(openKeys(final)).toEqual(['__proto__', '20', '3', 'constructor']);
  expect(Object.keys(empty)).toEqual([]);
  expect(next['20']).toBeNull();
  expect(equals(final, data.withKey(final, '20', 0))).toBe(true);
  expect(equals(NaN, NaN)).toBe(false);
  expect(snapshot(final)).toBe(final);
  expect(Object.isFrozen(final)).toBe(true);
  const output = exportRecord(final);
  expect(Object.getPrototypeOf(output)).toBeNull();
  expect(Object.keys(output)).toEqual(['3', '20', '__proto__', 'constructor']);
  expect(output['__proto__']).toEqual(['first']);
  (output['__proto__'] as string[]).push('external');
  output['constructor'] = false;
  expect(final['__proto__']).toEqual(['first']);
  expect(final['constructor']).toBe(2);
});
