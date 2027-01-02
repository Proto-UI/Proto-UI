/**
 * Machine-checkable 0.4 Authoring API contract metadata shared across
 * `@proto.ui/core/authoring`, the compiler frontend/producer, and parity guards.
 */

export const AUTHORING_PREFERENCE_KEYS = [
  'preference.reducedMotion',
  'preference.reducedTransparency',
  'preference.contrast',
  'preference.forcedColors',
  'preference.colorScheme',
  'styleSupport.backdropBlur4px',
  'preference.controlProfile',
  'preference.viewport',
] as const;

export type AuthoringPreferenceKey = (typeof AUTHORING_PREFERENCE_KEYS)[number];

/**
 * Closed typed accessible state table for 0.4 `asAccessible().state(key, handle)`.
 * Key names match `packages/modules/a11y/src/web-attributes.ts` and `C-TABLE-STRUCTURE-0001`
 * (`columnCount`, `columnIndex`, `columnSpan` project to `aria-colcount`, `aria-colindex`, `aria-colspan`).
 */
export const AUTHORING_ACCESSIBLE_STATE_SPECS = /* @__PURE__ */ Object.freeze({
  pressed: { kind: 'boolean' },
  disabled: { kind: 'boolean' },
  checked: {
    kind: 'bool-or-enum',
    values: ['true', 'false', 'mixed'] as const,
  },
  readOnly: { kind: 'boolean' },
  required: { kind: 'boolean' },
  // '' says nothing: a row without children is neither open nor closed.
  expanded: { kind: 'bool-or-enum', values: ['true', 'false', ''] as const },
  hasPopup: {
    kind: 'bool-or-enum',
    values: ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'] as const,
  },
  selected: { kind: 'boolean' },
  current: {
    kind: 'enum',
    values: ['false', 'true', 'page', 'step', 'location', 'date', 'time'] as const,
    allowEmpty: true,
  },
  hidden: { kind: 'boolean' },
  invalid: { kind: 'boolean' },
  modal: { kind: 'boolean' },
  busy: { kind: 'boolean' },
  live: {
    kind: 'enum',
    values: ['off', 'polite', 'assertive'] as const,
  },
  atomic: { kind: 'boolean' },
  autocomplete: {
    kind: 'enum',
    values: ['none', 'inline', 'list', 'both'] as const,
  },
  multiSelectable: { kind: 'boolean' },
  orientation: {
    kind: 'enum',
    values: ['horizontal', 'vertical'] as const,
    allowEmpty: true,
  },
  valueMin: { kind: 'finite-number' },
  valueMax: { kind: 'finite-number' },
  valueNow: { kind: 'finite-number' },
  valueText: { kind: 'text' },
  rowCount: { kind: 'table-count' },
  columnCount: { kind: 'table-count' },
  rowIndex: { kind: 'positive-int' },
  columnIndex: { kind: 'positive-int' },
  rowSpan: { kind: 'positive-int' },
  columnSpan: { kind: 'positive-int' },
  level: { kind: 'positive-int' },
  posInSet: { kind: 'positive-int' },
  setSize: { kind: 'table-count' },
} as const);

/** Compiler-facing ARIA attribute names, kept separate so runtime bundles drop them. */
export const AUTHORING_ACCESSIBLE_ARIA = /* @__PURE__ */ Object.freeze({
  pressed: 'aria-pressed',
  disabled: 'aria-disabled',
  checked: 'aria-checked',
  readOnly: 'aria-readonly',
  required: 'aria-required',
  expanded: 'aria-expanded',
  hasPopup: 'aria-haspopup',
  selected: 'aria-selected',
  current: 'aria-current',
  hidden: 'aria-hidden',
  invalid: 'aria-invalid',
  modal: 'aria-modal',
  busy: 'aria-busy',
  live: 'aria-live',
  atomic: 'aria-atomic',
  autocomplete: 'aria-autocomplete',
  multiSelectable: 'aria-multiselectable',
  orientation: 'aria-orientation',
  valueMin: 'aria-valuemin',
  valueMax: 'aria-valuemax',
  valueNow: 'aria-valuenow',
  valueText: 'aria-valuetext',
  rowCount: 'aria-rowcount',
  columnCount: 'aria-colcount',
  rowIndex: 'aria-rowindex',
  columnIndex: 'aria-colindex',
  rowSpan: 'aria-rowspan',
  columnSpan: 'aria-colspan',
  level: 'aria-level',
  posInSet: 'aria-posinset',
  setSize: 'aria-setsize',
} as const satisfies Record<string, string> & {
  [K in keyof typeof AUTHORING_ACCESSIBLE_STATE_SPECS]: string;
});

