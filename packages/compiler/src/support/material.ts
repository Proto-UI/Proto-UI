import {
  createDefaultWebPreferenceSource,
  normalizePreference,
  PREFERENCE_QUERIES,
  type PreferenceKey,
  type PreferenceSnapshot,
  type WebPreferenceSource,
} from './preferences.ts';
import type { LayoutFrame, ViewGeometry } from './view-geometry.ts';

export type Rgba = readonly [number, number, number, 1];
export type MaterialBackend = 'self-optical' | 'system-native' | 'browser-compositor';
export type MaterialIntent = 'liquid-glass' | 'adaptive-blur';
export type MaterialDecision = 'removed' | 'unavailable' | 'opaque-fallback' | 'eligible';
export type MaterialMotion = 'static' | 'press';

export type Option<Value> = Readonly<{ kind: 'none' }> | Readonly<{ kind: 'some'; value: Value }>;

export type MaterialSourceRequest =
  | Readonly<{ kind: 'owned-scene'; slot: string }>
  | Readonly<{ kind: 'in-app-backdrop' }>
  | Readonly<{ kind: 'behind-window' }>;

export type MaterialSlot = Readonly<{
  version: 2;
  shape: Readonly<{ kind: 'rounded-rect'; geometry: 'style' }>;
  source: MaterialSourceRequest;
  fallback: Readonly<{ fill: 'style'; foreground: 'style' }>;
  paintReservation?: 'required';
}>;

export type MaterialCandidate =
  | Readonly<{
      intent: 'liquid-glass';
      variant?: 'regular' | 'clear';
      tint?: 'style-fill';
      deformation?: Readonly<{ kind: 'press'; phase: 'rest' | 'pressed'; contact?: 'pointer' }>;
    }>
  | Readonly<{ intent: 'adaptive-blur'; tone?: 'system' | 'light' | 'dark' }>;

export type MaterialProviderFacts = Readonly<{
  backend: MaterialBackend;
  profile: string;
  ready: boolean;
  sourceKind: MaterialSourceRequest['kind'];
  staticSupported: boolean;
  pressDeformationSupported: boolean;
  variants: readonly ('regular' | 'clear')[];
  styleTintVariants?: readonly ('regular' | 'clear')[];
  tones: readonly ('system' | 'light' | 'dark')[];
  maxSurfacePixels: number;
}>;

export type MaterialSourceFacts = Readonly<{
  kind: MaterialSourceRequest['kind'];
  slot?: string;
  current: boolean;
  sameScope: boolean;
  excludesOwnOutput: boolean;
}>;

export type MaterialPolicyInput = Readonly<{
  slot: MaterialSlot | null;
  candidates: readonly MaterialCandidate[];
  finalStyle: Readonly<{
    provenance: 'post-patch-complete' | 'selector-dependent' | 'unknown';
    fill: Rgba | null;
    foreground: Rgba | null;
    competingPaint: readonly ('background-image' | 'backdrop' | 'coat')[];
  }>;
  geometry: Readonly<{
    width: number;
    height: number;
    radius: number;
    dpr: number;
    axisAligned: boolean;
  }>;
  preferences: Readonly<{
    reducedTransparency: PreferenceSnapshot['preference.reducedTransparency'];
    reducedMotion: PreferenceSnapshot['preference.reducedMotion'];
    contrast: PreferenceSnapshot['preference.contrast'];
    forcedColors: PreferenceSnapshot['preference.forcedColors'];
  }>;
  source: MaterialSourceFacts | null;
  provider: MaterialProviderFacts | null;
  paintReservation?: 'ready' | 'unavailable';
}>;

export type MaterialPolicyResult = Readonly<{
  decision: MaterialDecision;
  requestedIntent: MaterialIntent | null;
  requestedSource: MaterialSourceRequest | null;
  selectedBackend: MaterialBackend | null;
  selectedProfile: string | null;
  effectiveMotion: MaterialMotion | null;
  fallback: Readonly<{ fill: Rgba; foreground: Rgba }> | null;
  preserveStyle: boolean;
  diagnostics: readonly string[];
  overrides: readonly ('reduced-motion' | 'unknown-motion')[];
}>;

export interface MaterialRealizationFrame {
  readonly root: HTMLElement;
  readonly generation: number;
  readonly revision: number;
  readonly slot: MaterialSlot;
  readonly candidate: MaterialCandidate;
  readonly policy: MaterialPolicyResult;
  readonly fallback: Readonly<{ fill: Rgba; foreground: Rgba }>;
  readonly geometry: MaterialPolicyInput['geometry'];
  readonly preferences: MaterialPolicyInput['preferences'];
}

export interface MaterialHostProvider {
  readonly facts: MaterialProviderFacts;
  sourceFacts?(slot: MaterialSourceRequest, root: HTMLElement): MaterialSourceFacts;
  paintReservation?(root: HTMLElement): 'ready' | 'unavailable';
  commit(frame: MaterialRealizationFrame): void;
  release(root: HTMLElement): void;
  subscribe?(invalidate: () => void, signal?: AbortSignal): () => void;
}

