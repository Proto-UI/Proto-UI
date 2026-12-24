import type {
  EmptyBehavior,
  PropsBaseType,
  PropSpec,
  PropsSpecMap,
  PropType,
} from '@proto.ui/types';
import { isJsonPropsValue } from './json-value';

export type MergeDiagLevel = 'warning' | 'error';

export type MergeDiag = {
  level: MergeDiagLevel;
  key?: string;
  message: string;
};

export type MergeResult<P extends PropsBaseType> = {
  specs: PropsSpecMap<P>;
  diags: MergeDiag[];
};

type RawPropRangeInput = { min?: unknown; max?: unknown };

type RawPropSpecInput = {
  type?: unknown;
  empty?: unknown;
  omitUndefined?: unknown;
  options?: unknown;
  range?: RawPropRangeInput;
  validator?: PropSpec['validator'];
  default?: unknown;
};

type SpecRecord = Record<string, PropSpec | undefined>;

const hasOwn = (obj: object, key: string) => Object.hasOwn(obj, key);

function isNumberOrUndef(x: unknown) {
  return x === undefined || (typeof x === 'number' && !Number.isNaN(x));
}

function isValidEmptyBehavior(x: unknown): x is EmptyBehavior {
  return x === 'accept' || x === 'fallback' || x === 'error';
}

function isValidPropType(x: unknown): x is PropType {
  return (
    x === 'any' ||
    x === 'boolean' ||
    x === 'string' ||
    x === 'number' ||
    x === 'object' ||
    x === 'enum'
  );
}

function isValidOptions(x: unknown): x is readonly string[] {
  return Array.isArray(x) && x.length > 0 && x.every((option) => typeof option === 'string');
}

function isSupersetOptions(next?: readonly string[], prev?: readonly string[]) {
  if (!prev || prev.length === 0) return true;
  if (!next) return false;
  const set = new Set(next);
  return prev.every((x) => set.has(x));
}

/**
 * NOTE:
 * The current merge strategy is "incoming must not be stricter".
 * - options: incoming must be a superset of prev (or equal), else error.
 * - range: incoming must be wider/equal (or omit), else error.
 */
function rangeWider(next?: { min?: number; max?: number }, prev?: { min?: number; max?: number }) {
  if (!prev) return true;
  if (!next) return false;

  const prevMin = prev.min ?? -Infinity;
  const prevMax = prev.max ?? Infinity;
  const nextMin = next.min ?? -Infinity;
  const nextMax = next.max ?? Infinity;

  // wider/equal means allowing <= prevMin and >= prevMax
  return nextMin <= prevMin && nextMax >= prevMax;
}

function rangeNarrower(
  next?: { min?: number; max?: number },
  prev?: { min?: number; max?: number }
) {
  if (!next) return false; // omit => no stricter
  if (!prev) return false;

  const prevMin = prev.min ?? -Infinity;
  const prevMax = prev.max ?? Infinity;
  const nextMin = next.min ?? -Infinity;
  const nextMax = next.max ?? Infinity;

  return nextMin > prevMin || nextMax < prevMax;
}

