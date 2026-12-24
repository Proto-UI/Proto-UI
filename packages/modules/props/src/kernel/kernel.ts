import type { EmptyBehavior, PropSpec, PropsSpecMap, PropsBaseType } from '@proto.ui/types';
import { mergeSpecs } from './merge';
import type { PropsDefaults, PropsSnapshot } from '@proto.ui/core';
import type { PropsKernelDiag } from '../types';
import type { PropsResolveMeta } from './types';
import { isJsonPropsValue } from './json-value';

const hasOwn = (obj: object, key: PropertyKey) => Object.hasOwn(obj, key);

function shallowFreeze<T extends object>(o: T): Readonly<T> {
  return Object.freeze({ ...o });
}

export function diffKeys<K extends string = string>(
  prev: object,
  next: object,
  keys: readonly K[]
): K[] {
  const changed: K[] = [];
  for (const k of keys) {
    const a = hasOwn(prev, k) ? (prev as Record<string, unknown>)[k] : undefined;
    const b = hasOwn(next, k) ? (next as Record<string, unknown>)[k] : undefined;
    if (!Object.is(a, b)) changed.push(k);
  }
  return changed;
}

type FallbackResult =
  | { ok: true; value: unknown; usedDefault: boolean; isNonEmpty: boolean }
  | { ok: false; usedDefault: boolean; isNonEmpty: false };

export type PropsChangeReport<P extends PropsBaseType> = {
  prevRaw: Readonly<P & PropsBaseType>;
  nextRaw: Readonly<P & PropsBaseType>;
  prevResolved: PropsSnapshot<P>;
  nextResolved: PropsSnapshot<P>;

  // precomputed diffs to help dispatcher
  changedAllResolved: string[]; // declared keys
  changedAllRaw: string[]; // union keys

  meta: PropsResolveMeta<P>;
};

export class PropsKernel<P extends PropsBaseType> {
  private specs: PropsSpecMap<P> = {} as PropsSpecMap<P>;
  private defaultStack: PropsDefaults<P>[] = []; // latest-first

  /**
   * Per-key previous non-empty valid resolved candidate.
   * Used only for provided-empty or invalid fallback; missing always skips it.
   */
  private prevValid: Record<string, unknown> = Object.create(null);

  private raw: Readonly<P & PropsBaseType> = Object.freeze({} as Readonly<P & PropsBaseType>);
  private resolved: PropsSnapshot<P> = Object.freeze({} as PropsSnapshot<P>) as PropsSnapshot<P>;

  private diags: PropsKernelDiag[] = [];
  private hydrated = false;

  getDiagnostics(): readonly PropsKernelDiag[] {
    return this.diags;
  }

  /** setup-only */
  define(input: Partial<PropsSpecMap<P>>) {
    const { specs, diags } = mergeSpecs(this.specs, input);
    const hasError = diags.some((d: PropsKernelDiag) => d.level === 'error');
    if (hasError) {
      const msg = diags
        .filter((d: PropsKernelDiag) => d.level === 'error')
        .map((d: PropsKernelDiag) => (d.key ? `${d.key}: ${d.message}` : d.message))
        .join('; ');
      // Merge conflicts are transaction-level blocking errors: do not assign specs or persist warnings from the failed merge.
      throw new Error(`[Props] define merge error: ${msg}`);
    }
    for (const d of diags) {
      if (d.level === 'warning') {
        this.diags.push({ level: 'warning', key: d.key, message: d.message });
      }
    }

    this.specs = specs;

    // Materialize defaults so get() is usable immediately after define();
    // hydration stays applyRaw-only.
    this.recomputeResolved();
  }

  /** setup-only */
  setDefaults(partial: PropsDefaults<P>) {
    const declKeys = Object.keys(this.specs);
    if (declKeys.length === 0) {
      // no declared specs => no defaults allowed
      const keys = Object.keys(partial);
      if (keys.length > 0) {
        throw new Error(`[Props] setDefaults() rejects keys not in specs: ${keys.join(', ')}`);
      }
    } else {
      for (const k of Object.keys(partial)) {
        if (!hasOwn(this.specs, k)) {
          throw new Error(`[Props] setDefaults() rejects key not in specs: ${k}`);
        }
        if (!isJsonPropsValue((partial as Record<string, unknown>)[k])) {
          throw new Error(`[Props] setDefaults() rejects non-JSON props value for key: ${k}`);
        }
      }
    }

    this.defaultStack.unshift({ ...partial });

    // Recompute resolved values from current raw input for missing keys.
    this.recomputeResolved();
  }

