import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialCandidate,
  type MaterialIntent,
  type MaterialSlot,
} from '@proto.ui/core';

type GlassVariant = NonNullable<Extract<MaterialCandidate, { intent: 'liquid-glass' }>['variant']>;
export type Rgba = readonly [number, number, number, 1];
export type MaterialBackend = 'self-optical' | 'system-native' | 'browser-compositor';
export type MaterialDecision = 'removed' | 'unavailable' | 'opaque-fallback' | 'eligible';
export type MaterialMotion = 'static' | 'press';
export type MaterialSourceFacts = Readonly<{
  kind: MaterialSlot['source']['kind'];
  slot?: string;
  current: boolean;
  sameScope: boolean;
  excludesOwnOutput: boolean;
}>;

/** Trusted host facts, never candidate fields. Eligibility is NOT a paint receipt. */
export type MaterialProviderFacts = Readonly<{
  backend: MaterialBackend;
  profile: string;
  ready: boolean;
  /** Why the provider is not ready, as a code that names what is missing. */
  refusal?: string;
  sourceKind: MaterialSlot['source']['kind'];
  staticSupported: boolean;
  pressDeformationSupported: boolean;
  /** Whether the style fill can fade over the glass. Absent means that the two switch at once. */
  fadeSupported?: boolean;
  variants: readonly GlassVariant[];
  styleTintVariants?: readonly GlassVariant[];
  tones: readonly ('system' | 'light' | 'dark')[];
  maxSurfacePixels: number;
  /** Whether glass and content turn together, in the same frame. Absent means that they hold. */
  contentFollowsGlass?: boolean;
  /**
   * States that every admitted paint meets C-FEEDBACK-MATERIAL-0001-LEGIBILITY. No provider may state
   * it before that bound has a number.
   */
  meetsLegibility?: boolean;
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
    reducedTransparency: 'no-preference' | 'reduce' | 'unknown';
    reducedMotion: 'no-preference' | 'reduce' | 'unknown';
    contrast: 'no-preference' | 'more' | 'less' | 'custom' | 'unknown';
    forcedColors: 'none' | 'active' | 'unknown';
    /** Stated by a host that cannot report the transparency preference; never inferred from `unknown`. */
    transparencyUnreportable?: boolean;
    /** The same statement for contrast. Only GPUI makes it; every engine of the Web reports contrast. */
    contrastUnreportable?: boolean;
  }>;
  source: MaterialSourceFacts | null;
  provider: MaterialProviderFacts | null;
  /** Exact-target host lease fact. Absence never means a zero footprint. */
  paintReservation?: 'ready' | 'unavailable';
}>;

export type MaterialPolicyResult = Readonly<{
  decision: MaterialDecision;
  requestedIntent: MaterialIntent | null;
  requestedSource: MaterialSlot['source'] | null;
  selectedBackend: MaterialBackend | null;
  selectedProfile: string | null;
  effectiveMotion: MaterialMotion | null;
  fallback: Readonly<{ fill: Rgba; foreground: Rgba }> | null;
  preserveStyle: boolean;
  diagnostics: readonly string[];
  overrides: readonly ('reduced-motion' | 'unknown-motion')[];
}>;

export function isOpaqueRgba(value: unknown): value is Rgba {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value[3] === 1 &&
    [0, 1, 2, 3].every(
      (i) => Object.hasOwn(value, i) && Number.isFinite(value[i]) && value[i] >= 0 && value[i] <= 1
    )
  );
}

// Treat the optional capability as data, not executable provider code. A malformed
// announcement cannot leave a previous optical paint in place by throwing. This
// check is deliberately never consulted for an untinted candidate.
function supportsStyleTint(provider: MaterialProviderFacts, variant: GlassVariant): boolean {
  try {
    const fact = Object.getOwnPropertyDescriptor(provider, 'styleTintVariants');
    if (!fact?.enumerable || !('value' in fact) || !Array.isArray(fact.value)) return false;
    const variants: unknown[] = fact.value;
    if (Object.getPrototypeOf(variants) !== Array.prototype) return false;
    const length = Object.getOwnPropertyDescriptor(variants, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0) return false;
    const keys = Reflect.ownKeys(variants);
    if (keys.length !== length + 1) return false;
    let supported = false;
    for (let index = 0; index < length; index++) {
      const entry = Object.getOwnPropertyDescriptor(variants, index);
      if (
        !entry?.enumerable ||
        !('value' in entry) ||
        !['regular', 'clear', 'lens'].includes(entry.value as string)
      )
        return false;
      if (entry.value === variant) supported = true;
    }
    return supported;
  } catch {
    return false;
  }
}