export type AuthoringAccessibleStateKey = keyof typeof AUTHORING_ACCESSIBLE_STATE_SPECS;
export type AuthoringAccessibleStateSpec =
  (typeof AUTHORING_ACCESSIBLE_STATE_SPECS)[AuthoringAccessibleStateKey];

export const AUTHORING_ACCESSIBLE_STATE_KEYS = /* @__PURE__ */ Object.freeze(
  Object.keys(AUTHORING_ACCESSIBLE_STATE_SPECS) as AuthoringAccessibleStateKey[]
);

/**
 * Closed WAI-ARIA concrete role table for 0.4 `asAccessible().role(...)`.
 * Dynamic reactive roles may additionally emit `''` to withdraw the role attribute
 * (for example decorative separators).
 */
export const AUTHORING_ACCESSIBLE_ROLES = /* @__PURE__ */ Object.freeze([
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'mark',
  'marquee',
  'math',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'meter',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
] as const);

export type AuthoringAccessibleRole = (typeof AUTHORING_ACCESSIBLE_ROLES)[number];
export type AuthoringAccessibleRoleValue = AuthoringAccessibleRole | '';

export const AUTHORING_HIT_PARTICIPATION_MODES = [
  'participating',
  'disabled',
  'passthrough',
] as const;

export type AuthoringHitParticipationMode = (typeof AUTHORING_HIT_PARTICIPATION_MODES)[number];

export const AUTHORING_MOTION_INPUTS = [
  'scale',
  'response',
  'damping',
  'grow',
  'pull',
  'light',
  'opacity',
  'growAcross',
  'stretch',
  'hoverLight',
  'fromAnchor',
  'offsetX',
  'offsetY',
  'slideX',
  'slideY',
  'followX',
  'followY',
  'sizeDelay',
  'blur',
  'fold',
  'placeResponse',
  'placeDamping',
  'laidOut',
] as const;

export type AuthoringMotionInput = (typeof AUTHORING_MOTION_INPUTS)[number];

/** Why a constant cannot be this input. Values known only at run time have a defined result. */
export function motionInputError(name: AuthoringMotionInput, value: unknown): string | undefined {
  if (value === undefined && (name === 'response' || name === 'damping')) return 'is required';
  if (typeof value !== 'number') return undefined;
  if (!Number.isFinite(value)) return 'must be a finite number';
  if (name === 'grow' || name === 'growAcross' || /^(offset|slide)[XY]$/.test(name))
    return undefined;
  if (name === 'scale' || name === 'sizeDelay' || name === 'blur')
    return value < 0 ? 'must not be negative' : undefined;
  if (
    name === 'pull' ||
    name === 'light' ||
    name === 'opacity' ||
    name === 'fold' ||
    name === 'stretch' ||
    name === 'hoverLight' ||
    name === 'fromAnchor' ||
    name === 'followX' ||
    name === 'followY' ||
    name === 'laidOut'
  )
    return value < 0 || value > 1 ? 'must be from 0 to 1' : undefined;
  return value <= 0 ? 'must be greater than 0' : undefined;
}

/** A part states its size in one way: as a factor or as a growth in px. */
export function motionSizeError(options: { scale?: unknown; grow?: unknown }): string | undefined {
  if ((options.scale === undefined) !== (options.grow === undefined)) return undefined;
  return 'needs either scale or grow, not both';
}

/** Opt-in C-PROPS-0009 empty/invalid fallback mode for 0.4 `def.props.define` descriptors. */
export const AUTHORING_PROP_EMPTY_MODES = ['fallback', 'accept'] as const;

export type AuthoringPropEmptyMode = (typeof AUTHORING_PROP_EMPTY_MODES)[number];