  /** runtime-only */
  get(): PropsSnapshot<P> {
    return this.resolved;
  }

  /** runtime-only */
  getRaw(): Readonly<P & PropsBaseType> {
    return this.raw as Readonly<P & PropsBaseType>;
  }

  /** runtime-only */
  isProvided(key: keyof P): boolean {
    return hasOwn(this.raw, key);
  }

  /**
   * runtime-only
   * Apply raw and return a change report for dispatchers.
   * - First hydration never reports (keeps legacy semantics).
   * - Does NOT execute any watchers.
   *
   * IMPORTANT: nextRawInput is treated as a FULL snapshot (not a patch).
   */
  applyRaw(
    nextRawInput: Readonly<Record<string, unknown>>,
    emptyStringIsTrue = false
  ): {
    meta: PropsResolveMeta<P>;
    report?: PropsChangeReport<P>;
  } {
    const prevRaw = this.raw;
    const prevResolved = this.resolved;

    const normalized = this.normalizeRawInput(nextRawInput ?? {}, emptyStringIsTrue);
    const nextRaw = shallowFreeze(normalized) as Readonly<P & PropsBaseType>;

    const {
      snapshot: nextResolved,
      meta,
      nextPrevValid,
    } = this.resolve(nextRaw, /* strict */ true);
    this.raw = nextRaw;
    this.prevValid = nextPrevValid;
    this.resolved = nextResolved;

    if (!this.hydrated) {
      this.hydrated = true;
      return { meta };
    }

    // Compute diffs
    const declKeys = Object.keys(this.specs);
    const changedAllResolved = diffKeys(prevResolved as object, nextResolved as object, declKeys);

    const unionKeys = Array.from(new Set([...Object.keys(prevRaw), ...Object.keys(nextRaw)]));
    const changedAllRaw = diffKeys(prevRaw, nextRaw, unionKeys);

    if (changedAllResolved.length === 0 && changedAllRaw.length === 0) {
      return { meta };
    }

    return {
      meta,
      report: {
        prevRaw,
        nextRaw,
        prevResolved,
        nextResolved,
        changedAllResolved,
        changedAllRaw,
        meta,
      },
    };
  }

  /**
   * internal: recompute resolved snapshot from current raw + current specs/defaults.
   * Contract: define/setDefaults should make get() immediately meaningful.
   */
  private recomputeResolved(): void {
    const { snapshot, nextPrevValid } = this.resolve(this.raw, /* strict */ false);
    this.prevValid = nextPrevValid;
    this.resolved = snapshot;
  }

  /**
   * internal: resolve raw -> resolved (declared keys only)
   */
  private resolve(
    raw: Readonly<Record<string, unknown>>,
    strict: boolean
  ): {
    snapshot: PropsSnapshot<P>;
    meta: PropsResolveMeta<P>;
    nextPrevValid: Record<string, unknown>;
  } {
    const out: Record<string, unknown> = Object.create(null);
    const nextPrevValid: Record<string, unknown> = Object.assign(
      Object.create(null),
      this.prevValid
    );

    const providedKeys: Array<keyof P & string> = [];
    const emptyKeys: Array<keyof P & string> = [];
    const invalidKeys: Array<keyof P & string> = [];
    const usedFallbackKeys: Array<keyof P & string> = [];
    const acceptedEmptyKeys: Array<keyof P & string> = [];

    const declKeys = Object.keys(this.specs) as Array<keyof P & string>;

    const takeFallback = (
      k: keyof P & string,
      decl: PropSpec,
      eb: EmptyBehavior,
      reason: string,
      includePrevious: boolean
    ) => {
      const fb = this.pickFallback(k, decl, strict && eb === 'error', includePrevious);
      if (!fb.ok) {
        throw new Error(
          `[Props] prop "${k}" is ${reason} and empty="error" has no non-empty fallback.`
        );
      }
      out[k] = fb.value;
      if (fb.usedDefault) usedFallbackKeys.push(k);
      if (includePrevious && fb.isNonEmpty) nextPrevValid[k] = fb.value;
    };

    for (const k of declKeys) {
      const decl = this.specs[k] as PropSpec;
      const provided = hasOwn(raw, k);
      if (provided) providedKeys.push(k);

      const eb: EmptyBehavior = decl.empty ?? 'fallback';
      const rawVal = provided ? raw[k] : undefined;

      // 1) Missing => defaults only. Omitting a key releases the previous
      // host-provided value and must not revive it through prevValid.
      if (!provided) {
        takeFallback(k, decl, eb, 'missing', false);
        delete nextPrevValid[k];
        continue;
      }

      // 2) Provided but empty
      if (rawVal === null || rawVal === undefined) {
        emptyKeys.push(k);
        if (eb === 'accept') {
          out[k] = null;
          acceptedEmptyKeys.push(k);
        } else {
          takeFallback(k, decl, eb, 'empty (null/undefined)', true);
        }
        continue;
      }

      // 3) Provided non-empty => validate
      if (this.isValidNonEmptyValue(rawVal, decl)) {
        out[k] = rawVal;
        nextPrevValid[k] = rawVal;
        continue;
      }

      // 4) Provided non-empty but invalid => invalidKeys + fallback/error
      invalidKeys.push(k);
      takeFallback(k, decl, eb, 'invalid', true);
    }

    return {
      snapshot: shallowFreeze(out) as PropsSnapshot<P>,
      meta: {
        providedKeys,
        emptyKeys,
        invalidKeys,
        usedFallbackKeys,
        acceptedEmptyKeys,
      },
      nextPrevValid,
    };
  }

