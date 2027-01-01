/**
 * Admission predicates for native Dart lowering: supported capabilities, events,
 * expression operations, committed effects, and data shapes.
 */
import {
  capabilityOf,
  componentBodies,
  lookupDataType,
  SCROLL_COMMAND_OPS,
  viewNodes,
  type ComponentBody,
  type DataType,
  type ValueType,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { holdsFocus } from '../middle/body-facts.ts';

const SCALARS = new Set<ValueType>(['bool', 'number', 'text']);

/** Capability operations an expression may read here. */
const OPERATIONS = new Set([
  'date.format',
  'number.format',
  'number.parse',
  'number.canFormat',
  'data.none',
  'data.of',
  'data.isEmpty',
  'data.textLength',
  'value.null',
  'value.coalesce',
  'view.isCurrent',
  'text.contains',
  'text.utf16Length',
  'text.sliceUtf16',
  'text.trim',
  'text.keep',
  'text.fold',
  'text.fromNumber',
  'list.contains',
  'list.copy',
  'list.unique',
  'list.without',
  'list.append',
  'list.take',
  'list.length',
  'list.concat',
  'list.retain',
  'list.withoutAll',
  'list.join',
  'list.indexOf',
  'list.at',
  'list.with',
  'list.withoutAt',
  'list.sum',
  'list.children',
  'list.ancestors',
  'list.preorder',
  'clock.now',
  'anatomy.partsOf',
  'anatomy.descendantsOf',
  'anatomy.length',
  'anatomy.at',
  'anatomy.get',
  'anatomy.where',
  'anatomy.whereIn',
  'anatomy.indexOfState',
  'anatomy.indexOfId',
  'anatomy.partId',
  'anatomy.indexOfSelf',
  'anatomy.idOfSelf',
  'anatomy.step',
  'anatomy.matchPrefix',
  'anatomy.values',
  'anatomy.record',
]);

/** Capability operations a commit may deliver here. */
const EFFECTS = new Set([
  'anatomy.call',
  'anatomy.focusSelf',
  'anatomy.request',
  'focus.focusSelf',
  'focusRoving.focusFirst',
  'focusRoving.focusLast',
  'focusRoving.focusNext',
  'focusRoving.focusPrev',
  'focusRoving.focusSelected',
  'positioning.targetAlignment',
  'presence.enter',
  'presence.leave',
  'presence.complete',
  ...SCROLL_COMMAND_OPS,
]);

export const supportsDartOperation = (cap: string, op: string): boolean =>
  OPERATIONS.has(`${cap}.${op}`) || cap === 'preferences';

export const supportsDartEffect = (cap: string | undefined, op: string | undefined): boolean =>
  EFFECTS.has(`${cap}.${op}`);

const ADMITTED_CAPABILITIES = new Set([
  'accessible',
  'anatomy',
  'axis',
  'contextMenuInput',
  'boundary',
  'control-label',
  'focus',
  'focusEntry',
  'focusRoving',
  'focusScope',
  'geometry',
  'hitParticipation',
  'image-view',
  'material',
  'material-rule',
  'motion',
  'overlay',
  'positioning',
  'preferences',
  'presence',
  'scroll',
  'style-rule',
  'text-control',
  'trigger',
]);

const LOCAL_PRESS_EVENTS = new Set(['press.commit', 'press.start', 'press.end', 'press.cancel']);
const POINTER_EVENTS = new Set([
  'host:dblclick',
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  'pointer.enter',
  'pointer.leave',
]);
const KEY_EVENTS = new Set(['key.down', 'key.up']);

export const FLUTTER_GLOBAL_EVENTS: ReadonlySet<string> = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  ...KEY_EVENTS,
]);