export const AUTHORING_DEF_NAMESPACES = [
  'view',
  'native',
  'anatomy',
  'props',
  'state',
  'expose',
  'event',
  'lifecycle',
  'context',
  'meta',
] as const;

export const AUTHORING_DATE_OPTIONS = {
  dateStyle: ['full', 'long', 'medium', 'short'],
  weekday: ['long', 'short', 'narrow'],
  year: ['numeric', '2-digit'],
  month: ['numeric', '2-digit', 'long', 'short', 'narrow'],
  day: ['numeric', '2-digit'],
} as const;

export const AUTHORING_NUMBER_OPTIONS = {
  style: 'text',
  currency: 'text',
  currencyDisplay: 'text',
  currencySign: 'text',
  useGrouping: 'bool',
  minimumIntegerDigits: 'number',
  minimumFractionDigits: 'number',
  maximumFractionDigits: 'number',
  minimumSignificantDigits: 'number',
  maximumSignificantDigits: 'number',
  signDisplay: 'text',
} as const;

export const AUTHORING_DEF_METHODS = [
  'callbacks',
  'declareDecoration',
  'rule',
  'observe',
  'derive',
  'action',
  'task',
] as const;

export const AUTHORING_NAMESPACE_MEMBERS = /* @__PURE__ */ Object.freeze({
  view: [
    'overlay',
    'positioning',
    'boundary',
    'focusScope',
    'contextMenuInput',
    'focusRoving',
    'focusEntry',
    'geometry',
    'axis',
    'scroll',
    'window',
    'presence',
    'material',
    'motion',
    'hitParticipation',
  ] as const,
  native: ['link', 'textControl', 'imageView', 'filePicker'] as const,
  anatomy: ['claim', 'subscribeParts'] as const,
  props: ['define'] as const,
  state: ['define'] as const,
  expose: ['query', 'method', 'state', 'action', 'value', 'event', 'controlled'] as const,
  event: ['on', 'onGlobal'] as const,
  lifecycle: ['onCreated', 'onMounted', 'onUpdated', 'onUnmounted', 'onBeforeDispose'] as const,
  context: ['provide', 'consume', 'consumeOptional'] as const,
  meta: ['preference'] as const,
});

export const AUTHORING_TRAIT_EXPORTS = [
  'asFocusable',
  'asAccessible',
  'asTrigger',
  'asControlLabel',
  'asFocusScope',
] as const;

export const AUTHORING_PORTABLE_VALUE_EXPORTS = [
  'tw',
  'equals',
  'data',
  'date',
  'number',
  'text',
  'list',
  'createContextKey',
  'createAnatomyFamily',
  'declareExtern',
  'delay',
  'asFocusScope',
  'asFocusable',
  'asAccessible',
  'asTrigger',
  'asControlLabel',
  'defineAsHook',
  'definePrototype',
] as const;

/** Host-side runtime bindings exported by `@proto.ui/core/authoring` outside portable `.proto.ts` source. */
export const AUTHORING_HOST_ONLY_VALUE_EXPORTS = [
  'bindAuthoring',
  'bindTaskExtern',
  'InputRejection',
] as const;

export const AUTHORING_HOST_ONLY_TYPE_EXPORTS = ['AuthoringHost', 'InputRejection'] as const;

