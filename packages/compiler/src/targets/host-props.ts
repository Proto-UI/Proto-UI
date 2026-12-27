/** Native input spelling admission used before either module construction path. */
import {
  componentBodies,
  hasSlot,
  type Binding,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type InputBinding,
  type ViewNode,
} from '../ir.ts';
import type { BodyAnalysis } from '../middle.ts';
import type { VueApi } from '../hosts/vue.ts';
import { reject, unsupportedHostName } from './validate.ts';

export function eventPropName(
  name: string,
  style: 'onCamelCase' | 'camelCase' | 'kebab-case' = 'onCamelCase'
): string {
  const camel = name.replace(/[-_]+([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
  if (style === 'camelCase') return camel;
  if (style === 'kebab-case') return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  return `on${camel[0] ? camel[0].toUpperCase() + camel.slice(1) : ''}`;
}

function checkSignalEventCollisions(
  target: string,
  signals: readonly Binding[],
  propBySpelling: ReadonlyMap<string, InputBinding>,
  normalize: (s: string) => string = (s) => s
): void {
  const claimed = new Map<string, string>();
  for (const s of signals) {
    const evProp = normalize(eventPropName(s.name, 'onCamelCase'));
    const hit = propBySpelling.get(evProp);
    if (hit)
      unsupportedHostName(
        target,
        evProp,
        hit.source,
        `Prop ${JSON.stringify(hit.name)} collides with signal ${JSON.stringify(s.name)}.`,
        [hit.id, s.id]
      );
    const prev = claimed.get(evProp);
    if (prev)
      unsupportedHostName(
        target,
        evProp,
        s.source,
        `Two signals claim ${JSON.stringify(evProp)}.`,
        [prev, s.id]
      );
    claimed.set(evProp, s.id);
  }
}

export function checkViewChildParents(
  view: ViewNode,
  rejectConflict: (first: ChildView, second: ChildView) => never,
  webComponents = false
): void {
  const seen = new Map<string, readonly [ViewNode | number, ChildView]>();
  let nextParent = 0;
  function visitChildren(children: readonly ViewNode[], parent: ViewNode | number): void {
    for (const child of children) {
      if (child.kind === 'child') {
        const prev = seen.get(child.component);
        if (prev && prev[0] !== parent) rejectConflict(prev[1], child);
        seen.set(child.component, [parent, child]);
      } else if (
        child.kind === 'element' ||
        child.kind === 'fragment' ||
        (webComponents && child.kind === 'svg')
      ) {
        visit(child);
      } else if (child.kind === 'view-choice') {
        visitChildren(child.whenTrue, parent);
        visitChildren(child.whenFalse, parent);
      }
    }
  }
  function visit(node: ViewNode): void {
    if (
      node.kind !== 'element' &&
      node.kind !== 'fragment' &&
      !(webComponents && node.kind === 'svg')
    )
      return;
    // WC uses node identity; React treats each visit as a separate host.
    const parent = webComponents ? node : nextParent++;
    visitChildren(node.children, parent);
  }
  visit(view);
}

export function checkChildParentTopology(
  ir: ComponentIR,
  message: (component: string) => string
): void {
  for (const body of componentBodies(ir)) {
    checkViewChildParents(body.view, (first, second) =>
      reject('child-parent-topology', second.source, message(second.component), [
        body.id,
        second.component,
        first.key,
        second.key,
      ])
    );
  }
}
const RESERVED = new Set(['key', 'ref', '__self', '__source', '__proto__']);
const VUE3_RES = new Set(
  'key ref ref_for ref_key class style is slot onVnodeBeforeMount onVnodeMounted onVnodeBeforeUpdate onVnodeUpdated onVnodeBeforeUnmount onVnodeUnmounted'.split(
    ' '
  )
);
const VUE2_RES = new Set([
  'key',
  'ref',
  'slot',
  'slot-scope',
  'is',
  'class',
  'style',
  'handle',
  ...Object.getOwnPropertyNames(Object.prototype),
]);
export const vueProp = (name: string) =>
  name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
function reservedInput(
  name: string,
  projections: ComponentBody['projections'],
  { reservedProps }: BodyAnalysis
) {
  return (
    (name === 'styleProjection' && projections.length > 0) ||
    reservedProps.some((prop) => prop === name)
  );
}
export function validateReactProps(
  { props, signals, projections, view }: ComponentBody,
  analysis: BodyAnalysis
): void {
  for (const p of props)
    if (
      RESERVED.has(p.name) ||
      (p.name === 'children' && hasSlot(view)) ||
      reservedInput(p.name, projections, analysis)
    )
      unsupportedHostName('react', p.name, p.source, 'Reserved React prop name.', [p.id]);
  checkSignalEventCollisions('react', signals, new Map(props.map((p) => [p.name, p])));
}
export function validateVueProps(
  { id, props, signals, projections, controlled = [] }: ComponentBody,
  analysis: BodyAnalysis,
  { target, composition: isVue3 }: VueApi
) {
  if (!isVue3 && controlled.length > 1)
    reject('host-lowering', controlled[1]!.source, 'Vue 2 has a single model option.', [id]);
  const reserved = isVue3 ? VUE3_RES : VUE2_RES;
  const propBySpelling = new Map<string, InputBinding>();
  for (const p of props) {
    const camel = vueProp(p.name);
    if (vueProp(camel) !== camel)
      unsupportedHostName(target, p.name, p.source, 'Vue normalizes this prop name again.', [p.id]);
    if (
      (isVue3 && p.name.startsWith('$')) ||
      (!isVue3 && /^[$_]/.test(camel)) ||
      reserved.has(p.name) ||
      reserved.has(camel) ||
      reservedInput(camel, projections, analysis)
    ) {
      unsupportedHostName(
        target,
        p.name,
        p.source,
        `${target} reserves prop ${JSON.stringify(p.name)}.`,
        [p.id]
      );
    }
    const first = propBySpelling.get(camel);
    if (first && first.id !== p.id)
      unsupportedHostName(
        target,
        p.name,
        p.source,
        `Props ${JSON.stringify(first.name)} and ${JSON.stringify(p.name)} both map to ${JSON.stringify(camel)}.`,
        [first.id, p.id]
      );
    propBySpelling.set(camel, p);
  }
  if (isVue3) checkSignalEventCollisions(target, signals, propBySpelling, vueProp);
  else {
    // Vue 2 listeners are keyed by the emitted event string, not `onX` props.
    // Reject signals that collapse to the same kebab-case event before two
    // public signals silently share one `$emit` channel.
    const claimed = new Map<string, (typeof signals)[number]>();
    for (const signal of signals) {
      const event = vueEvents(signal.name, undefined, false)[0]!;
      const previous = claimed.get(event);
      if (previous)
        unsupportedHostName(
          target,
          event,
          signal.source,
          `Two signals claim ${JSON.stringify(event)}.`,
          [previous.id, signal.id]
        );
      claimed.set(event, signal);
    }
  }
  if (!isVue3 || !controlled.length) return;
  const signalEvents = new Map(signals.map((s) => [eventPropName(s.name, 'camelCase'), s]));
  const byId = new Map(props.map((p) => [p.id, p]));
  for (const pair of controlled) {
    const prop = byId.get(pair.prop)!;
    const update = `update:${vueProp(prop.name)}`;
    const clash = signalEvents.get(update);
    if (clash && clash.id !== pair.signal)
      unsupportedHostName(
        target,
        prop.name,
        pair.source,
        `Signal ${JSON.stringify(clash.name)} claims ${JSON.stringify(update)}.`,
        [pair.prop, clash.id]
      );
    const listener = vueProp(eventPropName(update, 'onCamelCase'));
    const conflict = propBySpelling.get(listener);
    if (conflict)
      unsupportedHostName(
        target,
        prop.name,
        pair.source,
        `v-model listener ${JSON.stringify(listener)} collides with prop.`,
        [conflict.id, pair.prop]
      );
  }
}

export function vueEvents(name: string, model: string | undefined, composition: boolean) {
  const event = eventPropName(name, composition ? 'camelCase' : 'kebab-case');
  const update = composition && model !== undefined ? `update:${vueProp(model)}` : undefined;
  return update && update !== event ? [event, update] : [event];
}
