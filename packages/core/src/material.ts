import type { Spring } from './spring';

/** Portable visual intent. Concrete optical/native profiles belong to the host. */
export type MaterialCandidate =
  | Readonly<{
      intent: 'liquid-glass';
      /** `lens` is the glass of a control under a finger: sharp inside, bent at its edge. */
      variant?: 'regular' | 'clear' | 'lens';
      tint?: 'style-fill';
      /** Springs with which the style fill leaves the glass (`in`) and covers it again (`out`). */
      fade?: Readonly<{ in: Spring; out: Spring }>;
      /**
       * What the lens shows looks smaller about its middle: by the shares `x` and `y` once the part
       * is shown `grown` times as large, and smaller still on the way there.
       */
      minify?: Readonly<{ x: number; y: number; grown: number }>;
      deformation?: Readonly<{ kind: 'press'; phase: 'rest' | 'pressed'; contact?: 'pointer' }>;
    }>
  | Readonly<{ intent: 'adaptive-blur'; tone?: 'system' | 'light' | 'dark' }>;

export type MaterialIntent = MaterialCandidate['intent'];
export type MaterialSourceRequest =
  | Readonly<{ kind: 'owned-scene'; slot: string }>
  | Readonly<{ kind: 'in-app-backdrop' }>
  | Readonly<{ kind: 'behind-window' }>;

/** One owned slot. Colors are resolved from governed final style IR by the host. */
export type MaterialSlot = Readonly<{
  version: 2;
  shape: Readonly<{ kind: 'rounded-rect'; geometry: 'style' }>;
  source: MaterialSourceRequest;
  fallback: Readonly<{ fill: 'style'; foreground: 'style' }>;
  /** The content has one ink, which turns light or dark together with the glass. */
  content?: 'follows-glass';
  /** Draft: optical admission additionally requires this target's current owned reservation. */
  paintReservation?: 'required';
}>;

export type MaterialIntentFrame = Readonly<{
  slot: MaterialSlot | null;
  candidates: readonly MaterialCandidate[];
}>;

// Inspect data properties without executing author-supplied getters. The
// portable payload accepts neither class instances nor inherited fields.
function record(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== 'string' || ![...required, ...optional].includes(key)))
    return null;
  const result: Record<string, unknown> = Object.create(null);
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) return null;
    result[key] = descriptor.value;
  }
  return required.every((key) => Object.hasOwn(result, key)) ? result : null;
}

/** A field that may be left out, but has to be one of these values if it is there. */
function choice(
  from: Record<string, unknown>,
  name: string,
  values: readonly string[],
  what: string
) {
  if (Object.hasOwn(from, name) && !values.includes(from[name] as string))
    throw new Error(`Invalid ${what}`);
}

function snapshotSpring(value: unknown): Spring {
  const spring = record(value, ['response', 'damping']);
  if (!spring || !Object.values(spring).every((part) => Number.isFinite(part) && Number(part) > 0))
    throw new Error('Invalid liquid-glass fade');
  return Object.freeze({ ...spring }) as Spring;
}

export function snapshotMaterialCandidate(value: unknown): MaterialCandidate {
  const result = record(
    value,
    ['intent'],
    ['variant', 'deformation', 'tone', 'tint', 'fade', 'minify']
  );
  if (result?.intent === 'liquid-glass') {
    choice(result, 'tone', [], 'liquid-glass material intent');
    choice(result, 'variant', ['regular', 'clear', 'lens'], 'liquid-glass variant');
    choice(result, 'tint', ['style-fill'], 'liquid-glass tint');
    if (Object.hasOwn(result, 'deformation')) {
      const press = record(result.deformation, ['kind', 'phase'], ['contact']);
      if (press?.kind !== 'press' || (press.phase !== 'rest' && press.phase !== 'pressed'))
        throw new Error('Invalid finite material deformation');
      choice(press, 'contact', ['pointer'], 'finite material contact');
      result.deformation = Object.freeze({ ...press });
    }
    if (Object.hasOwn(result, 'fade')) {
      const fade = record(result.fade, ['in', 'out']);
      result.fade = Object.freeze({ in: snapshotSpring(fade?.in), out: snapshotSpring(fade?.out) });
    }
    if (Object.hasOwn(result, 'minify')) {
      const { x, y, grown } = record(result.minify, ['x', 'y', 'grown']) ?? {};
      const share = (value: unknown) => typeof value === 'number' && value > 0 && value < 1;
      if (result.variant !== 'lens' || !share(x) || !share(y) || !share(1 / (grown as number)))
        throw new Error('Invalid liquid-glass minify');
      result.minify = Object.freeze({ x, y, grown });
    }
  } else if (result?.intent === 'adaptive-blur') {
    if (!record(value, ['intent'], ['tone']))
      throw new Error('Invalid adaptive-blur material intent');
    choice(result, 'tone', ['system', 'light', 'dark'], 'adaptive-blur material intent');
  } else throw new Error('Unknown material intent');
  return Object.freeze({ ...result }) as MaterialCandidate;
}

export function snapshotMaterialSlot(value: unknown): MaterialSlot {
  const slot = record(
    value,
    ['version', 'shape', 'source', 'fallback'],
    ['content', 'paintReservation']
  );
  const shape = record(slot?.shape, ['kind', 'geometry']);
  const fallback = record(slot?.fallback, ['fill', 'foreground']);
  if (
    slot?.version !== 2 ||
    shape?.kind !== 'rounded-rect' ||
    shape.geometry !== 'style' ||
    fallback?.fill !== 'style' ||
    fallback.foreground !== 'style'
  )
    throw new Error('Invalid material slot');
  choice(slot, 'content', ['follows-glass'], 'material slot');
  choice(slot, 'paintReservation', ['required'], 'material slot');
  const source = record(slot.source, ['kind'], ['slot']);
  let copy: MaterialSourceRequest;
  if (
    source?.kind === 'owned-scene' &&
    typeof source.slot === 'string' &&
    /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(source.slot)
  ) {
    copy = Object.freeze({ kind: 'owned-scene', slot: source.slot });
  } else if (
    source &&
    !Object.hasOwn(source, 'slot') &&
    (source.kind === 'in-app-backdrop' || source.kind === 'behind-window')
  ) {
    copy = Object.freeze({ kind: source.kind });
  } else throw new Error('Invalid material source request');
  return Object.freeze({
    ...slot,
    shape: Object.freeze({ ...shape }),
    source: copy,
    fallback: Object.freeze({ ...fallback }),
  }) as MaterialSlot;
}
