/** Lower declared host-domain handles into ordinary state and publishing actions. */
import {
  walkStmts,
  scrollFacts,
  capabilityOf,
  numberBits,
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

const bodyDeclarations = [
  'source',
  'id',
  'name',
  'props',
  'consumes',
  'provides',
  'fields',
  'signals',
  'controlled',
  'domains',
  'capabilities',
  'behaviors',
  'tasks',
  'created',
  'mounted',
  'unmounted',
  'observers',
  'connections',
  'projections',
  'actions',
  'view',
] as const;
const moduleDeclarations = [
  ...bodyDeclarations,
  'version',
  'families',
  'types',
  'keys',
  'externs',
  'components',
] as const;
const capabilityDeclarations = [
  'source',
  'kind',
  'inputs',
  'callback',
  'mode',
  'policies',
  'meta',
] as const;
const focusCommands = ['command', 'blurCommand'] as const;

/** Copy only validated declarations a spread would omit. Never assign through the prototype. */
function forSpread<T extends object>(owner: T, keys: readonly (keyof T)[]): T {
  let result = owner;
  for (const key of keys) {
    if (Object.prototype.propertyIsEnumerable.call(owner, key) || !(key in owner)) continue;
    if (result === owner) result = { ...owner };
    Object.defineProperty(result, key, {
      value: owner[key],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}

function prepareList<T>(items: readonly T[], prepare: (item: T) => T): readonly T[] {
  let changed: T[] | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const prepared = prepare(item);
    if (prepared !== item) (changed ??= items.slice())[i] = prepared;
  }
  return changed ?? items;
}

const prepareCapability = (use: CapabilityUse) => forSpread(use, capabilityDeclarations);

function prepareBody<T extends ComponentBody>(body: T, keys: readonly (keyof T)[]): T {
  let result = forSpread(body, keys);
  const capabilities = prepareList(result.capabilities, prepareCapability);
  if (capabilities !== result.capabilities) {
    if (result === body) result = { ...body };
    result.capabilities = capabilities;
  }
  return result;
}

const prepareChild = (body: ComponentBody) => prepareBody(body, bodyDeclarations);

/** Preserve declarations before even the first target-specific capability rewrite. */
export function materializeBodyDeclarations(ir: ComponentIR): ComponentIR {
  let result = prepareBody(ir, moduleDeclarations);
  const components = prepareList(result.components, prepareChild);
  if (components !== result.components) {
    if (result === ir) result = { ...ir };
    result.components = components;
  }
  return result;
}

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

function readsScroll(
  body: ComponentBody,
  { entries }: Extract<DomainDeclaration, { kind: 'scroll' }>
): boolean {
  const scroll = capabilityOf(body.capabilities, 'scroll');
  if (scroll?.mode === 'both' || scroll?.meta?.followFacts === 'detailed') return true;
  const facts = new Set(entries.map(({ binding }) => binding.id));
  const reads = (value: unknown): boolean =>
    typeof value === 'string'
      ? facts.has(value)
      : typeof value === 'object' && value !== null && Object.values(value).some(reads);
  return bodyDeclarations.some((part) => part !== 'domains' && reads(body[part]));
}

function lowerBody<T extends ComponentBody>(body: T): Omit<T, 'domains'> {
  if (!('domains' in body)) return body;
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
      binding: {
        id: init,
        name: `initialize_${binding.name}`,
        type: binding.type,
        source: binding.source,
      },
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
      id: allocate(`${id}:value:${index}`),
      name: `value${index}`,
      type: binding.type,
      source: binding.source,
    }));
    behaviors.push({
      binding: {
        id,
        name:
          kind === 'focus'
            ? 'publishFocus'
            : kind === 'scroll'
              ? 'publishScroll'
              : 'publishPreferences',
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
    // A surface with one axis often only scrolls, and its facts then print nothing.
    if (domain.kind === 'scroll' && !readsScroll(body, domain)) continue;
    const index = capabilities.findIndex((cap) => cap.kind === domain.kind);
    if (index < 0)
      reject('ir-shape', domain.source, `Domain ${domain.kind} requires its capability.`);
    const cap = prepareCapability(capabilities[index]!);
    if (domain.kind === 'focus') {
      const bindings = [domain.focused, domain.focusVisible];
      bindings.forEach((binding) => addState(binding, { kind: 'bool', value: false }));
      const focus = cap as CapabilityUse<'focus'>;
      const meta = focus.meta && forSpread(focus.meta, focusCommands);
      capabilities[index] = {
        ...focus,
        meta: { ...meta, publish: publisher('focus', bindings, domain.source) },
      };
    } else if (domain.kind === 'scroll') {
      const scroll = cap as CapabilityUse<'scroll'>;
      const bindings = domain.entries.map((entry) => entry.binding);
      bindings.forEach((binding, index) => {
        const value = scrollFacts(scroll)[index]![2];
        addState(
          binding,
          typeof value === 'number'
            ? { kind: 'number', bits: numberBits(value) }
            : typeof value === 'boolean'
              ? { kind: 'bool', value }
              : { kind: 'text', value }
        );
      });
      capabilities[index] = {
        ...scroll,
        meta: { ...scroll.meta, publish: publisher('scroll', bindings, domain.source) },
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
  if (!('domains' in ir) && !ir.components.some((body) => 'domains' in body)) return ir;
  return {
    ...lowerBody(forSpread(ir, moduleDeclarations)),
    components: ir.components.map((body) =>
      'domains' in body ? lowerBody(forSpread(body, bodyDeclarations)) : body
    ),
  };
}
