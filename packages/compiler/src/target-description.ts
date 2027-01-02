/** Language facts and host capability decisions for checked lowering. */
import type {
  CapabilityKind,
  CapabilitySlice,
  CapabilityTargetBinding,
  NativeControlKind,
} from './capabilities.ts';
import { OVERLAY_LAYOUT_INPUTS, overlayLayoutNames } from './ir/overlay-layout.ts';
import type { ProtoTarget } from './ir.ts';
import { GPUI_ROLES } from './ir/gpui-roles.ts';
import { FLUTTER_ROLES } from './ir/flutter-roles.ts';
import type { ComponentIRDiagnosticIdentity } from './targets/validation/diagnostic.ts';

type Missing = {
  readonly role: 'unsupported';
  readonly reason: string;
};
type Implementation =
  | { readonly role: 'native' }
  | { readonly role: 'translated' | 'emulated'; readonly reason: string };

type FocusRealization = {
  readonly unexpressedPreventScroll?: string;
  /** The host moves the focus and takes no options with it, so a request drops the caller's. */
  readonly plainRequests?: true;
};
type AnatomyRealization = {
  /** Known unimplemented checked Table operations, with their actual engineering task. */
  readonly missingTableOperations?: Readonly<
    Partial<Record<'tableCell' | 'tableValidity', `github:Proto-UI/Proto-UI#${number}`>>
  >;
};
const nativeTableGaps = {
  tableCell: 'github:Proto-UI/Proto-UI#3898',
  tableValidity: 'github:Proto-UI/Proto-UI#3898',
} as const;

export type DomControlFactory = 'createTextControl' | 'createImageView' | 'createFilePicker';

export interface DomControlRealization {
  readonly tag: 'input' | 'img';
  readonly factory: DomControlFactory;
  readonly containEvents: boolean;
  readonly multiline?: 'textarea';
  readonly inputType?: 'file';
}

/** Each backend must decide every portable kind, including capabilities it cannot implement. */
export type TargetCapabilities = {
  readonly [K in CapabilityKind]:
    | Missing
    | (Implementation &
        CapabilitySlice<K> &
        Pick<CapabilityTargetBinding, 'reservedProps' | 'needsSyncRecord' | 'roots'> &
        (K extends 'focus' ? FocusRealization : unknown) &
        (K extends 'anatomy' ? AnatomyRealization : unknown) &
        (K extends NativeControlKind ? Partial<DomControlRealization> : unknown));
};

const DRAWN_ANCHOR = 'The place follows the anchor as it is drawn.';
const native = { role: 'native' } as const;
const translated = (reason: string) => ({ role: 'translated', reason }) as const;
const emulated = (reason: string) => ({ role: 'emulated', reason }) as const;
const missing = (reason: string): Missing => ({ role: 'unsupported', reason });

export const DOM_CONTROLS = {
  'text-control': {
    ...translated('Preserve selection and defer controlled edits during composition.'),
    tag: 'input',
    factory: 'createTextControl',
    containEvents: true,
    multiline: 'textarea',
  },
  'image-view': {
    ...translated('Retire status callbacks when the image request changes.'),
    tag: 'img',
    factory: 'createImageView',
    containEvents: false,
  },
  'file-picker': {
    ...translated('Project native files to immutable selection facts.'),
    tag: 'input',
    factory: 'createFilePicker',
    containEvents: true,
    inputType: 'file',
  },
} as const satisfies Record<NativeControlKind, Implementation & DomControlRealization>;

const GPUI_KEEPS_SIZE = 'GPUI paints the root at the size of its layout.';

