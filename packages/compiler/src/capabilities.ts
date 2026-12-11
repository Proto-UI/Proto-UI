/** Portable capability declarations and the exact option slices implemented by each target. */
import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialSlot as PortableMaterialSlot,
} from '@proto.ui/core';
import type { CapabilityUse, MaterialSlot, ProtoTarget, SvgTag, ValueType } from './ir.ts';

export type CapabilityInputKind =
  | 'bool'
  | 'number'
  | 'text'
  | 'text-list'
  | 'optional-text'
  | 'tokens';
export type PreferenceKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors';
export const PREFERENCE_KEYS: readonly PreferenceKey[] = [
  'preference.reducedMotion',
  'preference.reducedTransparency',
  'preference.contrast',
  'preference.forcedColors',
];

export interface CapabilityTargetBinding {
  reservedProps?: readonly string[];
  needsSyncRecord?: boolean;
  /** Omitted constraints admit the portable declaration; explicit lists bound a host slice. */
  inputs?: readonly string[];
  modes?: readonly string[];
  policies?: Readonly<Record<string, readonly string[]>>;
  metadata?: readonly string[];
  metadataValues?: Readonly<Record<string, readonly (string | boolean)[]>>;
  callback?: 'declared' | 'none' | 'nullary';
}

type CapabilityMetadataShape = 'text' | 'bool' | 'record' | 'list' | readonly (string | boolean)[];

interface CapabilityDeclaration {
  category: 'presentation' | 'native' | 'trait' | 'anatomy' | 'rule';
  modes?: readonly string[];
  inputs: Readonly<Record<string, CapabilityInputKind>>;
  required?: readonly string[];
  /** An optional group must be supplied together; a partial group has no portable meaning. */
  inputsTogether?: readonly (readonly string[])[];
  policies?: Readonly<Record<string, readonly string[]>>;
  callbackKey?: string;
  /** Extra authored options are normalized into the declared IR metadata keys. */
  sourceOptions?: readonly string[];
  modeOption?: string;
  metadata?: Readonly<Record<string, CapabilityMetadataShape>>;
  targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>>;
}

/** The four JavaScript-family hosts share one binding; React and Web Components may reserve further props. */
const jsHosts = (
  web: CapabilityTargetBinding,
  reactWc: CapabilityTargetBinding = web
): CapabilityDeclaration['targets'] => ({
  react: reactWc,
  vue3: web,
  vue2: web,
  'web-components': reactWc,
});

