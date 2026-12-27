/**
 * Portable Root Surface contract shared by Core authoring and the 0.4 compiler.
 *
 * Authoring declares the surface's layout policy and any concrete tag/content-model
 * requirement. Each target profile resolves that declaration to exactly one embodied
 * physical carrier: host, materialized, or declared(tag).
 */

export const ROOT_SURFACE_TARGETS = [
  'react',
  'vue3',
  'vue2',
  'web-components',
  'gpui',
  'flutter',
] as const;

export type RootSurfaceTarget = (typeof ROOT_SURFACE_TARGETS)[number];

export const ROOT_SURFACE_DOM_LAYOUTS = [
  'contents',
  'block',
  'inline',
  'inline-block',
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'table',
  'table-caption',
  'table-row',
  'table-row-group',
  'table-cell',
  'table-column',
  'table-column-group',
  'list-item',
] as const;

export const ROOT_SURFACE_NATIVE_LAYOUTS = [
  'boxless',
  'carrier-neutral',
  'box',
  'row',
  'cell',
  'item',
  'option',
] as const;

export const ROOT_SURFACE_LAYOUT_TOKENS = [
  ...ROOT_SURFACE_DOM_LAYOUTS,
  ...ROOT_SURFACE_NATIVE_LAYOUTS,
] as const;

export type RootSurfaceLayoutToken = (typeof ROOT_SURFACE_LAYOUT_TOKENS)[number];

export const ROOT_SURFACE_CONTENT_MODELS = [
  'table-row',
  'table-cell',
  'list-item',
  'select-option',
] as const;

export type RootSurfaceContentModel = (typeof ROOT_SURFACE_CONTENT_MODELS)[number];

/** The concrete, target-resolved taxonomy. Every member is embodied. */
export type RootSurfaceResolution =
  | Readonly<{ kind: 'host' }>
  | Readonly<{ kind: 'materialized' }>
  | Readonly<{ kind: 'declared'; tag: string }>;

export type RootSurfaceLayoutPolicy =
  | Readonly<{ kind: 'neutral' }>
  | Readonly<{
      kind: 'explicit';
      targets: Readonly<Partial<Record<RootSurfaceTarget, RootSurfaceLayoutToken>>>;
    }>;

/**
 * Explicit Root Surface metadata authored alongside a standalone Prototype.
 * `resolution` and `layout` are always present; declared tags are mapped through each
 * target profile and fail closed when no faithful mapping exists.
 */
export interface RootSurfaceContract {
  /** Explicit embodied resolution; no standalone transparent/shape-derived mode exists. */
  readonly resolution: RootSurfaceResolution;
  readonly layout: RootSurfaceLayoutPolicy;
  readonly contentModel?: RootSurfaceContentModel;
}

export const ROOT_SURFACE_DOM_TARGETS: readonly RootSurfaceTarget[] = [
  'react',
  'vue3',
  'vue2',
  'web-components',
];

export const ROOT_SURFACE_NATIVE_TARGETS: readonly RootSurfaceTarget[] = ['gpui', 'flutter'];

/** Carrier tags whose native content model or replaced-element behavior forbids contents. */
export const ROOT_SURFACE_NON_NEUTRAL_TAGS: ReadonlySet<string> = new Set([
  'button',
  'input',
  'textarea',
  'img',
  'select',
  'option',
  'table',
  'caption',
  'tbody',
  'thead',
  'tfoot',
  'tr',
  'td',
  'th',
  'ul',
  'ol',
  'li',
]);

export const ROOT_SURFACE_CONTENT_MODEL_TAGS: ReadonlySet<string> = new Set([
  'tr',
  'td',
  'th',
  'li',
  'option',
]);

const rootSurfaceTargets = new Set<string>(ROOT_SURFACE_TARGETS);
const domTargets = new Set<string>(ROOT_SURFACE_DOM_TARGETS);
const nativeLayouts = new Set<string>(ROOT_SURFACE_NATIVE_LAYOUTS);
const domLayouts = new Set<string>(ROOT_SURFACE_DOM_LAYOUTS);
const contentModels = new Set<string>(ROOT_SURFACE_CONTENT_MODELS);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) return true;
  // The compiler's static evaluator may materialize values in a separate VM realm.
  // Accept that realm's ordinary object prototype without accepting class instances.
  const ctor = Object.prototype.hasOwnProperty.call(proto, 'constructor')
    ? (proto as { constructor?: unknown }).constructor
    : undefined;
  return typeof ctor === 'function' && (ctor as { name?: unknown }).name === 'Object';
}

function unknownKey(
  value: Record<string, unknown>,
  allowed: readonly string[]
): string | undefined {
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowed.includes(key)) return String(key);
  }
  return undefined;
}

function layoutTokenIssue(target: RootSurfaceTarget, token: unknown): string | undefined {
  if (typeof token !== 'string') return `Root Surface layout for ${target} must be a string token.`;
  const valid = domTargets.has(target) ? domLayouts.has(token) : nativeLayouts.has(token);
  return valid
    ? undefined
    : `Root Surface layout token ${JSON.stringify(token)} is not valid for ${target}.`;
}