const web = {
  ...DOM_CONTROLS,
  overlay: translated('Keep logical ownership when the DOM surface moves.'),
  contextMenuInput: translated(
    'Recognize context-menu requests and hand their intent to the component.'
  ),
  positioning: translated('Resolve anchor placement against the viewport.'),
  boundary: translated('Arbitrate outside input across nested surfaces.'),
  focusScope: translated('Coordinate entry, trapping and restoration across portals.'),
  geometry: translated('Bind DOM measurement to a committed view revision.'),
  axis: translated('Normalize captured pointer samples and cancellation.'),
  scroll: translated('Preserve the selected scroll anchor across updates.'),
  window: emulated('Materialize a bounded keyed range with revocable leases.'),
  presence: emulated('Keep content mounted through exit and reversal.'),
  material: {
    ...translated('Coordinate preference gates and the glass of the host.'),
    reservedProps: ['preferenceSource', 'materialProvider'],
  },
  motion: translated('Scale the painted root with a spring and keep its speed between targets.'),
  hitParticipation: translated('Control root pointer hit participation without changing layout.'),
  focus: {
    ...translated('Publish focus and focus-visible from the active surface.'),
    needsSyncRecord: true,
  },
  focusRoving: translated('Coordinate ordered focus members and keyboard navigation.'),
  focusEntry: translated('Delegate focus entry to tabbable descendants or self fallback.'),
  accessible: translated('Project semantic state and activation to the root surface.'),
  trigger: {
    ...emulated('Share one activation surface across logical owners.'),
    reservedProps: ['puiTriggerParent'],
  },
  'control-label': {
    ...translated('Track the current target across logical rebinding.'),
    reservedProps: ['instanceAssociations'],
  },
  preferences: {
    ...translated('Publish media-query values including unknown results.'),
    reservedProps: ['preferenceSource'],
  },
  anatomy: {
    ...emulated('Maintain ordered logical role membership across moves.'),
    needsSyncRecord: true,
  },
  'style-rule': {
    ...translated('Restore earlier contributions when a rule withdraws.'),
    roots: ['element', 'native-control'],
  },
  'material-rule': translated('Submit active candidates to the material slot.'),
} as const satisfies TargetCapabilities;

const defaultPresencePolicies = {
  until: ['motion'],
  interrupt: ['reverse', 'wait', 'immediate'],
} as const;

const webWithRenderer = {
  ...web,
  window: { ...web.window, reservedProps: ['renderItem'] },
} as const satisfies TargetCapabilities;

/** The layout of a panel on one edge, as every native overlay takes it. */
const EDGE_LAYOUT = Object.keys(OVERLAY_LAYOUT_INPUTS) as (keyof typeof OVERLAY_LAYOUT_INPUTS)[];
const EDGE_LAYOUT_NAMES = overlayLayoutNames;