  private isValidNonEmptyValue(v: unknown, decl: PropSpec): boolean {
    if (!isJsonPropsValue(v)) return false;

    const t = decl.type;
    if (t === 'boolean' || t === 'string' || t === 'object') {
      if (typeof v !== t) return false;
    } else if (t === 'number') {
      if (typeof v !== 'number' || Number.isNaN(v)) return false;
    } else if (t === 'enum') {
      if (typeof v !== 'string' || !Array.isArray(decl.options) || !decl.options.includes(v)) {
        return false;
      }
    }

    if (decl.range) {
      if (typeof v !== 'number') return false;
      if (v < (decl.range.min ?? -Infinity) || v > (decl.range.max ?? Infinity)) return false;
    }

    if (decl.validator) {
      try {
        if (!decl.validator(v)) return false;
      } catch {
        return false;
      }
    }

    return true;
  }

  /**
   * Missing values start with defaults. Provided unusable values may first
   * reuse their previous valid candidate. Both paths validate the same ordered
   * defaults and preserve their empty-value and diagnostic semantics.
   */
  private pickFallback(
    key: string,
    decl: PropSpec,
    requireNonEmpty: boolean,
    includePrevious: boolean
  ): FallbackResult {
    const tryTake = (v: unknown, usedDefault: boolean): FallbackResult => {
      if (v === undefined || (requireNonEmpty && v === null))
        return { ok: false, usedDefault, isNonEmpty: false };
      if (v === null) return { ok: true, value: null, usedDefault, isNonEmpty: false };
      if (!this.isValidNonEmptyValue(v, decl)) return { ok: false, usedDefault, isNonEmpty: false };
      return { ok: true, value: v, usedDefault, isNonEmpty: true };
    };

    if (includePrevious && hasOwn(this.prevValid, key)) {
      const result = tryTake(this.prevValid[key], false);
      if (result.ok) return result;
    }
    // defaultStack remains latest-first; validators can observe that order.
    for (const layer of this.defaultStack) {
      if (hasOwn(layer, key)) {
        const result = tryTake((layer as Record<string, unknown>)[key], true);
        if (result.ok) return result;
      }
    }
    if (hasOwn(decl, 'default')) {
      const result = tryTake(decl.default, true);
      if (result.ok) return result;
    }
    return requireNonEmpty
      ? { ok: false, usedDefault: false, isNonEmpty: false }
      : { ok: true, value: null, usedDefault: true, isNonEmpty: false };
  }

  dispose() {
    this.hydrated = false;
    this.defaultStack = [];
    this.prevValid = Object.create(null);
    this.raw = Object.freeze({} as Readonly<P & PropsBaseType>);
    this.resolved = Object.freeze({} as PropsSnapshot<P>) as PropsSnapshot<P>;
  }

  private normalizeRawInput(
    input: Readonly<Record<string, unknown>>,
    emptyStringIsTrue: boolean
  ): Record<string, unknown> {
    const specs = this.specs as Readonly<Record<string, PropSpec | undefined>>;
    const out: Record<string, unknown> = Object.create(null);
    for (const k of Object.keys(input)) {
      const v = input[k];
      if (v === undefined && hasOwn(specs, k) && specs[k]!.omitUndefined) continue;
      // C-PROPS-0012-M
      const bare =
        emptyStringIsTrue && v === '' && hasOwn(specs, k) && specs[k]!.type === 'boolean';
      out[k] = bare ? true : v === undefined ? null : v;
    }
    return out;
  }
}
