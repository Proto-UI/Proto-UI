/**
 * GPUI admission: structural decisions over the analyzed unit, taken before any GPUI printer
 * runs. A printer is entered only with programs it can print, so it carries no rejections of
 * its own for these classes. Order matches the former emit-time checks: every body's
 * connections, pressed role and view nodes, then capability operations, then the Rust
 * spelling of every authored name the printers expose.
 */
import {
  capabilityOf,
  componentBodies,
  hasSlot,
  lookupDataType,
  viewNodes,
  walkStmts,
  type CapabilityUse,
  type EventConnection,
  type Expr,
  type SourceSpan,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import { ANATOMY_LOOKUPS } from '../emit/rust-anatomy.ts';
import type { LoweredUnit } from '../middle.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { boundaryAliases, publicIdent, validateGpuiNames } from '../emit/rust-names.ts';
import { GPUI_ROLES } from './gpui-roles.ts';
import { admitNativeControlLabel } from './native-control-label.ts';
import { reject } from './validate.ts';

/** Window-global pointer phases with a native GPUI route. */
export const GPUI_GLOBAL_EVENTS = new Set(['pointer.down', 'pointer.move', 'pointer.up']);
const LOCAL_EVENTS = new Set([
  'press.commit',
  'key.down',
  'key.up',
  ...GPUI_GLOBAL_EVENTS,
  'pointer.enter',
  'pointer.leave',
]);
/** Expression capability operations with a native binding. */
const CAP_OPS = new Set(['text.contains', 'clock.now']);
const GEOMETRY_SAMPLE_FIELDS: Readonly<Record<string, ValueType>> = {
  generation: 'number',
  revision: 'number',
  requested: 'number',
  status: 'text',
  measurable: 'bool',
  width: 'number',
  height: 'number',
};
const GEOMETRY_SAMPLE_FIELD_COUNT = Object.keys(GEOMETRY_SAMPLE_FIELDS).length;

/** Whether a node is an activation surface: focusable, clickable and a button unless it names a role. */
export const isActivationSurface = (
  view: ViewNode,
  accessible: CapabilityUse<'accessible'> | undefined,
  connections?: readonly EventConnection[]
) =>
  view.kind === 'element' &&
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
  return accessible?.inputs.length ? 'Group' : undefined;
}

/** Whether the element's own text is its accessible name, because the author gave no other. */
const namedByContent = (
  view: ViewNode,
  accessible: CapabilityUse<'accessible'> | undefined,
  connections?: readonly EventConnection[]
) =>
  !accessible?.inputs.some((input) => input.name === 'name') &&
  (gpuiRole(view, accessible, connections) === 'Button' ||
    accessible?.meta?.nameFromContent === true);

function connectionReason({ scope, event, payload, response }: EventConnection) {
  if (scope && !GPUI_GLOBAL_EVENTS.has(event))
    return `Window-global ${event} routing is not implemented.`;
  if (!LOCAL_EVENTS.has(event)) return `The native ${event} lifecycle is not implemented.`;
  if (payload && event.startsWith('key.'))
    return 'The pinned GPUI SDK does not expose the portable keyboard code fact.';
  if (payload && event === 'press.commit')
    return 'GPUI does not expose portable press.commit key and modifier facts.';
  if (response && (event === 'pointer.enter' || event === 'pointer.leave'))
    return 'GPUI hover transitions can occur during layout and have no native default-action deadline.';
}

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
    for (const facts of unit.bodies.get(body.id)!.behaviors.values())
      for (const { cap, op, args, source } of facts.capOpSites)
        if (cap === 'anatomy' && (op === 'partsOf' || op === 'indexOfSelf'))
          admit(
            body.id,
            text(args[0]),
            op === 'partsOf' ? text(args[1]) : 'root',
            source ?? body.source
          );
  }
}