const gpui = {
  overlay: {
    ...native,
    inputs: ['open', 'portal', ...EDGE_LAYOUT],
    policies: EDGE_LAYOUT_NAMES,
    metadata: ['regions', 'boundaryStack', 'modal', 'availableSpace', 'layerRole'],
  },
  contextMenuInput: {
    ...native,
    inputs: ['disabled'],
    metadata: ['regions'],
    callback: 'declared',
  },
  positioning: {
    ...native,
    unexpressedAlignment: 'GPUI does not size a surface around the target.',
    inputs: [
      'placement',
      'align',
      'x',
      'y',
      'atPoint',
      'anchorWidth',
      'anchorHeight',
      'sideOffset',
      'overAnchor',
      'alignOffset',
      'avoidCollisions',
      'collisionPadding',
      'arrowWidth',
      'arrowHeight',
      'arrowRadius',
      'arrowPadding',
    ],
    // The place follows the window in every frame, which is `fixed`.
    policies: {
      placement: ['top', 'right', 'bottom', 'left'],
      align: ['start', 'center', 'end'],
      strategy: ['fixed'],
    },
    metadata: ['targetAlignment'],
    unexpressed: [{ input: 'excludeAnchorTranslation', reason: DRAWN_ANCHOR }],
    callback: 'none',
  },
  boundary: {
    ...native,
    inputs: ['closeOnEscape', 'closeOnOutsidePress', 'closeOnFocusOutside'],
    metadata: ['observation'],
    callback: 'declared',
  },
  // GPUI shows a focus ring after a key and hides it after a press, which is what `reason` asks.
  focusScope: {
    ...native,
    inputs: ['entry', 'trap', 'loop', 'reason'],
    policies: {
      entry: ['first', 'container', 'manual'],
      restore: ['none', 'previous'],
      reason: ['programmatic', 'keyboard', 'pointer'],
    },
  },
  geometry: {
    ...native,
    inputs: ['revision', 'request'],
    modes: ['exact', 'at-least'],
    callback: 'declared',
  },
  axis: {
    ...native,
    inputs: ['mode', 'reverse', 'disabled', 'readOnly', 'direction', 'epoch', 'contactBasis'],
    modes: ['horizontal', 'vertical', 'both'],
    policies: {
      activation: ['immediate', 'directional'],
      contactBasis: ['preserve-start', 'cancel-on-extent-change'],
    },
    metadata: ['regions'],
    callback: 'declared',
  },
  scroll: {
    ...native,
    inputs: ['mode', 'preserveAnchor'],
    modes: ['vertical', 'horizontal', 'both'],
    policies: { projection: ['auto', 'system', 'composed'] },
    metadata: ['publish', 'chrome', 'follow'],
    roots: ['element'],
  },
  window: missing('There is no keyed viewport materializer.'),
  // Content can stay while the springs of the root still move. An exit of its own duration has no
  // clock here.
  presence: {
    ...native,
    inputs: ['present', 'duration', 'interrupt', 'closedCase', 'enteredCase'],
    modes: ['transition', 'immediate'],
    policies: { until: ['motion'], interrupt: ['reverse', 'wait', 'immediate'] },
    metadata: ['path'],
    callback: 'declared',
  },
  material: {
    ...translated('Paint measured glass from the background that the application states.'),
    roots: ['element', 'native-control'],
    metadata: ['material'],
    callback: 'none',
  },
  // GPUI paints an element where it is told and at the opacity it is told, but not at another size.
  motion: {
    ...translated('Lead the place and the opacity of the root with springs.'),
    unexpressed: [
      { input: 'scale', reason: GPUI_KEEPS_SIZE, neutral: 1 },
      { input: 'grow', reason: GPUI_KEEPS_SIZE },
      { input: 'growAcross', reason: GPUI_KEEPS_SIZE },
      { input: 'sizeDelay', reason: GPUI_KEEPS_SIZE },
      { input: 'stretch', reason: GPUI_KEEPS_SIZE },
      { input: 'pull', reason: 'GPUI keeps a held root in place.' },
      { input: 'light', reason: 'GPUI keeps the fill of a held root.' },
      { input: 'hoverLight', reason: 'GPUI keeps the fill under the pointer.' },
      { input: 'fromAnchor', reason: 'GPUI shows a panel at its own place.' },
      { input: 'blur', reason: 'GPUI keeps the root sharp while it moves.' },
      { input: 'fold', reason: GPUI_KEEPS_SIZE },
    ],
  },
  hitParticipation: { ...native, inputs: ['mode', 'role'], metadata: ['debugLabel'] },
  'text-control': {
    ...native,
    inputs: [
      'value',
      'defaultValue',
      'disabled',
      'readOnly',
      'placeholder',
      'required',
      'autoComplete',
      'minLength',
      'maxLength',
      'name',
      'inputMode',
      'enterKeyHint',
      'rows',
      'cols',
      'wrap',
    ],
    metadata: ['reset', 'select'],
    callback: 'declared',
  },
  'image-view': {
    ...translated('Bind each image request to its mounted GPUI view.'),
    inputs: ['src', 'alt', 'decorative', 'fit'],
    callback: 'declared',
  },
  'file-picker': {
    ...translated('Use the GPUI path prompt with accept as a hint and publish file metadata.'),
    inputs: ['accept', 'multiple', 'disabled'],
    metadata: ['reset'],
    callback: 'declared',
  },
  focus: {
    ...native,
    plainRequests: true,
    inputs: ['disabled', 'participates', 'selected', 'active'],
    metadata: ['publish', 'command', 'blurCommand', 'scopeEntry'],
  },
  focusRoving: {
    ...translated('Coordinate ordered focus members and keyboard navigation.'),
    inputs: ['loop', 'orientation'],
    policies: {
      navigation: ['none', 'tab', 'arrow', 'tab+arrow'],
      orientation: ['vertical', 'horizontal', 'both'],
      entry: ['first', 'selected', 'active', 'manual'],
    },
  },
  // A region that takes the focus for itself only when nothing in it is a stop.
  focusEntry: {
    ...translated('Pass the focus of a key on to the first stop in the region.'),
    inputs: ['disabled'],
    policies: { strategy: ['descendant-first'], fallback: ['self'] },
  },
  accessible: {
    ...native,
    inputs: [
      'name',
      'pressed',
      'disabled',
      'checked',
      'level',
      'posInSet',
      'readOnly',
      'required',
      'invalid',
      'expanded',
      'hasPopup',
      'selected',
      'multiSelectable',
      'busy',
      'modal',
      'role',
      'orientation',
      'autocomplete',
      'live',
      'atomic',
      'hidden',
      'treeHidden',
      'valueMin',
      'valueMax',
      'valueNow',
      'valueText',
    ],
    unexpressed: [
      { input: 'current', reason: 'GPUI elements have no property for the current item.' },
      {
        input: 'id',
        reason: 'GPUI relates parts by no id, so the id of an element names nothing.',
      },
      {
        input: 'setSize',
        reason:
          'AccessKit reads the size of a set from an element around the set, not from its members.',
      },
      {
        relation: 'controls',
        reason: 'GPUI gives no part the identity of another one, which AccessKit relates parts by.',
      },
    ],
    metadata: ['role', 'nameFromContent', 'parts', 'relations'],
    metadataValues: { role: Object.keys(GPUI_ROLES) },
    callback: 'nullary',
  },
  trigger: translated('A trigger that composes no other trigger is its own anchor and surface.'),
  'control-label': translated('Publish the label text through the shared reference.'),
  preferences: translated(
    'Read GPUI motion and appearance. GPUI is a desktop toolkit, so its control profile is fine.'
  ),
  anatomy: {
    ...translated('Register a part only when its module looks up the role.'),
    missingTableOperations: nativeTableGaps,
  },
  'style-rule': {
    ...translated('Resolve the authored tokens against the element style.'),
    roots: ['element', 'native-control'],
  },
  'material-rule': {
    ...translated('Choose the one glass whose condition holds in this frame.'),
    unexpressedGlass: {
      lens: 'GPUI glass cannot see the track or bar under a held control, which keeps its fill.',
      fade: 'GPUI changes between glass and the fill at once.',
    },
  },
} as const satisfies TargetCapabilities;