export interface MaterialSample {
  readonly generation: number;
  readonly revision: number;
  readonly decision: MaterialDecision;
  readonly requestedIntent: Option<MaterialIntent>;
  readonly selectedBackend: Option<MaterialBackend>;
  readonly selectedProfile: Option<string>;
  readonly effectiveMotion: Option<MaterialMotion>;
  readonly diagnostics: readonly string[];
}

const PREFERENCE_KEYS = Object.keys(PREFERENCE_QUERIES) as PreferenceKey[];
const MONITORED_PAINT_PROPS = [
  'background-image',
  'backdrop-filter',
  '-webkit-backdrop-filter',
] as const;

const NONE = Object.freeze({ kind: 'none' } as const);
const some = <T>(value: T): Option<T> => Object.freeze({ kind: 'some', value });
const option = <T>(value: T | null): Option<T> => (value === null ? NONE : some(value));

function opaque(value: unknown): value is Rgba {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value[3] === 1 &&
    [0, 1, 2, 3].every(
      (i) =>
        Object.hasOwn(value, i) &&
        typeof value[i] === 'number' &&
        Number.isFinite(value[i]) &&
        value[i] >= 0 &&
        value[i] <= 1
    )
  );
}

function ownRecord(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = []
): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const allowed = new Set([...required, ...optional]);
  const keys = Reflect.ownKeys(value);
  if (keys.some((k) => typeof k !== 'string' || !allowed.has(k))) return null;
  const out: Record<string, unknown> = Object.create(null);
  for (const k of keys as string[]) {
    const desc = Object.getOwnPropertyDescriptor(value, k);
    if (!desc || !('value' in desc) || !desc.enumerable) return null;
    out[k] = desc.value;
  }
  return required.every((k) => Object.hasOwn(out, k)) ? out : null;
}

function validateSlot(value: unknown): MaterialSlot | null {
  const raw = ownRecord(value, ['version', 'shape', 'source', 'fallback'], ['paintReservation']);
  if (!raw || raw.version !== 2) return null;
  const shape = ownRecord(raw.shape, ['kind', 'geometry']);
  if (!shape || shape.kind !== 'rounded-rect' || shape.geometry !== 'style') return null;
  const fallback = ownRecord(raw.fallback, ['fill', 'foreground']);
  if (!fallback || fallback.fill !== 'style' || fallback.foreground !== 'style') return null;
  if (Object.hasOwn(raw, 'paintReservation') && raw.paintReservation !== 'required') return null;
  const srcKind = ownRecord(raw.source, ['kind'], ['slot']);
  if (!srcKind) return null;
  let source: MaterialSourceRequest;
  if (srcKind.kind === 'owned-scene') {
    const owned = ownRecord(raw.source, ['kind', 'slot']);
    if (!owned || typeof owned.slot !== 'string' || !owned.slot.trim()) return null;
    source = Object.freeze({ kind: 'owned-scene', slot: owned.slot });
  } else if (srcKind.kind === 'in-app-backdrop' || srcKind.kind === 'behind-window') {
    const fixed = ownRecord(raw.source, ['kind']);
    if (!fixed) return null;
    source = Object.freeze({ kind: srcKind.kind });
  } else {
    return null;
  }
  return Object.freeze({
    version: 2,
    shape: Object.freeze({ kind: 'rounded-rect', geometry: 'style' }),
    source,
    fallback: Object.freeze({ fill: 'style', foreground: 'style' }),
    ...(raw.paintReservation === 'required' ? { paintReservation: 'required' as const } : {}),
  });
}

function validateCandidate(value: unknown): MaterialCandidate | null {
  const kind = ownRecord(value, ['intent'], ['variant', 'tint', 'deformation', 'tone']);
  if (!kind) return null;
  if (kind.intent === 'liquid-glass') {
    const raw = ownRecord(value, ['intent'], ['variant', 'tint', 'deformation']);
    if (!raw) return null;
    if (Object.hasOwn(raw, 'variant') && raw.variant !== 'regular' && raw.variant !== 'clear')
      return null;
    if (Object.hasOwn(raw, 'tint') && raw.tint !== 'style-fill') return null;
    let deformation: Extract<MaterialCandidate, { intent: 'liquid-glass' }>['deformation'];
    if (Object.hasOwn(raw, 'deformation')) {
      const def = ownRecord(raw.deformation, ['kind', 'phase'], ['contact']);
      if (
        !def ||
        def.kind !== 'press' ||
        (def.phase !== 'rest' && def.phase !== 'pressed') ||
        (Object.hasOwn(def, 'contact') && def.contact !== 'pointer')
      )
        return null;
      deformation = Object.freeze({
        kind: 'press',
        phase: def.phase,
        ...(def.contact === 'pointer' ? { contact: 'pointer' as const } : {}),
      });
    }
    return Object.freeze({
      intent: 'liquid-glass',
      ...(raw.variant ? { variant: raw.variant as 'regular' | 'clear' } : {}),
      ...(raw.tint === 'style-fill' ? { tint: 'style-fill' as const } : {}),
      ...(deformation ? { deformation } : {}),
    });
  }
  if (kind.intent === 'adaptive-blur') {
    const raw = ownRecord(value, ['intent'], ['tone']);
    if (
      !raw ||
      (Object.hasOwn(raw, 'tone') &&
        raw.tone !== 'system' &&
        raw.tone !== 'light' &&
        raw.tone !== 'dark')
    )
      return null;
    return Object.freeze({
      intent: 'adaptive-blur',
      ...(raw.tone ? { tone: raw.tone as 'system' | 'light' | 'dark' } : {}),
    });
  }
  return null;
}