export const AUTHORING_PORTABLE_TYPE_EXPORTS = [
  'Presence',
  'Option',
  'Result',
  'StyleTokens',
  'OwnedDecorationTarget',
  'DataOperations',
  'PlainRecord',
  'PlainValue',
  'DataShape',
  'DateOperations',
  'DateFormatOptions',
  'NumberFormatOptions',
  'NumberOperations',
  'CallbackList',
  'TextOperations',
  'ListOperations',
  'TypedHandle',
  'PropHandle',
  'DerivedHandle',
  'ConsumedContext',
  'StateHandle',
  'PreferenceKey',
  'PreferenceValues',
  'PreferenceHandle',
  'ReadHandle',
  'ContextKey',
  'AnatomyCardinality',
  'AnatomyRelation',
  'AnatomyFamilySpec',
  'AnatomyScrollbars',
  'AnatomyFamily',
  'PartRequestResult',
  'PartState',
  'PartView',
  'OrderedParts',
  'TableCoordinates',
  'AnatomyOrder',
  'AnatomyDefinition',
  'EventHandle',
  'ActionHandle',
  'TaskHandle',
  'ExternHandle',
  'TaskExtern',
  'Props',
  'PropsDefinition',
  'ReadContext',
  'NumberConstraints',
  'NumberListSortOrder',
  'NumberListConstraints',
  'StateDefinition',
  'ActionContext',
  'ActionContextContext',
  'PresenceConfigurePatch',
  'PresenceInterrupt',
  'PresenceOwnerHandle',
  'PresencePath',
  'PresencePathEnd',
  'PresenceViewHandle',
  'ScrollViewHandle',
  'FollowingScrollViewHandle',
  'TaskContext',
  'TextSelectionFacts',
  'TextEditFacts',
  'FileSelectionFacts',
  'ImageStatus',
  'ViewStamp',
  'GeometrySample',
  'AvailableLayoutOptions',
  'AxisSample',
  'ScrollAxisFacts',
  'ScrollSurfaceFacts',
  'DualAxisScrollOptions',
  'WindowSample',
  'PresenceSample',
  'MaterialIntent',
  'MaterialBackend',
  'MaterialDecision',
  'MaterialMotion',
  'MaterialSourceRequest',
  'MaterialCandidate',
  'MaterialSample',
  'OverlayPlacement',
  'OverlayAlign',
  'DismissReason',
  'PositionSample',
  'TargetAlignmentConstraints',
  'TargetAlignmentRequest',
  'TargetAlignmentStatus',
  'FocusScopeOptions',
  'FocusScopeActivationOptions',
  'FocusScopeViewHandle',
  'OverlayViewHandle',
  'ContextMenuInputIntent',
  'ContextMenuInputOptions',
  'FocusRovingOptions',
  'FocusRoving',
  'HitParticipationMode',
  'ViewDefinition',
  'NativeDefinition',
  'FocusRequestOptions',
  'Focusable',
  'AccessibleAutocompleteValue',
  'AccessibleCheckedValue',
  'AccessibleHasPopupValue',
  'AccessibleLiveValue',
  'AccessibleOrientationValue',
  'AccessibleRole',
  'AccessibleRoleValue',
  'AccessibleStateValues',
  'AccessibleStateKey',
  'Accessible',
  'ControlLabel',
  'AsHook',
  'ExposeDefinition',
  'PointerFacts',
  'KeyFacts',
  'PressCommitFacts',
  'InputReadContext',
  'InputResponse',
  'EventDefinition',
  'LifecycleDefinition',
  'ContextDefinition',
  'HitParticipationViewHandle',
  'MetaDefinition',
  'Definition',
  'Prototype',
  'TemplateNode',
  'SvgNode',
  'SvgFactories',
  'Renderer',
] as const;

