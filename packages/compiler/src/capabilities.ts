/** Capability declarations and kind-level availability for five targets and the Flutter probe. */
import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialSlot as PortableMaterialSlot,
} from '@proto.ui/core';
import type {
  CapabilityKind,
  CapabilityUse,
  MaterialSlot,
  ProtoTarget,
  SvgTag,
  ValueType,
} from './ir.ts';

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
}

export interface CapabilitySpec {
  kind: CapabilityKind;
  category: 'presentation' | 'native' | 'trait' | 'anatomy' | 'rule';
  singleton: boolean;
  modes?: readonly string[];
  inputs: Readonly<Record<string, CapabilityInputKind>>;
  required?: readonly string[];
  policies?: Readonly<Record<string, readonly string[]>>;
  callbackKey?: string;
  targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>>;
}

/** The four JavaScript-family hosts share one binding; React and Web Components may reserve further props. */
const jsHosts = (
  web: CapabilityTargetBinding,
  reactWc: CapabilityTargetBinding = web
): CapabilitySpec['targets'] => ({
  react: reactWc,
  vue3: web,
  vue2: web,
  'web-components': reactWc,
});

type CapabilityRow = Omit<CapabilitySpec, 'kind' | 'singleton' | 'targets'> &
  Partial<Pick<CapabilitySpec, 'targets'>>;

/** Native implementations additionally check the supplied options at the host boundary. */
const NATIVE_CAPABILITIES: Readonly<Record<'gpui' | 'flutter', readonly CapabilityKind[]>> = {
  gpui: ['focus', 'accessible', 'overlay', 'positioning', 'boundary', 'style-rule'],
  flutter: [
    'overlay',
    'positioning',
    'boundary',
    'focusScope',
    'scroll',
    'presence',
    'text-control',
    'image-view',
    'focus',
    'accessible',
    'preferences',
    'style-rule',
  ],
};

const CAPABILITY_ROWS = {
  overlay: {
    category: 'presentation',
    inputs: { open: 'bool', portal: 'bool', container: 'text' },
    required: ['open'],
  },
  positioning: {
    category: 'presentation',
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
  },
  boundary: {
    category: 'presentation',
    inputs: { closeOnEscape: 'bool', closeOnOutsidePress: 'bool', closeOnFocusOutside: 'bool' },
    callbackKey: 'onDismiss',
  },
  focusScope: {
    category: 'presentation',
    inputs: { trap: 'bool', loop: 'bool' },
    policies: { entry: ['first', 'container', 'manual'], restore: ['trigger', 'previous', 'none'] },
  },
  geometry: {
    category: 'presentation',
    inputs: { revision: 'number', request: 'number' },
    required: ['revision'],
    modes: ['exact', 'at-least'],
    callbackKey: 'onSample',
  },
  axis: {
    category: 'presentation',
    inputs: { reverse: 'bool', disabled: 'bool' },
    modes: ['horizontal', 'vertical', 'both'],
    callbackKey: 'onSample',
  },
  scroll: {
    category: 'presentation',
    inputs: { preserveAnchor: 'bool', position: 'number' },
    modes: ['vertical', 'horizontal'],
    callbackKey: 'onSample',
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
  },
  material: {
    category: 'presentation',
    inputs: {},
    callbackKey: 'onSample',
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
    callbackKey: 'onEdit',
  },
  'image-view': {
    category: 'native',
    inputs: { src: 'text', alt: 'text', decorative: 'bool', fit: 'text' },
    required: ['src'],
    callbackKey: 'onStatus',
  },
  'file-picker': {
    category: 'native',
    inputs: { accept: 'text', multiple: 'bool', disabled: 'bool' },
    callbackKey: 'onSelection',
  },
  focus: {
    category: 'trait',
    inputs: { disabled: 'bool' },
    targets: jsHosts({ needsSyncRecord: true }),
  },
  accessible: {
    category: 'trait',
    inputs: { name: 'text', pressed: 'bool', disabled: 'bool' },
    callbackKey: 'activate',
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
    targets: jsHosts({ reservedProps: ['instanceAssociations'] }),
  },
  preferences: {
    category: 'trait',
    inputs: {},
    targets: jsHosts({ reservedProps: ['preferenceSource'] }),
  },
  anatomy: { category: 'anatomy', inputs: {}, targets: jsHosts({ needsSyncRecord: true }) },
  'style-rule': {
    category: 'rule',
    inputs: { when: 'bool', style: 'tokens' },
    required: ['when', 'style'],
  },
  'material-rule': { category: 'rule', inputs: { when: 'bool' }, required: ['when'] },
} satisfies Record<CapabilityKind, CapabilityRow>;

/** Rules and anatomy may appear several times on one component; every other capability at most once. */
export const CAPABILITY_REGISTRY: Readonly<Record<CapabilityKind, CapabilitySpec>> = Object.freeze(
  Object.fromEntries(
    Object.entries(CAPABILITY_ROWS).map(([kind, row]: [string, CapabilityRow]) => [
      kind,
      {
        kind,
        singleton: row.category !== 'rule' && row.category !== 'anatomy',
        ...row,
        targets: {
          ...jsHosts({}),
          ...row.targets,
          ...Object.fromEntries(
            Object.entries(NATIVE_CAPABILITIES)
              .filter(([, kinds]) => kinds.includes(kind as CapabilityKind))
              .map(([target]) => [target, {}])
          ),
        },
      },
    ])
  ) as Record<CapabilityKind, CapabilitySpec>
);

export const capabilitySupported = (kind: CapabilityKind, target: ProtoTarget): boolean =>
  Boolean(CAPABILITY_REGISTRY[kind]?.targets[target]);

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