function supportsStyleTint(provider: MaterialProviderFacts, variant: 'regular' | 'clear'): boolean {
  try {
    const fact = Object.getOwnPropertyDescriptor(provider, 'styleTintVariants');
    if (!fact?.enumerable || !('value' in fact) || !Array.isArray(fact.value)) return false;
    const variants: unknown[] = fact.value;
    if (Object.getPrototypeOf(variants) !== Array.prototype) return false;
    const length = Object.getOwnPropertyDescriptor(variants, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0) return false;
    if (Reflect.ownKeys(variants).length !== length + 1) return false;
    let supported = false;
    for (let i = 0; i < length; i++) {
      const entry = Object.getOwnPropertyDescriptor(variants, i);
      if (
        !entry?.enumerable ||
        !('value' in entry) ||
        (entry.value !== 'regular' && entry.value !== 'clear')
      )
        return false;
      if (entry.value === variant) supported = true;
    }
    return supported;
  } catch {
    return false;
  }
}

/** Pure material eligibility and fallback resolution; performs no DOM reads or provider writes. */
export function resolveMaterialPolicy(input: MaterialPolicyInput): MaterialPolicyResult {
  const diagnostics: string[] = [];
  const overrides: Array<'reduced-motion' | 'unknown-motion'> = [];
  let decision: MaterialDecision = 'removed';
  let requestedIntent: MaterialIntent | null = null;
  let requestedSource: MaterialSourceRequest | null = null;
  let selectedBackend: MaterialBackend | null = null;
  let selectedProfile: string | null = null;
  let effectiveMotion: MaterialMotion | null = null;
  let fallback: Readonly<{ fill: Rgba; foreground: Rgba }> | null = null;
  let preserveStyle = true;

  const finish = (): MaterialPolicyResult =>
    Object.freeze({
      decision,
      requestedIntent,
      requestedSource,
      selectedBackend,
      selectedProfile,
      effectiveMotion,
      fallback,
      preserveStyle,
      diagnostics: Object.freeze(diagnostics),
      overrides: Object.freeze(overrides),
    });

  if (input.slot === null) return finish();
  decision = 'unavailable';

  const slot = validateSlot(input.slot);
  if (!slot) {
    diagnostics.push('invalid-material-slot');
    return finish();
  }
  requestedSource = slot.source;

  let candidate: MaterialCandidate | null = null;
  if (!Array.isArray(input.candidates) || input.candidates.length !== 1) {
    diagnostics.push(
      Array.isArray(input.candidates) && input.candidates.length === 0
        ? 'no-active-material-candidate'
        : 'material-candidate-conflict'
    );
  } else {
    candidate = validateCandidate(input.candidates[0]);
    if (!candidate) diagnostics.push('invalid-material-candidate');
    else requestedIntent = candidate.intent;
  }

  const style = input.finalStyle;
  if (
    style.provenance !== 'post-patch-complete' ||
    !opaque(style.fill) ||
    !opaque(style.foreground) ||
    !Array.isArray(style.competingPaint) ||
    style.competingPaint.length !== 0
  ) {
    diagnostics.push('unresolved-owned-opaque-fallback');
    return finish();
  }

  fallback = Object.freeze({
    fill: Object.freeze([...style.fill]) as Rgba,
    foreground: Object.freeze([...style.foreground]) as Rgba,
  });
  preserveStyle = false;
  decision = 'opaque-fallback';
  if (!candidate || diagnostics.length) return finish();

  const prefs = input.preferences;
  if (
    prefs.reducedTransparency !== 'no-preference' ||
    prefs.forcedColors !== 'none' ||
    prefs.contrast !== 'no-preference'
  ) {
    diagnostics.push('transparency-or-contrast-override');
    return finish();
  }

  const motionLimited = prefs.reducedMotion !== 'no-preference';
  if (motionLimited) {
    overrides.push(prefs.reducedMotion === 'reduce' ? 'reduced-motion' : 'unknown-motion');
  }

  const source = input.source;
  if (
    !source ||
    source.current !== true ||
    source.sameScope !== true ||
    source.excludesOwnOutput !== true ||
    source.kind !== slot.source.kind ||
    (slot.source.kind === 'owned-scene' && source.slot !== slot.source.slot)
  ) {
    diagnostics.push('source-lease-unavailable-or-mismatched');
    return finish();
  }

  const provider = input.provider;
  if (
    !provider ||
    provider.ready !== true ||
    !provider.profile ||
    provider.sourceKind !== source.kind
  ) {
    diagnostics.push('provider-unavailable-or-mismatched');
    return finish();
  }

  const compatible =
    candidate.intent === 'liquid-glass'
      ? provider.backend === 'self-optical'
      : provider.backend === 'system-native' ||
        (provider.backend === 'browser-compositor' && source.kind === 'in-app-backdrop');
  if (!compatible) {
    diagnostics.push('intent-backend-mismatch');
    return finish();
  }

  const wantsPress = candidate.intent === 'liquid-glass' && !!candidate.deformation;
  const motion: MaterialMotion = wantsPress && !motionLimited ? 'press' : 'static';
  if (
    (motion === 'static' && provider.staticSupported !== true) ||
    (motion === 'press' && provider.pressDeformationSupported !== true)
  ) {
    diagnostics.push(
      motion === 'static' ? 'static-material-unavailable' : 'press-deformation-unavailable'
    );
    return finish();
  }

  if (
    candidate.intent === 'liquid-glass'
      ? !provider.variants.includes(candidate.variant ?? 'regular')
      : !provider.tones.includes(candidate.tone ?? 'system')
  ) {
    diagnostics.push('material-parameters-unavailable');
    return finish();
  }

  const g = input.geometry;
  const pixels = g.width * g.height * g.dpr * g.dpr;
  if (
    ![g.width, g.height, g.radius, g.dpr, provider.maxSurfacePixels].every(Number.isFinite) ||
    g.width <= 0 ||
    g.height <= 0 ||
    g.radius < 0 ||
    g.dpr <= 0 ||
    g.axisAligned !== true ||
    !Number.isFinite(pixels) ||
    provider.maxSurfacePixels <= 0 ||
    pixels > provider.maxSurfacePixels
  ) {
    diagnostics.push('geometry-or-provider-budget-unavailable');
    return finish();
  }

  if (slot.paintReservation === 'required' && input.paintReservation !== 'ready') {
    diagnostics.push('paint-reservation-unavailable');
    return finish();
  }

  if (
    candidate.intent === 'liquid-glass' &&
    candidate.tint === 'style-fill' &&
    !supportsStyleTint(provider, candidate.variant ?? 'regular')
  ) {
    diagnostics.push('style-tint-unavailable');
    return finish();
  }

  decision = 'eligible';
  selectedBackend = provider.backend;
  selectedProfile = provider.profile;
  effectiveMotion = motion;
  return finish();
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function parseAlpha(token: string | undefined): number | null {
  if (token === undefined) return 1;
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const pct = Number(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clamp01(pct / 100) : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? clamp01(num) : null;
}

function parseRgbChannel(token: string): number | null {
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clamp01(pct / 100) : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? clamp01(num / 255) : null;
}

function linearToSrgb(channel: number): number | null {
  if (!Number.isFinite(channel) || channel < -0.0005 || channel > 1.0005) return null;
  const clamped = clamp01(channel);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function oklchToRgba(lToken: string, cToken: string, hToken: string, aToken?: string): Rgba | null {
  const alpha = parseAlpha(aToken);
  if (alpha === null || alpha < 0.999) return null;
  const lRaw = lToken.endsWith('%') ? Number(lToken.slice(0, -1)) / 100 : Number(lToken);
  const cRaw = cToken.endsWith('%') ? (Number(cToken.slice(0, -1)) / 100) * 0.4 : Number(cToken);
  let hDeg: number;
  if (hToken === 'none') hDeg = 0;
  else if (hToken.endsWith('deg')) hDeg = Number(hToken.slice(0, -3));
  else if (hToken.endsWith('rad')) hDeg = (Number(hToken.slice(0, -3)) * 180) / Math.PI;
  else if (hToken.endsWith('grad')) hDeg = Number(hToken.slice(0, -4)) * 0.9;
  else if (hToken.endsWith('turn')) hDeg = Number(hToken.slice(0, -4)) * 360;
  else hDeg = Number(hToken);
  if (![lRaw, cRaw, hDeg].every(Number.isFinite)) return null;
  const rad = (hDeg * Math.PI) / 180;
  const a = cRaw * Math.cos(rad);
  const b = cRaw * Math.sin(rad);
  const l_ = lRaw + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = lRaw - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = lRaw - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  if (r === null || g === null || bl === null) return null;
  return [r, g, bl, 1];
}

export function parseOpaqueCssColor(raw: string): Rgba | null {
  const text = raw.trim().toLowerCase();
  if (!text || text === 'transparent' || text === 'none') return null;

  const rgbMatch = /^rgba?\(([^)]+)\)$/.exec(text);
  if (rgbMatch) {
    const body = rgbMatch[1]!.trim();
    const [colorPart, alphaPart] = body.split('/').map((s) => s.trim());
    const channels = colorPart!.includes(',')
      ? colorPart!.split(',').map((s) => s.trim())
      : colorPart!.split(/\s+/).filter(Boolean);
    if (channels.length === 4 && alphaPart === undefined) {
      const alpha = parseAlpha(channels[3]);
      if (alpha === null || alpha < 0.999) return null;
    } else if (channels.length === 3) {
      const alpha = parseAlpha(alphaPart);
      if (alpha === null || alpha < 0.999) return null;
    } else {
      return null;
    }
    const r = parseRgbChannel(channels[0]!);
    const g = parseRgbChannel(channels[1]!);
    const b = parseRgbChannel(channels[2]!);
    if (r === null || g === null || b === null) return null;
    return [r, g, b, 1];
  }

  const srgbMatch = /^color\(\s*srgb\s+([^)]+)\)$/.exec(text);
  if (srgbMatch) {
    const [colorPart, alphaPart] = srgbMatch[1]!.split('/').map((s) => s.trim());
    const alpha = parseAlpha(alphaPart);
    if (alpha === null || alpha < 0.999) return null;
    const parts = colorPart!.split(/\s+/).filter(Boolean);
    if (parts.length !== 3) return null;
    const nums = parts.map((p) => (p.endsWith('%') ? Number(p.slice(0, -1)) / 100 : Number(p)));
    if (nums.some((n) => !Number.isFinite(n) || n < -0.0005 || n > 1.0005)) return null;
    return [clamp01(nums[0]!), clamp01(nums[1]!), clamp01(nums[2]!), 1];
  }

  const oklchMatch = /^oklch\(([^)]+)\)$/.exec(text);
  if (oklchMatch) {
    const [colorPart, alphaPart] = oklchMatch[1]!.split('/').map((s) => s.trim());
    const parts = colorPart!.split(/\s+/).filter(Boolean);
    if (parts.length !== 3) return null;
    return oklchToRgba(parts[0]!, parts[1]!, parts[2]!, alphaPart);
  }

  return null;
}

