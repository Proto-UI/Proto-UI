/** Which analysed components the TypeScript printers lower. Portable validation and target
 * selection run first, so only the combinations these printers lack are decided here. */
import {
  CAPABILITY_REGISTRY,
  isNativeControl,
  isOverlaySurface,
  type CapabilityKind,
} from '../capabilities.ts';
import { hasTsOperation, OPERATION_SUPPORT } from '../emit/typescript-ast.ts';
import {
  hasSlot,
  inputShape,
  lookupDataType,
  viewNodes,
  type CapabilityUse,
  type ComponentBody,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import type { BodyAnalysis, LoweredUnit } from '../middle.ts';

export const hasElementActivate = (body: ComponentBody): boolean =>
  [...viewNodes(body.view)].some((node) => node.kind === 'element' && node.activate);

/** Whether a component needs a retained owner lease (beyond fallback/fixed input admission alone). */
function coreOwnsInstance(body: ComponentBody): boolean {
  return Boolean(
    body.capabilities.some((cap) =>
      cap.kind === 'accessible'
        ? Boolean(cap.callback || cap.meta?.parts?.length || cap.meta?.relations?.length)
        : cap.kind === 'control-label'
          ? Boolean(cap.callback)
          : CAPABILITY_REGISTRY[cap.kind].category !== 'rule' &&
            (cap.kind !== 'boundary' || !!cap.meta?.observation)
    ) ||
    body.connections?.length ||
    body.observers?.length ||
    body.controlled?.length ||
    body.actions.length ||
    body.projections.length ||
    body.created.length ||
    body.mounted?.length ||
    body.updated?.length ||
    body.unmounted?.length ||
    body.beforeDispose?.length ||
    body.tasks.length ||
    hasElementActivate(body)
  );
}

/** Whether a component that owns an instance also needs a retained owner lease (e.g. LiveInputs /
 * useRetainedInputs), rather than pure fallback/fixed-instance input admission alone. */
export function needsOwnerLease(body: ComponentBody): boolean {
  return Boolean(
    coreOwnsInstance(body) ||
    body.capabilities.some((cap) => cap.kind === 'control-label') ||
    body.fields.length ||
    body.provides.length
  );
}

/** Whether a component needs one physical view and owner for its lifetime. An accessible name,
 * a label or a style rule only decorates the view. */
function ownsInstance(body: ComponentBody): boolean {
  return Boolean(
    coreOwnsInstance(body) ||
    body.props.some((input) => input.controlMode === 'fixed-instance' || input.empty)
  );
}

interface CapabilityRule {
  /** Other kinds one root may carry; omitted when this kind restricts none. */
  readonly beside?: readonly CapabilityKind[];
  /** The root is an HTML element the component draws itself. */
  readonly drawnRoot?: true;
  /** A host-owned native control element can also carry this capability. */
  readonly nativeControl?: true;
  /** The root component may compose children. A composed child may carry any of these. */
  readonly composes?: true;
}

const RULES: Readonly<Record<CapabilityKind, CapabilityRule>> = {
  overlay: { beside: ['hitParticipation'], drawnRoot: true, composes: true },
  contextMenuInput: { drawnRoot: true, composes: true },
  positioning: { beside: [], drawnRoot: true },
  focusScope: { beside: [], drawnRoot: true },
  boundary: { beside: [], drawnRoot: true },
  geometry: {
    beside: [
      'presence',
      'axis',
      'anatomy',
      'accessible',
      'hitParticipation',
      'motion',
      'preferences',
      'style-rule',
      'material',
      'material-rule',
    ],
    drawnRoot: true,
    composes: true,
  },
  presence: { drawnRoot: true, composes: true },
  axis: { drawnRoot: true },
  scroll: { beside: ['window'], drawnRoot: true, composes: true },
  window: { beside: ['scroll'], drawnRoot: true },
  material: {
    beside: [
      'geometry',
      'preferences',
      'motion',
      'style-rule',
      'material-rule',
      'accessible',
      'control-label',
      'focus',
      'trigger',
      'focusRoving',
      'focusEntry',
      'presence',
      'axis',
      'anatomy',
      'text-control',
      'contextMenuInput',
    ],
    drawnRoot: true,
    nativeControl: true,
  },
  'material-rule': {},
  hitParticipation: { drawnRoot: true, composes: true },
  motion: { drawnRoot: true, composes: true },
  'text-control': {},
  'image-view': {},
  'file-picker': {},
  accessible: {},
  'control-label': {},
  trigger: {},
  focus: {
    beside: [
      'preferences',
      'accessible',
      'control-label',
      'style-rule',
      'text-control',
      'trigger',
      'anatomy',
      'hitParticipation',
      'motion',
      'material',
      'material-rule',
      'focusRoving',
      'axis',
      'presence',
      'contextMenuInput',
    ],
  },
  focusRoving: { composes: true },
  focusEntry: { composes: true },
  preferences: {
    beside: [
      'geometry',
      'focus',
      'accessible',
      'control-label',
      'trigger',
      'anatomy',
      'hitParticipation',
      'motion',
      'text-control',
      'image-view',
      'material',
      'material-rule',
      'style-rule',
      'focusRoving',
      'focusEntry',
      'presence',
      'axis',
      'contextMenuInput',
    ],
  },
  anatomy: {
    beside: [
      'text-control',
      'geometry',
      'focus',
      'accessible',
      'hitParticipation',
      'motion',
      'style-rule',
      'trigger',
      'control-label',
      'focusRoving',
      'focusEntry',
      'presence',
      'axis',
      'preferences',
      'material',
      'material-rule',
      'contextMenuInput',
    ],
    composes: true,
  },
  'style-rule': { composes: true },
};

/** These share the geometry and the regions of their overlay. */
const SURFACE = ['presence', 'positioning', 'focusScope', 'boundary'] as const;
const SURFACE_ROOT: readonly CapabilityKind[] = [
  'overlay',
  ...SURFACE,
  'focusRoving',
  'scroll',
  'anatomy',
  'hitParticipation',
  'motion',
  'accessible',
  'preferences',
  'style-rule',
  'material',
  'material-rule',
];

const DUAL_AXIS_ROOT: readonly CapabilityKind[] = [
  'scroll',
  'focus',
  'anatomy',
  'preferences',
  'style-rule',
];

const SCROLL_SAMPLE_FIELDS = [
  ['generation', 'number'],
  ['revision', 'number'],
  ['position', 'number'],
  ['viewportRatio', 'number'],
  ['atStart', 'bool'],
  ['atEnd', 'bool'],
] as const;

/** The callback receives one complete ScrollSample, never a partial record the host cannot supply. */
function isScrollSampleType(types: LoweredUnit['ir']['types'], type: ValueType): boolean {
  const data = lookupDataType(types, type);
  return (
    data?.kind === 'record' &&
    data.fields.length === SCROLL_SAMPLE_FIELDS.length &&
    SCROLL_SAMPLE_FIELDS.every(([name, kind]) =>
      data.fields.some((field) => field.name === name && field.type === kind)
    )
  );
}

function callbackBlocker(
  unit: LoweredUnit,
  body: ComponentBody,
  use: CapabilityUse
): string | undefined {
  if (!use.callback) return;
  const callback = body.behaviors.find((fn) => fn.binding.id === use.callback)!;
  const count = callback.params.length;
  if (use.kind === 'contextMenuInput') {
    if (count !== 1) return `the contextMenuInput callback takes ${count} parameters`;
    if (callback.binding.type !== 'bool')
      return 'the contextMenuInput callback does not return bool';
    const intent = lookupDataType(unit.ir.types, callback.params[0]!.type);
    const origin = intent?.kind === 'record' && intent.fields.find((f) => f.name === 'origin');
    const point = (name: string) =>
      intent?.kind === 'record' && intent.fields.find((f) => f.name === name)?.type === 'number';
    if (
      intent?.kind !== 'record' ||
      intent.fields.length !== 3 ||
      !origin ||
      origin.type !== 'text' ||
      !point('x') ||
      !point('y')
    )
      return 'the contextMenuInput callback does not take a context-menu intent';
    return;
  }
  if (use.kind === 'accessible' || use.kind === 'control-label') {
    if (count) return `the ${use.kind} callback takes a payload`;
  } else if (isNativeControl(use) ? count !== 1 : count > 1)
    return `the ${use.kind} callback takes ${count} parameters`;
  if (callback.binding.type !== 'unit') return `the ${use.kind} callback returns a value`;
  if (
    use.kind === 'scroll' &&
    count === 1 &&
    !isScrollSampleType(unit.ir.types, callback.params[0]!.type)
  )
    return 'the scroll callback does not take a complete ScrollSample';
}

/** A slot root draws no element, so it carries only what the target attaches without one. */
function carriedBySlotRoot(unit: LoweredUnit, view: ViewNode, use: CapabilityUse): boolean {
  if (use.kind === 'anatomy') return true;
  if (view.kind !== 'slot') return false;
  const host = unit.description.hostRoot === true;
  if (use.callback && !host) return false;
  if (use.kind === 'preferences') return unit.description.slotRootOwner === true || host;
  return Boolean(rootsOf(unit, use.kind)?.includes('slot'));
}

function rootsOf(unit: LoweredUnit, kind: CapabilityKind): readonly string[] | undefined {
  const realization = unit.description.realizations[kind];
  return realization.role === 'unsupported' ? undefined : realization.roots;
}

/** The first capability, or pair of capabilities, this root cannot carry. */
function capabilityBlocker(
  unit: LoweredUnit,
  body: ComponentBody,
  composedChild: boolean
): string | undefined {
  const { capabilities, view } = body;
  const observing = (use: CapabilityUse) =>
    use.kind === 'boundary' && use.meta?.observation === 'focus.move';
  const kinds = new Set(capabilities.map((use) => use.kind));
  const surface = isOverlaySurface(capabilities);
  if (!surface && capabilities.some(observing)) kinds.delete('boundary');
  const dualAxis = capabilities.some((use) => use.kind === 'scroll' && use.mode === 'both');
  const activates = capabilities.some(
    (use) => (use.kind === 'accessible' || use.kind === 'control-label') && use.callback
  );
  const element = view.kind === 'element' ? view : undefined;
  for (const use of capabilities) {
    const { kind } = use;
    if (kind === 'style-rule') continue;
    const rule: CapabilityRule = observing(use) ? { drawnRoot: true, composes: true } : RULES[kind];
    if (!element && !carriedBySlotRoot(unit, view, use))
      return `${kind} on a root that is not an element`;
    if (
      ((rule.drawnRoot && !rule.nativeControl) ||
        (kind === 'accessible' && Boolean(use.callback))) &&
      element?.tag === 'native-control'
    )
      return `${kind} on a native control`;
    const beside = surface ? SURFACE_ROOT : dualAxis ? DUAL_AXIS_ROOT : rule.beside;
    const other = beside && [...kinds].find((item) => item !== kind && !beside.includes(item));
    if (other) return `${kind} with ${other} on one root`;
    if (!surface && !rule.composes && unit.ir.components.length && !composedChild)
      return `${kind} on a root that composes children`;
    const callback = callbackBlocker(unit, body, use);
    if (callback) return callback;
    switch (use.kind) {
      case 'boundary':
        if (!surface && !observing(use)) return 'boundary without an overlay';
        break;
      case 'focusScope':
        if (surface) break;
        if (composedChild) return `${kind} in a composed child without an overlay`;
        break;
      case 'positioning':
        if (surface) break;
        if (composedChild) return `${kind} in a composed child without an overlay`;
        if (use.callback) return `a ${kind} callback without an overlay`;
        if (
          Object.keys(use.policies ?? {}).length ||
          use.inputs.some((input) => input.name in (CAPABILITY_REGISTRY[kind].policies ?? {}))
        )
          return `a ${kind} policy without an overlay`;
        break;
      case 'overlay': {
        const regions = use.meta?.regions;
        if (!regions) break;
        if (!SURFACE.some((other) => kinds.has(other)))
          return 'overlay regions without a positioned surface';
        if (
          !capabilities.some((cap) => cap.kind === 'anatomy' && cap.meta?.family === regions.family)
        )
          return 'overlay regions of a family the root does not join';
        break;
      }
      case 'axis': {
        const { activation, contactBasis } = use.policies ?? {};
        const regions = use.meta?.regions;
        if (
          use.mode === 'both' &&
          (activation === 'directional' ||
            contactBasis === 'cancel-on-extent-change' ||
            use.inputs.some((input) => input.name === 'contactBasis') ||
            regions?.travelRole ||
            regions?.deltaBasisRole)
        )
          return 'an axis policy for one axis on both';
        if (activation === 'directional' && element?.activate)
          return 'a directional axis with its own element activation';
        if (!regions) break;
        const claim = capabilities.find(
          (cap) => cap.kind === 'anatomy' && cap.meta?.family === regions.family
        );
        if (claim?.kind !== 'anatomy') return 'axis regions of a family the root does not join';
        const { inputRole = 'root', geometryRole = 'root' } = regions;
        if (inputRole !== claim.meta?.role) return 'an axis that listens to another part';
        if (geometryRole !== inputRole && regions.travelRole)
          return 'an axis that measures another part and the travel in it';
        break;
      }
      case 'material-rule':
        if (!kinds.has('material')) return 'material-rule without material';
        break;
      case 'focus':
        if (!use.meta?.publish) return 'focus without a publisher';
        if (composedChild && !use.inputs.some((input) => input.name === 'disabled'))
          return 'focus in a composed child without a disabled input';
        break;
      case 'focusEntry':
        // Both would decide the same tab stop.
        if (kinds.has('focus') || element?.tabIndex)
          return 'focusEntry on a root that is already a tab stop';
        break;
      case 'preferences':
        if (!use.meta?.publish) return 'preferences without a publisher';
        break;
      case 'trigger':
      case 'text-control':
      case 'image-view':
      case 'file-picker':
        if (element?.activate) return `${kind} with its own element activation`;
        break;
      case 'accessible':
      case 'control-label':
        // One click would run both the element's own activation and this callback.
        if (activates && element?.activate) return 'two activations of one root';
        if (activates && kind === 'control-label' && (!use.callback || use.meta?.kind === 'label'))
          return 'a label beside an activation target';
        break;
    }
  }
}

/** Child components form a tree of keyed instances whose inputs the parent supplies. */
function compositionBlocker(unit: LoweredUnit): string | undefined {
  const { ir } = unit;
  const children = new Map(ir.components.map((body) => [body.id, body]));
  const joinsFamily = Boolean(ir.families?.length);
  const active = new Set<string>();
  const visited = new Set<string>();
  const visit = (body: ComponentBody): string | undefined => {
    if (active.has(body.id)) return `${body.name} composes itself`;
    if (visited.has(body.id)) return;
    active.add(body.id);
    visited.add(body.id);
    for (const node of viewNodes(body.view)) {
      if (node.kind !== 'child') continue;
      const child = children.get(node.component)!;
      if (joinsFamily && unit.bodies.get(child.id)!.rendersWindow)
        return `a window in a composed anatomy family (${child.name})`;
      if (!joinsFamily && node.props.length && hasSlot(child.view))
        return `inputs for a child with a slot (${child.name})`;
      const supplied = new Set(node.props.map((item) => item.name));
      for (const prop of child.props) {
        const { presence } = inputShape(ir, prop);
        if (supplied.has(prop.name)) {
          if (presence) return `a value for the optional child input ${child.name}.${prop.name}`;
        } else if (!presence && prop.default === undefined && (joinsFamily || !prop.controlMode))
          return `no value for the child input ${child.name}.${prop.name}`;
      }
      const nested = visit(child);
      if (nested) return nested;
    }
    active.delete(body.id);
  };
  const blocker = visit(ir);
  if (blocker) return blocker;
  const unused = ir.components.find((body) => !visited.has(body.id));
  return unused && `an unused child component (${unused.name})`;
}

const ANATOMY_OPS = new Set(
  [
    'partsOf',
    'descendantsOf',
    'indexOfSelf',
    'idOfSelf',
    'length',
    'at',
    'partId',
    'get',
    'where',
    'whereIn',
    'values',
    'record',
    'indexOfState',
    'indexOfId',
    'step',
    'matchPrefix',
    'tableCell',
    'call',
    'request',
    'focusSelf',
  ].map((name) => `anatomy.${name}`)
);

const FOCUS_ROVING_OPS = new Set(
  ['focusFirst', 'focusLast', 'focusNext', 'focusPrev', 'focusSelected', 'configure'].map(
    (name) => `focusRoving.${name}`
  )
);

const PRESENCE_OPS = new Set(
  ['setPresent', 'configure', 'interrupt', 'enter', 'leave', 'complete'].map(
    (name) => `presence.${name}`
  )
);

const OVERLAY_OPS = new Set(
  ['openOverlay', 'close', 'toggle', 'isOpen'].map((name) => `overlay.${name}`)
);

const FOCUS_SCOPE_OPS = new Set(
  [
    'activate',
    'deactivate',
    'isActive',
    'configure',
    'focusFirst',
    'focusLast',
    'focusNext',
    'focusPrev',
    'focusSelected',
  ].map((name) => `focusScope.${name}`)
);

const loweredOp = (op: string): boolean =>
  op === 'data.admit' ||
  hasTsOperation(op) ||
  op === 'view.isCurrent' ||
  Object.hasOwn(OPERATION_SUPPORT, op) ||
  ANATOMY_OPS.has(op) ||
  FOCUS_ROVING_OPS.has(op) ||
  PRESENCE_OPS.has(op) ||
  OVERLAY_OPS.has(op) ||
  FOCUS_SCOPE_OPS.has(op) ||
  op === 'positioning.targetAlignment' ||
  op === 'focus.focusSelf' ||
  op.startsWith('anatomy:');

const onlyReadsInputs = (body: ComponentBody, info: BodyAnalysis): boolean =>
  body.behaviors.every(
    (fn) => !info.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure' || fn.phase === 'init'
  );

function bodyBlocker(
  unit: LoweredUnit,
  body: ComponentBody,
  composedChild: boolean
): string | undefined {
  const info = unit.bodies.get(body.id)!;
  const { view } = body;
  for (const facts of info.behaviors.values())
    for (const op of facts.capOps) if (!loweredOp(op)) return `the operation ${op}`;
  if (info.localOnly) return;
  const capability = capabilityBlocker(unit, body, composedChild);
  if (capability) return capability;
  const required = body.props.find(
    (prop) => prop.controlMode && !inputShape(unit.ir, prop).presence
  );
  if (required) return `the required controlled input ${required.name}`;
  const pairs = info.inputPublication.controlled;
  if (new Set(pairs.map((pair) => pair.prop)).size !== pairs.length)
    return 'one input controls two values';
  if (!ownsInstance(body))
    return onlyReadsInputs(body, info) ? undefined : 'an effect without an owner';
  if (view.kind !== 'element') {
    if (body.connections?.length && !(view.kind === 'slot' && unit.description.hostRoot))
      return 'an event connection on a root that is not an element';
    if (
      view.kind === 'slot'
        ? !unit.description.slotRootOwner &&
          (body.mounted?.length ||
            body.updated?.length ||
            body.unmounted?.length ||
            body.beforeDispose?.length ||
            body.projections.length ||
            body.tasks.some((task) => task.lifetime === 'view'))
        : view.kind !== 'svg' || body.capabilities.length
    )
      return `an owner on a ${view.kind} root`;
  }
  const [variable] = unit.styleVariables.get(body.id)!;
  if (variable && view.kind === 'slot' && !rootsOf(unit, 'style-rule')?.includes('slot'))
    return `the style variable ${variable.name} on a slot root`;
  for (const { fn } of body.tasks) {
    const facts = info.behaviors.get(fn)!;
    if (!facts.task) return 'a task without a resolved plan';
    for (const id of facts.awaits) {
      const extern = unit.ir.externs.find((item) => item.binding.id === id)!;
      if (extern.intrinsic) {
        if (extern.params.length !== 1) return 'a delay without a duration';
      } else if (!unit.reachedExterns.some((item) => item.extern.binding.id === id))
        return `the unreached extern ${extern.binding.name}`;
    }
  }
  for (const fn of body.behaviors)
    if (
      fn.phase === 'action' &&
      info.reachedBehaviors.has(fn.binding.id) &&
      !info.behaviors.get(fn.binding.id)!.execution.resolved
    )
      return `the unresolved action ${fn.binding.name}`;
}

/** Whether a component's generated module owns an instance rather than a plain render function. */
export const ownsPublicInstance = (unit: LoweredUnit, body: ComponentBody): boolean =>
  !unit.bodies.get(body.id)!.localOnly && ownsInstance(body);

/** Why the TypeScript printers cannot lower this component, or undefined when they can. */
export function localModuleBlocker(unit: LoweredUnit): string | undefined {
  const { ir } = unit;
  const composition = compositionBlocker(unit);
  if (composition) return composition;
  for (const body of [ir, ...ir.components]) {
    const blocker = bodyBlocker(unit, body, body !== ir);
    if (blocker) return blocker;
  }
}
