/** Portable capability declarations and validation of the selected host binding. */
import { OVERLAY_LAYOUT_INPUTS, overlayLayoutNames } from './ir/overlay-layout.ts';
import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialSlot as PortableMaterialSlot,
} from '@proto.ui/core';
import {
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_PREFERENCE_KEYS,
  type AuthoringAccessibleStateKey,
  type AuthoringPreferenceKey,
} from '@proto.ui/core/internal';
import {
  viewNodes,
  type CapabilityUse,
  type MaterialSlot,
  type RootView,
  type SvgTag,
  type ValueType,
  type ViewNode,
} from './ir.ts';
import { DOM_CONTROLS } from './target-description.ts';

export type CapabilityInputKind =
  | 'bool'
  | 'number'
  | 'text'
  | 'bool-or-text'
  | 'text-list'
  | 'optional-text'
  | 'tokens';
export type PreferenceKey = AuthoringPreferenceKey;
export const PREFERENCE_KEYS: readonly PreferenceKey[] = AUTHORING_PREFERENCE_KEYS;

const ACCESSIBLE_STATE_INPUTS = Object.fromEntries(
  Object.entries(AUTHORING_ACCESSIBLE_STATE_SPECS).map(([key, spec]) => [
    key,
    spec.kind === 'boolean'
      ? 'bool'
      : spec.kind === 'enum' || spec.kind === 'text'
        ? 'text'
        : spec.kind === 'bool-or-enum'
          ? 'bool-or-text'
          : 'number',
  ])
) as Record<AuthoringAccessibleStateKey, CapabilityInputKind>;

/** One input or relation, dropped with a warning on one static role, or on every role when omitted. */
export type UnexpressedFact<Input extends string = string> = {
  /** The host uses this slot for membership in a keyed accessibility family. */
  readonly withPart?: true;
  readonly role?: string;
  readonly reason: string;
} & (
  | {
      readonly input: Input;
      /** The constant that asks for nothing, which gives no warning. */
      readonly neutral?: number;
    }
  | { readonly relation: string }
);

export interface CapabilityTargetBinding {
  roots?: readonly (RootView['kind'] | 'native-control')[];
  reservedProps?: readonly string[];
  needsSyncRecord?: boolean;
  /** Omitted constraints admit the portable declaration; explicit lists bound a host slice. */
  inputs?: readonly string[];
  /** Inputs the host framework itself cannot express, with the fact that decides it. */
  hostLimits?: Readonly<Record<string, string>>;
  /** Facts the host has no property for, which a component compiles without (filtered by role when set). */
  unexpressed?: readonly UnexpressedFact[];
  /** Static roles the host has no role value for, with the reason, which compile without the role. */
  unexpressedRoles?: Readonly<Record<string, string>>;
  /**
   * Glass that the host does not draw: a `lens` leaves the fill, a `fade` happens at once, and
   * `labels` over a lens stay as they are.
   */
  unexpressedGlass?: Readonly<Partial<Record<'lens' | 'fade' | 'labels', string>>>;
  /** Why the host lines up no target, so that each request is answered with `unsupported-host`. */
  unexpressedAlignment?: string;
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
  /** The modes a read handle may give instead of a fixed mode, as the input `mode`. */
  modeInput?: readonly string[];
  inputs: Readonly<Record<string, CapabilityInputKind>>;
  required?: readonly string[];
  /** An optional group must be supplied together; a partial group has no portable meaning. */
  inputsTogether?: readonly (readonly string[])[];
  /** Inputs that mean nothing without another one. */
  inputNeeds?: Readonly<Record<string, string>>;
  policies?: Readonly<Record<string, readonly string[]>>;
  callbackKey?: string;
  /** Extra authored options are normalized into the declared IR metadata keys. */
  sourceOptions?: readonly string[];
  modeOption?: string;
  metadata?: Readonly<Record<string, CapabilityMetadataShape>>;
}

/** An overlay on a root with more than its own hit region shares one surface with the rest. */
export function isOverlaySurface(capabilities: readonly { readonly kind: string }[]): boolean {
  return (
    capabilities.some(({ kind }) => kind === 'overlay') &&
    capabilities.some(({ kind }) => kind !== 'overlay' && kind !== 'hitParticipation')
  );
}

/** Whether an overlay lays its root out on one edge of the available region. */
export const hasEdgeLayout = ({ inputs, policies }: CapabilityUse<'overlay'>): boolean =>
  inputs.some(({ name }) => Object.hasOwn(OVERLAY_LAYOUT_INPUTS, name)) ||
  Object.keys(policies ?? {}).some((name) => Object.hasOwn(OVERLAY_LAYOUT_INPUTS, name));

