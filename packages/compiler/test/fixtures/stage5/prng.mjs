// Deterministic PRNG, canonical value comparison, and replay records for Stage 5 (C47-C51).
import { createHash } from 'node:crypto';

export const STAGE5_SUITE_VERSION = 'stage5-c47-c51-v1';
export const DEFAULT_BASE_SEED = 0x57a6e501;
export const DEFAULT_PR_SEED_COUNT = 6;

export function parseFuzzConfig(env = process.env) {
  const rawCount = env.PUI_FUZZ_SEEDS;
  let seedCount = DEFAULT_PR_SEED_COUNT;
  if (rawCount !== undefined && rawCount !== '') {
    const parsedCount = Number(rawCount);
    if (!Number.isFinite(parsedCount) || !Number.isInteger(parsedCount) || parsedCount < 1) {
      throw new Error(`Invalid PUI_FUZZ_SEEDS value: ${JSON.stringify(rawCount)}`);
    }
    seedCount = parsedCount;
  }
  const rawBase = env.PUI_FUZZ_BASE_SEED;
  let baseSeed = DEFAULT_BASE_SEED;
  if (rawBase !== undefined && rawBase !== '') {
    const parsedBase = Number(rawBase);
    if (
      !Number.isFinite(parsedBase) ||
      !Number.isInteger(parsedBase) ||
      parsedBase < 0 ||
      parsedBase > 0xffffffff
    ) {
      throw new Error(`Invalid PUI_FUZZ_BASE_SEED value: ${JSON.stringify(rawBase)}`);
    }
    baseSeed = parsedBase >>> 0;
  }
  return Object.freeze({
    suiteVersion: STAGE5_SUITE_VERSION,
    baseSeed,
    seedCount,
  });
}

/** Deterministic SplitMix32 PRNG. */
export function createRng(seed) {
  let state = seed >>> 0;
  const nextUint32 = () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  return {
    seed: seed >>> 0,
    nextUint32,
    int(bound) {
      if (bound <= 0) throw new RangeError(`Expected positive bound, got ${bound}`);
      return nextUint32() % bound;
    },
    range(min, maxInclusive) {
      return min + (nextUint32() % (maxInclusive - min + 1));
    },
    bool(numerator = 1, denominator = 2) {
      return nextUint32() % denominator < numerator;
    },
    pick(items) {
      if (!items.length) throw new RangeError('Cannot pick from empty array');
      return items[nextUint32() % items.length];
    },
    shuffle(items) {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = nextUint32() % (i + 1);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
    deriveSeed(salt) {
      const mixed = hashText(`${seed >>> 0}:${salt}`);
      return Number.parseInt(mixed.slice(0, 8), 16) >>> 0;
    },
  };
}

export function hashText(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** Canonical value equality matching Proto 0.4 Object.is + deep structural value semantics. */
export function deepSame(left, right) {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepSame(left[i], right[i])) return false;
    }
    return true;
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i];
    if (key !== rightKeys[i]) return false;
    if (!deepSame(left[key], right[key])) return false;
  }
  return true;
}

/** Proto structural equality (`equals`): IEEE-754 `===` on scalars (NaN !== NaN, -0 === +0), deep on composites. */
export function protoStructuralEquals(left, right) {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return left === right;
  }
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!protoStructuralEquals(left[i], right[i])) return false;
    }
    return true;
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i];
    if (key !== rightKeys[i]) return false;
    if (!protoStructuralEquals(left[key], right[key])) return false;
  }
  return true;
}

/** Format scalar values unambiguously in diffs (-0, NaN, Infinity preserved). */
export function formatCanonicalValue(value) {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (Object.is(value, -0)) return '-0';
    if (value === Infinity) return 'Infinity';
    if (value === -Infinity) return '-Infinity';
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(formatCanonicalValue).join(', ')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}: ${formatCanonicalValue(value[k])}`);
    return `{ ${entries.join(', ')} }`;
  }
  return JSON.stringify(value);
}

/** Portable Proto text.fold semantics (NFKD + strip combining marks + lower-case). */
export function protoTextFold(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Deterministic replay record for C47/C48/C50 provenance. */
export function createReplayRecord({ seed, archetype, config, sourceText, schedule, extra = {} }) {
  return Object.freeze({
    version: STAGE5_SUITE_VERSION,
    seed: seed >>> 0,
    archetype,
    config,
    sourceHash: hashText(sourceText),
    sourceText,
    schedule,
    ...extra,
  });
}

/** Strip source spans from IR for structural comparison in C49 metamorphic tests. */
export function stripIrSpans(value) {
  if (Array.isArray(value)) return value.map(stripIrSpans);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'source') continue;
      out[key] = stripIrSpans(item);
    }
    return out;
  }
  return value;
}