/** Pure policy only: no resource acquisition, computed CSS, input or host paint. */
export function resolveMaterialPolicy(input: MaterialPolicyInput): MaterialPolicyResult {
  const result = {
    decision: 'removed',
    requestedIntent: null,
    requestedSource: null,
    selectedBackend: null,
    selectedProfile: null,
    effectiveMotion: null,
    fallback: null,
    preserveStyle: true,
    diagnostics: [],
    overrides: [],
  } as {
    -readonly [K in keyof MaterialPolicyResult]: K extends 'diagnostics'
      ? string[]
      : K extends 'overrides'
        ? Array<'reduced-motion' | 'unknown-motion'>
        : MaterialPolicyResult[K];
  };
  const finish = (): MaterialPolicyResult => {
    Object.freeze(result.diagnostics);
    Object.freeze(result.overrides);
    return Object.freeze(result);
  };
  if (input.slot === null) return finish();
  result.decision = 'unavailable';
  let slot: MaterialSlot;
  try {
    slot = snapshotMaterialSlot(input.slot);
  } catch {
    result.diagnostics.push('invalid-material-slot');
    return finish();
  }
  result.requestedSource = slot.source;
  let candidate: MaterialCandidate | null = null;
  const candidates = input.candidates;
  if (!Array.isArray(candidates) || candidates.length !== 1) {
    result.diagnostics.push(
      Array.isArray(candidates) && candidates.length === 0
        ? 'no-active-material-candidate'
        : 'material-candidate-conflict'
    );
  } else {
    try {
      candidate = snapshotMaterialCandidate(candidates[0]);
      result.requestedIntent = candidate.intent;
    } catch {
      result.diagnostics.push('invalid-material-candidate');
    }
  }
  const style = input.finalStyle;
  if (
    style.provenance !== 'post-patch-complete' ||
    !isOpaqueRgba(style.fill) ||
    !isOpaqueRgba(style.foreground) ||
    !Array.isArray(style.competingPaint) ||
    style.competingPaint.length !== 0
  ) {
    result.diagnostics.push('unresolved-owned-opaque-fallback');
    return finish();
  }
  result.fallback = Object.freeze({
    fill: Object.freeze([...style.fill]) as Rgba,
    foreground: Object.freeze([...style.foreground]) as Rgba,
  });
  result.preserveStyle = false;
  result.decision = 'opaque-fallback';
  if (!candidate || result.diagnostics.length) return finish();
  const preferences = input.preferences;
  const transparencyUnreportable =
    preferences.reducedTransparency === 'unknown' && preferences.transparencyUnreportable === true;
  const contrastUnreportable =
    preferences.contrast === 'unknown' && preferences.contrastUnreportable === true;
  if (
    (preferences.reducedTransparency !== 'no-preference' && !transparencyUnreportable) ||
    preferences.forcedColors !== 'none' ||
    (preferences.contrast !== 'no-preference' && !contrastUnreportable)
  ) {
    result.diagnostics.push('transparency-or-contrast-override');
    return finish();
  }
  const motionLimited = preferences.reducedMotion !== 'no-preference';
  if (motionLimited)
    result.overrides.push(
      preferences.reducedMotion === 'reduce' ? 'reduced-motion' : 'unknown-motion'
    );
  const source = input.source;
  if (
    !source ||
    source.current !== true ||
    source.sameScope !== true ||
    source.excludesOwnOutput !== true ||
    source.kind !== slot.source.kind ||
    (slot.source.kind === 'owned-scene' && source.slot !== slot.source.slot)
  ) {
    result.diagnostics.push('source-lease-unavailable-or-mismatched');
    return finish();
  }
  const provider = input.provider;
  if (
    !provider ||
    provider.ready !== true ||
    !provider.profile ||
    provider.sourceKind !== source.kind
  ) {
    result.diagnostics.push(provider?.refusal || 'provider-unavailable-or-mismatched');
    return finish();
  }
  const compatible =
    candidate.intent === 'liquid-glass'
      ? provider.backend === 'self-optical'
      : provider.backend === 'system-native' ||
        (provider.backend === 'browser-compositor' && source.kind === 'in-app-backdrop');
  if (!compatible) {
    result.diagnostics.push('intent-backend-mismatch');
    return finish();
  }
  const wantsPress = candidate.intent === 'liquid-glass' && !!candidate.deformation;
  const wantsMotion = wantsPress && !motionLimited;
  // Glass at rest is the honest picture of a press that the provider cannot deform.
  const pressMissing = wantsMotion && provider.pressDeformationSupported !== true;
  const effectiveMotion = wantsMotion && !pressMissing ? 'press' : 'static';
  if (effectiveMotion === 'static' && provider.staticSupported !== true) {
    result.diagnostics.push(
      pressMissing ? 'press-deformation-unavailable' : 'static-material-unavailable'
    );
    return finish();
  }
  if (
    candidate.intent === 'liquid-glass'
      ? !provider.variants.includes(candidate.variant ?? 'regular')
      : !provider.tones.includes(candidate.tone ?? 'system')
  ) {
    result.diagnostics.push('material-parameters-unavailable');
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
    result.diagnostics.push('geometry-or-provider-budget-unavailable');
    return finish();
  }
  if (slot.paintReservation === 'required' && input.paintReservation !== 'ready') {
    result.diagnostics.push('paint-reservation-unavailable');
    return finish();
  }
  if (
    candidate.intent === 'liquid-glass' &&
    candidate.tint === 'style-fill' &&
    !supportsStyleTint(provider, candidate.variant ?? 'regular')
  ) {
    result.diagnostics.push('style-tint-unavailable');
    return finish();
  }
  if (transparencyUnreportable || contrastUnreportable) {
    if (provider.meetsLegibility !== true) {
      result.diagnostics.push('legibility-unproven');
      return finish();
    }
    if (transparencyUnreportable) result.diagnostics.push('transparency-preference-unknown');
    if (contrastUnreportable) result.diagnostics.push('contrast-preference-unknown');
  }
  if (pressMissing) result.diagnostics.push('press-held');
  if (candidate.intent === 'liquid-glass' && candidate.fade && provider.fadeSupported !== true)
    result.diagnostics.push('fade-unavailable');
  if (
    slot.content === 'follows-glass' &&
    candidate.intent === 'liquid-glass' &&
    (candidate.variant ?? 'regular') === 'regular' &&
    (candidate.tint !== undefined || provider.contentFollowsGlass !== true)
  ) {
    // Still glass, in the appearance of the scheme. Whether tinted glass turns is not measured.
    result.diagnostics.push('appearance-held');
  }
  result.decision = 'eligible';
  result.selectedBackend = provider.backend;
  result.selectedProfile = provider.profile;
  result.effectiveMotion = effectiveMotion;
  return finish();
}