const FLUTTER_NO_ORIENTATION = 'Flutter Semantics has no orientation property.';
const FLUTTER_NO_LABELLED_BY = 'Flutter Semantics has no labelledBy relation.';
const FLUTTER_COUNTS_SCROLLED = 'Flutter Semantics counts only the children of a scrolled list.';

const FLUTTER_NO_ARROW = 'The application resolves the fill that a Flutter arrow would continue.';

const flutter = {
  overlay: {
    ...native,
    inputs: ['open', ...EDGE_LAYOUT],
    policies: EDGE_LAYOUT_NAMES,
    metadata: ['regions', 'boundaryStack', 'modal', 'availableSpace', 'layerRole'],
    unexpressed: [
      {
        input: 'portal',
        reason: 'A Flutter overlay keeps its place in the tree and shows on top.',
      },
    ],
  },
  contextMenuInput: {
    ...translated('Recognize a right press, a long press and the menu keys.'),
    metadata: ['regions'],
    callback: 'declared',
  },
  positioning: {
    ...native,
    inputs: [
      'placement',
      'align',
      'x',
      'y',
      'atPoint',
      'anchorWidth',
      'anchorHeight',
      'sideOffset',
      'overAnchor',
      'alignOffset',
      'avoidCollisions',
      'collisionPadding',
    ],
    policies: {
      placement: ['top', 'right', 'bottom', 'left'],
      align: ['start', 'center', 'end'],
      strategy: ['fixed'],
    },
    unexpressedAlignment: 'Flutter does not size a surface around the target.',
    metadata: ['targetAlignment'],
    callback: 'none',
    unexpressed: [
      { input: 'excludeAnchorTranslation', reason: DRAWN_ANCHOR },
      { input: 'arrowWidth', reason: FLUTTER_NO_ARROW },
      { input: 'arrowHeight', reason: FLUTTER_NO_ARROW },
      { input: 'arrowRadius', reason: FLUTTER_NO_ARROW },
      { input: 'arrowPadding', reason: FLUTTER_NO_ARROW },
    ],
  },
  boundary: {
    ...native,
    inputs: ['closeOnEscape', 'closeOnOutsidePress', 'closeOnFocusOutside'],
    metadata: ['observation'],
    callback: 'declared',
  },
  // Flutter shows a focus ring after a key and hides it after a press, whoever moves the focus.
  focusScope: {
    ...native,
    inputs: ['entry', 'trap', 'loop', 'reason'],
    policies: {
      entry: ['first', 'container', 'manual'],
      restore: ['previous', 'none'],
      reason: ['programmatic', 'keyboard', 'pointer'],
    },
  },
  geometry: {
    ...native,
    inputs: ['revision', 'request'],
    modes: ['exact', 'at-least'],
    callback: 'declared',
  },
  axis: {
    ...native,
    roots: ['element'],
    inputs: ['mode', 'reverse', 'disabled', 'readOnly', 'direction', 'epoch', 'contactBasis'],
    modes: ['horizontal', 'vertical', 'both'],
    policies: {
      activation: ['immediate', 'directional'],
      contactBasis: ['preserve-start', 'cancel-on-extent-change'],
    },
    metadata: ['regions'],
    callback: 'declared',
  },
  scroll: {
    ...native,
    inputs: ['mode', 'preserveAnchor'],
    modes: ['vertical', 'horizontal', 'both'],
    policies: { projection: ['auto', 'system', 'composed'] },
    metadata: ['publish', 'chrome', 'follow'],
  },
  window: missing('There is no keyed viewport materializer.'),
  presence: {
    ...emulated('Retain the child while the exit transition runs.'),
    policies: defaultPresencePolicies,
    metadata: ['path'],
    callback: 'declared',
  },
  material: {
    ...translated('Paint measured glass over the in-app backdrop through ProtoGlass.'),
    roots: ['element', 'native-control'],
    metadata: ['material'],
    callback: 'none',
  },
  motion: {
    ...native,
    unexpressed: [
      { input: 'stretch', reason: 'Flutter keeps the size spring without velocity stretch.' },
      { input: 'hoverLight', reason: 'Flutter keeps the contact light without hover tracking.' },
      { input: 'fromAnchor', reason: 'Flutter fades and scales a panel beside its anchor.' },
      { input: 'offsetX', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'offsetY', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'slideX', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'slideY', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'followX', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'followY', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'sizeDelay', reason: 'Flutter starts the spring of the size at once.' },
      { input: 'blur', reason: 'Flutter keeps the root sharp while it moves.' },
      { input: 'fold', reason: 'Flutter shows a panel at its full height while it opens.' },
      { input: 'placeResponse', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'placeDamping', reason: 'Flutter keeps the root at the place of its layout.' },
      { input: 'laidOut', reason: 'Flutter shows the root at its new place at once.' },
    ],
  },
  hitParticipation: { ...native, inputs: ['mode', 'role'], metadata: ['debugLabel'] },
  'text-control': {
    ...native,
    inputs: [
      'value',
      'defaultValue',
      'disabled',
      'readOnly',
      'placeholder',
      'required',
      'autoComplete',
      'minLength',
      'maxLength',
      'name',
      'inputMode',
      'enterKeyHint',
      'rows',
      'cols',
      'wrap',
    ],
    metadata: ['reset', 'select'],
    unexpressed: [
      { input: 'minLength', reason: 'Flutter TextField has no minimum-length validation.' },
      { input: 'wrap', reason: 'Flutter TextField has no hard-wrap mode.' },
      { input: 'cols', reason: 'Flutter TextField has no column count.' },
    ],
    callback: 'declared',
  },
  'image-view': translated('Report the request of the shown image through its stream.'),
  'file-picker': missing('There is no native file selection binding.'),
  focus: {
    ...native,
    unexpressedPreventScroll: 'Flutter FocusNode has no preventScroll option.',
    plainRequests: true,
    inputs: ['disabled', 'participates', 'selected', 'active'],
    metadata: ['publish', 'command', 'blurCommand', 'scopeEntry'],
  },
  focusRoving: {
    ...translated('Compute the tab stop of a group from the focus tree.'),
    inputs: ['loop', 'orientation'],
  },
  focusEntry: translated('Skip the region while a descendant is a tab stop.'),
  accessible: {
    ...native,
    inputs: [
      'name',
      'role',
      'orientation',
      'pressed',
      'disabled',
      'checked',
      'level',
      'readOnly',
      'required',
      'invalid',
      'expanded',
      'selected',
      'live',
      'valueMin',
      'valueMax',
      'valueNow',
      'valueText',
      'hidden',
      'treeHidden',
      'modal',
    ],
    hostLimits: {
      orientation: FLUTTER_NO_ORIENTATION,
    },
    unexpressed: [
      { input: 'busy', reason: 'Flutter Semantics has no busy property.' },
      { input: 'orientation', reason: FLUTTER_NO_ORIENTATION },
      { input: 'current', reason: 'Flutter Semantics has no current property.' },
      { input: 'hasPopup', reason: 'Flutter Semantics has no hasPopup property.' },
      { input: 'autocomplete', reason: 'Flutter Semantics has no autocomplete property.' },
      { input: 'multiSelectable', reason: 'Flutter Semantics has no multiSelectable property.' },
      { input: 'atomic', reason: 'Flutter Semantics has no atomic property.' },
      { input: 'level', role: 'treeitem', reason: 'Flutter Semantics levels only headings.' },
      { input: 'id', reason: 'Flutter Semantics has one identifier, the key of the part.' },
      { input: 'posInSet', reason: FLUTTER_COUNTS_SCROLLED },
      { input: 'setSize', reason: FLUTTER_COUNTS_SCROLLED },
      { relation: 'describedBy', reason: 'Flutter Semantics has no describedBy relation.' },
      { relation: 'labelledBy', reason: FLUTTER_NO_LABELLED_BY },
      { relation: 'errorMessage', reason: 'Flutter Semantics has no errorMessage relation.' },
    ],
    unexpressedRoles: {
      separator: 'Flutter Semantics has no separator role.',
      meter: 'Flutter Semantics has no meter role.',
      toolbar: 'Flutter Semantics has no toolbar role.',
      listbox: 'Flutter Semantics has no listbox role.',
      option: 'Flutter Semantics has no option role.',
      tree: 'Flutter Semantics has no tree role.',
      treeitem: 'Flutter Semantics has no treeitem role.',
      spinbutton: 'Flutter names a spin button role that its own checks refuse in every tree.',
      combobox: 'Flutter names a combobox role that its own checks refuse in every tree.',
      tooltip: 'Flutter names a tooltip role that its own checks refuse in every tree.',
    },
    metadata: ['role', 'nameFromContent', 'parts', 'relations'],
    metadataValues: {
      role: FLUTTER_ROLES,
    },
  },
  trigger: translated('A trigger that composes no other trigger is its own anchor and surface.'),
  'control-label': {
    ...translated('Publish the label text through the shared reference.'),
    reservedProps: ['instanceAssociations'],
  },
  preferences: translated('Translate ambient platform preferences to portable values.'),
  anatomy: {
    ...translated('Join an inherited family scope and order its parts by the element tree.'),
    missingTableOperations: nativeTableGaps,
  },
  'style-rule': {
    ...translated('Resolve active token contributions into widget styles.'),
    roots: ['element', 'native-control'],
  },
  'material-rule': {
    ...translated('Select the glass candidate whose condition holds alone.'),
    inputs: ['when'],
    metadata: ['candidate'],
    unexpressedGlass: {
      labels: 'Flutter paints the labels after the lens under them, which cannot bend them.',
    },
  },
} as const satisfies TargetCapabilities;

