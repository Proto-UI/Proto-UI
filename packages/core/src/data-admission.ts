import type { DataShape, PlainRecord, PlainValue } from './authoring-types.ts';
import { isScalarText } from './value-domain.ts';

// 每个分支只检查一次。结构化分支位于末尾，避免回溯时再次调用 getter。
function branch(value: unknown, choices: readonly DataShape[]): [number, unknown] | undefined {
  for (let i = 0; i < choices.length; i++) {
    const result = admitData(value, choices[i]!);
    if (result !== undefined) return [i, result];
  }
  return undefined;
}

/** 按静态声明复制外部数据。失败返回 undefined，属性读取抛出的异常保留原身份。 */
export function admitData<T = unknown>(value: unknown, shape: DataShape): T | undefined {
  return readData(value, shape) as T | undefined;
}

function readData(value: unknown, shape: DataShape): unknown {
  if (shape === 'null') return value === null ? null : undefined;
  if (shape === 'string') return isScalarText(value) ? value : undefined;
  if (shape === 'number')
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  if (shape === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if ('enum' in shape) return isScalarText(value) && shape.enum.includes(value) ? value : undefined;
  if ('oneOf' in shape) return branch(value, shape.oneOf)?.[1];
  if (typeof value !== 'object' || value === null) return undefined;
  if ('list' in shape) {
    if (!Array.isArray(value)) return undefined;
    const result: unknown[] = [];
    const length = value.length;
    // 数组代理可以返回非数组长度，比较索引前先拒绝，避免触发隐式转换。
    if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) return undefined;
    const item = shape.list;
    let selected: number | undefined;
    for (let i = 0; i < length; i++) {
      if (!Object.hasOwn(value, i)) return undefined;
      const raw: unknown = value[i];
      if (typeof item === 'object' && 'oneOf' in item) {
        const match = branch(raw, item.oneOf);
        if (!match || (selected !== undefined && match[0] !== selected)) return undefined;
        selected = match[0];
        result.push(match[1]);
      } else {
        const copy = readData(raw, item);
        if (copy === undefined) return undefined;
        result.push(copy);
      }
    }
    return result;
  }
  const strict = 'plain' in shape;
  if (strict) {
    if (Array.isArray(value)) return undefined;
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype) return undefined;
    if (Object.getOwnPropertySymbols(value).length) return undefined;
  }
  const fields = strict ? shape.plain : shape.record;
  const keys = strict ? Object.getOwnPropertyNames(value) : Object.keys(value);
  for (const key of keys) if (!Object.hasOwn(fields, key)) return undefined;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) {
    const field = fields[key]!;
    const optional = typeof field === 'object' && 'optional' in field;
    // 前一个 getter 可能已删除后续属性，不能复用枚举时的所有权。
    const raw = Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
    if (raw === undefined && optional) continue;
    const result = readData(raw, optional ? field.optional : field);
    if (result === undefined) return undefined;
    Object.defineProperty(copy, key, {
      value: result,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

/** Whether nothing was given. Zero and a list with an empty text are given. */
export function isEmptyPlain(value: PlainValue): boolean {
  return (
    value === null ||
    value === '' ||
    value === false ||
    (typeof value === 'object' && value.length === 0)
  );
}

export function plainTextLength(value: PlainValue): number {
  return typeof value === 'string' ? value.length : -1;
}

/** Every name is a plain one, also `__proto__`. The later of two entries stays. */
export const recordPlain = (entries: readonly (readonly [string, PlainValue])[]): PlainRecord =>
  Object.freeze(Object.fromEntries(entries));
