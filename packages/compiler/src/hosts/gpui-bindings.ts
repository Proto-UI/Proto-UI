/**
 * GPUI SDK bindings separated from the component owner shell: storage place layout,
 * entity field wiring, root event listeners, and all GPUI-admitted capabilities.
 * Verified against pinned GPUI SDK traits (Styled, InteractiveElement,
 * StatefulInteractiveElement, IntoElement, Context::listener) and proto_ui_gpui_support.
 */
import type { OverlayRegions } from './gpui-anatomy.ts';
import { GPUI_ROLES } from '../ir/gpui-roles.ts';
import {
  capabilityOf,
  hasSlot,
  stmtExprs,
  viewNodes,
  walkReachable,
  type CapabilityUse,
  type PresenceEndpoint,
  type PresenceLength,
  type PresencePath,
  type PresenceTranslation,
  type ComponentBody,
  type EventConnection,
  type HtmlView,
  type MaterialCandidate,
  type MaterialSlot,
} from '../ir.ts';
import { PRESENCE_CASES } from '../capabilities.ts';
import type { BodyAnalysis, ControlLabelFact } from '../middle.ts';
import {
  GPUI_PERCENTAGE_WIDTH_TOKEN,
  admitGpuiStyleVariable,
  gpuiNamedByDescendants,
  gpuiRole,
  gpuiRoleChoices,
  isActivationSurface,
  isGpuiPercentageWidthToken,
} from '../targets/gpui-admission.ts';
import type { StyleVariable } from '../style-variables.ts';
import {
  path,
  type Bound,
  type Expr,
  type Field,
  type Param,
  type Stmt,
  type Type,
} from '../emit/rust-ast.ts';
import {
  rBin,
  rBool,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../emit/rust-data.ts';
import type { RustBody, RustStorageBinding } from '../emit/rust-local.ts';
import { controlLabelField, controlLabelInit, presentsLabel } from './gpui-control-label.ts';

type LiquidGlass = Extract<MaterialCandidate, { intent: 'liquid-glass' }>;

export const gpuiStmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
export const gpuiAssign = (left: Expr, right: Expr): Stmt =>
  gpuiStmt({ kind: 'binary', op: '=', left, right });
const gpuiLifetime = (name: string) => ({ kind: 'lifetime' as const, name });
export const gpuiCx = rPath('cx');
export const gpuiCxType: Type = { kind: 'ref', mut: true, to: rType('Cx', [rType('Self')]) };
const gpuiStyType: Type = { kind: 'ref', mut: true, to: rType('Sty') };
const gpuiFnBound = (params: Type[], ret?: Type) => ({
  kind: 'path' as const,
  path: { segments: [{ name: 'Fn', fn: { params, ret } }] },
});

export const gpuiClosure = (params: string[], body: Expr, move = false): Expr => ({
  kind: 'closure',
  move,
  params: params.map((p) => ({ pat: p === '_' ? { kind: 'wild' } : rIdent(p) })),
  body,
});

/** A deferred entry's failure is emitted once it runs. */
export const gpuiReportFailure = (mayFail: boolean): Expr =>
  mayFail
    ? gpuiClosure(['f', 'c'], rMethod(rPath('c'), 'emit', [rPath('f')]))
    : gpuiClosure(['_', '_'], { kind: 'block', block: { stmts: [] } });

const node = rPath('node');
const setNode = (value: Expr) => gpuiAssign(node, value);
export const capInput = (cap: CapabilityUse | undefined, name: string) =>
  cap?.inputs.find((input) => input.name === name)?.fn;

/** The root's own focus handle decides whether it is a tab stop, so nothing else may. */
export const gpuiManagesFocus = (root: boolean, caps: GpuiCapabilities): boolean =>
  root &&
  Boolean(
    caps.focusDisabled ||
    caps.focusParticipates ||
    caps.focusPublish ||
    caps.focusHeld ||
    caps.focusEntry ||
    caps.rovingMember ||
    caps.textControl ||
    caps.media?.kind === 'file-picker'
  );

/** The preferences GPUI can tell. Every other one keeps its initial `unknown`. */
const gpuiPreferences: ReadonlyMap<string, Expr> = new Map([
  ['preference.reducedMotion', rCall('p::reduced_motion', [gpuiCx])],
  // GPUI runs on desktop systems only.
  ['preference.controlProfile', rStr('fine')],
  // Desktop windows use the wide layout tier until a host reports otherwise.
  ['preference.viewport', rStr('wide')],
  [
    'preference.colorScheme',
    rMethod(rField(rPath('self'), 'color_scheme'), 'read', [rPath('window'), gpuiCx]),
  ],
]);

/** Publishes changed preferences before the view renders, so no frame shows the old ones. */
export function gpuiPreferenceStmts(
  caps: GpuiCapabilities,
  dispatch: (fn: string, args: Expr[], owner: Expr) => Stmt
): Stmt[] {
  if (!caps.preferences) return [];
  const { publish, keys } = caps.preferences;
  const [now, last] = [rPath('preferences'), rField(rPath('self'), 'preferences')];
  return [
    {
      kind: 'let',
      pat: rIdent('preferences'),
      init: {
        kind: 'tuple',
        items: keys.map((key) => gpuiPreferences.get(key) ?? rStr('unknown')),
      },
    },
    gpuiStmt({
      kind: 'if',
      cond: rBin('!=', last, now),
      then: {
        stmts: [
          gpuiAssign(last, now),
          dispatch(
            publish,
            keys.map((_, i) => rCall('String::from', [rField(now, String(i))])),
            rPath('self')
          ),
        ],
      },
    }),
  ];
}

/** Entity storage of the focus handle, of the listeners that publish its state and of the last
 * published preferences. */
export const gpuiHostFields = (caps: GpuiCapabilities) => [
  ...(caps.media
    ? [
        {
          name: 'media',
          type: rType(`p::media::${mediaType(caps.media)}`),
          value: rCall(`p::media::${mediaType(caps.media)}::default`),
        },
      ]
    : []),
  ...(caps.material
    ? [
        {
          name: 'glass',
          type: rType('p::glass::Kept'),
          value: rCall('p::glass::Kept::default'),
        },
      ]
    : []),
  ...(caps.focus
    ? [
        {
          name: 'focus_handle',
          type: rType('g::FocusHandle'),
          value: gpuiManagesFocus(true, caps)
            ? rMethod(rMethod(gpuiCx, 'focus_handle'), 'tab_stop', [{ kind: 'bool', value: true }])
            : rMethod(gpuiCx, 'focus_handle'),
        },
      ]
    : []),
  ...(caps.roving
    ? [
        {
          name: 'roving_group',
          type: rType('g::Entity', [rType('p::RovingGroup')]),
          value: rMethod(gpuiCx, 'new', [gpuiClosure(['_'], rCall('p::RovingGroup::new'))]),
        },
      ]
    : []),
  ...(caps.rovingMember
    ? [
        {
          name: 'roving_group',
          type: rType('Option', [rType('g::Entity', [rType('p::RovingGroup')])]),
          value: rCall('p::roving_shared_group', [rBorrow(rField(rPath('scope'), 'shared'))]),
        },
      ]
    : []),
  ...(caps.focusPublish
    ? [
        {
          name: 'focus_events',
          type: rType('p::FocusEvents'),
          value: rCall('p::FocusEvents::default'),
        },
      ]
    : []),
  ...(caps.focusEntry
    ? [
        {
          name: 'focus_entry',
          type: rType('p::FocusEntry'),
          value: rCall('p::FocusEntry::default'),
        },
      ]
    : []),
  ...(caps.preferences
    ? [
        {
          name: 'preferences',
          type: {
            kind: 'tuple',
            items: caps.preferences.keys.map(() => ({
              kind: 'ref',
              lifetime: 'static',
              to: rType('str'),
            })),
          } satisfies Type as Type,
          value: {
            kind: 'tuple',
            items: caps.preferences.keys.map(() => rStr('unknown')),
          } satisfies Expr as Expr,
        },
      ]
    : []),
  ...(caps.preferences?.keys.includes('preference.colorScheme')
    ? [
        {
          name: 'color_scheme',
          type: rType('p::ColorScheme'),
          value: rCall('p::ColorScheme::default'),
        },
      ]
    : []),
];

/** GPUI entity storage layout for props (`props.<name>`) and state (`field_<i>`). */
export const gpuiStorage: RustStorageBinding = {
  prop: (name, at) => rField(at === 'new' ? rPath('props') : rField(rPath(at), 'props'), name),
  field: (index, at) =>
    at === 'new' ? rPath(`field_${index}`) : rField(rPath(at), `field_${index}`),
  context: (index, at) =>
    rDeref(
      rMethod(
        at === 'new' ? rPath(`context_${index}`) : rField(rPath(at), `context_${index}`),
        'read'
      )
    ),
  optionalContext: (index, at) =>
    at === 'new' ? rPath(`context_${index}`) : rField(rPath(at), `context_${index}`),
  writeField: (index, value) => ({
    kind: 'binary',
    op: '=',
    left: rField(rPath('self'), `field_${index}`),
    right: value,
  }),
};

/** Resolved native GPUI capability declarations for one component body. */
interface GpuiCapabilities {
  readonly focus: boolean;
  /** The view holds the handle of a root that the author gave none. GPUI would keep that one with
   * the press, which an inactive window makes it forget. */
  readonly focusHeld: boolean;
  /** The root takes the focus of the keyboard for the first stop in it. */
  readonly focusEntry: boolean;
  /** Whether the focus goes to this root when the layer around it opens. */
  readonly focusScopeEntry: boolean;
  /** While this value holds, the root is neither a tab stop nor focusable. */
  readonly focusDisabled: string | undefined;
  readonly focusParticipates: string | undefined;
  /** The action that receives each focus change. */
  readonly focusPublish: string | undefined;
  /** The declared preferences and the action that receives them. */
  readonly preferences: { readonly publish: string; readonly keys: readonly string[] } | undefined;
  /** The public method that focuses the root. */
  readonly focusCommand: string | undefined;
  /** The public method that blurs the root when it holds the focus. */
  readonly focusBlurCommand: string | undefined;
  readonly controlLabel: ControlLabelFact | undefined;
  /** The springs that lead the root to its place. */
  readonly motion: CapabilityUse<'motion'> | undefined;
  /** Content that is gone stays until those springs rest. */
  readonly styled: boolean;
  readonly accessible: CapabilityUse<'accessible'> | undefined;
  readonly accessibleName: string | undefined;
  readonly accessiblePressed: string | undefined;
  readonly accessibleChecked: string | undefined;
  readonly accessibleLevel: string | undefined;
  readonly accessiblePosition: string | undefined;
  readonly accessibleSelected: string | undefined;
  readonly accessibleMultiSelectable: string | undefined;
  readonly accessibleDisabled: string | undefined;
  readonly accessibleReadOnly: string | undefined;
  readonly accessibleRequired: string | undefined;
  readonly accessibleInvalid: string | undefined;
  readonly accessibleExpanded: string | undefined;
  readonly accessibleHasPopup: string | undefined;
  readonly accessibleAutoComplete: string | undefined;
  readonly accessibleBusy: string | undefined;
  readonly accessibleModal: string | undefined;
  readonly accessibleRole: string | undefined;
  readonly accessibleOrientation: string | undefined;
  readonly accessibleLive: string | undefined;
  readonly accessibleAtomic: string | undefined;
  /** The value of a range, and the bounds that it lies between. */
  readonly accessibleRange: readonly { readonly set: string; readonly fn: string }[];
  readonly accessibleValueText: string | undefined;
  /** Keeps the element on screen and takes it from assistive technology. */
  readonly treeHidden: string | undefined;
  /** Hides the element from everyone, as the HTML attribute does. */
  readonly hidden: string | undefined;
  /** Each of these takes the focus away. */
  readonly focusBlocks: readonly string[];
  /** An action of the part focuses the part itself. */
  readonly focusesSelf: boolean;
  readonly styleRules: readonly {
    readonly when: string;
    readonly style: string;
    /** The decoration it styles instead of the root. */
    readonly target?: string;
  }[];
  /** Exposed number projection whose `--pui-percentage` paints pure percentage width. */
  readonly percentageWidthFn: string | undefined;
  /** Glass in place of the background of the root, and when the root asks for which. */
  readonly material:
    | {
        readonly slot: MaterialSlot;
        readonly rules: readonly { readonly when: string; readonly candidate: LiquidGlass }[];
      }
    | undefined;
  readonly positioning: CapabilityUse<'positioning'> | undefined;
  readonly overlay:
    | {
        readonly open?: string;
        readonly portal?: string;
        readonly regions?: OverlayRegions;
        /** Whether it takes part in presses and focus outside. */
        readonly stacked: boolean;
        /** Whether it covers the window, and takes every press and wheel on it. */
        readonly modal: boolean;
        /** Whether it stands in the middle of the window. */
        readonly centered: boolean;
        /** The overlay itself, where it lies on an edge of the window. */
        readonly edge: CapabilityUse | undefined;
        /** Whether it is drawn over the mask that opens with it. */
        readonly above: boolean;
      }
    | undefined;
  /** Whether the root draws its content, and how long it keeps it while it leaves. */
  readonly presence:
    | {
        readonly present: string;
        /** Without one, and without `motion`, a phase ends as soon as it begins. */
        readonly duration?: string;
        readonly motion: boolean;
        readonly path?: PresencePath;
        readonly use: CapabilityUse;
        readonly callback?: string;
      }
    | undefined;
  readonly boundary: CapabilityUse | undefined;
  readonly focusScope: CapabilityUse | undefined;
  readonly hitMode: string | undefined;
  readonly geometry:
    | {
        readonly revision: string;
        readonly request?: string;
        readonly mode: 'exact' | 'at-least';
        readonly callback?: string;
      }
    | undefined;
  readonly axis:
    | {
        readonly mode: 'horizontal' | 'vertical' | 'both';
        /** The input that names the axis instead of `mode`. */
        readonly modeInput: string | undefined;
        readonly activation: 'immediate' | 'directional';
        readonly contactBasis: 'preserve-start' | 'cancel-on-extent-change';
        readonly reverse?: string;
        readonly disabled?: string;
        readonly readOnly?: string;
        readonly direction?: string;
        readonly epoch?: string;
        readonly contactBasisInput: string | undefined;
        readonly regions:
          | {
              readonly family: string;
              readonly travelRole?: string;
              /** The part that it measures, where that is another one. */
              readonly geometryRole?: string;
            }
          | undefined;
        readonly callback: string;
      }
    | undefined;
  readonly roving:
    | {
        readonly navigation: string;
        readonly orientation: string;
        readonly entry: string;
        readonly orientationInput: string | undefined;
        readonly loopInput: string | undefined;
      }
    | undefined;
  readonly rovingMember:
    | { readonly selected: string | undefined; readonly active: string | undefined }
    | undefined;
  readonly scroll:
    | {
        readonly axis: 'vertical' | 'horizontal' | 'both';
        /** The action that receives the facts of a surface with two axes. */
        readonly publish: string | undefined;
        readonly preserveAnchor: string | undefined;
        readonly position: string | undefined;
        readonly callback: string | undefined;
      }
    | undefined;
  readonly media: CapabilityUse<'image-view'> | CapabilityUse<'file-picker'> | undefined;
  readonly textControl:
    | {
        readonly multiline: boolean;
        readonly value: string | undefined;
        readonly defaultValue: string | undefined;
        readonly disabled: string | undefined;
        readonly readOnly: string | undefined;
        readonly placeholder: string | undefined;
        readonly required: string | undefined;
        readonly autoComplete: string | undefined;
        readonly inputMode: string | undefined;
        readonly minLength: string | undefined;
        readonly cols: string | undefined;
        readonly wrap: string | undefined;
        readonly maxLength: string | undefined;
        readonly name: string | undefined;
        readonly enterKeyHint: string | undefined;
        readonly rows: string | undefined;
        readonly callback: string | undefined;
        readonly resetCommand: string | undefined;
        readonly selectCommand: string | undefined;
      }
    | undefined;
}

/** Whether a click on the root runs an action. */
export const gpuiRootPresses = (body: ComponentBody): boolean =>
  Boolean(
    body.connections?.some((c) => !c.scope && c.event === 'press.commit') ||
    (body.view.kind === 'element' && body.view.activate) ||
    capabilityOf(body.capabilities, 'accessible')?.callback
  );

export function resolveGpuiCapabilities(
  body: ComponentBody,
  info: BodyAnalysis,
  styleVariables: readonly StyleVariable[] = []
): GpuiCapabilities {
  const accessible = capabilityOf(body.capabilities, 'accessible');
  const focus = capabilityOf(body.capabilities, 'focus');
  const focusSelected = capInput(focus, 'selected');
  const focusActive = capInput(focus, 'active');
  const rovingCap = capabilityOf(body.capabilities, 'focusRoving');
  const preferences = capabilityOf(body.capabilities, 'preferences')?.meta;
  const positioning = capabilityOf(body.capabilities, 'positioning');
  const presence = capabilityOf(body.capabilities, 'presence');
  const overlay = capabilityOf(body.capabilities, 'overlay');
  const boundary = capabilityOf(body.capabilities, 'boundary');
  const geometry = capabilityOf(body.capabilities, 'geometry');
  const geometryRevision = capInput(geometry, 'revision');
  const axis = capabilityOf(body.capabilities, 'axis');
  const textControlCap = capabilityOf(body.capabilities, 'text-control');
  const scrollCap = capabilityOf(body.capabilities, 'scroll');
  const picker = capabilityOf(body.capabilities, 'file-picker');
  const styleRules = body.capabilities.flatMap((cap) => {
    if (cap.kind !== 'style-rule') return [];
    const when = capInput(cap, 'when');
    const style = capInput(cap, 'style');
    return when && style ? [{ when, style, target: cap.meta?.target }] : [];
  });
  const slot = capabilityOf(body.capabilities, 'material');
  const materialRules = body.capabilities.flatMap((cap) => {
    if (cap.kind !== 'material-rule') return [];
    const when = capInput(cap, 'when');
    const candidate = cap.meta?.candidate;
    return when && candidate?.intent === 'liquid-glass' ? [{ when, candidate }] : [];
  });
  const hasElementStyle = [...viewNodes(body.view)].some(
    (viewNode) => viewNode.kind === 'element' && Boolean(viewNode.style)
  );
  const focusHeld =
    !info.realizations.has('focus') &&
    gpuiRootPresses(body) &&
    Boolean(
      body.connections?.some(
        (c) => !c.scope && (c.event === 'press.cancel' || c.event === 'pointer.cancel')
      )
    );
  const rootDisabled =
    (body.view.kind === 'element' ? body.view.disabled : undefined) ??
    capInput(accessible, 'disabled');
  const controlDisabled = capInput(textControlCap ?? picker, 'disabled');
  const entry = capabilityOf(body.capabilities, 'focusEntry');
  const focusDisabled = focusHeld
    ? rootDisabled
    : (capInput(focus ?? entry, 'disabled') ?? controlDisabled);
  const hidden = capInput(accessible, 'hidden');
  return {
    media: picker ?? capabilityOf(body.capabilities, 'image-view'),
    focus:
      focusHeld || Boolean(entry ?? textControlCap ?? picker) || info.realizations.has('focus'),
    focusHeld,
    focusEntry: entry !== undefined,
    focusDisabled,
    focusParticipates: capInput(focus, 'participates'),
    focusScopeEntry: focus?.meta?.scopeEntry === true,
    focusPublish: focus?.meta?.publish,
    focusCommand: focus?.meta?.command,
    focusBlurCommand: focus?.meta?.blurCommand,
    preferences:
      preferences?.publish && preferences.items?.some((item) => gpuiPreferences.has(item.key))
        ? { publish: preferences.publish, keys: preferences.items.map((item) => item.key) }
        : undefined,
    controlLabel: info.controlLabel,
    styled: hasElementStyle || styleRules.length > 0,
    accessible,
    accessibleName: capInput(accessible, 'name'),
    accessiblePressed: capInput(accessible, 'pressed'),
    accessibleChecked: capInput(accessible, 'checked'),
    accessibleLevel: capInput(accessible, 'level'),
    accessiblePosition: capInput(accessible, 'posInSet'),
    accessibleSelected: capInput(accessible, 'selected'),
    accessibleMultiSelectable: capInput(accessible, 'multiSelectable'),
    accessibleDisabled: capInput(accessible, 'disabled'),
    accessibleReadOnly: capInput(accessible, 'readOnly'),
    accessibleRequired: capInput(accessible, 'required'),
    accessibleInvalid: capInput(accessible, 'invalid'),
    accessibleExpanded: capInput(accessible, 'expanded'),
    accessibleHasPopup: capInput(accessible, 'hasPopup'),
    accessibleAutoComplete: capInput(accessible, 'autocomplete'),
    accessibleBusy: capInput(accessible, 'busy'),
    accessibleModal: capInput(accessible, 'modal'),
    accessibleRole: capInput(accessible, 'role'),
    accessibleOrientation: capInput(accessible, 'orientation'),
    accessibleLive: capInput(accessible, 'live'),
    accessibleAtomic: capInput(accessible, 'atomic'),
    accessibleRange: [
      ['valueMin', 'aria_min_numeric_value'],
      ['valueMax', 'aria_max_numeric_value'],
      ['valueNow', 'aria_numeric_value'],
    ].flatMap(([name, set]) => {
      const fn = capInput(accessible, name!);
      return fn ? [{ set: set!, fn }] : [];
    }),
    accessibleValueText: capInput(accessible, 'valueText'),
    treeHidden: capInput(accessible, 'treeHidden'),
    hidden,
    focusesSelf: [...info.behaviors.values()].some(({ capOps }) => capOps.has('focus.focusSelf')),
    focusBlocks: [
      ...new Set([focusDisabled, controlDisabled, hidden].filter((fn) => fn !== undefined)),
    ],
    styleRules,
    percentageWidthFn: styleVariables.find(admitGpuiStyleVariable)?.fn,
    material: slot && { slot: slot.meta?.material ?? {}, rules: materialRules },
    positioning,
    presence: presence && {
      present: capInput(presence, 'present')!,
      duration: presence.mode === 'immediate' ? undefined : capInput(presence, 'duration'),
      motion: presence.mode === 'transition' && presence.policies?.until === 'motion',
      path: presence.meta?.path,
      use: presence,
      callback: presence.callback,
    },
    overlay: overlay
      ? {
          open: capInput(overlay, 'open'),
          portal: capInput(overlay, 'portal'),
          regions: overlay.meta?.regions,
          stacked: overlay.meta?.boundaryStack !== false,
          modal: overlay.meta?.modal === true,
          centered:
            overlay.meta?.availableSpace === true && !positioning && !gpuiEdgePanel(overlay),
          edge: gpuiEdgePanel(overlay) ? overlay : undefined,
          above: overlay.meta?.layerRole?.endsWith('-content') === true,
        }
      : undefined,
    boundary,
    focusScope: capabilityOf(body.capabilities, 'focusScope'),
    hitMode: capInput(capabilityOf(body.capabilities, 'hitParticipation'), 'mode'),
    geometry:
      geometry && geometryRevision
        ? {
            revision: geometryRevision,
            request: capInput(geometry, 'request'),
            mode: geometry.mode === 'exact' ? 'exact' : 'at-least',
            callback: geometry.callback,
          }
        : undefined,
    motion: capabilityOf(body.capabilities, 'motion'),
    axis:
      axis && axis.callback
        ? {
            mode: axis.mode === 'vertical' || axis.mode === 'both' ? axis.mode : 'horizontal',
            modeInput: capInput(axis, 'mode'),
            activation: axis.policies?.activation === 'directional' ? 'directional' : 'immediate',
            contactBasis:
              axis.policies?.contactBasis === 'cancel-on-extent-change'
                ? 'cancel-on-extent-change'
                : 'preserve-start',
            reverse: capInput(axis, 'reverse'),
            disabled: capInput(axis, 'disabled'),
            readOnly: capInput(axis, 'readOnly'),
            direction: capInput(axis, 'direction'),
            epoch: capInput(axis, 'epoch'),
            contactBasisInput: capInput(axis, 'contactBasis'),
            regions: axis.meta?.regions
              ? {
                  family: axis.meta.regions.family,
                  travelRole: axis.meta.regions.travelRole,
                  geometryRole:
                    axis.meta.regions.geometryRole === axis.meta.regions.inputRole
                      ? undefined
                      : axis.meta.regions.geometryRole,
                }
              : undefined,
            callback: axis.callback,
          }
        : undefined,
    roving: rovingCap
      ? {
          navigation: rovingCap.policies?.navigation ?? 'none',
          orientation: rovingCap.policies?.orientation ?? 'both',
          entry: rovingCap.policies?.entry ?? 'first',
          orientationInput: capInput(rovingCap, 'orientation'),
          loopInput: capInput(rovingCap, 'loop'),
        }
      : undefined,
    rovingMember:
      focusSelected || focusActive ? { selected: focusSelected, active: focusActive } : undefined,
    scroll: scrollCap
      ? {
          axis:
            scrollCap.mode === 'horizontal' || scrollCap.mode === 'both'
              ? scrollCap.mode
              : 'vertical',
          publish: scrollCap.meta?.publish,
          preserveAnchor: capInput(scrollCap, 'preserveAnchor'),
          position: capInput(scrollCap, 'position'),
          callback: scrollCap.callback,
        }
      : undefined,
    textControl: textControlCap
      ? {
          multiline: textControlCap.mode === 'multiline',
          value: capInput(textControlCap, 'value'),
          defaultValue: capInput(textControlCap, 'defaultValue'),
          disabled: controlDisabled,
          readOnly: capInput(textControlCap, 'readOnly'),
          placeholder: capInput(textControlCap, 'placeholder'),
          required: capInput(textControlCap, 'required'),
          autoComplete: capInput(textControlCap, 'autoComplete'),
          inputMode: capInput(textControlCap, 'inputMode'),
          minLength: capInput(textControlCap, 'minLength'),
          cols: capInput(textControlCap, 'cols'),
          wrap: capInput(textControlCap, 'wrap'),
          maxLength: capInput(textControlCap, 'maxLength'),
          name: capInput(textControlCap, 'name'),
          enterKeyHint: capInput(textControlCap, 'enterKeyHint'),
          rows: capInput(textControlCap, 'rows'),
          callback: textControlCap.callback,
          resetCommand: textControlCap.meta?.reset,
          selectCommand: textControlCap.meta?.select,
        }
      : undefined,
  };
}

export function gpuiScrollConfigExpr(
  b: RustBody,
  caps: GpuiCapabilities,
  at: 'self' | 'new'
): Expr {
  const scroll = caps.scroll!;
  return {
    kind: 'struct',
    path: path('p::scroll::ScrollConfig'),
    fields: [
      {
        name: 'preserve_anchor',
        value: scroll.preserveAnchor ? b.value(scroll.preserveAnchor, at).e : rBool(false),
      },
      {
        name: 'position',
        value: scroll.position ? rCall('Some', [b.value(scroll.position, at).e]) : rPath('None'),
      },
    ],
  };
}

export function gpuiScrollInitStmts(b: RustBody, caps: GpuiCapabilities): Stmt[] {
  if (!caps.scroll) return [];
  const axis = {
    horizontal: 'p::scroll::ScrollAxis::Horizontal',
    vertical: 'p::scroll::ScrollAxis::Vertical',
    both: 'p::scroll::ScrollAxis::Both',
  }[caps.scroll.axis];
  return [
    {
      kind: 'let',
      pat: rIdent('scroll'),
      init: rCall('p::scroll::ProtoScroll::new', [rPath(axis)]),
    },
    gpuiStmt(rMethod(rPath('scroll'), 'publish', [gpuiScrollConfigExpr(b, caps, 'new')])),
  ];
}

type Media = NonNullable<GpuiCapabilities['media']>;
const mediaType = (media: Media) => (media.kind === 'image-view' ? 'ImageView' : 'FilePicker');

export function gpuiMediaConfigExpr(b: RustBody, media: Media): Expr {
  const text = (name: string) => {
    const id = capInput(media, name);
    return id ? b.x.own(b.value(id, 'self'), 'text') : rCall('String::new');
  };
  const flag = (name: string) => {
    const id = capInput(media, name);
    return id ? b.value(id, 'self').e : rBool(false);
  };
  return {
    kind: 'struct',
    path: path(`p::media::${mediaType(media)}Config`),
    fields:
      media.kind === 'image-view'
        ? [
            { name: 'src', value: text('src') },
            { name: 'alt', value: text('alt') },
            { name: 'decorative', value: flag('decorative') },
            { name: 'fit', value: text('fit') },
          ]
        : [
            { name: 'accept', value: text('accept') },
            { name: 'multiple', value: flag('multiple') },
            { name: 'disabled', value: flag('disabled') },
          ],
  };
}

export function gpuiTextControlConfigExpr(
  b: RustBody,
  caps: GpuiCapabilities,
  at: 'self' | 'new'
): Expr {
  const tc = caps.textControl!;
  const ownedText = (fnId: string | undefined): Expr =>
    fnId ? b.x.own(b.value(fnId, at), 'text') : rCall('String::new');
  const ids = (key: string): Expr => {
    const readers: Expr[] = [];
    for (const relation of caps.accessible?.meta?.relations ?? []) {
      if (relation.key !== key) continue;
      if (relation.mode !== 'append') readers.length = 0;
      const { target } = relation;
      if (typeof target === 'string') readers.push(rCall('String::from', [rStr(target)]));
      else if ('fn' in target) readers.push(ownedText(target.fn));
    }
    return readers.length
      ? rMethod({ kind: 'array', items: readers }, 'join', [rStr(' ')])
      : rCall('String::new');
  };
  const size = (fn: string | undefined, normalize: string): Expr =>
    fn ? rCall(`p::text_control::${normalize}`, [b.value(fn, at).e]) : rPath('None');
  const valueExpr = (): Expr => {
    if (!tc.value) return rPath('None');
    const val = b.value(tc.value, at);
    return b.types.data(val.t)?.kind === 'presence'
      ? b.x.own(val, val.t)
      : rCall('Some', [b.x.own(val, 'text')]);
  };
  return {
    kind: 'struct',
    path: path('p::text_control::ProtoTextConfig'),
    fields: [
      { name: 'multiline', value: rBool(tc.multiline) },
      { name: 'value', value: valueExpr() },
      { name: 'default_value', value: ownedText(tc.defaultValue) },
      { name: 'disabled', value: tc.disabled ? b.value(tc.disabled, at).e : rBool(false) },
      { name: 'read_only', value: tc.readOnly ? b.value(tc.readOnly, at).e : rBool(false) },
      { name: 'placeholder', value: ownedText(tc.placeholder) },
      { name: 'required', value: tc.required ? b.value(tc.required, at).e : rBool(false) },
      { name: 'min_length', value: size(tc.minLength, 'normalize_max_length') },
      { name: 'max_length', value: size(tc.maxLength, 'normalize_max_length') },
      { name: 'labelled_by', value: ids('labelledBy') },
      { name: 'described_by', value: ids('describedBy') },
      {
        name: 'hints',
        value: {
          kind: 'struct',
          path: path('p::text_control::TextInputHints'),
          fields: [
            { name: 'name', value: ownedText(tc.name) },
            { name: 'auto_complete', value: ownedText(tc.autoComplete) },
            { name: 'input_mode', value: ownedText(tc.inputMode) },
            { name: 'wrap', value: ownedText(tc.wrap) },
            { name: 'cols', value: size(tc.cols, 'normalize_rows') },
          ],
        },
      },
      { name: 'enter_key_hint', value: ownedText(tc.enterKeyHint) },
      { name: 'rows', value: size(tc.rows, 'normalize_rows') },
    ],
  };
}

export function gpuiTextControlInitStmts(b: RustBody, caps: GpuiCapabilities): Stmt[] {
  if (!caps.textControl) return [];
  return [
    {
      kind: 'let',
      pat: rIdent('text_control'),
      init: rCall('p::text_control::ProtoTextControl::new', [
        gpuiTextControlConfigExpr(b, caps, 'new'),
        rMethod(gpuiCx, 'weak_entity'),
        caps.textControl.callback ? rCall('Some', [rPath('Self::__pui_text_edit')]) : rPath('None'),
        gpuiCx,
      ]),
    },
  ];
}

export function gpuiAxisOptionsExpr(b: RustBody, caps: GpuiCapabilities, at: 'self' | 'new'): Expr {
  const axis = caps.axis!;
  const reads = (input: string | undefined, text: string): Expr => {
    if (!input) return rBool(false);
    const value = b.value(input, at);
    const read =
      value.owned || b.types.data(value.t)?.kind === 'text-literal'
        ? rMethod(value.e, 'as_str')
        : value.e;
    return rBin('==', read, rStr(text));
  };
  return {
    kind: 'struct',
    path: path('p::view_axis::AxisOptions'),
    fields: [
      { name: 'reverse', value: axis.reverse ? b.value(axis.reverse, at).e : rBool(false) },
      { name: 'disabled', value: axis.disabled ? b.value(axis.disabled, at).e : rBool(false) },
      { name: 'read_only', value: axis.readOnly ? b.value(axis.readOnly, at).e : rBool(false) },
      { name: 'direction_rtl', value: reads(axis.direction, 'rtl') },
      {
        name: 'vertical',
        value: axis.modeInput ? rCall('Some', [reads(axis.modeInput, 'vertical')]) : rPath('None'),
      },
      {
        name: 'contact_basis',
        value: axis.contactBasisInput
          ? rCall('Some', [
              gpuiNamed(b, axis.contactBasisInput, 'p::view_axis::AxisContactBasis', at),
            ])
          : rPath('None'),
      },
      {
        name: 'epoch',
        value: axis.epoch ? rCall('Some', [b.value(axis.epoch, at).e]) : rPath('None'),
      },
    ],
  };
}

/** The colours that the arrow of a positioned root continues, once its style is final. */
export function gpuiSurfaceStmts(root: boolean, caps: GpuiCapabilities): Stmt[] {
  if (!root || !capInput(caps.positioning, 'arrowWidth')) return [];
  const style = rMethod(node, 'style');
  return [
    {
      kind: 'let',
      pat: rIdent('__pui_surface'),
      init: rCall('p::positioning::Surface::of', [style]),
    },
  ];
}

/** One of the names of a support enum, from an input or a constant policy. */
function gpuiChoice(
  b: RustBody,
  use: CapabilityUse,
  name: string,
  type: string,
  fallback: string
): Expr {
  const input = capInput(use, name);
  if (!input) {
    const chosen = use.policies?.[name] ?? fallback;
    return rPath(`${type}::${chosen[0]!.toUpperCase()}${chosen.slice(1)}`);
  }
  return gpuiNamed(b, input, type, 'self');
}

/** The name that an input reads, as a borrowed string. */
function gpuiText(b: RustBody, input: string, at: 'self' | 'new'): Expr {
  const value = b.value(input, at);
  const literal = b.types.data(value.t)?.kind === 'text-literal';
  return literal ? rMethod(value.e, 'as_str') : value.owned ? rBorrow(value.e) : value.e;
}

const gpuiNamed = (b: RustBody, input: string, type: string, at: 'self' | 'new'): Expr =>
  rCall(`${type}::named`, [gpuiText(b, input, at)]);

/** Whether the overlay lies on an edge of the window. */
export const gpuiEdgePanel = (use: CapabilityUse): boolean =>
  Boolean(capInput(use, 'layoutEdge') ?? use.policies?.layoutEdge);

/** Where the panel on an edge is in this frame. */
export function gpuiEdgeStmt(b: RustBody, { overlay }: GpuiCapabilities): Stmt[] {
  const use = overlay?.edge;
  if (!use) return [];
  const number = (name: string, otherwise: number): Expr => {
    const fn = capInput(use, name);
    return fn ? b.value(fn, 'self').e : float(otherwise);
  };
  const length = (name: 'Minimum' | 'Maximum', unit: string, value: number): Expr => ({
    kind: 'tuple',
    items: [
      gpuiChoice(b, use, `layout${name}Unit`, 'p::edge_panel::Unit', unit),
      number(`layout${name}Value`, value),
    ],
  });
  const settles = capInput(use, 'layoutSettleWhen');
  return [
    {
      kind: 'let',
      pat: rIdent('__pui_edge'),
      init: rCall('p::edge_panel::edge_layout', [
        rMethod(gpuiCx, 'entity_id'),
        {
          kind: 'struct',
          path: path('p::edge_panel::EdgeLayout'),
          fields: [
            {
              name: 'edge',
              value: gpuiChoice(b, use, 'layoutEdge', 'p::edge_panel::Edge', 'bottom'),
            },
            {
              name: 'extent',
              value: gpuiChoice(b, use, 'layoutExtent', 'p::edge_panel::Extent', 'intrinsic'),
            },
            { name: 'fraction', value: number('layoutFraction', 1) },
            { name: 'minimum', value: length('Minimum', 'logical', 0) },
            { name: 'maximum', value: length('Maximum', 'available', 1) },
            { name: 'displacement', value: number('layoutDisplacement', 0) },
            { name: 'inset', value: number('layoutInsetSize', 0) },
            { name: 'inset_until', value: number('layoutInsetUntil', 0) },
            {
              name: 'settle',
              value: settles
                ? rMethod(b.value(settles, 'self').e, 'then_some', [
                    {
                      kind: 'array',
                      items: [number('layoutSettleResponse', 1), number('layoutSettleDamping', 1)],
                    },
                  ])
                : rPath('None'),
            },
          ],
        },
        rPath('window'),
        gpuiCx,
      ]),
    },
  ];
}

/** A positioned view at its place in the window. The defaults are those of the Web. */
export function gpuiPositioned(
  b: RustBody,
  caps: GpuiCapabilities,
  view: Expr,
  anchor: Expr | undefined
): Expr {
  const use = caps.positioning;
  if (!use)
    return caps.overlay?.modal || caps.overlay?.centered || caps.overlay?.edge
      ? rCall('p::positioning::framed', [view, rBool(caps.overlay.centered)])
      : view;
  const choice = (type: 'Side' | 'Align', name: 'placement' | 'align', fallback: string): Expr =>
    gpuiChoice(b, use, name, `p::positioning::${type}`, fallback);
  const input = (name: string, fallback: Expr): Expr => {
    const fn = capInput(use, name);
    return fn ? b.value(fn, 'self').e : fallback;
  };
  const zero: Expr = { kind: 'float', value: 0 };
  const layer = rMethod(gpuiCx, 'entity_id');
  return rCall(anchor ? 'p::positioning::beside' : 'p::positioning::positioned', [
    view,
    ...(anchor ? [anchor] : []),
    {
      kind: 'struct',
      path: path('p::positioning::Position'),
      fields: [
        { name: 'side', value: choice('Side', 'placement', 'bottom') },
        { name: 'align', value: choice('Align', 'align', 'center') },
        { name: 'x', value: input('x', zero) },
        { name: 'y', value: input('y', zero) },
        { name: 'at_point', value: input('atPoint', rBool(Boolean(capInput(use, 'x')))) },
        { name: 'anchor_width', value: input('anchorWidth', zero) },
        { name: 'anchor_height', value: input('anchorHeight', zero) },
        { name: 'side_offset', value: input('sideOffset', zero) },
        { name: 'over_anchor', value: input('overAnchor', rBool(false)) },
        { name: 'align_offset', value: input('alignOffset', zero) },
        { name: 'avoid_collisions', value: input('avoidCollisions', rBool(true)) },
        { name: 'collision_padding', value: input('collisionPadding', zero) },
      ],
    },
    capInput(use, 'arrowWidth')
      ? rCall('Some', [
          {
            kind: 'struct',
            path: path('p::positioning::Arrow'),
            fields: [
              { name: 'width', value: input('arrowWidth', zero) },
              { name: 'height', value: input('arrowHeight', zero) },
              { name: 'radius', value: input('arrowRadius', zero) },
              { name: 'padding', value: input('arrowPadding', zero) },
              { name: 'surface', value: rPath('__pui_surface') },
              {
                name: 'layer',
                value: caps.overlay?.portal
                  ? rMethod(b.value(caps.overlay.portal, 'self').e, 'then', [
                      { kind: 'closure', params: [], body: layer },
                    ])
                  : gpuiPortalled(caps)
                    ? rCall('Some', [layer])
                    : rPath('None'),
              },
            ],
          },
        ])
      : rPath('None'),
  ]);
}

export function gpuiRovingConfigExpr(
  b: RustBody,
  caps: GpuiCapabilities,
  at: 'self' | 'new'
): Expr {
  const roving = caps.roving!;
  const orientation = roving.orientationInput
    ? rMethod(b.value(roving.orientationInput, at).e, 'to_string')
    : rCall('String::from', [rStr(roving.orientation)]);
  return {
    kind: 'struct',
    path: path('p::RovingConfig'),
    fields: [
      { name: 'navigation', value: rCall('String::from', [rStr(roving.navigation)]) },
      { name: 'orientation', value: orientation },
      { name: 'entry', value: rCall('String::from', [rStr(roving.entry)]) },
      {
        name: 'loop_enabled',
        value: roving.loopInput ? b.value(roving.loopInput, at).e : rBool(false),
      },
    ],
  };
}

export function gpuiAxisInitStmts(b: RustBody, caps: GpuiCapabilities): Stmt[] {
  if (!caps.axis) return [];
  const mode =
    caps.axis.mode === 'horizontal'
      ? 'p::view_axis::AxisMode::Horizontal'
      : caps.axis.mode === 'vertical'
        ? 'p::view_axis::AxisMode::Vertical'
        : 'p::view_axis::AxisMode::Both';
  const activation =
    caps.axis.activation === 'directional'
      ? 'p::view_axis::AxisActivation::Directional'
      : 'p::view_axis::AxisActivation::Immediate';
  const contactBasis =
    caps.axis.contactBasis === 'cancel-on-extent-change'
      ? 'p::view_axis::AxisContactBasis::CancelOnExtentChange'
      : 'p::view_axis::AxisContactBasis::PreserveStart';
  return [
    {
      kind: 'let',
      pat: rIdent('view_axis'),
      init: rCall('p::view_axis::ViewAxis::new', [
        rPath(mode),
        rPath(activation),
        rPath(contactBasis),
      ]),
    },
    gpuiStmt(rMethod(rPath('view_axis'), 'publish', [gpuiAxisOptionsExpr(b, caps, 'new')])),
  ];
}

export function gpuiGeometryInitStmts(b: RustBody, caps: GpuiCapabilities): Stmt[] {
  if (!caps.geometry) return [];
  const rev = b.value(caps.geometry.revision, 'new').e;
  const req = caps.geometry.request ? b.value(caps.geometry.request, 'new').e : undefined;
  const mode =
    caps.geometry.mode === 'exact'
      ? 'p::view_geometry::GeometryMode::Exact'
      : 'p::view_geometry::GeometryMode::AtLeast';
  const init: Stmt = {
    kind: 'let',
    pat: rIdent('view_geometry'),
    init: rCall('p::view_geometry::ViewGeometry::new', [rPath(mode)]),
  };
  if (req) {
    return [init, gpuiStmt(rMethod(rPath('view_geometry'), 'publish', [rev, req]))];
  }
  if (rev.kind === 'path' || rev.kind === 'field') {
    return [init, gpuiStmt(rMethod(rPath('view_geometry'), 'publish', [rev, rev]))];
  }
  return [
    init,
    { kind: 'let', pat: rIdent('__pui_geometry_revision'), init: rev },
    gpuiStmt(
      rMethod(rPath('view_geometry'), 'publish', [
        rPath('__pui_geometry_revision'),
        rPath('__pui_geometry_revision'),
      ])
    ),
  ];
}

/** Entity struct fields and constructor bindings for GPUI storage and capabilities. */
/** A closure the embedding application hands to the view. The view owns it until it is released. */
export interface HostCapture {
  readonly name: 'style_projection' | 'content';
  readonly param: string;
  readonly bounds: readonly Bound[];
}

export const gpuiCaptures = (body: ComponentBody, appearance: readonly Bound[]): HostCapture[] => [
  // A slot root draws no element of its own to style.
  ...(body.view.kind === 'slot'
    ? []
    : [{ name: 'style_projection' as const, param: 'style', bounds: appearance }]),
  ...(hasSlot(body.view)
    ? [
        {
          name: 'content' as const,
          param: 'content',
          bounds: [
            gpuiFnBound(
              [
                { kind: 'ref', mut: true, to: rType('g::Window') },
                { kind: 'ref', mut: true, to: rType('g::App') },
              ],
              rType('g::AnyElement')
            ),
          ],
        },
      ]
    : []),
];

export const captureFields = (captures: readonly HostCapture[]): Field[] =>
  captures.map(({ name, bounds }) => ({
    name,
    type: rType('Option', [rType('Box', [{ kind: 'dyn', bounds: [...bounds] }])]),
  }));

export const captureInits = (captures: readonly HostCapture[]) =>
  captures.map(({ name }) => ({ name, value: rPath('None') }));

export function gpuiEntityStorage(
  b: RustBody,
  captures: readonly HostCapture[],
  caps: GpuiCapabilities
): {
  fields: Field[];
  ctorParams: Param[];
  ctorFields: { name: string; value?: Expr }[];
} {
  const { body, name: N, ty } = b;
  const queued = b.info.serialized;
  const hasFallback = body.props.some((p) => p.empty === 'fallback');
  const param = (name: string, type: Type): Param => ({ kind: 'param', pat: rIdent(name), type });
  const fields: Field[] = [
    { name: 'props', type: rType(hasFallback ? `${N}ResolvedProps` : `${N}Props`) },
    ...captureFields(captures),
    ...body.fields.map((f, i) => ({ name: `field_${i}`, type: ty(f.binding.type) })),
    ...b.observerFields,
    ...(queued
      ? [{ name: 'publication', type: rType('p::PublicationQueue', [rType(`${N}Command`)]) }]
      : []),
    ...gpuiHostFields(caps).map(({ name, type }) => ({ name, type })),
    ...(caps.controlLabel ? [controlLabelField] : []),
    ...(caps.geometry
      ? [{ name: 'view_geometry', type: rType('p::view_geometry::ViewGeometry') }]
      : []),
    ...(caps.axis ? [{ name: 'view_axis', type: rType('p::view_axis::ViewAxis') }] : []),
    ...(caps.scroll ? [{ name: 'scroll', type: rType('p::scroll::ProtoScroll') }] : []),
    ...(caps.textControl
      ? [{ name: 'text_control', type: rType('p::text_control::ProtoTextControl') }]
      : []),
    ...(caps.styled
      ? [
          {
            name: 'resolve_token',
            type: rType('Box', [
              {
                kind: 'dyn',
                bounds: [gpuiFnBound([{ kind: 'ref', to: rType('str') }, gpuiStyType])],
              },
            ]),
          },
        ]
      : []),
  ];
  const ctorParams: Param[] = [
    param(hasFallback ? 'raw_props' : 'props', rType(`${N}Props`)),
    ...(caps.styled
      ? [
          param('resolve_token', {
            kind: 'impl',
            bounds: [
              gpuiFnBound([{ kind: 'ref', to: rType('str') }, gpuiStyType]),
              gpuiLifetime('static'),
            ],
          } as Type),
        ]
      : []),
    ...(caps.focus ? [param('cx', gpuiCxType)] : []),
  ];
  const ctorFields: { name: string; value?: Expr }[] = [
    { name: 'props' },
    ...captureInits(captures),
    ...body.fields.map((_, i) => ({ name: `field_${i}` })),
    ...b.observerFields.map(({ name }) => ({ name })),
    ...(queued ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }] : []),
    ...gpuiHostFields(caps).map(({ name, value }) => ({ name, value })),
    ...(caps.controlLabel ? [controlLabelInit] : []),
    ...(caps.geometry ? [{ name: 'view_geometry' }] : []),
    ...(caps.axis ? [{ name: 'view_axis' }] : []),
    ...(caps.scroll ? [{ name: 'scroll' }] : []),
    ...(caps.textControl ? [{ name: 'text_control' }] : []),
    ...(caps.styled
      ? [{ name: 'resolve_token', value: rCall('Box::new', [rPath('resolve_token')]) }]
      : []),
  ];
  return { fields, ctorParams, ctorFields };
}