function isAxisAlignedTransform(transform: string): boolean {
  const value = transform.trim();
  if (!value || value === 'none') return true;
  const m2 = /^matrix\(([^)]+)\)$/.exec(value);
  if (m2) {
    const nums = m2[1]!.split(',').map((s) => Number(s.trim()));
    return (
      nums.length === 6 &&
      nums.every(Number.isFinite) &&
      Math.abs(nums[1]!) < 1e-6 &&
      Math.abs(nums[2]!) < 1e-6 &&
      nums[0]! !== 0 &&
      nums[3]! !== 0
    );
  }
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(value);
  if (m3) {
    const nums = m3[1]!.split(',').map((s) => Number(s.trim()));
    if (nums.length !== 16 || nums.some((n) => !Number.isFinite(n))) return false;
    return (
      Math.abs(nums[1]!) < 1e-6 &&
      Math.abs(nums[2]!) < 1e-6 &&
      Math.abs(nums[3]!) < 1e-6 &&
      Math.abs(nums[4]!) < 1e-6 &&
      Math.abs(nums[6]!) < 1e-6 &&
      Math.abs(nums[7]!) < 1e-6 &&
      Math.abs(nums[8]!) < 1e-6 &&
      Math.abs(nums[9]!) < 1e-6 &&
      Math.abs(nums[11]!) < 1e-6 &&
      nums[0]! !== 0 &&
      nums[5]! !== 0 &&
      nums[10]! !== 0 &&
      nums[15]! !== 0
    );
  }
  return false;
}