export type ReservedHostProp =
  | Extract<
      (typeof web | typeof webWithRenderer | typeof gpui | typeof flutter)[CapabilityKind],
      { readonly reservedProps: readonly string[] }
    >['reservedProps'][number]
  | 'className';
export type RootHostProp = ReservedHostProp | 'className';
export type CapabilityImplementation = Implementation &
  CapabilityTargetBinding &
  FocusRealization &
  AnatomyRealization &
  Partial<DomControlRealization> & {
    readonly reservedProps?: readonly ReservedHostProp[];
  };
type Realizations = Readonly<Record<CapabilityKind, CapabilityImplementation | Missing>>;

/** Language mechanics are independent of the UI framework. */
const LANGUAGES = {
  typescript: { fileExtension: '.ts', ownership: 'managed' },
  rust: { fileExtension: '.rs', ownership: 'move' },
  dart: { fileExtension: '.dart', ownership: 'managed' },
} as const;
type Language = keyof typeof LANGUAGES;
type LanguageFacts = (typeof LANGUAGES)[Language];

export interface TargetDescription {
  readonly name: ProtoTarget;
  readonly language: Language;
  readonly fileExtension: LanguageFacts['fileExtension'];
  readonly publication: 'synchronous' | 'deferred';
  readonly events: 'listener-props' | 'emit' | 'dom-events' | 'native-callbacks';
  readonly ownership: LanguageFacts['ownership'];
  /** Root input routing when a view composes another logical component. */
  readonly composedRootInput: 'verified-trigger' | 'declared-trigger' | 'isolated-press' | 'native';
  /** A component whose root is its slot can still own actions, tasks and a view lifetime. */
  readonly slotRootOwner?: true;
  /** The component is an element of its own, which a root that adds nothing to it becomes. */
  readonly hostRoot?: true;
  /** Host-level props accepted on every element-rooted component and merged into its root. */
  readonly rootProps?: readonly RootHostProp[];
  readonly realizations: Realizations;
}