/** Whether a unit is inside the native Dart cohort; decided from structure and facts only. */
export function supportsDartModule(unit: LoweredUnit): boolean {
  const ir = unit.ir;
  if (
    // A unit context key has no Dart value type for provideValue / ProtoContextSource.
    ir.keys.some((k) => k.binding.type === 'unit') ||
    !ir.types.every((t) => dataAdmitted(ir.types, t))
  )
    return false;
  return componentBodies(ir).every((body) => {
    const info = unit.bodies.get(body.id)!;
    const paramCountOf = (id: string) =>
      body.behaviors.find((fn) => fn.binding.id === id)?.params.length ?? 0;
    const paramsOf = (id: string) => paramCountOf(id) > 0;
    const connectionAdmitted = (c: NonNullable<ComponentBody['connections']>[number]): boolean => {
      if (c.scope && !FLUTTER_GLOBAL_EVENTS.has(c.event)) return false;
      if (KEY_EVENTS.has(c.event)) return paramCountOf(c.fn) <= (c.payload ? 1 : 0);
      if (c.response && (c.event !== 'pointer.down' || holdsFocus(body))) return false;
      return (
        (LOCAL_PRESS_EVENTS.has(c.event) || POINTER_EVENTS.has(c.event)) &&
        paramCountOf(c.fn) <= (c.payload ? 1 : 0)
      );
    };
    const hasNativeControl = Boolean(
      capabilityOf(body.capabilities, 'text-control') ||
      capabilityOf(body.capabilities, 'image-view')
    );
    if (
      body.connections?.some((c) => !connectionAdmitted(c)) ||
      body.capabilities.some((c) => !ADMITTED_CAPABILITIES.has(c.kind))
    )
      return false;
    for (const node of viewNodes(body.view)) {
      if (node.kind !== 'element') continue;
      if ((node.tag === 'native-control' && !hasNativeControl) || node.tabIndex) return false;
      if (node.activate && paramsOf(node.activate)) return false;
    }
    return body.behaviors.every((fn) => {
      const facts = info.behaviors.get(fn.binding.id);
      if (!facts) return true;
      // `anatomy:<family>` names a family some operation reads; the operation itself is listed too.
      const operations = [...facts.capOps].filter((op) => !op.startsWith('anatomy:'));
      if (
        !operations.every(
          (op) => OPERATIONS.has(op) || EFFECTS.has(op) || op.startsWith('preferences.')
        )
      )
        return false;
      if (fn.phase === 'pure' || fn.phase === 'init') return true;
      // Every other capability operation of an entry is an expression site.
      const sites = new Set(facts.capOpSites.map((site) => `${site.cap}.${site.op}`));
      return (
        operations.every((op) => sites.has(op) || EFFECTS.has(op)) &&
        (fn.phase === 'action' || (fn.phase === 'task' && Boolean(facts.task))) &&
        facts.execution.resolved
      );
    });
  });
}

/** Value classes hold scalars, literals, string lists, other value classes and their presence;
 * of nested ones only a presence of a nullable scalar has a Dart spelling. Parts are only read where they are looked up. */
function dataAdmitted(types: readonly DataType[], dt: DataType): boolean {
  const value = (t: ValueType, optional = true): boolean => {
    if (SCALARS.has(t) || t === 'tokens') return true;
    const inner = lookupDataType(types, t);
    if (!inner || inner.kind === 'part' || inner.kind === 'parts') return false;
    if (/^(text-list|number-list|plain-record)$/.test(inner.kind)) return true;
    // Null is one of its values, so null cannot also say that there is none.
    if (inner.kind === 'plain') return optional;
    return (
      (inner.kind !== 'presence' && inner.kind !== 'nullable') ||
      (optional && value(inner.value, false))
    );
  };
  if (/^(text-literal|text-list|number-list|plain|plain-record|part|parts)$/.test(dt.kind))
    return true;
  if (dt.kind === 'presence') {
    const inner = lookupDataType(types, dt.value);
    return inner?.kind === 'nullable' ? SCALARS.has(inner.value) : value(dt.value, false);
  }
  if (dt.kind === 'optional' || dt.kind === 'nullable') return value(dt.value, false);
  if (dt.kind === 'record') return dt.fields.every((f) => value(f.type, !f.optional));
  if (dt.kind === 'tagged') {
    return dt.cases.every((c) => value(c.payload));
  }
  return false;
}
