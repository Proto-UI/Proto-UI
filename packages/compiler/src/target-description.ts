/** Host decisions consumed by lowering and output selection. Portable rows own option domains. */
import type {
  CapabilityKind,
  CapabilitySlice,
  CapabilityTargetBinding,
  NativeControlKind,
} from './capabilities.ts';
import type { ProtoTarget } from './ir.ts';

type Missing = { readonly role: 'unsupported'; readonly reason: string };
type Implementation =
  | { readonly role: 'native'; readonly mechanism: string }
  | { readonly role: 'translated' | 'emulated'; readonly mechanism: string; readonly reason: string };

/** Each backend must decide every portable kind, including capabilities it cannot implement. */
export type TargetCapabilities = {
  readonly [K in CapabilityKind]: Missing | (Implementation & CapabilitySlice<K> &
    Pick<CapabilityTargetBinding, 'reservedProps' | 'needsSyncRecord' | 'roots'>);
};

const native = <M extends string>(mechanism: M) => ({ role: 'native', mechanism } as const);
const translated = <M extends string>(mechanism: M, reason: string) =>
  ({ role: 'translated', mechanism, reason } as const);
const emulated = <M extends string>(mechanism: M, reason: string) =>
  ({ role: 'emulated', mechanism, reason } as const);
const missing = (reason: string): Missing => ({ role: 'unsupported', reason });

export const DOM_CONTROLS = {
  'text-control': {
    ...translated('input', 'Preserve selection and defer controlled edits during composition.'),
    factory: 'createTextControl',
    containEvents: true,
    multiline: 'textarea',
  },
  'image-view': {
    ...translated('img', 'Retire status callbacks when the image request changes.'),
    factory: 'createImageView',
    containEvents: false,
  },
  'file-picker': {
    ...translated('input', 'Project native files to immutable selection facts.'),
    factory: 'createFilePicker',
    containEvents: true,
  },
} as const satisfies Record<NativeControlKind, Implementation & {
  factory: keyof typeof import('./support/native-controls.ts');
  containEvents: boolean;
  multiline?: 'textarea';
}>;

const web = {
  ...DOM_CONTROLS,
  overlay: translated('OverlaySurface', 'Keep logical ownership when the DOM surface moves.'),
  positioning: translated('OverlaySurface', 'Resolve anchor placement against the viewport.'),
  boundary: translated('OverlaySurface', 'Arbitrate outside input across nested surfaces.'),
  focusScope: translated('OverlaySurface', 'Coordinate entry, trapping and restoration across portals.'),
  geometry: translated('ViewGeometry', 'Bind DOM measurement to a committed view revision.'),
  axis: translated('bindAxis', 'Normalize captured pointer samples and cancellation.'),
  scroll: translated('bindScroll', 'Preserve the selected scroll anchor across updates.'),
  window: emulated('WindowCoordinator', 'Materialize a bounded keyed range with revocable leases.'),
  presence: emulated('StructuralPresence', 'Keep content mounted through exit and reversal.'),
  material: {
    ...translated('MaterialSurface', 'Coordinate preference gates and optical paint reservations.'),
    reservedProps: ['preferenceSource', 'materialProvider'],
  },
  focus: {
    ...translated('createFocusTarget', 'Publish focus and focus-visible from the active surface.'),
    needsSyncRecord: true,
  },
  accessible: translated('ARIA', 'Project semantic state and activation to the root surface.'),
  trigger: {
    ...emulated('TriggerRoute', 'Share one activation surface across logical owners.'),
    reservedProps: ['puiTriggerParent'],
  },
  'control-label': {
    ...translated('InstanceAssociations', 'Track the current target across logical rebinding.'),
    reservedProps: ['instanceAssociations'],
  },
  preferences: {
    ...translated('WebPreferenceSource', 'Publish media-query values including unknown results.'),
    reservedProps: ['preferenceSource'],
  },
  anatomy: {
    ...emulated('PartParticipant', 'Maintain ordered logical role membership across moves.'),
    needsSyncRecord: true,
  },
  'style-rule': {
    ...translated('mergeTwTokensV0', 'Restore earlier contributions when a rule withdraws.'),
    roots: ['element', 'native-control'],
  },
  'material-rule': translated('MaterialCandidate', 'Submit active candidates to the material slot.'),
} as const satisfies TargetCapabilities;

const webWithRenderer = {
  ...web,
  window: { ...web.window, reservedProps: ['renderItem'] },
} as const satisfies TargetCapabilities;

const gpui = {
  overlay: { ...native('deferred'), inputs: ['open', 'portal'], metadata: [] },
  positioning: { ...native('absolute'), inputs: ['x', 'y'], policies: {}, callback: 'none' },
  boundary: { ...native('on_key_down'), inputs: ['closeOnEscape'], callback: 'nullary' },
  focusScope: missing('Focus tracking does not implement scoped entry or restoration.'),
  geometry: missing('There is no revision-bound measurement binding.'),
  axis: missing('Native mouse listeners do not implement captured axis gestures.'),
  scroll: missing('There is no scroll sampling or anchor binding.'),
  window: missing('There is no keyed viewport materializer.'),
  presence: missing('There is no exit retention binding.'),
  material: missing('There is no optical paint reservation binding.'),
  'text-control': missing('There is no native editor binding.'),
  'image-view': missing('There is no owned image request binding.'),
  'file-picker': missing('There is no native file selection binding.'),
  focus: { ...native('FocusHandle'), inputs: [], metadata: [] },
  accessible: {
    ...native('aria_label'),
    inputs: ['name', 'pressed', 'disabled'],
    metadata: ['nameFromContent'],
    callback: 'none',
  },
  trigger: missing('There is no shared activation surface binding.'),
  'control-label': missing('There is no label association binding.'),
  preferences: missing('There is no preference publisher.'),
  anatomy: missing('There is no ordered role membership binding.'),
  'style-rule': {
    ...translated('resolve_token', 'Resolve the authored tokens against the element style.'),
    roots: ['element'],
  },
  'material-rule': missing('There is no material candidate binding.'),
} as const satisfies TargetCapabilities;