/** Return the first portable contract problem, or undefined when the declaration is well formed. */
export function rootSurfaceIssue(value: unknown): string | undefined {
  if (!isPlainRecord(value)) return 'Root Surface must be a plain object.';
  const unknown = unknownKey(value, ['resolution', 'layout', 'contentModel']);
  if (unknown) return `Root Surface has no option ${JSON.stringify(unknown)}.`;

  const { resolution, layout, contentModel } = value;
  if (!isPlainRecord(resolution)) return 'Root Surface resolution must be a plain object.';
  const resolutionUnknown = unknownKey(resolution, ['kind', 'tag']);
  if (resolutionUnknown)
    return `Root Surface resolution has no option ${JSON.stringify(resolutionUnknown)}.`;
  if (
    resolution.kind !== 'host' &&
    resolution.kind !== 'materialized' &&
    resolution.kind !== 'declared'
  )
    return 'Root Surface resolution kind must be host, materialized, or declared.';
  if (resolution.kind === 'declared') {
    if (typeof resolution.tag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(resolution.tag))
      return 'Declared Root Surface resolution requires a non-empty lowercase tag name.';
  } else if ('tag' in resolution) {
    return 'Only declared Root Surface resolution may specify a tag.';
  }
  if (
    contentModel !== undefined &&
    (typeof contentModel !== 'string' || !contentModels.has(contentModel))
  )
    return `Root Surface contentModel must be one of ${ROOT_SURFACE_CONTENT_MODELS.join(', ')}.`;
  if (!isPlainRecord(layout)) return 'Root Surface layout must be a plain object.';
  if (layout.kind === 'neutral') {
    const extra = unknownKey(layout, ['kind']);
    if (extra) return `Neutral Root Surface layout has no option ${JSON.stringify(extra)}.`;
  } else if (layout.kind === 'explicit') {
    const extra = unknownKey(layout, ['kind', 'targets']);
    if (extra) return `Explicit Root Surface layout has no option ${JSON.stringify(extra)}.`;
    const targets = layout.targets;
    if (targets !== undefined) {
      if (!isPlainRecord(targets)) return 'Root Surface layout targets must be a plain object.';
      const entries = Object.entries(targets);
      for (const [target, token] of entries) {
        if (!rootSurfaceTargets.has(target))
          return `Root Surface layout target ${JSON.stringify(target)} is not supported.`;
        const issue = layoutTokenIssue(target as RootSurfaceTarget, token);
        if (issue) return issue;
      }
      if (entries.length === 0 && resolution.kind !== 'declared')
        return 'Explicit Root Surface layout needs a target mapping or a declared tag.';
    } else if (resolution.kind !== 'declared') {
      return 'Explicit Root Surface layout needs a target mapping or a declared tag.';
    }
  } else {
    return 'Root Surface layout kind must be neutral or explicit.';
  }

  if (contentModel !== undefined && layout.kind === 'neutral')
    return 'A Root Surface with a contentModel cannot use the neutral layout default.';
  if (
    resolution.kind === 'declared' &&
    ROOT_SURFACE_NON_NEUTRAL_TAGS.has(resolution.tag as string) &&
    layout.kind === 'neutral'
  )
    return `Root Surface tag ${JSON.stringify(resolution.tag as string)} requires an explicit non-neutral layout policy.`;
  return undefined;
}

/** Runtime authoring normalizer: validate, copy, and freeze the portable declaration. */
export function normalizeRootSurfaceContract(value: unknown): RootSurfaceContract {
  const issue = rootSurfaceIssue(value);
  if (issue) throw new TypeError(`[RootSurface] ${issue}`);
  const source = value as Record<string, unknown>;
  const rawLayout = source.layout as Record<string, unknown>;
  const layout: RootSurfaceLayoutPolicy =
    rawLayout.kind === 'neutral'
      ? Object.freeze({ kind: 'neutral' as const })
      : Object.freeze({
          kind: 'explicit' as const,
          targets: Object.freeze({ ...(rawLayout.targets as Record<string, string> | undefined) }),
        });
  const rawResolution = source.resolution as Record<string, unknown>;
  const resolution: RootSurfaceResolution = Object.freeze(
    rawResolution.kind === 'declared'
      ? { kind: 'declared' as const, tag: rawResolution.tag as string }
      : { kind: rawResolution.kind as 'host' | 'materialized' }
  );
  return Object.freeze({
    resolution,
    layout,
    ...(source.contentModel === undefined
      ? {}
      : { contentModel: source.contentModel as RootSurfaceContentModel }),
  });
}

export function isNeutralRootSurfaceLayoutToken(
  target: RootSurfaceTarget,
  token: RootSurfaceLayoutToken
): boolean {
  return domTargets.has(target)
    ? token === 'contents'
    : token === 'boxless' || token === 'carrier-neutral';
}

export function isRootSurfaceDomTarget(target: RootSurfaceTarget): boolean {
  return domTargets.has(target);
}