function readPreferences(
  source: WebPreferenceSource | undefined
): MaterialPolicyInput['preferences'] {
  const get = <K extends PreferenceKey>(key: K) =>
    source ? normalizePreference(key, source.get(key)) : ('unknown' as const);
  return {
    reducedTransparency: get('preference.reducedTransparency'),
    reducedMotion: get('preference.reducedMotion'),
    contrast: get('preference.contrast'),
    forcedColors: get('preference.forcedColors'),
  };
}

function readSourceFacts(
  provider: MaterialHostProvider | undefined,
  slot: MaterialSlot,
  root: HTMLElement
): MaterialSourceFacts | null {
  if (!provider) return null;
  if (typeof provider.sourceFacts === 'function') {
    try {
      return provider.sourceFacts(slot.source, root);
    } catch {
      return null;
    }
  }
  const kind = provider.facts?.sourceKind;
  if (!kind || kind !== slot.source.kind || slot.source.kind === 'owned-scene') {
    return null;
  }
  return {
    kind,
    current: root.isConnected,
    sameScope: true,
    excludesOwnOutput: true,
  };
}

function sameSample(a: MaterialSample | undefined, b: MaterialSample): boolean {
  return (
    !!a &&
    a.generation === b.generation &&
    a.revision === b.revision &&
    a.decision === b.decision &&
    a.requestedIntent.kind === b.requestedIntent.kind &&
    (a.requestedIntent.kind === 'none' ||
      (b.requestedIntent.kind === 'some' && a.requestedIntent.value === b.requestedIntent.value)) &&
    a.selectedBackend.kind === b.selectedBackend.kind &&
    (a.selectedBackend.kind === 'none' ||
      (b.selectedBackend.kind === 'some' && a.selectedBackend.value === b.selectedBackend.value)) &&
    a.selectedProfile.kind === b.selectedProfile.kind &&
    (a.selectedProfile.kind === 'none' ||
      (b.selectedProfile.kind === 'some' && a.selectedProfile.value === b.selectedProfile.value)) &&
    a.effectiveMotion.kind === b.effectiveMotion.kind &&
    (a.effectiveMotion.kind === 'none' ||
      (b.effectiveMotion.kind === 'some' && a.effectiveMotion.value === b.effectiveMotion.value)) &&
    a.diagnostics.length === b.diagnostics.length &&
    a.diagnostics.every((d, i) => d === b.diagnostics[i])
  );
}