const flutter = {
  overlay: { ...native('OverlayPortal'), inputs: ['open'], metadata: [] },
  positioning: missing('OverlayPortal does not resolve the authored coordinates or placement.'),
  boundary: { ...native('TapRegion'), inputs: ['closeOnOutsidePress'], callback: 'declared' },
  focusScope: { ...native('FocusScope'), inputs: [], policies: {} },
  geometry: missing('There is no revision-bound measurement binding.'),
  axis: missing('Pointer listeners do not implement captured axis gestures.'),
  scroll: { ...native('SingleChildScrollView'), inputs: [], callback: 'none' },
  window: missing('There is no keyed viewport materializer.'),
  presence: {
    ...emulated('ProtoPresenceTransition', 'Retain the child while the exit transition runs.'),
    modes: ['transition'], callback: 'none',
  },
  material: missing('There is no optical paint reservation binding.'),
  'text-control': {
    ...native('TextField'),
    inputs: ['value', 'defaultValue', 'disabled', 'readOnly', 'placeholder', 'maxLength'],
    callback: 'none',
  },
  'image-view': { ...native('Image.network'), callback: 'none' },
  'file-picker': missing('There is no native file selection binding.'),
  focus: native('FocusNode'),
  accessible: { ...native('Semantics'), metadataValues: { role: ['button'] } },
  trigger: missing('There is no shared activation surface binding.'),
  'control-label': missing('There is no label association binding.'),
  preferences: translated('protoPreference', 'Translate ambient platform preferences to portable values.'),
  anatomy: missing('There is no ordered role membership binding.'),
  'style-rule': {
    ...translated('TokenStyle', 'Resolve active token contributions into widget styles.'),
    roots: ['element'],
  },
  'material-rule': missing('There is no material candidate binding.'),
} as const satisfies TargetCapabilities;

type Declared = (typeof web | typeof webWithRenderer | typeof gpui | typeof flutter)[CapabilityKind];
export type CapabilityImplementation = CapabilityTargetBinding & Implementation & {
  readonly mechanism: Exclude<Declared, Missing>['mechanism'];
};
type Realizations = Readonly<Record<CapabilityKind, CapabilityImplementation | Missing>>;

export interface TargetDescription {
  readonly name: ProtoTarget;
  readonly language: 'typescript' | 'rust' | 'dart';
  readonly fileExtension: '.ts' | '.rs' | '.dart';
  readonly publication: 'synchronous' | 'deferred';
  readonly events: 'listener-props' | 'emit' | 'dom-events' | 'native-callbacks';
  readonly ownership: 'managed' | 'move';
  readonly realizations: Realizations;
  readonly capabilities: Readonly<Partial<Record<CapabilityKind, CapabilityImplementation>>>;
}

function describe(host: Omit<TargetDescription, 'capabilities'>): TargetDescription {
  const capabilities: Partial<Record<CapabilityKind, CapabilityImplementation>> = {};
  for (const kind of Object.keys(host.realizations) as CapabilityKind[]) {
    const decision = Object.freeze(host.realizations[kind]);
    if (decision.role !== 'unsupported') capabilities[kind] = decision;
  }
  Object.freeze(host.realizations);
  return Object.freeze({ ...host, capabilities: Object.freeze(capabilities) });
}

export const TARGET_DESCRIPTIONS: Readonly<Record<ProtoTarget, TargetDescription>> = Object.freeze({
  react: describe({
    name: 'react',
    realizations: webWithRenderer,
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'deferred',
    events: 'listener-props',
    ownership: 'managed',
  }),
  vue3: describe({
    name: 'vue3',
    realizations: web,
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'synchronous',
    events: 'emit',
    ownership: 'managed',
  }),
  vue2: describe({
    name: 'vue2',
    realizations: web,
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'synchronous',
    events: 'emit',
    ownership: 'managed',
  }),
  'web-components': describe({
    name: 'web-components',
    realizations: {
      ...webWithRenderer,
      'style-rule': {
        ...webWithRenderer['style-rule'],
        roots: ['element', 'native-control', 'svg'],
      },
    },
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'deferred',
    events: 'dom-events',
    ownership: 'managed',
  }),
  gpui: describe({
    name: 'gpui',
    realizations: gpui,
    language: 'rust',
    fileExtension: '.rs',
    publication: 'deferred',
    events: 'native-callbacks',
    ownership: 'move',
  }),
  flutter: describe({
    name: 'flutter',
    realizations: flutter,
    language: 'dart',
    fileExtension: '.dart',
    publication: 'deferred',
    events: 'listener-props',
    ownership: 'managed',
  }),
});