/** The structured identity of an explicitly tracked Table operation gap in this host. */
export function anatomyTableGap(
  description: TargetDescription,
  operation: string
): ComponentIRDiagnosticIdentity | undefined {
  if (operation !== 'tableCell' && operation !== 'tableValidity') return;
  const anatomy = description.realizations.anatomy;
  if (anatomy.role === 'unsupported') return;
  const trackingRef = anatomy.missingTableOperations?.[operation];
  return trackingRef
    ? { criterion: ['capability-lowering'], capabilityKey: `anatomy.${operation}`, trackingRef }
    : undefined;
}

// Analysis is cached by target name. Its shared policy tables must stay fixed,
// including the arrays and records nested inside a capability decision.
function freezeDescription<T extends object>(value: T): T {
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value))
      if (child !== null && typeof child === 'object') freezeDescription(child);
  }
  return value;
}

function describe(host: Omit<TargetDescription, 'fileExtension' | 'ownership'>): TargetDescription {
  return freezeDescription({ ...host, ...LANGUAGES[host.language] });
}

export const TARGET_DESCRIPTIONS: Readonly<Record<ProtoTarget, TargetDescription>> = Object.freeze({
  react: describe({
    name: 'react',
    slotRootOwner: true,
    composedRootInput: 'verified-trigger',
    rootProps: ['className'],
    realizations: webWithRenderer,
    language: 'typescript',
    publication: 'deferred',
    events: 'listener-props',
  }),
  vue3: describe({
    name: 'vue3',
    composedRootInput: 'declared-trigger',
    slotRootOwner: true,
    realizations: web,
    language: 'typescript',
    publication: 'synchronous',
    events: 'emit',
  }),
  vue2: describe({
    name: 'vue2',
    composedRootInput: 'declared-trigger',
    slotRootOwner: true,
    realizations: web,
    language: 'typescript',
    publication: 'synchronous',
    events: 'emit',
  }),
  'web-components': describe({
    name: 'web-components',
    composedRootInput: 'isolated-press',
    slotRootOwner: true,
    hostRoot: true,
    realizations: {
      ...webWithRenderer,
      focus: {
        ...webWithRenderer.focus,
        roots: ['element', 'native-control', 'slot'],
      },
      trigger: {
        ...webWithRenderer.trigger,
        roots: ['element', 'native-control', 'slot'],
      },
      // The custom element itself receives what a slot root declares.
      accessible: { ...webWithRenderer.accessible, roots: ['element', 'native-control', 'slot'] },
      'style-rule': {
        ...webWithRenderer['style-rule'],
        roots: ['element', 'native-control', 'svg', 'slot'],
      },
    },
    language: 'typescript',
    publication: 'deferred',
    events: 'dom-events',
  }),
  gpui: describe({
    name: 'gpui',
    composedRootInput: 'native',
    realizations: gpui,
    language: 'rust',
    publication: 'deferred',
    events: 'native-callbacks',
  }),
  flutter: describe({
    name: 'flutter',
    composedRootInput: 'native',
    realizations: flutter,
    language: 'dart',
    publication: 'deferred',
    events: 'listener-props',
  }),
});