/**
 * Whether an element must call `.id(...)` to become `Stateful<Div>`.
 * GPUI implements `StatefulInteractiveElement` (`role`, `aria_label`, `aria_toggled`, `on_click`)
 * only for `Stateful<E>`, not plain `Div`.
 */
export function gpuiNeedsStatefulId(
  el: HtmlView,
  root: boolean,
  presses: readonly EventConnection[],
  caps: GpuiCapabilities
): boolean {
  return (
    isActivationSurface(el, root ? caps.accessible : undefined, presses) ||
    gpuiElementRole(el, root, presses, caps) !== undefined ||
    (root &&
      (caps.focus ||
        Boolean(caps.media) ||
        Boolean(caps.roving) ||
        Boolean(caps.boundary) ||
        Boolean(caps.scroll) ||
        Boolean(caps.controlLabel) ||
        Boolean(caps.accessible?.meta?.parts?.length)))
  );
}

export const gpuiElementRole = (
  el: HtmlView,
  root: boolean,
  presses: readonly EventConnection[],
  caps: GpuiCapabilities
) => {
  if (root && caps.media?.kind === 'file-picker' && !caps.accessible?.meta?.role) return 'Button';
  if (root && el.tag === 'native-control' && caps.textControl) {
    const authored = caps.accessible?.meta?.role;
    if (!authored || (authored === 'textbox' && caps.textControl.multiline))
      return caps.textControl.multiline ? 'MultilineTextInput' : 'TextInput';
  }
  const role = gpuiRole(el, root ? caps.accessible : undefined, presses);
  // An association names or presents its root, so that root needs a role like any accessible fact.
  if (!root || !caps.controlLabel || caps.accessible?.meta?.role || (role && role !== 'Group'))
    return role;
  // What a slot shows has text elements of its own, so the label around it repeats none.
  return presentsLabel(caps.controlLabel, false) && !caps.controlLabel.opaqueText
    ? 'Label'
    : 'Group';
};

