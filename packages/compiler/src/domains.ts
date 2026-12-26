/** Lower declared host-domain handles into ordinary state and publishing actions. */
import {
  walkStmts,
  type Behavior,
  type Binding,
  type CapabilityUse,
  type ComponentBody,
  type ComponentIR,
  type DomainDeclaration,
  type InitialField,
  type LiteralValue,
  type SourceSpan,
} from './ir.ts';
import { reject } from './targets/validate.ts';

/** Binding identity survives lowering; generated implementation IDs cannot shadow authored IDs. */
export function allocateBindingId(body: ComponentBody): (base: string) => string {
  const ids = new Set<string>();
  const add = (binding: Binding) => ids.add(binding.id);
  body.props.forEach(add);
  body.signals.forEach(add);
  body.consumes.forEach((context) => add(context.binding));
  body.fields.forEach((field) => add(field.binding));
  for (const domain of body.domains ?? []) {
    if (domain.kind === 'focus') {
      add(domain.focused);
      add(domain.focusVisible);
    } else domain.entries.forEach((entry) => add(entry.binding));
  }
  for (const behavior of body.behaviors) {
    add(behavior.binding);
    behavior.params.forEach(add);
    walkStmts(behavior.body, (statement) => {
      if (statement.kind === 'let') add(statement.binding);
      else if (statement.kind === 'await' && statement.binding) add(statement.binding);
      else if (statement.kind === 'match')
        statement.cases.forEach((arm) => arm.binding && add(arm.binding));
    });
  }
  return (base) => {
    let id = base;
    for (let suffix = 1; ids.has(id); suffix++) id = `${base}:${suffix}`;
    ids.add(id);
    return id;
  };
}

function lowerBody(body: ComponentBody): ComponentBody {
  const { domains, ...rest } = body;
  if (!domains?.length) return rest;
  // Domain defaults are constant. Install them before authored initializers that may read them.
  const fields: InitialField[] = [];
  const behaviors: Behavior[] = [...body.behaviors];
  const capabilities = [...body.capabilities];
  const allocate = allocateBindingId(body);

  const addState = (binding: Binding, value: LiteralValue): void => {
    const init = allocate(`${binding.id}:initialize`);
    fields.push({ kind: 'state', binding, init });
    behaviors.push({
      binding: { ...binding, id: init, name: `initialize_${binding.name}` },
      phase: 'init',
      params: [],
      dependencies: [],
      body: [{ kind: 'return', value: { kind: 'lit', value }, source: binding.source }],
    });
  };

  const publisher = (
    kind: DomainDeclaration['kind'],
    bindings: readonly Binding[],
    source: SourceSpan
  ): string => {
    const id = allocate(`domain:${kind}:publish`);
    const params = bindings.map((binding, index) => ({
      ...binding,
      id: allocate(`${id}:value:${index}`),
      name: `value${index}`,
    }));
    behaviors.push({
      binding: {
        id,
        name: kind === 'focus' ? 'publishFocus' : 'publishPreferences',
        type: 'unit',
        source,
      },
      phase: 'action',
      params,
      dependencies: [],
      body: bindings.map((binding, index) => ({
        kind: 'set',
        target: binding.id,
        value: { kind: 'ref', id: params[index]!.id },
        source: binding.source,
      })),
    });
    return id;
  };

  for (const domain of domains) {
    const index = capabilities.findIndex((cap) => cap.kind === domain.kind);
    if (index < 0)
      reject('ir-shape', domain.source, `Domain ${domain.kind} requires its capability.`);
    const cap = capabilities[index]!;
    if (domain.kind === 'focus') {
      const bindings = [domain.focused, domain.focusVisible];
      bindings.forEach((binding) => addState(binding, { kind: 'bool', value: false }));
      const focus = cap as CapabilityUse<'focus'>;
      capabilities[index] = {
        ...focus,
        meta: { ...focus.meta, publish: publisher('focus', bindings, domain.source) },
      };
    } else {
      const bindings = domain.entries.map((entry) => entry.binding);
      bindings.forEach((binding) => addState(binding, { kind: 'text', value: 'unknown' }));
      const preferences = cap as CapabilityUse<'preferences'>;
      capabilities[index] = {
        ...preferences,
        meta: {
          ...preferences.meta,
          publish: publisher('preferences', bindings, domain.source),
          items: domain.entries.map((entry) => ({ key: entry.key })),
        },
      };
    }
  }
  return { ...rest, fields: [...fields, ...body.fields], behaviors, capabilities };
}

/** Shared by all targets, before helper expansion and segment realization. */
export function lowerDomains(ir: ComponentIR): ComponentIR {
  const { domains: _domains, ...module } = ir;
  return { ...module, ...lowerBody(ir), components: ir.components.map(lowerBody) };
}
