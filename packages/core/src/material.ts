import type { Spring } from './spring';

/** Portable visual intent. Concrete optical/native profiles belong to the host. */
export type MaterialCandidate =
  | Readonly<{
      intent: 'liquid-glass';
      variant?: 'regular' | 'clear';
      tint?: 'style-fill';
      /** Springs with which the style fill leaves the glass (`in`) and covers it again (`out`). */
      fade?: Readonly<{ in: Spring; out: Spring }>;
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

function snapshotSpring(value: unknown): Spring {
  const spring = record(value, ['response', 'damping']);
  const usable = (part: unknown): part is number =>
    typeof part === 'number' && Number.isFinite(part) && part > 0;
  if (!spring || !usable(spring.response) || !usable(spring.damping))
    throw new Error('Invalid liquid-glass fade');
  return Object.freeze({ response: spring.response, damping: spring.damping });
}

export function snapshotMaterialCandidate(value: unknown): MaterialCandidate {
  const kind = record(value, ['intent'], ['variant', 'deformation', 'tone', 'tint', 'fade']);
  if (kind?.intent === 'liquid-glass') {
    const candidate = record(value, ['intent'], ['variant', 'deformation', 'tint', 'fade']);
    if (!candidate) throw new Error('Invalid liquid-glass material intent');
    if (
      Object.hasOwn(candidate, 'variant') &&
      candidate.variant !== 'regular' &&
      candidate.variant !== 'clear'
    )
      throw new Error('Invalid liquid-glass variant');
    if (Object.hasOwn(candidate, 'tint') && candidate.tint !== 'style-fill')
      throw new Error('Invalid liquid-glass tint');
    let deformation: Extract<MaterialCandidate, { intent: 'liquid-glass' }>['deformation'];
    if (Object.hasOwn(candidate, 'deformation')) {
      const data = record(candidate.deformation, ['kind', 'phase'], ['contact']);
      if (data?.kind !== 'press' || (data.phase !== 'rest' && data.phase !== 'pressed'))
        throw new Error('Invalid finite material deformation');
      if (Object.hasOwn(data, 'contact') && data.contact !== 'pointer')
        throw new Error('Invalid finite material contact');
      deformation = Object.freeze({
        kind: 'press',
        phase: data.phase,
        ...(data.contact === 'pointer' ? { contact: 'pointer' as const } : {}),
      });
    }
    const fade = Object.hasOwn(candidate, 'fade')
      ? record(candidate.fade, ['in', 'out'])
      : undefined;
    if (fade === null) throw new Error('Invalid liquid-glass fade');
    return Object.freeze({
      intent: 'liquid-glass',
      ...(candidate.variant ? { variant: candidate.variant as 'regular' | 'clear' } : {}),
      ...(deformation ? { deformation } : {}),
      ...(candidate.tint === 'style-fill' ? { tint: 'style-fill' as const } : {}),
      ...(fade
        ? { fade: Object.freeze({ in: snapshotSpring(fade.in), out: snapshotSpring(fade.out) }) }
        : {}),
    });
  }
  if (kind?.intent === 'adaptive-blur') {
    const candidate = record(value, ['intent'], ['tone']);
    if (
      !candidate ||
      (Object.hasOwn(candidate, 'tone') &&
        candidate.tone !== 'system' &&
        candidate.tone !== 'light' &&
        candidate.tone !== 'dark')
    )
      throw new Error('Invalid adaptive-blur material intent');
    return Object.freeze({
      intent: 'adaptive-blur',
      ...(candidate.tone ? { tone: candidate.tone as 'system' | 'light' | 'dark' } : {}),
    });
  }
  throw new Error('Unknown material intent');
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
    fallback.foreground !== 'style' ||
    (slot && Object.hasOwn(slot, 'content') && slot.content !== 'follows-glass') ||
    (slot && Object.hasOwn(slot, 'paintReservation') && slot.paintReservation !== 'required')
  )
    throw new Error('Invalid material slot');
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
    version: 2,
    shape: Object.freeze({ kind: 'rounded-rect', geometry: 'style' }),
    source: copy,
    fallback: Object.freeze({ fill: 'style', foreground: 'style' }),
    ...(slot.content === 'follows-glass' ? { content: 'follows-glass' as const } : {}),
    ...(slot.paintReservation === 'required' ? { paintReservation: 'required' as const } : {}),
  });
}