/** Whether the root names itself with the accessible elements in it, because a slot's text is only
 * known to the application and AccessKit takes no name of this role from its content. */
export const gpuiNamesItself = (
  view: HtmlView,
  root: boolean,
  role: ReturnType<typeof gpuiElementRole>,
  caps: GpuiCapabilities
): boolean =>
  root &&
  hasSlot(view) &&
  !caps.accessibleName &&
  (role === 'Switch' ||
    (role !== undefined &&
      caps.accessible?.meta?.nameFromContent === true &&
      !gpuiNamedByDescendants(view, role)));

/** Whether the text a caller puts in the slot names an element around it. */
export const gpuiSlotNames = (body: ComponentBody, caps: GpuiCapabilities): boolean => {
  const presses = (body.connections ?? []).filter((c) => !c.scope && c.event === 'press.commit');
  return [...viewNodes(body.view)].some((view) => {
    if (view.kind !== 'element') return false;
    const root = view === body.view;
    const role = gpuiElementRole(view, root, root ? presses : [], caps);
    return gpuiNamedByDescendants(view, role) || gpuiNamesItself(view, root, role, caps);
  });
};

/** Text under a button, or under a root that asks for it, is the element's label. */
export const gpuiNamedByContent = (
  el: HtmlView,
  root: boolean,
  role: ReturnType<typeof gpuiElementRole>,
  caps: GpuiCapabilities
): boolean =>
  !gpuiNamedByDescendants(el, role) &&
  !gpuiNamesItself(el, root, role, caps) &&
  (role === 'Button' ||
    (root && role !== undefined && caps.accessible?.meta?.nameFromContent === true));

