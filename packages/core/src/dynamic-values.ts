import type { DynamicShape, ShapeValue } from './authoring-types.ts';

type Captured<S> = DynamicShape extends S ? DynamicValue : ShapeValue<S>;
import { isCoreHandle } from './handle.ts';
import { isScalarText } from './value-domain.ts';

type Scalar = null | boolean | number | string;
export type DynamicValue = Scalar | readonly DynamicValue[];

function invalid(origin: string): never {
  throw new TypeError(`[Authoring] invalid dynamic value at ${origin}`);
}

function plain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || !value || Array.isArray(value) || isCoreHandle(value))
    return false;
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === null || proto === Object.prototype) && !Object.getOwnPropertySymbols(value).length
  );
}

// 将列表内的联合分配到列表外，确保一个列表只能选中同一个分支。
export function normalizeDynamicShape(input: unknown, origin: string): DynamicShape {
  const visiting = new Set<object>();
  const branches = new Map<string, DynamicShape>();
  function visit(shape: unknown, depth: number, path: string): void {
    if (shape === 'null' || shape === 'boolean' || shape === 'number' || shape === 'string') {
      let branch: DynamicShape = shape;
      for (let i = 0; i < depth; i++) branch = Object.freeze({ list: branch });
      branches.set(`${depth}:${shape}`, branch);
      return;
    }
    if (!plain(shape) || visiting.has(shape) || Object.getOwnPropertyNames(shape).length !== 1)
      invalid(path);
    visiting.add(shape);
    if (Object.hasOwn(shape, 'list')) visit(shape.list, depth + 1, `${path}.list`);
    else {
      const choices = Object.hasOwn(shape, 'oneOf') && shape.oneOf;
      if (!Array.isArray(choices) || !choices.length) invalid(path);
      for (let i = 0; i < choices.length; i++) {
        if (!Object.hasOwn(choices, i)) invalid(`${path}.oneOf[${i}]`);
        visit(choices[i], depth, `${path}.oneOf[${i}]`);
      }
    }
    visiting.delete(shape);
  }
  visit(input, 0, origin);
  const oneOf = Object.freeze([...branches.keys()].sort().map((key) => branches.get(key)!));
  return oneOf.length === 1 ? oneOf[0]! : Object.freeze({ oneOf });
}

// 在读取时复制一次，再在副本上检查分支，避免联合回溯重复触发 getter。
export function readDynamic<const S extends DynamicShape>(
  value: unknown,
  origin: string,
  shape: S
): Captured<S>;
export function readDynamic(value: unknown, origin: string, shape?: DynamicShape): DynamicValue;
export function readDynamic(value: unknown, origin: string, shape?: DynamicShape): DynamicValue {
  const visiting = new Set<object>();
  function capture(raw: unknown): DynamicValue {
    if (raw === null || typeof raw === 'boolean' || isScalarText(raw)) return raw;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (!Array.isArray(raw) || visiting.has(raw) || Object.getOwnPropertySymbols(raw).length)
      invalid(origin);
    const length = raw.length;
    if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) invalid(origin);
    visiting.add(raw);
    const copy: DynamicValue[] = [];
    for (let i = 0; i < length; i++) {
      if (!Object.hasOwn(raw, i)) invalid(origin);
      copy.push(capture(raw[i]));
    }
    visiting.delete(raw);
    return Object.freeze(copy);
  }
  function matches(v: DynamicValue, branch: DynamicShape): boolean {
    if (typeof branch === 'string') return branch === 'null' ? v === null : typeof v === branch;
    if ('oneOf' in branch) return branch.oneOf.some((choice) => matches(v, choice));
    return Array.isArray(v) && v.every((item) => matches(item, branch.list));
  }
  const copy = capture(value);
  if (shape && !matches(copy, shape)) invalid(origin);
  if (!shape) {
    const levels = new Map<number, string>();
    function homogeneous(item: DynamicValue, depth: number): void {
      const kind = item === null ? 'null' : typeof item;
      if (levels.has(depth) && levels.get(depth) !== kind) invalid(origin);
      levels.set(depth, kind);
      if (Array.isArray(item)) for (const child of item) homogeneous(child, depth + 1);
    }
    homogeneous(copy, 0);
  }
  return copy;
}

// JS 的整数键按数值枚举，内部顺序需要单独保留。
const order = new WeakMap<object, readonly string[]>();
export function isOpenRecord(value: unknown): value is Readonly<Record<string, DynamicValue>> {
  return typeof value === 'object' && value !== null && order.has(value);
}

export function openKeys(record: object): readonly string[] {
  return order.get(record) ?? Object.keys(record);
}

export function captureRecord<const S extends DynamicShape>(
  raw: unknown,
  origin: string,
  shape: S,
  entry?: readonly [string, unknown]
): Readonly<Record<string, Captured<S>>>;
export function captureRecord(
  raw: unknown,
  origin: string,
  shape?: DynamicShape,
  entry?: readonly [string, unknown]
): Readonly<Record<string, DynamicValue>>;
export function captureRecord(
  raw: unknown,
  origin: string,
  shape?: DynamicShape,
  entry?: readonly [string, unknown]
): Readonly<Record<string, DynamicValue>> {
  if (!plain(raw)) invalid(origin);
  const result = Object.create(null) as Record<string, DynamicValue>;
  const keys = [...openKeys(raw)];
  if (keys.length !== Object.getOwnPropertyNames(raw).length) invalid(origin);
  for (const key of keys) {
    if (!isScalarText(key) || !Object.prototype.propertyIsEnumerable.call(raw, key))
      invalid(origin);
    const value = readDynamic(raw[key], `${origin}.${key}`, shape);
    Object.defineProperty(result, key, { value, enumerable: true, configurable: true });
  }
  if (entry) {
    const [key, input] = entry;
    if (!isScalarText(key)) invalid(`${origin}.key`);
    if (!keys.includes(key)) keys.push(key);
    const value = readDynamic(input, `${origin}.${key}`, shape);
    Object.defineProperty(result, key, { value, enumerable: true });
  }
  order.set(result, Object.freeze(keys));
  return Object.freeze(result);
}

export function exportRecord(
  record: Readonly<Record<string, DynamicValue>>
): Record<string, DynamicValue> {
  const result = Object.create(null) as Record<string, DynamicValue>;
  for (const key of openKeys(record)) {
    Object.defineProperty(result, key, {
      value: structuredClone(record[key]),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}

export function emptyOpenRecord<V>(): Readonly<Record<string, V>> {
  return captureRecord({}, 'emptyRecord') as Readonly<Record<string, V>>;
}

export function withOpenRecordKey<V>(
  record: Readonly<Record<string, V>>,
  key: string,
  value: V
): Readonly<Record<string, V>> {
  if (!isScalarText(key)) invalid('withKey.key');
  return captureRecord(record, 'withKey', undefined, [key, value]) as Readonly<Record<string, V>>;
}