const CAPABILITY_ROWS = {
  overlay: {
    category: 'presentation',
    inputs: { open: 'bool', portal: 'bool', container: 'text' },
    required: ['open'],
    sourceOptions: ['family', 'trigger', 'anchor'],
    metadata: { regions: 'record' },
    targets: {
      ...jsHosts({}),
      gpui: { inputs: ['open', 'portal'], metadata: [] },
      flutter: { inputs: ['open'], metadata: [], callback: 'none' },
    },
  },
  positioning: {
    category: 'presentation',
    inputsTogether: [['x', 'y']],
    inputs: {
      x: 'number',
      y: 'number',
      sideOffset: 'number',
      alignOffset: 'number',
      avoidCollisions: 'bool',
      collisionPadding: 'number',
    },
    policies: {
      placement: ['top', 'right', 'bottom', 'left'],
      align: ['start', 'center', 'end'],
      strategy: ['fixed', 'absolute'],
    },
    callbackKey: 'onSample',
    targets: {
      ...jsHosts({}),
      gpui: { inputs: ['x', 'y'], policies: {}, callback: 'none' },
    },
  },
  boundary: {
    category: 'presentation',
    inputs: { closeOnEscape: 'bool', closeOnOutsidePress: 'bool', closeOnFocusOutside: 'bool' },
    callbackKey: 'onDismiss',
    targets: {
      ...jsHosts({}),
      gpui: { inputs: ['closeOnEscape'], callback: 'nullary' },
      flutter: { inputs: ['closeOnOutsidePress'] },
    },
  },
  focusScope: {
    category: 'presentation',
    inputs: { trap: 'bool', loop: 'bool' },
    policies: { entry: ['first', 'container', 'manual'], restore: ['trigger', 'previous', 'none'] },
    targets: { ...jsHosts({}), flutter: { inputs: [], policies: {}, callback: 'none' } },
  },
  geometry: {
    category: 'presentation',
    inputs: { revision: 'number', request: 'number' },
    required: ['revision'],
    modes: ['exact', 'at-least'],
    callbackKey: 'onSample',
    targets: jsHosts({}),
  },
  axis: {
    category: 'presentation',
    inputs: { reverse: 'bool', disabled: 'bool' },
    modes: ['horizontal', 'vertical', 'both'],
    callbackKey: 'onSample',
    targets: jsHosts({}),
  },
  scroll: {
    category: 'presentation',
    inputs: { preserveAnchor: 'bool', position: 'number' },
    modes: ['vertical', 'horizontal'],
    callbackKey: 'onSample',
    targets: { ...jsHosts({}), flutter: { inputs: [], callback: 'none' } },
  },
  window: {
    category: 'presentation',
    inputs: { keys: 'text-list', itemExtent: 'number', overscan: 'number', limit: 'number' },
    required: ['keys', 'itemExtent'],
    callbackKey: 'onSample',
    targets: jsHosts({}, { reservedProps: ['renderItem'] }),
  },
  presence: {
    category: 'presentation',
    inputs: { present: 'bool', duration: 'number' },
    required: ['present'],
    modes: ['transition', 'immediate'],
    callbackKey: 'onSample',
    targets: { ...jsHosts({}), flutter: { modes: ['transition'], callback: 'none' } },
  },
  material: {
    category: 'presentation',
    inputs: {},
    callbackKey: 'onSample',
    sourceOptions: ['source', 'paintReservation'],
    metadata: { material: 'record' },
    targets: jsHosts({ reservedProps: ['preferenceSource', 'materialProvider'] }),
  },
  'text-control': {
    category: 'native',
    inputs: {
      value: 'optional-text',
      defaultValue: 'text',
      disabled: 'bool',
      readOnly: 'bool',
      placeholder: 'text',
      maxLength: 'number',
      name: 'text',
    },
    modes: ['single', 'multiline'],
    modeOption: 'lineMode',
    callbackKey: 'onEdit',
    targets: {
      ...jsHosts({}),
      flutter: {
        inputs: ['value', 'defaultValue', 'disabled', 'readOnly', 'placeholder', 'maxLength'],
        callback: 'none',
      },
    },
  },
  'image-view': {
    category: 'native',
    inputs: { src: 'text', alt: 'text', decorative: 'bool', fit: 'text' },
    required: ['src'],
    callbackKey: 'onStatus',
    targets: { ...jsHosts({}), flutter: { callback: 'none' } },
  },
  'file-picker': {
    category: 'native',
    inputs: { accept: 'text', multiple: 'bool', disabled: 'bool' },
    callbackKey: 'onSelection',
    metadata: { reset: 'text' },
    targets: jsHosts({}),
  },
  focus: {
    category: 'trait',
    inputs: { disabled: 'bool' },
    metadata: { publish: 'text', command: 'text' },
    targets: {
      ...jsHosts({ needsSyncRecord: true }),
      gpui: { inputs: [], metadata: [], callback: 'none' },
      flutter: { callback: 'none' },
    },
  },
  accessible: {
    category: 'trait',
    inputs: { name: 'text', pressed: 'bool', disabled: 'bool' },
    callbackKey: 'activate',
    metadata: { role: 'text', nameFromContent: [true] },
    targets: {
      ...jsHosts({}),
      gpui: { inputs: ['name', 'disabled'], metadata: ['nameFromContent'], callback: 'none' },
      flutter: { metadataValues: { role: ['button'] } },
    },
  },
  trigger: {
    category: 'trait',
    inputs: {},
    targets: jsHosts({ reservedProps: ['puiTriggerParent'] }),
  },
  'control-label': {
    category: 'trait',
    inputs: {},
    callbackKey: 'activate',
    metadata: { kind: ['label'], naming: 'bool', activation: 'bool' },
    targets: jsHosts({ reservedProps: ['instanceAssociations'] }),
  },
  preferences: {
    category: 'trait',
    inputs: {},
    metadata: { publish: 'text', items: 'list' },
    targets: {
      ...jsHosts({ reservedProps: ['preferenceSource'] }),
      flutter: { callback: 'none' },
    },
  },
  anatomy: {
    category: 'anatomy',
    inputs: {},
    metadata: { family: 'text', role: 'text', subscriptions: 'list' },
    targets: jsHosts({ needsSyncRecord: true }),
  },
  'style-rule': {
    category: 'rule',
    inputs: { when: 'bool', style: 'tokens' },
    required: ['when', 'style'],
    targets: { ...jsHosts({}), gpui: {}, flutter: { callback: 'none' } },
  },
  'material-rule': {
    category: 'rule',
    inputs: { when: 'bool' },
    required: ['when'],
    metadata: { candidate: 'record' },
    targets: jsHosts({}),
  },
} satisfies Record<string, CapabilityDeclaration>;