/** Entries a click runs: declared presses, element activation, and an accessible activation that
 * no press already commits. AccessKit clicks arrive through the same listener. */
export const gpuiClicks = (
  el: HtmlView,
  root: boolean,
  presses: readonly EventConnection[],
  caps: GpuiCapabilities
): string[] => [
  ...presses.map((connection) => connection.fn),
  ...(el.activate ? [el.activate] : []),
  ...(root && caps.accessible?.callback && !presses.length ? [caps.accessible.callback] : []),
];

/**
 * A click listener reads the ClickEvent outside dispatch_action's `'static` closure and moves
 * the owned facts into it. Keyboard clicks pass Enter or Space and mouse clicks pass release modifiers.
 */
export function pressCommitBinding(
  b: RustBody,
  fnId: string,
  event: Expr,
  local: string
): { stmts: Stmt[]; args: Expr[] } {
  const connection = (b.body.connections ?? []).find(
    (c) => !c.scope && c.event === 'press.commit' && c.fn === fnId
  );
  if (!connection?.payload || b.entry(fnId).params.length === 0) return { stmts: [], args: [] };
  const index = b.types.index(connection.payload);
  const members = b.types.members[index]!;
  const facts = rPath(local);
  const values: Record<string, Expr> = {
    key: rField(facts, 'key'),
    altKey: rField(facts, 'alt_key'),
    ctrlKey: rField(facts, 'ctrl_key'),
    metaKey: rField(facts, 'meta_key'),
    shiftKey: rField(facts, 'shift_key'),
  };
  return {
    stmts: [
      {
        kind: 'let',
        pat: rIdent(local),
        init: rCall('p::press_commit_facts', [event]),
      },
    ],
    args: [
      {
        kind: 'struct',
        path: path(b.types.names[index]!),
        fields: members.map((name) => ({ name, value: values[name] ?? rBool(false) })),
      },
    ],
  };
}

