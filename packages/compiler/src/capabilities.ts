/** Portable capability declarations and validation of the selected host binding. */
import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialSlot as PortableMaterialSlot,
} from '@proto.ui/core';
import {
  PROTO_TARGETS,
  viewNodes,
  type CapabilityUse,
  type MaterialSlot,
  type ProtoTarget,
  type RootView,
  type SvgTag,
  type ValueType,
  type ViewNode,
} from './ir.ts';
import { DOM_CONTROLS, TARGET_DESCRIPTIONS } from './target-description.ts';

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
  roots?: readonly (RootView['kind'] | 'native-control')[];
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
}

const CAPABILITY_ROWS = {
  overlay: {
    category: 'presentation',
    inputs: { open: 'bool', portal: 'bool', container: 'text' },
    required: ['open'],
    sourceOptions: ['family', 'trigger', 'anchor'],
    metadata: { regions: 'record' },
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
    sourceOptions: ['source', 'paintReservation'],
    metadata: { material: 'record' },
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
    metadata: { reset: 'text' },
  },
  focus: {
    category: 'trait',
    inputs: { disabled: 'bool' },
    metadata: { publish: 'text', command: 'text' },
  },
  accessible: {
    category: 'trait',
    inputs: { name: 'text', pressed: 'bool', disabled: 'bool' },
    callbackKey: 'activate',
    metadata: { role: 'text', nameFromContent: [true] },
  },
  trigger: {
    category: 'trait',
    inputs: {},
  },
  'control-label': {
    category: 'trait',
    inputs: {},
    callbackKey: 'activate',
    metadata: { kind: ['label'], naming: 'bool', activation: 'bool' },
  },
  preferences: {
    category: 'trait',
    inputs: {},
    metadata: { publish: 'text', items: 'list' },
  },
  anatomy: {
    category: 'anatomy',
    inputs: {},
    metadata: { family: 'text', role: 'text', subscriptions: 'list' },
  },
  'style-rule': {
    category: 'rule',
    inputs: { when: 'bool', style: 'tokens' },
    required: ['when', 'style'],
  },
  'material-rule': {
    category: 'rule',
    inputs: { when: 'bool' },
    required: ['when'],
    metadata: { candidate: 'record' },
  },
} as const satisfies Record<string, CapabilityDeclaration>;

/** The IR discriminator is derived from these declarations, not a second list of kinds. */
export type CapabilityKind = keyof typeof CAPABILITY_ROWS;
type Row<K extends CapabilityKind> = (typeof CAPABILITY_ROWS)[K];
export type NativeControlKind = {
  [K in CapabilityKind]: Row<K>['category'] extends 'native' ? K : never;
}[CapabilityKind];

/** Constrain host option spellings and policy values to the corresponding portable row. */
export type CapabilitySlice<K extends CapabilityKind> = {
  readonly inputs?: readonly (keyof Row<K>['inputs'] & string)[];
  readonly modes?: Row<K> extends { modes: readonly (infer M)[] } ? readonly M[] : never;
  readonly policies?: Row<K> extends { policies: infer P }
    ? { readonly [N in keyof P]?: P[N] extends readonly (infer V)[] ? readonly V[] : never }
    : never;
  readonly metadata?: Row<K> extends { metadata: infer M } ? readonly (keyof M & string)[] : never;
  readonly metadataValues?: Row<K> extends { metadata: infer M }
    ? { readonly [N in keyof M]?: readonly (string | boolean)[] }
    : never;
  readonly callback?: Row<K> extends { callbackKey: string } ? CapabilityTargetBinding['callback'] : never;
};

export interface CapabilitySpec extends CapabilityDeclaration {
  kind: CapabilityKind;
  singleton: boolean;
  /** Public inverse index. Declarations live exclusively on the target. */
  targets: Readonly<Partial<Record<ProtoTarget, CapabilityTargetBinding>>>;
}

function targetsFor(kind: CapabilityKind): CapabilitySpec['targets'] {
  const targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>> = {};
  for (const target of PROTO_TARGETS) {
    const binding = TARGET_DESCRIPTIONS[target].capabilities[kind];
    if (binding) targets[target] = binding;
  }
  return Object.freeze(targets);
}

/** Rules and anatomy may appear several times on one component; every other capability at most once. */
export const CAPABILITY_REGISTRY: Readonly<Record<CapabilityKind, CapabilitySpec>> = Object.freeze(
  Object.fromEntries(
    Object.entries(CAPABILITY_ROWS).map(([kind, row]: [string, CapabilityDeclaration]) => [
      kind,
      {
        kind,
        singleton: row.category !== 'rule' && row.category !== 'anatomy',
        targets: targetsFor(kind as CapabilityKind),
        ...row,
      },
    ])
  ) as Record<CapabilityKind, CapabilitySpec>
);

export const capabilitySupported = (kind: CapabilityKind, target: ProtoTarget): boolean =>
  Object.hasOwn(TARGET_DESCRIPTIONS[target].capabilities, kind);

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
  callbackArity: number,
  root: RootView
): string | undefined {
  const binding = TARGET_DESCRIPTIONS[target].realizations[use.kind];
  if (binding.role === 'unsupported')
    return `${target} does not implement capability ${use.kind}. ${binding.reason}`;
  if (binding.roots) {
    const kind = root.kind === 'element' && root.tag === 'native-control' ? root.tag : root.kind;
    if (!binding.roots.includes(kind))
      return `${target} does not implement ${use.kind} on root kind ${kind}. Supported roots: ${binding.roots.join(', ')}.`;
  }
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

export function isNativeControl(use: CapabilityUse): use is CapabilityUse<NativeControlKind> {
  return CAPABILITY_REGISTRY[use.kind].category === 'native';
}

/** A control has one declaration and owns exactly the empty root, even without options. */
export function nativeControlIssue(
  caps: readonly CapabilityUse[],
  root: ViewNode,
  nodes: Iterable<ViewNode> = viewNodes(root)
): string | undefined {
  let declared = false;
  for (const cap of caps) {
    if (!isNativeControl(cap)) continue;
    if (declared) return 'A native control root requires exactly one native control declaration.';
    declared = true;
  }
  if (declared) {
    if (root.kind !== 'element' || root.tag !== 'native-control' || root.children.length)
      return 'Native control requires renderer.nativeControl() root.';
  } else {
    for (const node of nodes)
      if (node.kind === 'element' && node.tag === 'native-control')
        return 'renderer.nativeControl() requires a native control capability.';
  }
  return undefined;
}

type ControlTag = 'input' | 'textarea' | 'img';
export function capabilityTag(use: CapabilityUse<NativeControlKind>): ControlTag;
export function capabilityTag(use: CapabilityUse): ControlTag | undefined;
export function capabilityTag(use: CapabilityUse): ControlTag | undefined {
  if (!isNativeControl(use)) return undefined;
  const control = DOM_CONTROLS[use.kind];
  return 'multiline' in control && use.mode === 'multiline' ? control.multiline : control.mechanism;
}

export const capabilityReservedProps = (
  caps: readonly CapabilityUse[],
  target: ProtoTarget
): string[] => [
  ...new Set(
    caps.flatMap((cap) => TARGET_DESCRIPTIONS[target].capabilities[cap.kind]?.reservedProps ?? [])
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
