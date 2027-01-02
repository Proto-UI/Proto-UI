/**
 * GPUI admission: structural decisions over the analyzed unit, taken before any GPUI printer
 * runs. A printer is entered only with programs it can print, so it carries no rejections of
 * its own for these classes. Order matches the former emit-time checks: every body's
 * connections, pressed role and view nodes, then capability operations, then the Rust
 * spelling of every authored name the printers expose.
 */
import { isAxisSampleRecord } from './axis-sample.ts';
import {
  capabilityOf,
  componentBodies,
  hasSlot,
  viewNodes,
  walkStmts,
  type CapabilityUse,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type EventConnection,
  type Expr,
  type SourceSpan,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import { ANATOMY_LOOKUPS } from '../emit/rust-anatomy.ts';
import { hasEdgeLayout } from '../capabilities.ts';
import { capInput } from '../hosts/gpui-bindings.ts';
import { factsRead, type LoweredUnit } from '../middle.ts';
import { endsUnseen } from '../middle/body-facts.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { boundaryAliases, publicIdent, validateGpuiNames } from '../emit/rust-names.ts';
import {
  GPUI_CAP_OPS,
  GPUI_GLOBAL_POINTER_EVENTS,
  GPUI_LOCAL_EVENTS,
  GPUI_PART_COMMANDS,
  GPUI_ROVING_CAP_OPS,
  isContextMenuIntentRecord,
  isGpuiGeometrySampleRecord,
  isGpuiPresenceSampleRecord,
  isGpuiMediaCallback,
  isGpuiTextEditFactsRecord,
} from './gpui-capabilities.ts';
import { GPUI_ROLES } from '../ir/gpui-roles.ts';
import { textChoices } from '../semantic/text-choices.ts';
import { admitNativeControlLabel } from './native-control-label.ts';
import { anatomyTableGap } from '../target-description.ts';
import {
  isOwnStyleVariable,
  refuseStyleVariables,
  type StyleVariable,
} from '../style-variables.ts';
import { admitAuthoringOperations } from './authoring-admission.ts';
import { reject } from './validate.ts';

/** The width utility whose whole value is the percentage of the element's own width. */
export const GPUI_PERCENTAGE_WIDTH_TOKEN = 'w-[calc(var(--pui-percentage)*1%)]';

/** Whether the token sets width to `var(--pui-percentage)` percent and nothing else. */
export const isGpuiPercentageWidthToken = (token: string): boolean =>
  token === GPUI_PERCENTAGE_WIDTH_TOKEN;

/** Whether GPUI paints a part's own variable reads directly as width instead of a token. */
export const admitGpuiStyleVariable = (variable: StyleVariable): boolean =>
  variable.name === '--pui-percentage' &&
  !variable.inherited &&
  variable.tokens.length > 0 &&
  variable.tokens.every(isGpuiPercentageWidthToken);

/** Whether a node is an activation surface: focusable, clickable and a button unless it names a role. */
export const isActivationSurface = (
  view: ViewNode,
  accessible: CapabilityUse<'accessible'> | undefined,
  connections?: readonly EventConnection[]
) =>
  view.kind === 'element' &&
  view.tag !== 'native-control' &&
  Boolean(
    view.tag === 'button' ||
    view.activate ||
    view.disabled ||
    accessible?.callback ||
    accessible?.inputs.find((input) => input.name === 'disabled')?.fn ||
    connections?.some((c) => c.event === 'press.commit')
  );

/** The authored or implied accessible role, as spelled by AccessKit. */
export function gpuiRole(
  view: ViewNode,
  accessible: CapabilityUse<'accessible'> | undefined,
  connections?: readonly EventConnection[]
): (typeof GPUI_ROLES)[keyof typeof GPUI_ROLES] | 'Section' | undefined {
  const authored = accessible?.meta?.role as keyof typeof GPUI_ROLES | undefined;
  if (authored) return GPUI_ROLES[authored];
  if (isActivationSurface(view, accessible, connections)) return 'Button';
  if (view.kind === 'element' && view.tag === 'section') return 'Section';
  // GPUI reports no node without a role. Like an unnamed `div`, a root that only declares
  // accessible facts is a group, which is what platform mappings give the generic role.
  return accessible?.inputs.length ||
    accessible?.meta?.relations?.length ||
    accessible?.meta?.id !== undefined
    ? 'Group'
    : undefined;
}

/** Roles whose missing name AccessKit takes from the text nodes below them. */
const NAMED_BY_DESCENDANTS: ReadonlySet<string> = new Set([
  'Button',
  'CheckBox',
  'Link',
  'MenuItem',
  'MenuItemCheckBox',
  'MenuItemRadio',
  'RadioButton',
  'Switch',
]);

/** Whether accessible text nodes, and not a label, name the element: a slot's text is only known
 * to the application that fills it. */
export const gpuiNamedByDescendants = (view: ViewNode, role: string | undefined) =>
  role !== undefined && NAMED_BY_DESCENDANTS.has(role) && hasSlot(view);

/** The roles that a changing role can take, or `undefined` when GPUI cannot report one of them.
 * GPUI drops a role that says nothing, so such a name is no role, as the empty text is. A role that AccessKit names from its content needs an authored name,
 * because the choice between a label and the content is made when the component is compiled. */
export function gpuiRoleChoices(
  types: ComponentIR['types'],
  body: ComponentBody,
  fn: string
): readonly (keyof typeof GPUI_ROLES)[] | undefined {
  const keys = [...(textChoices(types, body)(fn) ?? ['?'])].filter(
    (key) => !['', 'generic', 'none', 'presentation'].includes(key)
  );
  const named = capabilityOf(body.capabilities, 'accessible')?.inputs.some(
    (input) => input.name === 'name'
  );
  return keys.every(
    (key): key is keyof typeof GPUI_ROLES =>
      Object.hasOwn(GPUI_ROLES, key) &&
      (named || !NAMED_BY_DESCENDANTS.has(GPUI_ROLES[key as keyof typeof GPUI_ROLES]))
  )
    ? keys
    : undefined;
}

/** The relations that become a name or a description. */
const GPUI_RELATIONS = new Set(['labelledBy', 'describedBy', 'errorMessage']);

function connectionReason(body: ComponentBody, connection: EventConnection) {
  const { scope, event, payload, response } = connection;
  if (scope && !GPUI_GLOBAL_POINTER_EVENTS.has(event) && event !== 'key.down')
    return `Window-global ${event} routing is not implemented.`;
  if (!GPUI_LOCAL_EVENTS.has(event)) return `The native ${event} lifecycle is not implemented.`;
  if (
    event === 'host:dblclick' &&
    !body.connections?.some((c) => !c.scope && c.event === 'press.commit')
  )
    return 'GPUI counts the clicks of a press, so host:dblclick needs a press.commit beside it.';
  if (payload && event.startsWith('key.')) {
    const read = factsRead(body, connection);
    if (read.has('code'))
      return 'The pinned GPUI SDK does not expose the portable keyboard code fact.';
    if (scope && read.has('repeat'))
      return 'The pinned GPUI SDK does not tell a window-global listener that a key repeats.';
  }
  if (payload && event === 'press.commit') {
    // A GPUI click supplies the activation key and the mouse release modifiers.
  } else if (payload && event.startsWith('press.'))
    return `GPUI does not expose portable ${event} key and modifier facts.`;
  if (response && event.startsWith('press.')) return `A ${event} has no default to prevent.`;
  if (response && (event === 'pointer.enter' || event === 'pointer.leave'))
    return 'GPUI hover transitions can occur during layout and have no native default-action deadline.';
}

/** Lookups that start at a family instead of at parts. */
const FAMILY_LOOKUPS = new Set(['partsOf', 'descendantsOf', 'indexOfSelf', 'idOfSelf']);

/** A private family is found only inside its module, so a lookup needs both its root and the
 * role there. */
function admitAnatomyLookups(unit: LoweredUnit, shared?: SharedModules): void {
  const bodies = componentBodies(unit.ir);
  const claimed = new Set(
    bodies.flatMap((body) =>
      body.capabilities.flatMap((cap) =>
        cap.kind === 'anatomy' && cap.meta ? [`${cap.meta.family} ${cap.meta.role}`] : []
      )
    )
  );
  const admit = (body: string, family: string, role: string, source: SourceSpan) => {
    const missing = [role, 'root'].find((name) => !claimed.has(`${family} ${name}`));
    if (shared?.has(family) || missing === undefined) return;
    reject(
      'host-lowering',
      source,
      `GPUI: no part in this module claims the role ${missing}. Compile the family as a shared module to find parts of other modules.`,
      [body, family]
    );
  };
  const text = (expr?: Expr) =>
    expr?.kind === 'lit' && expr.value.kind === 'text' ? expr.value.value : '';
  for (const body of bodies) {
    for (const cap of body.capabilities)
      if (cap.kind === 'anatomy' && cap.meta)
        for (const { role, source } of cap.meta.subscriptions ?? [])
          admit(body.id, cap.meta.family, role, source);
    const { controlLabel, partRelations } = unit.bodies.get(body.id)!;
    if (controlLabel?.pair) {
      const { family, labelRole, targetRole } = controlLabel.pair;
      admit(body.id, family, labelRole, controlLabel.source);
      admit(body.id, family, targetRole, controlLabel.source);
    }
    for (const { family, role } of partRelations)
      admit(body.id, family, role, capabilityOf(body.capabilities, 'accessible')!.source);
    for (const facts of unit.bodies.get(body.id)!.behaviors.values())
      for (const { cap, op, args, source } of facts.capOpSites)
        if (cap === 'anatomy' && FAMILY_LOOKUPS.has(op))
          admit(
            body.id,
            text(args[0]),
            op.endsWith('sOf') ? text(args[1]) : 'root',
            source ?? body.source
          );
  }
}

export function admitGpui(unit: LoweredUnit, shared?: SharedModules): void {
  const bodies = componentBodies(unit.ir);
  admitAuthoringOperations(unit, bodies, 'GPUI');
  refuseStyleVariables('GPUI', unit.styleVariables, isOwnStyleVariable);
  admitAnatomyLookups(unit, shared);
  const byId = new Map(bodies.map((body) => [body.id, body]));
  /** Every component below this one. */
  const composedBodies = (body: ComponentBody, found = new Set<ComponentBody>()) => {
    for (const view of viewNodes(body.view)) {
      const child = view.kind === 'child' ? byId.get(view.component) : undefined;
      if (child && !found.has(child)) composedBodies(child, found.add(child));
    }
    return found;
  };
  /** Whether this component, or what a caller puts in its focusable root, can act on a key. */
  const takesKeys = (body: ComponentBody): boolean =>
    Boolean(capabilityOf(body.capabilities, 'focus') && hasSlot(body.view)) ||
    Boolean(body.connections?.some((c) => !c.scope && c.event.startsWith('key.'))) ||
    [...viewNodes(body.view)].some((view) =>
      view === body.view
        ? isActivationSurface(view, capabilityOf(body.capabilities, 'accessible'), body.connections)
        : isActivationSurface(view, undefined)
    );
  for (const body of bodies) {
    for (const id of body.beforeDispose ?? []) {
      if (endsUnseen(unit.bodies.get(body.id)!, id)) continue;
      const fn = body.behaviors.find((item) => item.binding.id === id);
      reject(
        'host-lowering',
        fn?.binding.source ?? body.source,
        'GPUI does not lower def.lifecycle.onBeforeDispose yet.',
        [body.id, id]
      );
    }
    for (const connection of body.connections ?? []) {
      const reason = connectionReason(body, connection);
      if (reason)
        reject('host-lowering', connection.source, `GPUI: ${reason}`, [body.id, connection.fn]);
    }
    const accessible = capabilityOf(body.capabilities, 'accessible');
    const place = capabilityOf(body.capabilities, 'positioning');
    const overlay = capabilityOf(body.capabilities, 'overlay');
    const regions = overlay?.meta?.regions;
    if (regions) {
      const joined = body.capabilities.some(
        (cap) => cap.kind === 'anatomy' && cap.meta?.family === regions.family
      );
      if (!joined)
        reject(
          'host-lowering',
          overlay.source,
          'GPUI: overlay regions require a family the root joins.',
          [body.id]
        );
    }
    const hit = capabilityOf(body.capabilities, 'hitParticipation');
    if (hit && !overlay?.meta?.modal)
      reject(
        'host-lowering',
        hit.source,
        'GPUI: only the root of a modal overlay can let presses through.',
        [body.id]
      );
    const scope = capabilityOf(body.capabilities, 'focusScope');
    const refuseScope = (reason: string) =>
      reject('host-lowering', scope!.source, `GPUI: a focus scope ${reason}.`, [body.id]);
    if (scope && !capabilityOf(body.capabilities, 'boundary')?.callback)
      refuseScope('needs `def.view.boundary` with onDismiss on the same root');
    if (scope && capabilityOf(body.capabilities, 'focus'))
      refuseScope('stands on a root that does not take the focus itself');
    if (
      place &&
      !(capInput(place, 'x') && capInput(place, 'y') && !capInput(place, 'atPoint')) &&
      !(regions?.anchor ?? regions?.trigger)
    )
      reject(
        'host-lowering',
        place.source,
        'GPUI: positioning needs an anchor: x and y in the window, or a part of its overlay.',
        [body.id]
      );
    if (place && capInput(place, 'arrowWidth') && body.view.kind === 'slot')
      reject('host-lowering', place.source, 'GPUI: the arrow needs a surface of its own.', [
        body.id,
      ]);
    const roving = capabilityOf(body.capabilities, 'focusRoving');
    const focus = capabilityOf(body.capabilities, 'focus');
    const entry = capabilityOf(body.capabilities, 'focusEntry');
    if (entry?.policies?.strategy !== 'descendant-first' && entry)
      reject(
        'host-lowering',
        entry.source,
        'GPUI: focusEntry without descendant-first is an ordinary tab stop. Use focus.',
        [body.id]
      );
    if (entry && (focus || roving))
      reject(
        'host-lowering',
        entry.source,
        'GPUI: focusEntry on a root that is already a tab stop.',
        [body.id]
      );
    if (roving) {
      for (const input of roving.inputs) {
        if (input.name === 'selectOnFocus')
          reject(
            'host-lowering',
            input.source,
            'GPUI: focusRoving selectOnFocus is unsupported by the native host.',
            [body.id, input.fn]
          );
        if (input.name !== 'loop' && input.name !== 'orientation')
          reject(
            'host-lowering',
            input.source,
            `GPUI does not support focusRoving input ${input.name}.`,
            [body.id, input.fn]
          );
      }
      const policies: Readonly<Record<string, readonly string[]>> = {
        navigation: ['none', 'tab', 'arrow', 'tab+arrow'],
        orientation: ['vertical', 'horizontal', 'both'],
        entry: ['first', 'selected', 'active', 'manual'],
      };
      for (const [name, value] of Object.entries(roving.policies ?? {}))
        if (!policies[name]?.includes(value))
          reject(
            'host-lowering',
            roving.source,
            `GPUI does not support focusRoving policy ${name}=${value}.`,
            [body.id]
          );
      if (roving.callback)
        reject(
          'host-lowering',
          roving.source,
          'GPUI: focusRoving callbacks are unsupported by the native host.',
          [body.id, roving.callback]
        );
    }
    // Without its own handle, a view cannot tell its own key from one that goes elsewhere.
    const keys =
      !focus && body.connections?.find((c) => c.scope && c.response && c.event === 'key.down');
    if (keys && (takesKeys(body) || [...composedBodies(body)].some((child) => takesKeys(child))))
      reject(
        'host-lowering',
        keys.source,
        'GPUI: a root that takes presses or keys, or composes something that can, must be focusable to prevent window-global keys, or it would lose its own.',
        [body.id, keys.fn]
      );
    const memberStatus = focus?.inputs.find(
      (input) => input.name === 'selected' || input.name === 'active'
    );
    if (roving && memberStatus)
      reject(
        'host-lowering',
        memberStatus.source,
        'GPUI: a component cannot both own a roving group and publish roving member status.',
        [body.id, memberStatus.fn]
      );
    const participates = focus?.inputs.find((input) => input.name === 'participates');
    if (memberStatus && participates)
      reject(
        'host-lowering',
        participates.source,
        'GPUI: the roving group alone decides which member is in the tab order.',
        [body.id, participates.fn]
      );
    for (const cap of body.capabilities) {
      const candidate = cap.kind === 'material-rule' ? cap.meta?.candidate : undefined;
      const source =
        cap.kind === 'material'
          ? (cap.meta?.material?.source?.kind ?? 'in-app-backdrop')
          : undefined;
      const reason =
        source === 'behind-window'
          ? 'glass cannot show what is behind the window.'
          : source === 'owned-scene'
            ? 'a scene that the application states has no name, so no part can ask for one by name.'
            : candidate?.intent === 'adaptive-blur'
              ? 'GPUI gives no part the pixels behind it to blur, and glass is no substitute.'
              : undefined;
      if (reason) reject('host-lowering', cap.source, `GPUI: ${reason}`, [body.id]);
    }
    const role = accessible?.inputs.find((input) => input.name === 'role');
    if (role && !gpuiRoleChoices(unit.ir.types, body, role.fn))
      reject(
        'host-lowering',
        role.source,
        'GPUI: a role that changes must be one of a known set of roles that AccessKit has, and one that takes its name from its content needs a name of its own.',
        [body.id, role.fn]
      );
    for (const { key, target } of accessible?.meta?.relations ?? []) {
      const family = typeof target === 'object' && 'kind' in target ? target.family : undefined;
      if (
        family === undefined &&
        key !== 'errorMessage' &&
        GPUI_RELATIONS.has(key) &&
        capabilityOf(body.capabilities, 'text-control')
      )
        continue;
      const reason = !GPUI_RELATIONS.has(key)
        ? `GPUI gives no part the identity of another one, so a ${key} relation has no target.`
        : family === undefined
          ? 'an author id cannot resolve a node here, so only a part of a family can name or describe it.'
          : undefined;
      if (reason) reject('host-lowering', accessible!.source, `GPUI: ${reason}`, [body.id]);
    }
    const pressed = accessible?.inputs.find((input) => input.name === 'pressed');
    const checked = accessible?.inputs.find((input) => input.name === 'checked');
    if (pressed && checked)
      reject(
        'host-lowering',
        checked.source,
        'GPUI: accessible pressed and checked cannot both target aria_toggled on the same root.',
        [body.id, pressed.fn, checked.fn]
      );
    if (pressed && (role || gpuiRole(body.view, accessible, body.connections) !== 'Button'))
      reject(
        'host-lowering',
        pressed.source,
        'GPUI: accessible pressed requires a root with a native button role.',
        [body.id, pressed.fn]
      );
    admitNativeControlLabel('GPUI', body, unit.bodies.get(body.id)!.controlLabel, {
      nestedPresses: 'foreign',
      readsSlotText: true,
    });
    const admitSample = (
      cap: Pick<CapabilityUse, 'kind' | 'callback' | 'source'> | undefined,
      record: string,
      takes: (types: readonly DataType[], type: ValueType) => boolean
    ) => {
      const cb = cap?.callback && body.behaviors.find((fn) => fn.binding.id === cap.callback);
      if (!cap || !cb) return;
      const refuse = (reason: string) =>
        reject('host-lowering', cap.source, `GPUI: ${reason}`, [body.id, cb.binding.id]);
      if (cb.params.length > 1)
        refuse(`${cap.kind} callback accepts at most one ${record} parameter.`);
      if (cb.params.length === 1 && !takes(unit.ir.types, cb.params[0]!.type))
        refuse(`${cap.kind} callback parameter must be a ${record} record.`);
      if (
        cap.kind !== 'contextMenuInput' &&
        unit.bodies.get(body.id)?.serialized &&
        cb.binding.type !== 'unit'
      )
        refuse(`serialized ${cap.kind} callback must return unit.`);
    };
    const geometry = capabilityOf(body.capabilities, 'geometry');
    admitSample(geometry, 'GeometrySample', isGpuiGeometrySampleRecord);
    const axis = capabilityOf(body.capabilities, 'axis');
    if (axis) {
      if (axis.policies?.activation === 'directional' && axis.mode === 'both')
        reject(
          'host-lowering',
          axis.source,
          'GPUI: directional axis activation requires a single-axis horizontal or vertical mode.',
          [body.id]
        );
      const regions = axis.meta?.regions;
      if (regions) {
        const claim = body.capabilities.find(
          (cap) => cap.kind === 'anatomy' && cap.meta?.family === regions.family
        );
        if (claim?.kind !== 'anatomy')
          reject(
            'host-lowering',
            axis.source,
            'GPUI: axis regions require a family the root joins.',
            [body.id]
          );
        const { inputRole = 'root', geometryRole = 'root' } = regions;
        const elsewhere = geometryRole !== claim?.meta?.role;
        if (inputRole !== claim?.meta?.role || (elsewhere && regions.travelRole))
          reject(
            'host-lowering',
            axis.source,
            'GPUI: an axis listens to its own part, and measures another one only without a `travelRole`.',
            [body.id]
          );
        if (axis.mode === 'both' && (regions.travelRole || regions.deltaBasisRole))
          reject('host-lowering', axis.source, 'GPUI: an axis policy for one axis on both.', [
            body.id,
          ]);
      }
      if (
        axis.mode === 'both' &&
        (axis.policies?.contactBasis === 'cancel-on-extent-change' ||
          capInput(axis, 'contactBasis'))
      )
        reject('host-lowering', axis.source, 'GPUI: an axis policy for one axis on both.', [
          body.id,
        ]);
      admitSample(axis, 'AxisSample', isAxisSampleRecord);
    }
    const contextMenu = capabilityOf(body.capabilities, 'contextMenuInput');
    admitSample(contextMenu, 'ContextMenuInputIntent', isContextMenuIntentRecord);
    const textControl = capabilityOf(body.capabilities, 'text-control');
    const media =
      capabilityOf(body.capabilities, 'image-view') ??
      capabilityOf(body.capabilities, 'file-picker');
    if (media?.callback) {
      const cb = body.behaviors.find((fn) => fn.binding.id === media.callback);
      if (
        !cb ||
        !isGpuiMediaCallback(unit.ir.types, media.kind, cb, unit.bodies.get(body.id)!.serialized)
      )
        reject('host-lowering', media.source, `GPUI: invalid ${media.kind} callback signature.`, [
          body.id,
          media.callback,
        ]);
    }
    if (textControl?.callback) {
      const cb = body.behaviors.find((fn) => fn.binding.id === textControl.callback);
      if (cb) {
        if (cb.params.length > 1)
          reject(
            'host-lowering',
            textControl.source,
            'GPUI: text-control callback accepts at most one TextEditFacts parameter.',
            [body.id, textControl.callback]
          );
        if (cb.params.length === 1 && !isGpuiTextEditFactsRecord(unit.ir.types, cb.params[0]!.type))
          reject(
            'host-lowering',
            textControl.source,
            'GPUI: text-control callback parameter must be a TextEditFacts record.',
            [body.id, textControl.callback]
          );
        if (unit.bodies.get(body.id)?.serialized && cb.binding.type !== 'unit')
          reject(
            'host-lowering',
            textControl.source,
            'GPUI: serialized text-control callback must return unit.',
            [body.id, textControl.callback]
          );
      }
    }
    // The view owns its composed children, so they would keep their state while they are absent.
    const presence = capabilityOf(body.capabilities, 'presence');
    admitSample(presence, 'PresenceSample', isGpuiPresenceSampleRecord);
    const way = presence?.meta?.path;
    const refuseWay = (reason: string) =>
      reject('host-lowering', presence!.source, `GPUI: a presence path ${reason}.`, [body.id]);
    if (way && presence!.policies?.until === 'motion')
      refuseWay('ends by its own time, not with the springs of the root');
    if (
      way?.closed.top &&
      (!overlay?.meta?.availableSpace ||
        hasEdgeLayout(overlay) ||
        capabilityOf(body.capabilities, 'positioning'))
    )
      refuseWay('moves the top of a layer that stands in the window, as a dialog does');
    const composed = presence && [...viewNodes(body.view)].find((node) => node.kind === 'child');
    if (composed)
      reject(
        'host-lowering',
        composed.source,
        'GPUI: a composed component cannot leave with the content of `def.view.presence`.',
        [body.id]
      );
    // An anatomy claim is about the component, not about an element it draws.
    const [attached] = [
      ...body.capabilities.filter((cap) => cap.kind !== 'anatomy'),
      ...(body.connections ?? []),
    ];
    if (body.view.kind === 'slot' && attached)
      reject(
        'host-lowering',
        attached.source,
        'GPUI: a root slot draws no element for this to attach to.',
        [body.id]
      );
    for (const node of viewNodes(body.view)) {
      if (
        node.kind === 'view-choice' &&
        [...node.whenTrue, ...node.whenFalse].some((branch) =>
          [...viewNodes(branch)].some((inner) => inner.kind === 'text')
        )
      )
        reject('host-lowering', node.source, 'GPUI: conditional text children are not supported.', [
          body.id,
        ]);
      if (node.kind === 'element' && node.tag === 'native-control' && !textControl && !media)
        reject(
          'host-lowering',
          node.source,
          'GPUI does not yet support native lowering for native-control view nodes.',
          [body.id]
        );
      if (node.kind === 'svg') {
        const clipRule = node.attributes.find((attribute) => attribute.name === 'clipRule');
        if (clipRule)
          reject(
            'host-lowering',
            clipRule.source,
            'GPUI does not support SVG clipRule without a structured clipping path.',
            [body.id]
          );
      }
    }
  }
  for (const body of bodies) {
    const facts = unit.bodies.get(body.id)!.behaviors;
    /** Whether only actions and tasks run `fn`, themselves or through their helpers. */
    const runs = (fn: (typeof body.behaviors)[number]): boolean => {
      if (fn.phase !== 'pure') return fn.phase !== 'init';
      const callers = body.behaviors.filter(
        (other) => other !== fn && facts.get(other.binding.id)?.calls.has(fn.binding.id)
      );
      return callers.length > 0 && callers.every(runs);
    };
    for (const fn of body.behaviors) {
      for (const site of facts.get(fn.binding.id)?.capOpSites ?? []) {
        if (GPUI_CAP_OPS.has(`${site.cap}.${site.op}`)) continue;
        if (site.cap === 'anatomy' && ANATOMY_LOOKUPS.has(site.op)) {
          if (runs(fn)) continue;
          reject(
            'host-lowering',
            site.source ?? body.source,
            'GPUI: only an action or task looks up anatomy parts.',
            [body.id]
          );
        }
        reject(
          'host-lowering',
          site.source ?? body.source,
          `GPUI does not support capability operation ${site.cap}.${site.op}.`,
          [body.id],
          'backend-missing',
          site.cap === 'anatomy' ? anatomyTableGap(unit.description, site.op) : undefined
        );
      }
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind !== 'commit') return;
        for (const effect of stmt.effects) {
          if (effect.kind !== 'call' || effect.effect !== 'cap') continue;
          const cap = effect.cap ?? '';
          const op = effect.op ?? effect.fn;
          if (op === 'focusSelf') {
            const options = effect.args[cap === 'anatomy' ? 1 : 0];
            if (options && options.kind !== 'lit')
              reject(
                'host-lowering',
                effect.source,
                'GPUI cannot deliver dynamic focusSelf options.',
                [body.id, fn.binding.id]
              );
          }
          if (cap === 'presence' && capabilityOf(body.capabilities, 'presence')?.meta?.path)
            reject(
              'host-lowering',
              effect.source,
              'GPUI does not take presence controls while a path leads the view.',
              [body.id]
            );
          if (GPUI_PART_COMMANDS.has(`${cap}.${op}`)) continue;
          if (
            cap === 'focusRoving' &&
            GPUI_ROVING_CAP_OPS.has(`${cap}.${op}`) &&
            effect.args.length === 0 &&
            body.capabilities.some((item) => item.kind === 'focusRoving')
          )
            continue;
          reject('host-lowering', effect.source, `GPUI does not implement ${cap}.${op}.`, [
            body.id,
          ]);
        }
      });
    }
  }
  validateGpuiNames(unit);
  admitNames(unit);
}