/** The IR discriminator is derived from these declarations, not a second list of kinds. */
export type CapabilityKind = keyof typeof CAPABILITY_ROWS;

export interface CapabilitySpec extends CapabilityDeclaration {
  kind: CapabilityKind;
  singleton: boolean;
}

/** Rules and anatomy may appear several times on one component; every other capability at most once. */
export const CAPABILITY_REGISTRY: Readonly<Record<CapabilityKind, CapabilitySpec>> = Object.freeze(
  Object.fromEntries(
    Object.entries(CAPABILITY_ROWS).map(([kind, row]: [string, CapabilityDeclaration]) => [
      kind,
      {
        kind,
        singleton: row.category !== 'rule' && row.category !== 'anatomy',
        ...row,
      },
    ])
  ) as Record<CapabilityKind, CapabilitySpec>
);

export const capabilitySupported = (kind: CapabilityKind, target: ProtoTarget): boolean =>
  Boolean(CAPABILITY_REGISTRY[kind]?.targets[target]);

/** Portable input presence rules are shared by source recording and direct-IR validation. */
export function capabilityInputIssue(
  kind: CapabilityKind,
  supplied: ReadonlySet<string>
): string | undefined {
  const spec = CAPABILITY_REGISTRY[kind];
  for (const name of spec.required ?? [])
    if (!supplied.has(name)) return `${kind} requires input ${name}.`;
  for (const group of spec.inputsTogether ?? [])
    if (group.some((name) => supplied.has(name)) && !group.every((name) => supplied.has(name)))
      return `${kind} requires inputs ${group.join(', ')} together.`;
  return undefined;
}

/** Check portable metadata before applying any target's narrower supported slice. */
export function capabilityMetadataIssue(use: CapabilityUse): string | undefined {
  const metadata = use.meta;
  if (metadata === undefined) return;
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata))
    return `${use.kind} metadata must be an object.`;
  const shapes = CAPABILITY_REGISTRY[use.kind].metadata;
  for (const [key, value] of Object.entries(metadata)) {
    const shape = shapes && Object.hasOwn(shapes, key) ? shapes[key] : undefined;
    if (!shape) return `Unknown ${use.kind} metadata ${key}.`;
    if (value === undefined) continue;
    const valid =
      typeof shape !== 'string'
        ? shape.some((candidate) => candidate === value)
        : shape === 'text'
          ? typeof value === 'string' && value.length > 0
          : shape === 'bool'
            ? typeof value === 'boolean'
            : shape === 'list'
              ? Array.isArray(value)
              : value !== null && typeof value === 'object' && !Array.isArray(value);
    if (!valid) return `Invalid ${use.kind} metadata ${key}.`;
  }
  return undefined;
}