interface SavedInlineStyle {
  readonly beforeValue: string;
  readonly beforePriority: string;
  readonly appliedValue: string;
  readonly appliedPriority: string;
}

/** Coordinates live preference/geometry/style policy resolution and host optical lease ownership. */
export class MaterialSurface {
  #root?: HTMLElement;
  #signal?: AbortSignal;
  #geometry?: ViewGeometry;
  #slot?: MaterialSlot;
  #readCandidates?: () => readonly MaterialCandidate[];
  #report?: (sample: MaterialSample) => void;
  #preferenceSource?: WebPreferenceSource;
  #provider?: MaterialHostProvider;
  #activeProvider?: MaterialHostProvider;
  #prefUnsub?: () => void;
  #providerUnsub?: () => void;
  #frame?: LayoutFrame;
  #lastSample?: MaterialSample;
  #reservedBg?: SavedInlineStyle;
  #providerInline = new Map<string, SavedInlineStyle>();

  attach(
    geometry: ViewGeometry,
    root: HTMLElement,
    signal: AbortSignal,
    slot: MaterialSlot,
    readCandidates: () => readonly MaterialCandidate[],
    report?: (sample: MaterialSample) => void,
    preferenceSource?: WebPreferenceSource,
    provider?: MaterialHostProvider
  ): void {
    this.#teardown();
    if (signal.aborted) return;
    this.#geometry = geometry;
    this.#root = root;
    this.#signal = signal;
    this.#slot = validateSlot(slot) ?? slot;
    this.#readCandidates = readCandidates;
    this.#report = report;
    this.#preferenceSource = preferenceSource;
    this.#provider = provider;
    signal.addEventListener('abort', this.#onAbort, { once: true });
    this.#bindPreferences();
    this.#bindProvider();
    geometry.listen(signal, (frame) => {
      this.#frame = frame;
      this.#sync();
    });
    const current = geometry.current();
    if (current) {
      this.#frame = current;
      this.#sync();
    }
  }

  update(preferenceSource?: WebPreferenceSource, provider?: MaterialHostProvider): void {
    const prefChanged = !Object.is(preferenceSource, this.#preferenceSource);
    const providerChanged = !Object.is(provider, this.#provider);
    if (!prefChanged && !providerChanged) return;
    if (prefChanged) {
      this.#preferenceSource = preferenceSource;
      this.#bindPreferences();
    }
    if (providerChanged) {
      this.#provider = provider;
      this.#bindProvider();
    }
    this.#sync();
  }

  readonly #onAbort = () => {
    this.#teardown();
  };

  #bindPreferences(): void {
    this.#prefUnsub?.();
    this.#prefUnsub = undefined;
    if (!this.#root || !this.#signal || this.#signal.aborted) return;
    const source =
      this.#preferenceSource ??
      createDefaultWebPreferenceSource(undefined, this.#root.ownerDocument);
    if (source) {
      this.#prefUnsub = source.subscribe(PREFERENCE_KEYS, () => this.#sync(), this.#signal);
    }
  }

  #bindProvider(): void {
    this.#providerUnsub?.();
    this.#providerUnsub = undefined;
    if (!this.#signal || this.#signal.aborted) return;
    if (typeof this.#provider?.subscribe === 'function') {
      try {
        this.#providerUnsub = this.#provider.subscribe(() => this.#sync(), this.#signal);
      } catch {
        this.#providerUnsub = undefined;
      }
    }
  }

  #activePreferenceSource(): WebPreferenceSource | undefined {
    if (!this.#root) return this.#preferenceSource;
    return (
      this.#preferenceSource ??
      createDefaultWebPreferenceSource(undefined, this.#root.ownerDocument)
    );
  }

  #inlinePair(root: HTMLElement, prop: string): [string, string] {
    return [root.style.getPropertyValue(prop), root.style.getPropertyPriority(prop)];
  }

  #restoreEntry(root: HTMLElement, prop: string, saved: SavedInlineStyle): void {
    const [curVal, curPri] = this.#inlinePair(root, prop);
    if (curVal === saved.appliedValue && curPri === saved.appliedPriority) {
      if (saved.beforeValue) root.style.setProperty(prop, saved.beforeValue, saved.beforePriority);
      else root.style.removeProperty(prop);
    }
  }

  #restoreBackground(root: HTMLElement): void {
    if (!this.#reservedBg) return;
    this.#restoreEntry(root, 'background-color', this.#reservedBg);
    this.#reservedBg = undefined;
  }

  #suspendOwnedInline(root: HTMLElement): Map<string, [string, string]> {
    const suspended = new Map<string, [string, string]>();
    if (this.#reservedBg) this.#restoreBackground(root);
    for (const [prop, saved] of this.#providerInline) {
      const [curVal, curPri] = this.#inlinePair(root, prop);
      if (curVal === saved.appliedValue && curPri === saved.appliedPriority) {
        suspended.set(prop, [curVal, curPri]);
        if (saved.beforeValue)
          root.style.setProperty(prop, saved.beforeValue, saved.beforePriority);
        else root.style.removeProperty(prop);
      }
    }
    return suspended;
  }

  #reapplySuspendedInline(root: HTMLElement, suspended: Map<string, [string, string]>): void {
    for (const [prop, [val, pri]] of suspended) {
      if (val) root.style.setProperty(prop, val, pri);
      else root.style.removeProperty(prop);
    }
  }

  #reserveTransparentBackground(root: HTMLElement): void {
    const [curVal, curPri] = this.#inlinePair(root, 'background-color');
    const beforeValue =
      this.#reservedBg &&
      curVal === this.#reservedBg.appliedValue &&
      curPri === this.#reservedBg.appliedPriority
        ? this.#reservedBg.beforeValue
        : curVal;
    const beforePriority =
      this.#reservedBg &&
      curVal === this.#reservedBg.appliedValue &&
      curPri === this.#reservedBg.appliedPriority
        ? this.#reservedBg.beforePriority
        : curPri;
    if (curVal !== 'transparent' || curPri !== '') {
      root.style.setProperty('background-color', 'transparent');
    }
    const [appliedValue, appliedPriority] = this.#inlinePair(root, 'background-color');
    this.#reservedBg = { beforeValue, beforePriority, appliedValue, appliedPriority };
  }