export function mergeSpecs<A extends PropsBaseType, B extends PropsBaseType>(
  base: PropsSpecMap<A>,
  incoming: Partial<PropsSpecMap<B>>
): MergeResult<A & B> {
  const out = Object.assign(Object.create(null), base) as SpecRecord;
  const diags: MergeDiag[] = [];

  for (const key of Object.keys(incoming)) {
    const next = (incoming as Record<string, RawPropSpecInput | undefined>)[key];
    const prev = out[key];

    if (!next) continue;
    const err = (message: string) => diags.push({ level: 'error', key, message });
    const warn = (message: string) => diags.push({ level: 'warning', key, message });

    // v0 minimal spec shape checks
    if (!hasOwn(next, 'type') || !isValidPropType(next.type)) {
      err(`type must be one of "any" | "boolean" | "string" | "number" | "object" | "enum"`);
      continue;
    }

    if (next.type === 'enum' && !isValidOptions(next.options)) {
      err(`enum props require non-empty string options`);
      continue;
    }

    if (next.type !== 'enum' && hasOwn(next, 'options')) {
      err(`options are only allowed for type "enum"`);
      continue;
    }

    if (hasOwn(next, 'enum')) {
      err(`enum descriptor field is deprecated; use type "enum" with options`);
      continue;
    }

    if (hasOwn(next, 'empty')) {
      const e = next.empty;
      // explicit undefined is treated as invalid shape
      if (e === undefined || !isValidEmptyBehavior(e)) {
        err(`empty must be one of "fallback" | "accept" | "error"`);
        continue;
      }
    }

    if (next.omitUndefined !== undefined && typeof next.omitUndefined !== 'boolean') {
      err(`omitUndefined must be a boolean`);
      continue;
    }

    if (next.range) {
      const r = next.range;
      if (!isNumberOrUndef(r.min)) {
        err(`range.min must be a number`);
        continue;
      }
      if (!isNumberOrUndef(r.max)) {
        err(`range.max must be a number`);
        continue;
      }
    }

    if (hasOwn(next, 'default') && !isJsonPropsValue(next.default)) {
      err(`default must be a JSON props value`);
      continue;
    }

    // new key => just copy
    if (!prev) {
      out[key] = { ...(next as PropSpec) };
      continue;
    }

    // type conflict
    const prevType = prev.type ?? 'any';
    const nextType = next.type ?? 'any';
    if (prevType !== nextType) {
      err(`type conflict: ${prevType} vs ${nextType}`);
      continue;
    }

    const prevEmpty: EmptyBehavior = prev.empty ?? 'fallback';
    const nextEmpty: EmptyBehavior = (next.empty as EmptyBehavior | undefined) ?? 'fallback';
    const rank = (e: EmptyBehavior) => (e === 'accept' ? 0 : e === 'fallback' ? 1 : 2);
    let mergedEmpty: EmptyBehavior = prevEmpty;

    if (hasOwn(next, 'empty')) {
      const pr = rank(prevEmpty);
      const nr = rank(nextEmpty);
      if (nr > pr) {
        err(`empty behavior becomes stricter (${prevEmpty} -> ${nextEmpty})`);
        continue;
      }
      if (nr < pr) {
        warn(`empty behavior becomes looser (${prevEmpty} -> ${nextEmpty})`);
        mergedEmpty = prevEmpty;
      } else {
        mergedEmpty = nextEmpty;
      }
    }

    if (prev.options || next.options) {
      const prevOptions = prev.options;
      const nextOptions = next.options as readonly string[] | undefined;
      if (!isSupersetOptions(nextOptions, prevOptions)) {
        err(`enum options become stricter (subset)`);
        continue;
      }
      if (!isSupersetOptions(prevOptions, nextOptions)) {
        warn(`enum options widened (superset)`);
      }
    }

    if (prev.range || next.range) {
      const prevRange = prev.range;
      const nextRange = next.range as { min?: number; max?: number } | undefined;
      if (rangeNarrower(nextRange, prevRange)) {
        err(`range becomes stricter (narrower)`);
        continue;
      }
      if (prevRange && nextRange && !rangeWider(prevRange, nextRange)) {
        warn(`range widened`);
      }
    }

    const prevHasValidator = !!prev.validator;
    const nextHasValidator = !!next.validator;
    if (!prevHasValidator && nextHasValidator) {
      // allow add
    } else if (prevHasValidator && !nextHasValidator) {
      err(`validator removal is disallowed in merge`);
      continue;
    } else if (prevHasValidator && nextHasValidator && prev.validator !== next.validator) {
      err(`validator replacement is disallowed in merge`);
      continue;
    }

    const hasPrevDefault = 'default' in prev;
    const hasNextDefault = 'default' in next;
    let mergedDefault: unknown = prev.default;
    if (!hasPrevDefault && hasNextDefault) {
      mergedDefault = next.default;
    } else if (hasPrevDefault && hasNextDefault && prev.default !== next.default) {
      warn(`default overridden in define(); prefer setDefaults()`);
      mergedDefault = prev.default;
    }

    // merge output (deterministic)
    const merged: PropSpec = {
      ...prev,
      ...(next as PropSpec),

      // keep type stable
      type: prev.type,

      // enforced merges
      empty: mergedEmpty,
      options: (next.options as readonly string[] | undefined) ?? prev.options,
      range: (next.range as { min?: number; max?: number } | undefined) ?? prev.range,
      validator: prev.validator ?? next.validator,
    };
    if (prev.omitUndefined || next.omitUndefined) merged.omitUndefined = true;

    // override default deterministically (avoid being overridden by spread)
    if (hasPrevDefault || hasNextDefault) {
      merged.default = mergedDefault;
    }

    out[key] = merged satisfies PropSpec;
  }

  return { specs: { ...out } as PropsSpecMap<A & B>, diags };
}