/** The middle end checks every supplied option against the selected host before emission. */
export function capabilityTargetIssue(
  use: CapabilityUse,
  target: ProtoTarget,
  callbackArity: number
): string | undefined {
  const binding = CAPABILITY_REGISTRY[use.kind]?.targets[target];
  if (!binding) return `${target} does not implement capability ${use.kind}.`;
  for (const input of use.inputs) {
    if (binding.inputs && !binding.inputs.includes(input.name))
      return `${target} does not implement ${use.kind} input ${input.name}.`;
  }
  if (use.mode && binding.modes && !binding.modes.includes(use.mode))
    return `${target} does not implement ${use.kind} mode ${use.mode}.`;
  for (const [name, value] of Object.entries(use.policies ?? {})) {
    if (binding.policies && !binding.policies[name]?.includes(value))
      return `${target} does not implement ${use.kind} policy ${name}=${value}.`;
  }
  for (const [name, value] of Object.entries(use.meta ?? {})) {
    if (value !== undefined && binding.metadata && !binding.metadata.includes(name))
      return `${target} does not implement ${use.kind} metadata ${name}.`;
    if (
      value !== undefined &&
      binding.metadataValues?.[name] &&
      !binding.metadataValues[name]!.some((candidate) => candidate === value)
    )
      return `${target} does not implement ${use.kind} metadata ${name}=${String(value)}.`;
  }
  if (use.callback) {
    if (binding.callback === 'none') return `${target} does not implement ${use.kind} callbacks.`;
    if (binding.callback === 'nullary' && callbackArity !== 0)
      return `${target} implements ${use.kind} callbacks without a payload only.`;
  }
  return undefined;
}

export const capabilityTag = (use: CapabilityUse): 'input' | 'textarea' | 'img' | undefined =>
  use.kind === 'image-view'
    ? 'img'
    : use.kind === 'text-control'
      ? use.mode === 'multiline'
        ? 'textarea'
        : 'input'
      : use.kind === 'file-picker'
        ? 'input'
        : undefined;

export const capabilityReservedProps = (
  caps: readonly CapabilityUse[],
  target: ProtoTarget
): string[] => [
  ...new Set(
    caps.flatMap((cap) => CAPABILITY_REGISTRY[cap.kind].targets[target]?.reservedProps ?? [])
  ),
];

export const SVG_REQUIRED: Readonly<Record<SvgTag, readonly string[]>> = {
  svg: ['viewBox'],
  g: [],
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  rect: ['width', 'height'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'],
};

const SVG_PAINT = new Set([
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'fillRule',
  'clipRule',
  'opacity',
  'transform',
]);
export const isSvgTag = (tag: string): tag is SvgTag => Object.hasOwn(SVG_REQUIRED, tag);

export function isSvgAttribute(tag: SvgTag, name: string, type: ValueType): boolean {
  const allowed =
    SVG_PAINT.has(name) ||
    SVG_REQUIRED[tag].includes(name) ||
    (tag === 'svg' && ['width', 'height', 'aria-hidden'].includes(name)) ||
    (tag === 'rect' && ['x', 'y', 'rx', 'ry'].includes(name));
  if (!allowed) return false;
  if (['viewBox', 'd', 'points', 'transform'].includes(name)) return type === 'text';
  if (tag === 'ellipse' && SVG_REQUIRED[tag].includes(name)) return type === 'number';
  return type === 'text' || type === 'number';
}

export const svgAttributeName = (name: string): string =>
  name === 'viewBox' ? name : name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);

/** The portable slot an authored `def.view.material()` stands for: shape and fallback are fixed by the 0.4 material contract. */
export const portableMaterialSlot = ({
  source = { kind: 'in-app-backdrop' },
  paintReservation,
}: MaterialSlot = {}): PortableMaterialSlot => ({
  version: 2,
  shape: { kind: 'rounded-rect', geometry: 'style' },
  source,
  fallback: { fill: 'style', foreground: 'style' },
  ...(paintReservation ? { paintReservation } : {}),
});

/**
 * Why a material slot or candidate is not portable, or undefined when it is. Core's snapshot is the one
 * definition of a valid material, so the producer and the IR validator ask it instead of restating its domains.
 */
export function materialError(what: 'slot' | 'candidate', value: unknown): string | undefined {
  try {
    if (what === 'slot') snapshotMaterialSlot(portableMaterialSlot(value as MaterialSlot));
    else snapshotMaterialCandidate(value);
  } catch (error) {
    return (error as Error).message;
  }
}