  #safeRelease(provider: MaterialHostProvider | undefined, root: HTMLElement): void {
    if (!provider) return;
    try {
      provider.release(root);
    } catch {
      // Provider release failure must not leave background reservation stuck.
    }
  }

  #releaseLease(root: HTMLElement): void {
    this.#restoreBackground(root);
    this.#providerInline.clear();
    if (this.#activeProvider) {
      const old = this.#activeProvider;
      this.#activeProvider = undefined;
      this.#safeRelease(old, root);
    }
  }

  #sync(): void {
    if (
      !this.#root ||
      !this.#signal ||
      this.#signal.aborted ||
      !this.#geometry ||
      !this.#slot ||
      !this.#readCandidates
    )
      return;
    const frame = this.#geometry.current() ?? this.#frame;
    if (!frame) return;
    const root = this.#root;

    // Suspend our background-color reservation and any provider-written inline paint
    // before reading getComputedStyle so the real style-rule opaque fallback is measured.
    const suspended = this.#suspendOwnedInline(root);

    let candidates: readonly MaterialCandidate[] = [];
    let readFailed = false;
    try {
      candidates = this.#readCandidates();
    } catch {
      readFailed = true;
    }

    const view = root.ownerDocument.defaultView;
    const css = root.isConnected && view ? view.getComputedStyle(root) : null;
    const hidden = !css || css.display === 'none' || css.visibility === 'hidden';
    const fill = css ? parseOpaqueCssColor(css.backgroundColor) : null;
    const foreground = css ? parseOpaqueCssColor(css.color) : null;
    const competingPaint: Array<'background-image' | 'backdrop'> = [];
    if (css) {
      const bgImg = css.backgroundImage?.trim().toLowerCase() ?? 'none';
      if (bgImg && bgImg !== 'none') competingPaint.push('background-image');
      const bd = (css.backdropFilter || css.getPropertyValue('-webkit-backdrop-filter') || 'none')
        .trim()
        .toLowerCase();
      if (bd && bd !== 'none') competingPaint.push('backdrop');
    }
    const rawRadius = css ? parseFloat(css.borderTopLeftRadius || '0') : Number.NaN;
    const radius = Number.isFinite(rawRadius) && rawRadius >= 0 ? rawRadius : -1;
    const rawDpr = view?.devicePixelRatio ?? 1;
    const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
    const axisAligned = css ? isAxisAlignedTransform(css.transform || 'none') : false;

    const preferences = readPreferences(this.#activePreferenceSource());
    const provider = this.#provider;
    let providerFacts: MaterialProviderFacts | null = null;
    if (provider) {
      try {
        providerFacts = provider.facts;
      } catch {
        providerFacts = null;
      }
    }
    const sourceFacts = readSourceFacts(provider, this.#slot, root);
    let paintReservation: 'ready' | 'unavailable' | undefined;
    if (this.#slot.paintReservation === 'required') {
      try {
        paintReservation =
          typeof provider?.paintReservation === 'function'
            ? provider.paintReservation(root)
            : 'unavailable';
      } catch {
        paintReservation = 'unavailable';
      }
    }

    const geometry = {
      width: frame.measurable && !hidden ? frame.bounds.width : 0,
      height: frame.measurable && !hidden ? frame.bounds.height : 0,
      radius,
      dpr,
      axisAligned,
    } as const;

    let result = resolveMaterialPolicy({
      slot: this.#slot,
      candidates: readFailed ? [] : candidates,
      finalStyle: {
        provenance: root.isConnected && css ? 'post-patch-complete' : 'unknown',
        fill,
        foreground,
        competingPaint,
      },
      geometry,
      preferences,
      source: sourceFacts,
      provider: providerFacts,
      ...(paintReservation ? { paintReservation } : {}),
    });

    if (result.decision === 'eligible' && provider && result.fallback) {
      if (this.#activeProvider && this.#activeProvider !== provider) {
        this.#reapplySuspendedInline(root, suspended);
        this.#releaseLease(root);
      } else {
        this.#reapplySuspendedInline(root, suspended);
      }
      this.#reserveTransparentBackground(root);
      const beforeCommit = new Map<string, [string, string]>();
      for (const prop of MONITORED_PAINT_PROPS)
        beforeCommit.set(prop, this.#inlinePair(root, prop));
      const candidate = validateCandidate(candidates[0])!;
      try {
        this.#activeProvider = provider;
        provider.commit({
          root,
          generation: frame.generation,
          revision: frame.revision,
          slot: this.#slot,
          candidate,
          policy: result,
          fallback: result.fallback,
          geometry,
          preferences,
        });
        const nextOwned = new Map<string, SavedInlineStyle>();
        for (const prop of MONITORED_PAINT_PROPS) {
          const [beforeValue, beforePriority] = beforeCommit.get(prop)!;
          const [appliedValue, appliedPriority] = this.#inlinePair(root, prop);
          if (appliedValue !== beforeValue || appliedPriority !== beforePriority) {
            const prev = this.#providerInline.get(prop);
            nextOwned.set(prop, {
              beforeValue: prev ? prev.beforeValue : beforeValue,
              beforePriority: prev ? prev.beforePriority : beforePriority,
              appliedValue,
              appliedPriority,
            });
          } else {
            const prev = this.#providerInline.get(prop);
            if (
              prev &&
              appliedValue === prev.appliedValue &&
              appliedPriority === prev.appliedPriority
            ) {
              nextOwned.set(prop, prev);
            }
          }
        }
        this.#providerInline = nextOwned;
      } catch {
        this.#releaseLease(root);
        result = Object.freeze({
          ...result,
          decision: 'opaque-fallback' as const,
          selectedBackend: null,
          selectedProfile: null,
          effectiveMotion: null,
          diagnostics: Object.freeze([...result.diagnostics, 'provider-commit-failed']),
        });
      }
    } else {
      this.#reapplySuspendedInline(root, suspended);
      this.#releaseLease(root);
    }

    const sample: MaterialSample = Object.freeze({
      generation: frame.generation,
      revision: frame.revision,
      decision: result.decision,
      requestedIntent: option(result.requestedIntent),
      selectedBackend: option(result.selectedBackend),
      selectedProfile: option(result.selectedProfile),
      effectiveMotion: option(result.effectiveMotion),
      diagnostics: result.diagnostics,
    });

    if (!sameSample(this.#lastSample, sample)) {
      this.#lastSample = sample;
      this.#report?.(sample);
    }
  }

  #teardown(): void {
    this.#signal?.removeEventListener('abort', this.#onAbort);
    this.#prefUnsub?.();
    this.#prefUnsub = undefined;
    this.#providerUnsub?.();
    this.#providerUnsub = undefined;
    if (this.#root) this.#releaseLease(this.#root);
    this.#root = undefined;
    this.#signal = undefined;
    this.#geometry = undefined;
    this.#slot = undefined;
    this.#readCandidates = undefined;
    this.#report = undefined;
    this.#frame = undefined;
    this.#lastSample = undefined;
  }
}