/** What follows the press of a second click: it commits a press too, before the pair is reported. */
export const gpuiDoublePress = (
  body: ComponentBody,
  root: boolean,
  dispatch: (fn: string) => Stmt
): Stmt[] => {
  const doubles = (root ? (body.connections ?? []) : []).filter((c) => c.event === 'host:dblclick');
  const count = rMethod(rPath('ev'), 'click_count');
  return doubles.length
    ? [
        gpuiStmt({
          kind: 'if',
          cond: rBin('==', count, { kind: 'int', value: 2 }),
          then: { stmts: doubles.map(({ fn }) => dispatch(fn)) },
        }),
      ]
    : [];
};

export function gpuiActivationSurface(
  el: HtmlView,
  root: boolean,
  presses: readonly EventConnection[],
  caps: GpuiCapabilities
): boolean {
  return isActivationSurface(el, root ? caps.accessible : undefined, presses);
}

export function gpuiDisabledFn(
  el: HtmlView,
  root: boolean,
  caps: GpuiCapabilities
): string | undefined {
  return (
    el.disabled ??
    (root
      ? (caps.accessibleDisabled ?? caps.textControl?.disabled ?? capInput(caps.media, 'disabled'))
      : undefined)
  );
}

/** A token that names what moves. Names such as `transition-present` mark a state instead. */
const TRANSITION_TOKEN =
  /(?<=["\s])transition(?:-(?:all|colors|opacity|shadow|transform)|-\[[^\]]*\])?(?=["\s])/;

/** Whether the tokens of these styles can ask for a transition. Others get no code for one. */
export function gpuiDeclaresTransition(body: ComponentBody, styles: readonly string[]): boolean {
  let found = false;
  walkReachable(
    body,
    (stmt) => {
      found ||= TRANSITION_TOKEN.test(JSON.stringify(stmtExprs(stmt)));
    },
    styles
  );
  return found;
}

/** The rules of the root, or of a decoration. Other elements have only their own style. */
const gpuiElementRules = (el: HtmlView, root: boolean, { styleRules }: GpuiCapabilities) =>
  root || el.decoration ? styleRules.filter((rule) => rule.target === el.decoration) : [];

const gpuiElementStyles = (el: HtmlView, root: boolean, caps: GpuiCapabilities): string[] => [
  ...(el.style ? [el.style] : []),
  ...gpuiElementRules(el, root, caps).map((rule) => rule.style),
];

/** Whether an element of the view moves between styles, which needs the window. */
export const gpuiHasTransition = (body: ComponentBody, caps: GpuiCapabilities): boolean =>
  [...viewNodes(body.view)].some(
    (el) =>
      el.kind === 'element' &&
      gpuiDeclaresTransition(body, gpuiElementStyles(el, el === body.view, caps))
  );

/** String token values of a literal token list block, which needs no ArcCow wrapper to apply. */
function literalTokenValues(e: Expr): string[] | undefined {
  if (e.kind !== 'block' || e.block.stmts.length !== 1 || !e.block.tail) return undefined;
  const st = e.block.stmts[0]!;
  if (st.kind !== 'item' || st.item.kind !== 'static') return undefined;
  const tail = e.block.tail;
  if (tail.kind !== 'call' || tail.fn.kind !== 'path' || tail.args.length !== 1) return undefined;
  const tailSegs = tail.fn.path.segments;
  if (
    tailSegs.length !== 3 ||
    tailSegs[0]!.name !== 'g' ||
    tailSegs[1]!.name !== 'ArcCow' ||
    tailSegs[2]!.name !== 'Borrowed'
  )
    return undefined;
  const value = st.item.value;
  if (value.kind !== 'unary' || value.op !== '&' || value.expr.kind !== 'array') return undefined;
  const out: string[] = [];
  for (const item of value.expr.items) {
    if (item.kind !== 'call' || item.fn.kind !== 'path' || item.args.length !== 1) return undefined;
    const segs = item.fn.path.segments;
    if (segs.length !== 2 || segs[0]!.name !== 'Str' || segs[1]!.name !== 'new_static')
      return undefined;
    const arg = item.args[0]!;
    if (arg.kind !== 'str') return undefined;
    out.push(arg.value);
  }
  return out;
}

/** Paint a pure percentage width directly; the token resolver only sees static tokens. */
function applyPercentageWidth(b: RustBody, fn: string): Stmt {
  return gpuiAssign(
    rField(rField(rMethod(node, 'style'), 'size'), 'width'),
    rCall('Some', [
      rCall('g::Length::Definite', [
        rCall('g::DefiniteLength::Fraction', [
          {
            kind: 'cast',
            expr: rBin('/', b.value(fn, 'self').e, { kind: 'float', value: 100 }),
            to: rType('f32'),
          },
        ]),
      ]),
    ])
  );
}

/** Resolve style tokens onto the node. A scoped view takes its resolver from the scope. */
function applyGpuiTokens(
  b: RustBody,
  tokens: Expr,
  scoped: boolean,
  timed: boolean,
  percentageWidthFn?: string
): Stmt[] {
  const literal = literalTokenValues(tokens);
  const variables = b.unit.styleVariables.get(b.body.id) ?? [];
  const styleVars: Expr | undefined = variables.length
    ? {
        kind: 'unary',
        op: '&',
        expr: {
          kind: 'array',
          items: variables.map(({ name, fn }) => ({
            kind: 'tuple',
            items: [rStr(name), rCall('p::format_number', [b.value(fn, 'self').e])],
          })),
        },
      }
    : undefined;
  const resolveOption = scoped
    ? rMethod(rField(rField(rPath('self'), 'scope'), 'resolve_token'), 'as_deref')
    : rCall('Some', [rMethod(rField(rPath('self'), 'resolve_token'), 'as_ref')]);
  const styleToken = (token: Expr, option: Expr, timedReads: boolean): Expr =>
    rCall(
      timedReads ? 'p::style_token_vars_timed' : 'p::style_token_vars',
      timedReads
        ? [
            token,
            styleVars!,
            option,
            rMethod(node, 'style'),
            { kind: 'unary', op: '&mut', expr: rPath('timing') },
          ]
        : [token, styleVars!, option, rMethod(node, 'style')]
    );
  const styleTokens = (tokenList: Expr, option: Expr): Expr =>
    rCall(
      timed ? 'p::style_tokens_vars_timed' : 'p::style_tokens_vars',
      timed
        ? [
            tokenList,
            styleVars!,
            option,
            rMethod(node, 'style'),
            { kind: 'unary', op: '&mut', expr: rPath('timing') },
          ]
        : [tokenList, styleVars!, option, rMethod(node, 'style')]
    );
  if (literal) {
    const paintWidth = percentageWidthFn !== undefined && literal.some(isGpuiPercentageWidthToken);
    const plain = paintWidth
      ? literal.filter((value) => !isGpuiPercentageWidthToken(value))
      : literal;
    const width = paintWidth ? [applyPercentageWidth(b, percentageWidthFn)] : [];
    if (plain.length === 0) return width;
    if (!styleVars && !scoped && !timed && plain.length === 1) {
      return [
        gpuiStmt(
          rCall(rField(rPath('self'), 'resolve_token'), [rStr(plain[0]!), rMethod(node, 'style')])
        ),
        ...width,
      ];
    }
    const tokenList: Expr = {
      kind: 'unary',
      op: '&',
      expr: { kind: 'array', items: plain.map((value) => ({ kind: 'str', value })) },
    };
    return [
      gpuiStmt(
        styleVars
          ? styleTokens(tokenList, resolveOption)
          : rCall(
              timed ? 'p::style_tokens_timed' : 'p::style_tokens',
              timed
                ? [
                    tokenList,
                    resolveOption,
                    rMethod(node, 'style'),
                    { kind: 'unary', op: '&mut', expr: rPath('timing') },
                  ]
                : [tokenList, resolveOption, rMethod(node, 'style')]
            )
      ),
      ...width,
    ];
  }
  const resolve = (resolver: Expr, option: Expr): Stmt[] => {
    const one = (): Expr => {
      const regular = (): Expr =>
        styleVars
          ? styleToken(rMethod(rPath('t'), 'as_str'), option, timed)
          : rCall(resolver, [rMethod(rPath('t'), 'as_str'), rMethod(node, 'style')]);
      return percentageWidthFn
        ? {
            kind: 'if',
            cond: rBin('==', rMethod(rPath('t'), 'as_str'), rStr(GPUI_PERCENTAGE_WIDTH_TOKEN)),
            then: { stmts: [applyPercentageWidth(b, percentageWidthFn)] },
            else: { stmts: [gpuiStmt(regular())] },
          }
        : regular();
    };
    return [
      { kind: 'let', pat: rIdent('tokens'), init: tokens },
      gpuiStmt({
        kind: 'for',
        pat: rIdent('t'),
        iter: rMethod(rPath('tokens'), 'iter'),
        body: {
          stmts: [
            ...(timed
              ? [gpuiStmt(rMethod(rPath('timing'), 'read', [rMethod(rPath('t'), 'as_str')]))]
              : []),
            gpuiStmt(one()),
          ],
        },
      }),
    ];
  };
  if (!scoped)
    return resolve(
      rField(rPath('self'), 'resolve_token'),
      rCall('Some', [rMethod(rField(rPath('self'), 'resolve_token'), 'as_ref')])
    );
  return [
    gpuiStmt({
      kind: 'if',
      cond: {
        kind: 'let',
        pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('r')] },
        expr: rBorrow(rField(rField(rPath('self'), 'scope'), 'resolve_token')),
      },
      then: {
        stmts: resolve(rPath('r'), rCall('Some', [rMethod(rPath('r'), 'as_ref')])),
      },
    }),
  ];
}