/** What keeps the layout inputs of an overlay from being a whole layout. */
export function overlayLayoutIssue(use: CapabilityUse<'overlay'>): string | undefined {
  const given = new Set([
    ...use.inputs.map(({ name }) => name),
    ...Object.keys(use.policies ?? {}),
  ]);
  const names = Object.keys(OVERLAY_LAYOUT_INPUTS) as (keyof typeof OVERLAY_LAYOUT_INPUTS)[];
  const used = names.filter((name) => given.has(name));
  if (!used.length) return;
  if (!use.meta?.availableSpace) return 'availableLayout requires availableSpace.';
  const groups = new Set(used.map((name) => OVERLAY_LAYOUT_INPUTS[name][0]));
  for (const name of names) {
    const path = OVERLAY_LAYOUT_INPUTS[name];
    const needed = path.length === 2 ? groups.has(path[0]) : /Edge|Extent/.test(name);
    if (needed && !given.has(name)) return `availableLayout requires ${path.join('.')}.`;
  }
}

const CAPABILITY_ROWS = {
  overlay: {
    category: 'presentation',
    inputs: {
      open: 'bool',
      portal: 'bool',
      container: 'text',
      layoutEdge: 'text',
      layoutExtent: 'text',
      layoutFraction: 'number',
      layoutMinimumUnit: 'text',
      layoutMinimumValue: 'number',
      layoutMaximumUnit: 'text',
      layoutMaximumValue: 'number',
      layoutDisplacement: 'number',
      layoutInsetSize: 'number',
      layoutInsetUntil: 'number',
      layoutSettleWhen: 'bool',
      layoutSettleResponse: 'number',
      layoutSettleDamping: 'number',
    },
    policies: overlayLayoutNames,
    required: ['open'],
    sourceOptions: [
      'family',
      'trigger',
      'anchor',
      'modal',
      'boundaryStack',
      'layerRole',
      'availableSpace',
      'availableLayout',
    ],
    metadata: {
      regions: 'record',
      modal: 'bool',
      boundaryStack: 'bool',
      layerRole: 'text',
      availableSpace: 'bool',
    },
  },
  contextMenuInput: {
    category: 'presentation',
    inputs: { disabled: 'bool' },
    callbackKey: 'onIntent',
    sourceOptions: ['anatomy', 'inputRole'],
    metadata: { regions: 'record' },
  },
  positioning: {
    category: 'presentation',
    inputsTogether: [['x', 'y']],
    inputNeeds: { anchorWidth: 'x', anchorHeight: 'x', atPoint: 'x' },
    inputs: {
      placement: 'text',
      align: 'text',
      x: 'number',
      y: 'number',
      atPoint: 'bool',
      anchorWidth: 'number',
      anchorHeight: 'number',
      sideOffset: 'number',
      alignOffset: 'number',
      avoidCollisions: 'bool',
      overAnchor: 'bool',
      collisionPadding: 'number',
      excludeAnchorTranslation: 'bool',
      arrowWidth: 'number',
      arrowHeight: 'number',
      arrowRadius: 'number',
      arrowPadding: 'number',
    },
    policies: {
      placement: ['top', 'right', 'bottom', 'left'],
      align: ['start', 'center', 'end'],
      strategy: ['fixed', 'absolute'],
    },
    callbackKey: 'onSample',
    sourceOptions: ['targetAlignment'],
    metadata: { targetAlignment: 'text' },
  },
  boundary: {
    category: 'presentation',
    inputs: { closeOnEscape: 'bool', closeOnOutsidePress: 'bool', closeOnFocusOutside: 'bool' },
    callbackKey: 'onDismiss',
    sourceOptions: ['onFocusOutside'],
    metadata: { observation: ['focus.move'] },
  },
  focusScope: {
    category: 'presentation',
    inputs: { entry: 'text', trap: 'bool', loop: 'bool', reason: 'text' },
    policies: {
      entry: ['first', 'container', 'manual'],
      restore: ['trigger', 'previous', 'none'],
      reason: ['programmatic', 'keyboard', 'pointer'],
    },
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
    inputs: {
      mode: 'text',
      reverse: 'bool',
      disabled: 'bool',
      readOnly: 'bool',
      direction: 'text',
      contactBasis: 'text',
      epoch: 'number',
    },
    modes: ['horizontal', 'vertical', 'both'],
    modeInput: ['horizontal', 'vertical'],
    policies: {
      activation: ['immediate', 'directional'],
      contactBasis: ['preserve-start', 'cancel-on-extent-change'],
    },
    sourceOptions: [
      'family',
      'inputRole',
      'geometryRole',
      'travelRole',
      'originRole',
      'deltaBasisRole',
    ],
    metadata: { regions: 'record' },
    callbackKey: 'onSample',
  },
  scroll: {
    category: 'presentation',
    inputs: { mode: 'text', preserveAnchor: 'bool' },
    modes: ['vertical', 'horizontal', 'both'],
    modeInput: ['horizontal', 'vertical'],
    sourceOptions: ['chrome', 'follow'],
    metadata: { publish: 'text', chrome: 'record', follow: 'text', followFacts: ['detailed'] },
    policies: { projection: ['auto', 'system', 'composed'] },
  },
  window: {
    category: 'presentation',
    inputs: { keys: 'text-list', itemExtent: 'number', overscan: 'number', limit: 'number' },
    required: ['keys', 'itemExtent'],
    callbackKey: 'onSample',
  },
  presence: {
    category: 'presentation',
    inputs: {
      present: 'bool',
      duration: 'number',
      interrupt: 'text',
      closedCase: 'text',
      enteredCase: 'text',
    },
    required: ['present'],
    modes: ['transition', 'immediate'],
    policies: {
      until: ['motion'],
      interrupt: ['reverse', 'wait', 'immediate'],
      content: ['retain'],
    },
    callbackKey: 'onSample',
    sourceOptions: ['closed', 'entered', 'easing', 'channelEasing'],
    metadata: { path: 'record' },
  },
  material: {
    category: 'presentation',
    inputs: {},
    callbackKey: 'onSample',
    sourceOptions: ['source', 'content'],
    metadata: { material: 'record' },
  },
  motion: {
    category: 'presentation',
    inputs: {
      scale: 'number',
      response: 'number',
      damping: 'number',
      grow: 'number',
      pull: 'number',
      light: 'number',
      opacity: 'number',
      growAcross: 'number',
      stretch: 'number',
      hoverLight: 'number',
      fromAnchor: 'number',
      offsetX: 'number',
      offsetY: 'number',
      slideX: 'number',
      slideY: 'number',
      followX: 'number',
      followY: 'number',
      sizeDelay: 'number',
      blur: 'number',
      fold: 'number',
      placeResponse: 'number',
      placeDamping: 'number',
      laidOut: 'number',
    },
    required: ['response', 'damping'],
  },
  hitParticipation: {
    category: 'presentation',
    inputs: { mode: 'text', role: 'text' },
    required: ['mode'],
    sourceOptions: ['meta', 'staticHitInset', 'debugLabel'],
    metadata: { meta: 'record', staticHitInset: 'record', debugLabel: 'text' },
  },
  'text-control': {
    category: 'native',
    inputs: {
      value: 'optional-text',
      defaultValue: 'text',
      disabled: 'bool',
      readOnly: 'bool',
      placeholder: 'text',
      required: 'bool',
      autoComplete: 'text',
      minLength: 'number',
      maxLength: 'number',
      name: 'text',
      inputMode: 'text',
      enterKeyHint: 'text',
      rows: 'number',
      cols: 'number',
      wrap: 'text',
    },
    modes: ['single', 'multiline'],
    modeOption: 'lineMode',
    callbackKey: 'onEdit',
    metadata: { reset: 'text', select: 'text' },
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
    inputs: { disabled: 'bool', participates: 'bool', selected: 'bool', active: 'bool' },
    metadata: { publish: 'text', command: 'text', blurCommand: 'text', scopeEntry: 'bool' },
  },
  focusRoving: {
    category: 'presentation',
    inputs: { loop: 'bool', selectOnFocus: 'bool', orientation: 'text' },
    policies: {
      navigation: ['none', 'tab', 'arrow', 'tab+arrow'],
      orientation: ['vertical', 'horizontal', 'both'],
      entry: ['first', 'selected', 'active', 'manual'],
    },
  },
  focusEntry: {
    category: 'presentation',
    inputs: { disabled: 'bool' },
    policies: {
      strategy: ['self', 'descendant-first'],
      fallback: ['self', 'none'],
    },
  },
  accessible: {
    category: 'trait',
    inputs: {
      id: 'text',
      name: 'text',
      role: 'text',
      treeHidden: 'bool',
      ...ACCESSIBLE_STATE_INPUTS,
    },
    callbackKey: 'activate',
    metadata: {
      id: 'text',
      role: 'text',
      nameFromContent: [true],
      parts: 'list',
      relations: 'list',
      relationGroups: 'list',
    },
  },
  trigger: {
    category: 'trait',
    inputs: {},
  },
  'control-label': {
    category: 'trait',
    inputs: { naming: 'bool', activation: 'bool' },
    callbackKey: 'activate',
    metadata: { kind: ['label'], naming: 'bool', activation: 'bool', pair: 'record' },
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
    metadata: { target: 'text' },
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
  readonly hostLimits?: { readonly [N in keyof Row<K>['inputs'] & string]?: string };
  readonly unexpressed?: readonly UnexpressedFact<keyof Row<K>['inputs'] & string>[];
  readonly unexpressedRoles?: Readonly<Record<string, string>>;
  readonly unexpressedGlass?: K extends 'material-rule'
    ? CapabilityTargetBinding['unexpressedGlass']
    : never;
  readonly unexpressedAlignment?: K extends 'positioning' ? string : never;
  readonly modes?: Row<K> extends { modes: readonly (infer M)[] } ? readonly M[] : never;
  readonly policies?: Row<K> extends { policies: infer P extends Record<string, readonly string[]> }
    ? { readonly [N in keyof P]?: readonly P[N][number][] }
    : never;
  readonly metadata?: Row<K> extends { metadata: infer M } ? readonly (keyof M & string)[] : never;
  readonly metadataValues?: Row<K> extends { metadata: infer M }
    ? { readonly [N in keyof M]?: readonly (string | boolean)[] }
    : never;
  readonly callback?: 'callbackKey' extends keyof Row<K>
    ? CapabilityTargetBinding['callback']
    : never;
};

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
  for (const [name, other] of Object.entries(spec.inputNeeds ?? {}))
    if (supplied.has(name) && !supplied.has(other))
      return `${kind} input ${name} requires input ${other}.`;
  return undefined;
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isPlain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isLength = (value: unknown, share: string): boolean =>
  isPlain(value) &&
  Object.keys(value).sort().join() === ['px', 'rootText', share].sort().join() &&
  Object.values(value).every(finite);
const isTranslation = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 2 && value.every((axis) => isLength(axis, 'ownBox'));
const PRESENCE_CHANNELS: Readonly<Record<string, (value: unknown) => boolean>> = {
  opacity: (value) => finite(value) && value >= 0 && value <= 1,
  top: (value) => isLength(value, 'containingBlock'),
  translate: (value) =>
    isPlain(value)
      ? Object.keys(value).join() === 'cases' &&
        isPlain(value.cases) &&
        Object.values(value.cases).every(isTranslation)
      : isTranslation(value),
};
const isEasing = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every(finite) &&
  [value[0], value[2]].every((x) => x >= 0 && x <= 1);

/** The input that picks the translation at each end of a presence path. */
export const PRESENCE_CASES = { closed: 'closedCase', entered: 'enteredCase' } as const;

/** What keeps a presence path from compiling, or nothing. `inputs` holds the names that are given. */
export function presencePathIssue(
  path: object | undefined,
  inputs: ReadonlySet<string>
): string | undefined {
  for (const [end, input] of Object.entries(PRESENCE_CASES)) {
    const translate = (path as Record<string, { translate?: unknown }> | undefined)?.[end]
      ?.translate;
    if (isPlain(translate) !== inputs.has(input))
      return `The cases of the ${end} translation and the input ${input} need each other.`;
  }
  if (!path) return;
  const { closed, entered, easing, channelEasing } = path as Readonly<Record<string, unknown>>;
  if (!isPlain(closed) || !isPlain(entered))
    return 'A presence path needs both `closed` and `entered` as constant records.';
  const channels = Object.keys(closed).sort();
  if (!channels.length || channels.join() !== Object.keys(entered).sort().join())
    return 'Both ends of a presence path need the same channels.';
  for (const name of channels) {
    const fits = PRESENCE_CHANNELS[name];
    if (!fits) return `The compiler has no presence path for ${name}.`;
    if (!fits(closed[name]) || !fits(entered[name]))
      return `The presence path of ${name} needs constant, finite values at both ends.`;
  }
  if (easing !== undefined && !isEasing(easing))
    return 'The easing of a presence path needs four constant numbers of a cubic curve.';
  if (
    channelEasing !== undefined &&
    (!isPlain(channelEasing) ||
      !Object.entries(channelEasing).every(
        ([name, value]) => channels.includes(name) && isEasing(value)
      ))
  )
    return 'The channel easing of a presence path needs a cubic curve for channels of the path.';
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
  return 'multiline' in control && use.mode === 'multiline' ? control.multiline : control.tag;
}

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
  content,
}: MaterialSlot = {}): PortableMaterialSlot => ({
  version: 2,
  shape: { kind: 'rounded-rect', geometry: 'style' },
  source,
  fallback: { fill: 'style', foreground: 'style' },
  ...(content ? { content } : {}),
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
