import type {
  Behavior,
  ChangeObserver,
  ComponentBody,
  ComponentIR,
  Value,
} from '../targets/component-ir.ts';
import type { BodyFacts } from './analyze.ts';
import { mapBodies } from './walk.ts';

/** Input publication shares the same observers and transaction entry as state commits. */
export function lowerControlledInputs(ir: ComponentIR): ComponentIR {
  return mapBodies(ir, (body) => {
    if (!body.controlled?.length) return body;
    // Early v5 pairs omitted the policy; pass the default to every host and wire receiver.
    const paired = new Set(body.controlled.map((pair) => pair.prop));
    if (body.props.some((prop) => !prop.controlMode && paired.has(prop.id))) {
      body = {
        ...body,
        props: body.props.map((prop) =>
          !prop.controlMode && paired.has(prop.id)
            ? { ...prop, controlMode: 'fixed-instance' }
            : prop
        ),
      };
    }
    const pairs = body.controlled?.filter((pair) => pair.local !== undefined);
    if (!pairs?.length) return body;
    const fields = [...body.fields];
    const behaviors = [...body.behaviors];
    const ids = new Set([
      ...body.behaviors.map((fn) => fn.binding.id),
      ...body.fields.map((f) => f.binding.id),
      ...body.props.map((p) => p.id),
      ...body.signals.map((s) => s.id),
      ...body.consumes.map((c) => c.binding.id),
    ]);
    function fresh(hint: string): string {
      let id = hint;
      while (ids.has(id)) id += '_';
      ids.add(id);
      return id;
    }
    for (const pair of pairs) {
      const prop = body.props.find((input) => input.id === pair.prop)!;
      const index = fields.findIndex((f) => f.binding.id === pair.local);
      const field = fields[index]!;
      const source = pair.source;
      const value: Value = { kind: 'prop', id: prop.id };
      const payload = { ...field.binding, id: 'accepted', name: 'accepted', source };
      const entry = 'input';
      const branch = {
        id: entry,
        params: [],
        instructions: [],
        end: {
          kind: 'presence' as const,
          value,
          present: { block: 'supplied', args: [] },
          omitted: { block: 'omitted', args: [] },
          source,
        },
      };
      const done = { kind: 'return' as const, source };
      const accepted = { kind: 'local' as const, id: payload.id };
      const init = body.behaviors.find((fn) => fn.binding.id === field.init)!;
      const initial: Behavior = {
        binding: {
          ...init.binding,
          id: fresh(`${prop.id}:initialize`),
          name: `initialize_${field.binding.name}`,
        },
        phase: 'init',
        params: [],
        dependencies: [...new Set([prop.id, ...init.dependencies])],
        entry,
        blocks: [
          branch,
          {
            id: 'supplied',
            params: [payload],
            instructions: [],
            end: { ...done, value: accepted },
          },
          {
            id: 'omitted',
            params: [],
            instructions: [],
            end: { ...done, value: { kind: 'call', fn: field.init, args: [] } },
          },
        ],
      };
      fields[index] = { ...field, init: initial.binding.id };
      behaviors.push(initial);
    }
    return { ...body, fields, behaviors };
  });
}

export interface ObserverPlan {
  readonly observers: readonly ChangeObserver[];
  readonly reads: ReadonlyMap<string, ReadonlySet<string>>;
  readonly fieldDependencies: ReadonlySet<string>;
  readonly inputDependencies: readonly string[];
}

export function planObservers(body: ComponentBody, facts: BodyFacts): ObserverPlan {
  const observers = body.observers ?? [];
  const reads = new Map(
    observers.flatMap((o) => o.watched.map((fn) => [fn, facts.behaviors.get(fn)!.reads] as const))
  );
  const deps = new Set([...reads.values()].flatMap((set) => [...set]));
  const inputs = new Set(body.controlled?.filter((pair) => pair.local).map((pair) => pair.prop));
  return {
    observers,
    reads,
    fieldDependencies: new Set(body.fields.map((f) => f.binding.id).filter((id) => deps.has(id))),
    inputDependencies: [
      ...body.props.map((prop) => prop.id).filter((id) => deps.has(id) || inputs.has(id)),
      ...body.consumes.map(({ binding }) => binding.id).filter((id) => deps.has(id)),
    ],
  };
}

/** Compile-time intersection; each registration fires once even if a commit touches multiple values. */
export function affectedObservers(
  plan: ObserverPlan,
  published: readonly string[]
): ChangeObserver[] {
  return plan.observers.flatMap((observer) => {
    const watched = observer.watched.filter((fn) =>
      published.some((id) => plan.reads.get(fn)!.has(id))
    );
    return watched.length ? [{ ...observer, watched }] : [];
  });
}