/** Choose by the text a behaviour returns, which is bound first to keep the match short. */
function matchText(
  b: RustBody,
  fn: string,
  bound: string,
  arms: Readonly<Record<string, Expr>>,
  otherwise: Expr
): [Stmt, Expr] {
  const value = b.value(fn, 'self');
  const local = rPath(bound);
  return [
    { kind: 'let', pat: rIdent(bound), init: value.e },
    {
      kind: 'match',
      on:
        value.owned || b.types.data(value.t)?.kind === 'text-literal'
          ? rMethod(local, 'as_str')
          : local,
      arms: [
        ...Object.entries(arms).map(([key, body]) => ({
          pat: { kind: 'lit' as const, value: { kind: 'str' as const, value: key } },
          body,
        })),
        { pat: { kind: 'wild' as const }, body: otherwise },
      ],
    },
  ];
}

/** Bind a root's changing role. It is the element's own role while it is empty. */
export function gpuiChangingRole(b: RustBody, role: string, fn: string, local: string): Stmt[] {
  const choices = gpuiRoleChoices(b.unit.ir.types, b.body, fn)!;
  const [bind, match] = matchText(
    b,
    fn,
    local,
    Object.fromEntries(choices.map((key) => [key, rPath(`g::Role::${GPUI_ROLES[key]}`)])),
    rPath(`g::Role::${role}`)
  );
  return [bind, { kind: 'let', pat: rIdent(local), init: match }];
}

/** Bind the root's accessible state and name; a name comes from the element's own text otherwise. */
function applyGpuiAccessible(
  b: RustBody,
  root: boolean,
  label: readonly string[],
  caps: GpuiCapabilities
): Stmt[] {
  const lines: Stmt[] = [];
  if (root && caps.accessiblePressed) {
    lines.push(
      setNode(
        rMethod(node, 'aria_toggled', [
          {
            kind: 'if',
            cond: b.value(caps.accessiblePressed, 'self').e,
            then: { stmts: [], tail: rPath('g::Toggled::True') },
            else: { stmts: [], tail: rPath('g::Toggled::False') },
          },
        ])
      )
    );
  }
  if (root && caps.accessibleChecked) {
    const checkedType = b.body.behaviors.find((fn) => fn.binding.id === caps.accessibleChecked)
      ?.binding.type;
    if (checkedType === 'bool') {
      lines.push(
        setNode(
          rMethod(node, 'aria_toggled', [
            {
              kind: 'if',
              cond: b.value(caps.accessibleChecked, 'self').e,
              then: { stmts: [], tail: rPath('g::Toggled::True') },
              else: { stmts: [], tail: rPath('g::Toggled::False') },
            },
          ])
        )
      );
    } else {
      lines.push(
        {
          kind: 'let',
          pat: rIdent('__pui_checked'),
          init: b.value(caps.accessibleChecked, 'self').e,
        },
        setNode(
          rMethod(node, 'aria_toggled', [
            {
              kind: 'if',
              cond: rBin('==', rMethod(rPath('__pui_checked'), 'as_str'), rStr('mixed')),
              then: { stmts: [], tail: rPath('g::Toggled::Mixed') },
              else: {
                stmts: [],
                tail: {
                  kind: 'if',
                  cond: rBin('==', rMethod(rPath('__pui_checked'), 'as_str'), rStr('true')),
                  then: { stmts: [], tail: rPath('g::Toggled::True') },
                  else: { stmts: [], tail: rPath('g::Toggled::False') },
                },
              },
            },
          ])
        )
      );
    }
  }
  if (root && caps.accessibleSelected) {
    lines.push(
      setNode(rMethod(node, 'aria_selected', [b.value(caps.accessibleSelected, 'self').e]))
    );
  }
  // AccessKit counts both from zero, and an author from one.
  if (root)
    for (const [set, fn] of [
      ['aria_level', caps.accessibleLevel],
      ['aria_position_in_set', caps.accessiblePosition],
    ] as const)
      if (fn)
        lines.push(
          setNode(
            rMethod(node, set, [
              {
                kind: 'cast',
                expr: {
                  kind: 'binary',
                  op: '-',
                  left: b.value(fn, 'self').e,
                  right: { kind: 'float', value: 1 },
                },
                to: rType('usize'),
              },
            ])
          )
        );
  if (root && caps.accessibleExpanded) {
    const expanded = (value: Expr) => setNode(rMethod(node, 'aria_expanded', [value]));
    const type = b.body.behaviors.find((fn) => fn.binding.id === caps.accessibleExpanded)?.binding
      .type;
    if (type === 'bool') lines.push(expanded(b.value(caps.accessibleExpanded, 'self').e));
    else {
      const says = (value: boolean): Expr => ({
        kind: 'block',
        block: { stmts: [expanded({ kind: 'bool', value })] },
      });
      const [bind, match] = matchText(
        b,
        caps.accessibleExpanded,
        '__pui_expanded',
        { true: says(true), false: says(false) },
        { kind: 'block', block: { stmts: [] } }
      );
      lines.push(bind, gpuiStmt(match));
    }
  }
  if (root && caps.accessibleOrientation) {
    const oriented = (orientation: string): Expr => ({
      kind: 'block',
      block: {
        stmts: [
          setNode(rMethod(node, 'aria_orientation', [rPath(`g::Orientation::${orientation}`)])),
        ],
      },
    });
    const [bind, match] = matchText(
      b,
      caps.accessibleOrientation,
      '__pui_orientation',
      { horizontal: oriented('Horizontal'), vertical: oriented('Vertical') },
      { kind: 'block', block: { stmts: [] } }
    );
    lines.push(bind, gpuiStmt(match));
  }
  if (root && caps.accessibleLive) {
    const [bind, match] = matchText(
      b,
      caps.accessibleLive,
      '__pui_live',
      {
        polite: rPath('g::accesskit::Live::Polite'),
        assertive: rPath('g::accesskit::Live::Assertive'),
      },
      rPath('g::accesskit::Live::Off')
    );
    lines.push(bind, { kind: 'let', pat: rIdent('__pui_live'), init: match });
  }
  if (root && caps.accessibleHasPopup) {
    const popupType = b.body.behaviors.find((fn) => fn.binding.id === caps.accessibleHasPopup)
      ?.binding.type;
    const popup = (variant: 'Menu' | 'Listbox' | 'Tree' | 'Grid' | 'Dialog') =>
      rCall('Some', [rPath(`g::accesskit::HasPopup::${variant}`)]);
    if (popupType === 'bool')
      lines.push({
        kind: 'let',
        pat: rIdent('__pui_popup'),
        init: {
          kind: 'if',
          cond: b.value(caps.accessibleHasPopup, 'self').e,
          then: { stmts: [], tail: popup('Menu') },
          else: { stmts: [], tail: rPath('None') },
        },
      });
    else {
      const [bind, match] = matchText(
        b,
        caps.accessibleHasPopup,
        '__pui_popup',
        {
          true: popup('Menu'),
          menu: popup('Menu'),
          listbox: popup('Listbox'),
          tree: popup('Tree'),
          grid: popup('Grid'),
          dialog: popup('Dialog'),
          false: rPath('None'),
        },
        rPath('None')
      );
      lines.push(bind, { kind: 'let', pat: rIdent('__pui_popup'), init: match });
    }
  }
  if (root && caps.accessibleAutoComplete) {
    const autoComplete = (variant: 'Inline' | 'List' | 'Both') =>
      rCall('Some', [rPath(`g::accesskit::AutoComplete::${variant}`)]);
    const [bind, match] = matchText(
      b,
      caps.accessibleAutoComplete,
      '__pui_autocomplete',
      {
        inline: autoComplete('Inline'),
        list: autoComplete('List'),
        both: autoComplete('Both'),
        none: rPath('None'),
      },
      rPath('None')
    );
    lines.push(bind, { kind: 'let', pat: rIdent('__pui_autocomplete'), init: match });
  }
  // A value that is not finite is no value, as an indeterminate one is.
  if (root)
    for (const { set, fn } of caps.accessibleRange)
      lines.push(
        { kind: 'let', pat: rIdent('__pui_value'), init: b.value(fn, 'self').e },
        gpuiStmt({
          kind: 'if',
          cond: rMethod(rPath('__pui_value'), 'is_finite'),
          then: { stmts: [setNode(rMethod(node, set, [rPath('__pui_value')]))] },
        })
      );
  if (root && caps.accessibleValueText)
    lines.push(
      {
        kind: 'let',
        pat: rIdent('__pui_value'),
        init: rCall('Str::from', [b.value(caps.accessibleValueText, 'self').e]),
      },
      gpuiStmt({
        kind: 'if',
        cond: { kind: 'unary', op: '!', expr: rMethod(rPath('__pui_value'), 'is_empty') },
        then: { stmts: [setNode(rMethod(node, 'aria_value', [rPath('__pui_value')]))] },
      })
    );
  if (root && caps.accessibleName) {
    lines.push(
      setNode(
        rMethod(node, 'aria_label', [rCall('Str::from', [b.value(caps.accessibleName, 'self').e])])
      )
    );
  } else if (label.length) {
    lines.push(
      setNode(
        rMethod(node, 'aria_label', [
          label.length === 1
            ? rMethod(rPath(label[0]!), 'clone')
            : rMethod(
                { kind: 'array', items: label.map((n) => rMethod(rPath(n), 'as_str')) },
                'concat'
              ),
        ])
      )
    );
  }
  return lines;
}