export function admitGpui(unit: LoweredUnit, shared?: SharedModules): void {
  const bodies = componentBodies(unit.ir);
  admitAnatomyLookups(unit, shared);
  for (const body of bodies) {
    for (const connection of body.connections ?? []) {
      const reason = connectionReason(connection);
      if (reason)
        reject('host-lowering', connection.source, `GPUI: ${reason}`, [body.id, connection.fn]);
    }
    const accessible = capabilityOf(body.capabilities, 'accessible');
    const roving = capabilityOf(body.capabilities, 'focusRoving');
    if (roving)
      reject(
        'host-lowering',
        roving.source,
        'GPUI: ordered focus-roving groups are unsupported by the native host.',
        [body.id]
      );
    const focus = capabilityOf(body.capabilities, 'focus');
    const memberStatus = focus?.inputs.find(
      (input) => input.name === 'selected' || input.name === 'active'
    );
    if (memberStatus)
      reject(
        'host-lowering',
        memberStatus.source,
        'GPUI: focus-roving member status is unsupported by the native host.',
        [body.id, memberStatus.fn]
      );
    const pressed = accessible?.inputs.find((input) => input.name === 'pressed');
    const checked = accessible?.inputs.find((input) => input.name === 'checked');
    if (pressed && checked)
      reject(
        'host-lowering',
        checked.source,
        'GPUI: accessible pressed and checked cannot both target aria_toggled on the same root.',
        [body.id, pressed.fn, checked.fn]
      );
    if (pressed && gpuiRole(body.view, accessible, body.connections) !== 'Button')
      reject(
        'host-lowering',
        pressed.source,
        'GPUI: accessible pressed requires a root with a native button role.',
        [body.id, pressed.fn]
      );
    admitNativeControlLabel('GPUI', body, unit.bodies.get(body.id)!.controlLabel, false);
    for (const claim of body.capabilities)
      if (claim.kind === 'anatomy' && claim.meta?.subscriptions?.length)
        reject(
          'host-lowering',
          claim.source,
          'GPUI: anatomy subscriptions need an ordered role membership binding.',
          [body.id]
        );
    const geometry = capabilityOf(body.capabilities, 'geometry');
    if (geometry?.callback) {
      const cb = body.behaviors.find((fn) => fn.binding.id === geometry.callback);
      if (cb) {
        if (cb.params.length > 1)
          reject(
            'host-lowering',
            geometry.source,
            'GPUI: geometry callback accepts at most one GeometrySample parameter.',
            [body.id, geometry.callback]
          );
        if (cb.params.length === 1) {
          const payload = lookupDataType(unit.ir.types, cb.params[0]!.type);
          const valid =
            payload?.kind === 'record' &&
            payload.fields.length === GEOMETRY_SAMPLE_FIELD_COUNT &&
            new Set(payload.fields.map((field) => field.name)).size ===
              GEOMETRY_SAMPLE_FIELD_COUNT &&
            payload.fields.every(
              (field) =>
                Object.hasOwn(GEOMETRY_SAMPLE_FIELDS, field.name) &&
                field.type === GEOMETRY_SAMPLE_FIELDS[field.name]
            );
          if (!valid)
            reject(
              'host-lowering',
              geometry.source,
              'GPUI: geometry callback parameter must be a GeometrySample record.',
              [body.id, geometry.callback]
            );
        }
        if (unit.bodies.get(body.id)?.serialized && cb.binding.type !== 'unit')
          reject(
            'host-lowering',
            geometry.source,
            'GPUI: serialized geometry callback must return unit.',
            [body.id, geometry.callback]
          );
      }
    }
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
      if (node.kind === 'element' && node.tag === 'native-control')
        reject(
          'host-lowering',
          node.source,
          'GPUI does not yet support native lowering for native-control view nodes.',
          [body.id]
        );
      const root = node === body.view;
      if (
        node.kind === 'element' &&
        hasSlot(node) &&
        namedByContent(node, root ? accessible : undefined, root ? body.connections : undefined)
      )
        reject(
          'host-lowering',
          [...viewNodes(node)].find((inner) => inner.kind === 'slot')!.source,
          'GPUI: a slot supplies text that the name of its button cannot read. Give the button an accessible name.',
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
    for (const fn of body.behaviors) {
      for (const site of facts.get(fn.binding.id)?.capOpSites ?? []) {
        if (CAP_OPS.has(`${site.cap}.${site.op}`)) continue;
        if (site.cap === 'anatomy' && ANATOMY_LOOKUPS.has(site.op)) {
          if (fn.phase === 'action' || fn.phase === 'task') continue;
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
          site.cap === 'text' && site.op === 'fold'
            ? 'GPUI does not yet bind text.fold Unicode NFKD decomposition and Mark removal.'
            : `GPUI does not support capability operation ${site.cap}.${site.op}.`,
          [body.id]
        );
      }
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind !== 'commit') return;
        for (const effect of stmt.effects) {
          if (effect.kind === 'call' && effect.effect === 'cap') {
            reject(
              'host-lowering',
              effect.source,
              `GPUI does not implement ${effect.cap}.${effect.op}.`,
              [body.id]
            );
          }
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
    for (const s of body.signals) publicIdent(s.name, s.id, s.source);
  }
  for (const key of ir.keys)
    if (key.exportName) publicIdent(key.exportName, key.binding.id, key.binding.source);
}