// A bundle of an app drops this table. Only checks of the compiler read it.
export const AUTHORING_INTERFACE_MEMBERS = /* @__PURE__ */ (() =>
  Object.freeze({
    Definition: [...AUTHORING_DEF_NAMESPACES, ...AUTHORING_DEF_METHODS],
    ViewDefinition: AUTHORING_NAMESPACE_MEMBERS.view,
    NativeDefinition: AUTHORING_NAMESPACE_MEMBERS.native,
    AnatomyDefinition: AUTHORING_NAMESPACE_MEMBERS.anatomy,
    PropsDefinition: AUTHORING_NAMESPACE_MEMBERS.props,
    StateDefinition: AUTHORING_NAMESPACE_MEMBERS.state,
    ExposeDefinition: AUTHORING_NAMESPACE_MEMBERS.expose,
    EventDefinition: AUTHORING_NAMESPACE_MEMBERS.event,
    LifecycleDefinition: AUTHORING_NAMESPACE_MEMBERS.lifecycle,
    ContextDefinition: AUTHORING_NAMESPACE_MEMBERS.context,
    MetaDefinition: AUTHORING_NAMESPACE_MEMBERS.meta,
    AnatomyOrder: [
      'partsOf',
      'descendantsOf',
      'indexOfSelf',
      'idOfSelf',
      'tableCell',
      'tableValidity',
    ] as const,
    OrderedParts: [
      'length',
      'at',
      'where',
      'whereIn',
      'values',
      'record',
      'indexOfState',
      'indexOfId',
      'step',
      'matchPrefix',
    ] as const,
    PartView: ['id', 'get', 'getExpose', 'request', 'call', 'focusSelf'] as const,
    HitParticipationViewHandle: ['configure', 'registerSelfRegion'] as const,
    PresenceConfigurePatch: [
      'coldEntryPreparation',
      'duration',
      'enterDuration',
      'leaveDuration',
      'interrupt',
      'easing',
      'channelEasing',
      'closed',
      'entered',
    ] as const,
    PresenceOwnerHandle: ['ref', 'onCompletionRequest', 'publish', 'settle', 'isCurrent'] as const,
    PresenceViewHandle: ['controls', 'configure', 'interrupt', 'setPresent', 'owner'] as const,
    ScrollViewHandle: [
      'axes',
      'projection',
      'scrolling',
      'horizontal',
      'vertical',
      'moveTo',
      'request',
    ] as const,
    FollowingScrollViewHandle: [
      'atEnd',
      'axes',
      'following',
      'horizontal',
      'moveTo',
      'pauseFollowing',
      'projection',
      'request',
      'scrolling',
      'toEnd',
      'vertical',
    ] as const,
    OverlayViewHandle: [
      'afterViewReconciled',
      'registerAnchorId',
      'openOverlay',
      'close',
      'toggle',
      'isOpen',
    ] as const,
    FocusScopeViewHandle: [
      'activate',
      'deactivate',
      'isActive',
      'configure',
      'focusFirst',
      'focusLast',
      'focusNext',
      'focusPrev',
      'focusSelected',
    ] as const,
    ContextMenuInputOptions: ['anatomy', 'inputRole', 'disabled', 'onIntent'] as const,
    ReadContext: ['get'] as const,
    ActionContextContext: ['read', 'tryRead', 'update', 'tryUpdate'] as const,
    ActionContext: [
      'captureViewOperation',
      'get',
      'now',
      'isCurrentView',
      'anatomy',
      'targetAlignment',
      'set',
      'emit',
      'focusSelf',
      'start',
      'cancel',
      'context',
    ] as const,
    TaskContext: ['get', 'now', 'set', 'await'] as const,
    InputReadContext: ['get'] as const,
    InputResponse: ['preventDefault'] as const,
    Focusable: ['focused', 'focusVisible', 'focusSelf', 'blurSelf', 'configure', 'roving'] as const,
    FocusRoving: [
      'focusFirst',
      'focusLast',
      'focusNext',
      'focusPrev',
      'focusSelected',
      'configure',
    ] as const,
    Accessible: [
      'id',
      'role',
      'nameFromContent',
      'name',
      'part',
      'state',
      'relation',
      'tree',
      'action',
    ] as const,
    ControlLabel: ['label', 'target'] as const,
    DataOperations: ['admit', 'of', 'isEmpty', 'textLength'] as const,
    DateOperations: ['format'] as const,
    NumberOperations: ['format', 'parse', 'canFormat'] as const,
    CallbackList: ['subscribe', 'dispatch'] as const,
    TextOperations: [
      'utf16Length',
      'sliceUtf16',
      'trim',
      'keep',
      'lowercase',
      'fold',
      'contains',
      'fromNumber',
    ] as const,
    ListOperations: [
      'copy',
      'contains',
      'unique',
      'without',
      'append',
      'take',
      'length',
      'concat',
      'retain',
      'withoutAll',
      'join',
      'indexOf',
      'at',
      'with',
      'withoutAt',
      'sum',
      'children',
      'ancestors',
      'preorder',
    ] as const,
    Renderer: ['decoration', 'get', 'nativeControl', 'svg', 'slot', 'el', 'child'] as const,
    SvgFactories: [
      'root',
      'g',
      'path',
      'circle',
      'rect',
      'line',
      'polyline',
      'ellipse',
      'polygon',
    ] as const,
  }))();