/** Apply a11y, style, positioning, focus, appearance and tabIndex bindings before children. */
export function applyGpuiPreChildCapabilities(
  b: RustBody,
  el: HtmlView,
  root: boolean,
  label: readonly string[],
  caps: GpuiCapabilities,
  scoped: boolean,
  id: string
): Stmt[] {
  const self = rPath('self');
  const lines = applyGpuiAccessible(b, root, label, caps);
  // A style can ask for less than the window.
  if (root && caps.overlay?.centered)
    lines.push(setNode(rMethod(rMethod(node, 'max_w_full'), 'max_h_full')));
  const timed = gpuiDeclaresTransition(b.body, gpuiElementStyles(el, root, caps));
  if (timed)
    lines.push({
      kind: 'let',
      pat: rIdent('timing', true),
      init: rCall('p::Timing::default'),
    });
  if (el.style)
    lines.push(
      ...applyGpuiTokens(b, b.value(el.style, 'self').e, scoped, timed, caps.percentageWidthFn)
    );
  for (const rule of gpuiElementRules(el, root, caps)) {
    const cond = b.value(rule.when, 'self').e;
    const tokens = applyGpuiTokens(
      b,
      b.value(rule.style, 'self').e,
      scoped,
      timed,
      caps.percentageWidthFn
    );
    if (cond.kind === 'bool' && cond.value) lines.push(...tokens);
    else lines.push(gpuiStmt({ kind: 'if', cond, then: { stmts: tokens } }));
  }
  // The host's own style projection and position come after and are not animated.
  if (timed)
    lines.push(
      gpuiStmt(
        rCall('p::transition', [
          { kind: 'tuple', items: [rStr(id), rMethod(gpuiCx, 'entity_id')] },
          rPath('timing'),
          rMethod(node, 'style'),
          rPath('window'),
          gpuiCx,
        ])
      )
    );
  if (root && capInput(caps.motion, 'opacity'))
    lines.push(gpuiStmt(rMethod(rPath('__pui_motion'), 'fade', [rMethod(node, 'style')])));
  // The wrapper of the view gives it its place.
  if (root && caps.positioning) lines.push(setNode(rMethod(node, 'absolute')));
  if (root && caps.overlay?.modal)
    lines.push(setNode(rMethod(rMethod(node, 'absolute'), 'inset_0')));
  if (root && caps.overlay?.centered)
    lines.push(setNode(rMethod(rMethod(node, 'relative'), 'inset_auto')));
  if (root && caps.overlay?.edge)
    lines.push(gpuiStmt(rMethod(rPath('__pui_edge'), 'lay', [rMethod(node, 'style')])));
  const way = root ? caps.presence?.path?.closed : undefined;
  if (way?.opacity !== undefined)
    lines.push(gpuiStmt(rMethod(rPath('__pui_path'), 'fade', [rMethod(node, 'style')])));
  if (way?.top)
    lines.push(gpuiStmt(rMethod(rPath('__pui_path'), 'stand', [rMethod(node, 'style')])));
  const tabIndex = rPath('tab_index');
  // Out of the tab order, a root still takes the focus from a press or a command.
  const participates =
    root && caps.focusParticipates ? b.value(caps.focusParticipates, 'self').e : undefined;
  // A negative index leaves the tab order. GPUI would only sort it first.
  const ordered = rBin('>=', tabIndex, { kind: 'int', value: 0 });
  const tabStop = (on: Expr): Expr =>
    rMethod(el.tabIndex ? rMethod(on, 'tab_index', [tabIndex]) : on, 'tab_stop', [
      !participates ? ordered : el.tabIndex ? rBin('&&', ordered, participates) : participates,
    ]);
  if (el.tabIndex)
    lines.push({
      kind: 'let',
      pat: rIdent('tab_index'),
      init: { kind: 'cast', expr: b.value(el.tabIndex, 'self').e, to: rType('isize') },
    });
  const managed = gpuiManagesFocus(root, caps);
  if (root && caps.focus) {
    // GPUI reads the tab order of a tracked handle from the handle and not from the element.
    const handle = rField(self, 'focus_handle');
    const focusable = [
      setNode(
        rMethod(node, 'track_focus', [
          rBorrow(
            managed && (el.tabIndex || participates) ? tabStop(rMethod(handle, 'clone')) : handle
          ),
        ])
      ),
      ...(caps.focusScopeEntry
        ? [gpuiStmt(rCall('p::dismissal::enter_at', [rBorrow(handle), rPath('window'), gpuiCx]))]
        : []),
    ];
    lines.push(
      ...(caps.focusDisabled
        ? [
            gpuiStmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: b.value(caps.focusDisabled, 'self').e },
              then: { stmts: focusable },
            }),
          ]
        : focusable)
    );
  }
  if (root && caps.focusScope)
    lines.push(
      setNode(
        rMethod(node, 'track_focus', [
          rBorrow(
            rCall('p::dismissal::area', [rMethod(gpuiCx, 'entity_id'), rPath('window'), gpuiCx])
          ),
        ])
      )
    );
  if (root)
    lines.push(
      gpuiStmt({
        kind: 'if',
        cond: {
          kind: 'let',
          pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('a')] },
          expr: rBorrow(rField(self, 'style_projection')),
        },
        then: {
          stmts: [
            gpuiStmt(rCall('a', [rBorrow(rMethod(self, 'projection')), rMethod(node, 'style')])),
          ],
        },
      })
    );
  if (el.tabIndex && !managed) lines.push(setNode(tabStop(node)));
  return lines;
}

/** The outcome of an action whose value nobody takes. */
export const gpuiValueRun = (value: Expr): Expr => ({
  kind: 'if',
  cond: {
    kind: 'let',
    pat: {
      kind: 'tupleStruct',
      path: path('p::ValueCompletion::Failed'),
      items: [rIdent('f')],
    },
    expr: value,
  },
  then: { stmts: [], tail: rCall('ActionOutcome::Failed', [rPath('f')]) },
  else: { stmts: [], tail: rPath('ActionOutcome::Committed') },
});

/** One delivered entry on `owner`: runs immediately, or queues after an active delivery. */
export function dispatchGpuiEntry(
  b: RustBody,
  fnId: string,
  owner: Expr = rPath('view'),
  args: Expr[] = [],
  /** A command of another part already waited for its place in the delivery in progress. */
  mode: 'event' | 'command' | 'synchronous' = 'event'
): Stmt {
  const e = b.entry(fnId);
  const v = rPath('__pui_v'),
    c = rPath('__pui_c');
  const queued = b.info.serialized;
  const variant = (name: string, args: Expr[]) =>
    args.length ? rCall(`${b.name}Command::${name}`, args) : rPath(`${b.name}Command::${name}`);
  const enqueue = (on: Expr, cmd: Expr, context: Expr) =>
    rMethod(on, '__pui_submit', [cmd, context]);
  const idle = (owner: Expr): Expr =>
    queued
      ? { kind: 'unary', op: '!', expr: rField(rField(owner, 'publication'), 'publishing') }
      : { kind: 'bool', value: true };
  const mark = (owner: Expr, delivered: boolean) =>
    gpuiStmt(
      rMethod(rField(owner, 'publication'), 'mark', [
        gpuiCx,
        { kind: 'bool', value: delivered },
        rPath('Self::__pui_resume'),
      ])
    );
  const run: Expr =
    e.type === 'unit'
      ? queued && mode !== 'synchronous'
        ? enqueue(v, variant(`Action${e.index}`, args), c)
        : rMethod(v, `__pui_action_${e.index}`, [c, ...args])
      : mode !== 'event' && queued
        ? enqueue(v, variant(`Called${e.index}`, args), c)
        : gpuiValueRun(rMethod(v, `__pui_value_${e.index}`, [c, ...args]));
  const call = rCall('p::dispatch_action', [
    mode === 'event' ? idle(owner) : { kind: 'bool', value: false },
    owner,
    gpuiCx,
    gpuiClosure(['__pui_v', '__pui_c'], run, true),
    gpuiReportFailure(e.mayFail),
  ]);
  return e.mayFail
    ? gpuiStmt({
        kind: 'if',
        cond: {
          kind: 'let',
          pat: { kind: 'tupleStruct', path: path('ActionOutcome::Failed'), items: [rIdent('f')] },
          expr: call,
        },
        then: {
          stmts: [
            gpuiStmt(rMethod(gpuiCx, 'emit', [rPath('f')])),
            ...(queued ? [mark(owner, false)] : []),
          ],
        },
      })
    : gpuiStmt(call);
}

/** Bind tab stops and click activation (`press.commit` / `activate`). */
export function bindGpuiElementEvents(
  b: RustBody,
  el: HtmlView,
  root: boolean,
  button: boolean,
  disabledFn: string | undefined,
  clicks: readonly string[],
  caps: GpuiCapabilities
): Stmt[] {
  const guard = (): Stmt[] =>
    disabledFn
      ? [
          gpuiStmt({
            kind: 'if',
            cond: b.value(disabledFn, 'view').e,
            then: { stmts: [gpuiStmt({ kind: 'return' })] },
          }),
        ]
      : [];
  const inputs: Stmt[] = [];
  if (button && !el.tabIndex && !gpuiManagesFocus(root, caps))
    inputs.push(setNode(rMethod(node, 'tab_index', [{ kind: 'int', value: 0 }])));
  if (clicks.length) {
    const doubled = gpuiDoublePress(b.body, root, (fn) =>
      dispatchGpuiEntry(b, fn, rPath('view'), [])
    );
    const bindings = clicks.map((fnId, i) =>
      pressCommitBinding(b, fnId, rPath('ev'), `__pui_press_${i}`)
    );
    const listener: Expr = {
      kind: 'closure',
      params: [
        { pat: rIdent('view') },
        {
          pat:
            doubled.length || bindings.some((binding) => binding.args.length)
              ? rIdent('ev')
              : { kind: 'wild' },
          type: { kind: 'ref', to: rType('g::ClickEvent') },
        },
        { pat: { kind: 'wild' } },
        { pat: rIdent('cx') },
      ],
      body: {
        kind: 'block',
        block: {
          stmts: [
            ...guard(),
            ...clicks.flatMap((fnId, i) => [
              ...bindings[i]!.stmts,
              dispatchGpuiEntry(b, fnId, rPath('view'), bindings[i]!.args),
            ]),
            ...doubled,
          ],
        },
      },
    };
    inputs.push(setNode(rCall('p::on_press', [node, rMethod(gpuiCx, 'listener', [listener])])));
  }
  if (disabledFn) {
    return [
      { kind: 'let', pat: rIdent('disabled'), init: b.value(disabledFn, 'self').e },
      ...(inputs.length
        ? [
            gpuiStmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: rPath('disabled') },
              then: { stmts: inputs },
            }),
          ]
        : []),
    ];
  }
  return inputs;
}

/** Whether the overlay is visible in this frame. One that leaves still is. */
const overlayShown = (b: RustBody, caps: GpuiCapabilities, open: string): Expr => {
  const value = b.value(open, 'self').e;
  return caps.presence ? rBin('||', value, rPath('__pui_present')) : value;
};

/** Puts the root on the stack of layers, which closes them from the top and moves the focus in. */
export function gpuiDismissible(
  b: RustBody,
  caps: GpuiCapabilities,
  view: Expr,
  regions: readonly Expr[],
  listener: Expr
): Expr {
  const input = (name: string): Expr => {
    const fn = capInput(caps.boundary, name);
    return fn ? b.value(fn, 'self').e : rBool(false);
  };
  const open = caps.overlay?.open;
  const scope = caps.focusScope;
  const flag = (name: string): Expr => {
    const fn = capInput(scope, name);
    return fn ? b.value(fn, 'self').e : rBool(false);
  };
  return rCall('p::dismissal::dismissible', [
    view,
    rMethod(gpuiCx, 'entity_id'),
    {
      kind: 'struct',
      path: path('p::dismissal::Boundary'),
      fields: [
        { name: 'open', value: open ? b.value(open, 'self').e : rBool(true) },
        { name: 'shown', value: open ? overlayShown(b, caps, open) : rBool(true) },
        { name: 'stacked', value: rBool(caps.overlay?.stacked ?? true) },
        { name: 'escape', value: input('closeOnEscape') },
        { name: 'outside_press', value: input('closeOnOutsidePress') },
        { name: 'outside_focus', value: input('closeOnFocusOutside') },
      ],
    },
    // The author's `reason` decides on the Web whether a focus ring shows. GPUI shows it after a key.
    scope
      ? rCall('Some', [
          {
            kind: 'struct',
            path: path('p::dismissal::Scope'),
            fields: [
              {
                name: 'entry',
                value: gpuiChoice(b, scope, 'entry', 'p::dismissal::Entry', 'first'),
              },
              { name: 'trap', value: flag('trap') },
              { name: 'cycles', value: flag('loop') },
              { name: 'restores', value: rBool(scope.policies?.restore === 'previous') },
            ],
          },
        ])
      : rPath('None'),
    {
      kind: 'macro',
      path: path('vec'),
      args: regions.map((parts) => rCall('Box::new', [parts])),
      brackets: true,
    },
    listener,
  ]);
}