/**
 * Every authored name a GPUI printer spells as a Rust identifier, in the order the printers
 * name them: components, record fields, boundary aliases, each body's props, projections,
 * actions and signals, then exported context keys. A printer only spells accepted names.
 */
function admitNames(unit: LoweredUnit): void {
  const ir = unit.ir;
  const bodies = componentBodies(ir);
  for (const body of bodies) publicIdent(body.name, body.id, body.source);
  ir.types.forEach((dt, i) => {
    if (dt.kind === 'record')
      for (const f of dt.fields) publicIdent(f.name, `data:${i}.${f.name}`, f.source);
  });
  const externs = new Map(ir.externs.map((e, i) => [e.binding.id, i]));
  const reached = new Set(
    unit.reachedExterns.flatMap(({ extern }) => {
      const i = externs.get(extern.binding.id);
      return i === undefined ? [] : [i];
    })
  );
  const aliases = new Map<string, string>();
  for (const { alias, type, id, source } of boundaryAliases(ir, reached)) {
    const valid = publicIdent(alias, id, source);
    if (aliases.has(valid) && aliases.get(valid) !== type)
      reject(
        'host-name',
        source,
        `Native data alias ${JSON.stringify(alias)} collides with a different type.`,
        [id]
      );
    aliases.set(valid, type);
  }
  for (const body of bodies) {
    const binding = (fn: string) => body.behaviors.find((b) => b.binding.id === fn)!.binding;
    for (const p of body.props) publicIdent(p.name, p.id, p.source);
    for (const p of body.projections) publicIdent(p.name, p.fn, binding(p.fn).source);
    for (const a of body.actions) publicIdent(a.name, a.fn, binding(a.fn).source);
    const focus = capabilityOf(body.capabilities, 'focus');
    if (focus?.meta?.command) publicIdent(focus.meta.command, body.id, focus.source);
    if (focus?.meta?.blurCommand) publicIdent(focus.meta.blurCommand, body.id, focus.source);
    const textControl = capabilityOf(body.capabilities, 'text-control');
    for (const command of [textControl?.meta?.reset, textControl?.meta?.select])
      if (command) publicIdent(command, body.id, textControl!.source);
    const picker = capabilityOf(body.capabilities, 'file-picker');
    if (picker?.meta?.reset) publicIdent(picker.meta.reset, body.id, picker.source);
    for (const s of body.signals) publicIdent(s.name, s.id, s.source);
  }
  for (const key of ir.keys)
    if (key.exportName) publicIdent(key.exportName, key.binding.id, key.binding.source);
}