/** Apply post-child overlay visibility (`Styled::invisible`). */
export function applyGpuiPostChildCapabilities(
  b: RustBody,
  root: boolean,
  caps: GpuiCapabilities
): Stmt[] {
  const open = caps.overlay?.open;
  if (!root || !open) return [];
  const mode = caps.hitMode && b.value(caps.hitMode, 'self').e;
  const occludes = setNode(rMethod(node, 'occlude'));
  return [
    gpuiStmt({
      kind: 'if',
      cond: { kind: 'unary', op: '!', expr: overlayShown(b, caps, open) },
      then: { stmts: [setNode(rMethod(node, 'invisible'))] },
      ...(caps.overlay?.modal
        ? {
            else: {
              stmts: mode
                ? [
                    { kind: 'let' as const, pat: rIdent('hit_mode'), init: mode },
                    gpuiStmt({
                      kind: 'if',
                      cond: rBin('!=', rPath('hit_mode'), rStr('passthrough')),
                      then: { stmts: [occludes] },
                    }),
                  ]
                : [occludes],
            },
          }
        : {}),
    }),
  ];
}

/** Admission refuses `lens`, so no such candidate arrives here. */
const GLASS_VARIANTS: Record<string, string> = {
  regular: 'Regular',
  clear: 'Clear',
  frosted: 'Frosted',
};

/** Paints glass around the styled root. Other wrappers hide its style, so this one goes first. */
function glassElement(b: RustBody, { slot, rules }: NonNullable<GpuiCapabilities['material']>) {
  const struct = (name: string, fields: Record<string, Expr>): Expr => ({
    kind: 'struct',
    path: path(`p::glass::${name}`),
    fields: Object.entries(fields).map(([name, value]) => ({ name, value })),
  });
  return rCall('p::glass::glass', [
    node,
    struct('Slot', {
      source: rPath('p::glass::Scope::InAppBackdrop'),
      follows_glass: rBool(slot.content === 'follows-glass'),
    }),
    {
      kind: 'array',
      items: rules.map(({ when, candidate }) => ({
        kind: 'tuple',
        items: [
          b.value(when, 'self').e,
          struct('Candidate', {
            variant: rPath(`p::glass::Variant::${GLASS_VARIANTS[candidate.variant ?? 'regular']!}`),
            tint: rBool(candidate.tint === 'style-fill'),
            press: rBool(Boolean(candidate.deformation)),
          }),
        ],
      })),
    },
    rMethod(rField(rPath('self'), 'glass'), 'clone'),
    rPath('p::lens::lens'),
  ]);
}

/** Wrap the element with busy and disabled state. One that takes presses forgets its own. */
export function wrapGpuiElement(
  b: RustBody,
  root: boolean,
  disabledFn: string | undefined,
  pressable: boolean,
  caps: GpuiCapabilities,
  namesItself: boolean,
  present: (available: Expr) => Expr = (available) => available
): Expr {
  let announced: Expr = root && caps.material ? glassElement(b, caps.material) : node;
  if (root && caps.textControl)
    announced = rCall('p::text_control::text_control_a11y', [
      announced,
      rBorrow(rField(rPath('self'), 'text_control')),
      rPath('window'),
      gpuiCx,
    ]);
  if (namesItself) announced = rCall('ap::named_by_content', [announced]);
  if (root && caps.accessibleBusy)
    announced = rCall('p::accessible_busy', [announced, b.value(caps.accessibleBusy, 'self').e]);
  if (root && caps.accessibleReadOnly)
    announced = rCall('p::accessible_read_only', [
      announced,
      b.value(caps.accessibleReadOnly, 'self').e,
    ]);
  if (root && caps.accessibleRequired)
    announced = rCall('p::accessible_required', [
      announced,
      b.value(caps.accessibleRequired, 'self').e,
    ]);
  if (root && caps.accessibleModal)
    announced = rCall('p::accessible_modal', [announced, b.value(caps.accessibleModal, 'self').e]);
  if (root && caps.accessibleInvalid)
    announced = rCall('p::accessible_invalid', [
      announced,
      b.value(caps.accessibleInvalid, 'self').e,
    ]);
  if (root && caps.accessibleLive)
    announced = rCall('p::accessible_live', [announced, rPath('__pui_live')]);
  if (root && caps.accessibleHasPopup)
    announced = rCall('p::accessible_has_popup', [announced, rPath('__pui_popup')]);
  if (root && caps.accessibleAutoComplete)
    announced = rCall('p::accessible_auto_complete', [announced, rPath('__pui_autocomplete')]);
  if (root && caps.accessibleMultiSelectable)
    announced = rCall('p::accessible_multi_selectable', [
      announced,
      b.value(caps.accessibleMultiSelectable, 'self').e,
    ]);
  if (root && caps.accessibleAtomic)
    announced = rCall('p::accessible_atomic', [
      announced,
      b.value(caps.accessibleAtomic, 'self').e,
    ]);
  if (root && caps.treeHidden)
    announced = rCall('p::accessible_hidden', [announced, b.value(caps.treeHidden, 'self').e]);
  const shown = present(
    disabledFn
      ? rCall(pressable ? 'p::button_availability' : 'p::accessible_disabled', [
          announced,
          rPath('disabled'),
        ])
      : announced
  );
  return root && caps.hidden ? rCall('p::hidden', [shown, b.value(caps.hidden, 'self').e]) : shown;
}

/** The place and the opacity of the root in this frame, from what the component asks for now. */
export function gpuiMotionStmt(b: RustBody, caps: GpuiCapabilities): Stmt[] {
  const { motion } = caps;
  if (!motion) return [];
  const read = (name: string, otherwise: number): Expr => {
    const fn = capInput(motion, name);
    return fn ? b.value(fn, 'self').e : { kind: 'float', value: otherwise };
  };
  const pair = (name: string): Expr => ({
    kind: 'array',
    items: [read(`${name}X`, 0), read(`${name}Y`, 0)],
  });
  const says = (name: string): boolean => Boolean(capInput(motion, name));
  const ownWay = says('placeResponse') || says('placeDamping') || says('laidOut');
  const spring = (name: string, shared: string): Expr =>
    says('placeResponse') || says('placeDamping') ? read(name, 0) : read(shared, 1);
  return [
    {
      kind: 'let',
      pat: rIdent('__pui_motion'),
      init: rCall(`p::view_motion::view_motion${ownWay ? '_on_way' : ''}`, [
        rMethod(gpuiCx, 'entity_id'),
        {
          kind: 'struct',
          path: path('p::view_motion::MotionTarget'),
          fields: [
            { name: 'response', value: read('response', 1) },
            { name: 'damping', value: read('damping', 1) },
            { name: 'offset', value: pair('offset') },
            { name: 'slide', value: pair('slide') },
            { name: 'follow', value: pair('follow') },
            { name: 'opacity', value: read('opacity', 1) },
          ],
        },
        ...(ownWay
          ? [
              {
                kind: 'struct' as const,
                path: path('p::view_motion::Way'),
                fields: [
                  {
                    name: 'spring',
                    value: {
                      kind: 'array' as const,
                      items: [
                        spring('placeResponse', 'response'),
                        spring('placeDamping', 'damping'),
                      ],
                    },
                  },
                  { name: 'laid_out', value: read('laidOut', 0) },
                ],
              },
            ]
          : []),
        rPath('window'),
        gpuiCx,
      ]),
    },
  ];
}

const float = (value: number): Expr =>
  value < 0
    ? { kind: 'unary', op: '-', expr: { kind: 'float', value: -value } }
    : { kind: 'float', value };
const floats = (values: readonly number[]): Expr => ({ kind: 'array', items: values.map(float) });

/** The constants of a presence path, and the case of its translation that holds. */
function gpuiPresencePath(
  b: RustBody,
  use: CapabilityUse,
  { closed, entered, easing, channelEasing }: PresencePath
): Expr {
  const length = (value: PresenceLength): Expr =>
    floats([value.px, value.rootText, value.ownBox ?? value.containingBlock ?? 0]);
  const some = (value: Expr | undefined): Expr => (value ? rCall('Some', [value]) : rPath('None'));
  const pair = (value: PresenceTranslation): Expr => ({ kind: 'array', items: value.map(length) });
  const way = (translate: PresenceEndpoint['translate'], input: string): Expr => {
    if (!translate || !('cases' in translate)) return some(translate && pair(translate));
    const cases = Object.entries(translate.cases);
    return rCall('p::presence_path::case', [
      gpuiText(b, capInput(use, input)!, 'self'),
      rBorrow({
        kind: 'array',
        items: cases.map(([name, value]) => ({ kind: 'tuple', items: [rStr(name), pair(value)] })),
      }),
    ]);
  };
  const end = ({ opacity, top, translate }: PresenceEndpoint, input: string): Expr => ({
    kind: 'struct',
    path: path('p::presence_path::End'),
    fields: [
      {
        name: 'opacity',
        value: some(opacity === undefined ? undefined : float(opacity)),
      },
      { name: 'top', value: some(top && length(top)) },
      {
        name: 'translate',
        value: way(translate, input),
      },
    ],
  });
  const curve = (channel: keyof PresenceEndpoint): Expr =>
    floats(channelEasing?.[channel] ?? easing ?? [0.2, 0, 0, 1]);
  return {
    kind: 'struct',
    path: path('p::presence_path::Path'),
    fields: [
      { name: 'closed', value: end(closed, PRESENCE_CASES.closed) },
      { name: 'entered', value: end(entered, PRESENCE_CASES.entered) },
      {
        name: 'curves',
        value: { kind: 'array', items: [curve('opacity'), curve('top'), curve('translate')] },
      },
    ],
  };
}

/** Whether the content is there in this frame. It has to follow the motion, which can end a phase. */
export function gpuiPresenceStmt(b: RustBody, { presence }: GpuiCapabilities): Stmt[] {
  if (!presence) return [];
  const { duration, motion, callback, path: way } = presence;
  const interrupt = gpuiChoice(
    b,
    presence.use,
    'interrupt',
    'p::view_presence::Interrupt',
    'reverse'
  );
  return [
    ...(way
      ? [
          {
            kind: 'let' as const,
            pat: rIdent('__pui_path'),
            init: rCall('p::presence_path::presence_path', [
              rMethod(gpuiCx, 'entity_id'),
              b.value(presence.present, 'self').e,
              duration ? b.value(duration, 'self').e : float(-1),
              interrupt,
              gpuiPresencePath(b, presence.use, way),
              rPath('window'),
              gpuiCx,
            ]),
          },
        ]
      : []),
    {
      kind: 'let',
      pat: rIdent('__pui_present'),
      init: rCall('p::view_presence::view_presence', [
        rMethod(gpuiCx, 'weak_entity'),
        b.value(presence.present, 'self').e,
        way
          ? rMethod(rPath('__pui_path'), 'until')
          : motion
            ? rCall('p::view_presence::Until::Rest', [rMethod(rPath('__pui_motion'), 'moving')])
            : duration
              ? rCall('p::view_presence::Until::Time', [b.value(duration, 'self').e])
              : rPath('p::view_presence::Until::Now'),
        interrupt,
        callback ? rCall('Some', [rPath('Self::__pui_presence_sample')]) : rPath('None'),
        rPath('window'),
        gpuiCx,
      ]),
    },
  ];
}

/** Whether the root can be drawn above the rest of the window. A layer with regions is unless told. */
export const gpuiPortalled = ({ overlay }: GpuiCapabilities): boolean =>
  Boolean(
    overlay?.portal ?? overlay?.regions ?? (overlay?.modal || overlay?.centered || overlay?.edge)
  );

/** Defers a portalled root. It goes last, since a type-erased element has no id. */
export function gpuiPortal(
  b: RustBody,
  root: boolean,
  caps: GpuiCapabilities,
  available: Expr
): Expr {
  if (!root || !gpuiPortalled(caps)) return available;
  const { portal, open, above } = caps.overlay!;
  const inFront = rMethod(
    rCall('p::dismissal::in_front', [
      available,
      rMethod(gpuiCx, 'entity_id'),
      open ? b.value(open, 'self').e : rBool(true),
      rBool(above),
    ]),
    'into_any_element'
  );
  if (!portal) return inFront;
  return {
    kind: 'if',
    cond: b.value(portal, 'self').e,
    then: { stmts: [], tail: inFront },
    else: { stmts: [], tail: rMethod(available, 'into_any_element') },
  };
}
