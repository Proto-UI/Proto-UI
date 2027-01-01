/** Raw structural shape validation for Component IR root, bodies, families, and view trees. */
import { IR_VERSION, type SourceSpan } from '../../ir.ts';
import { reject, type BodyFail } from './diagnostic.ts';

export type Raw = Record<string, unknown>;

/** A question to ask of each value in turn: was it asked about before? */
export function repeatCheck(): (value: unknown) => boolean {
  const seen = new Set<unknown>();
  return (value) => {
    const repeated = seen.has(value);
    seen.add(value);
    return repeated;
  };
}

export function sourceSpanOf(value: unknown): SourceSpan | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const file = Reflect.get(value, 'file');
  const start = Reflect.get(value, 'start');
  const end = Reflect.get(value, 'end');
  return typeof file === 'string' &&
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    end >= start
    ? { file, start, end }
    : undefined;
}

export function displayKind(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  return `<${typeof value}>`;
}

export const isObjectRecord = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Required IR fields must be present on the record. Optional metadata can be prototype-visible. */
export function ownField<T extends object, K extends keyof T>(owner: T, key: K): T[K] | undefined {
  return Object.hasOwn(owner, key) ? owner[key] : undefined;
}

function requireText(
  owner: Raw,
  key: string,
  at: SourceSpan | undefined,
  detail: string,
  optional = false
): void {
  const value = optional ? owner[key] : ownField(owner, key);
  if (optional && value === undefined) return;
  if (typeof value !== 'string' || !value) reject('ir-shape', at, detail);
}

export function requireBindingFields(
  binding: Raw,
  at: SourceSpan | undefined,
  label: string
): void {
  requireText(binding, 'id', at, `${label} binding requires a nonempty id.`);
  requireText(binding, 'name', at, `${label} binding requires a nonempty name.`);
  requireText(binding, 'type', at, `${label} binding requires a type.`);
}

function requireBindingRecord(
  owner: Raw,
  at: SourceSpan | undefined,
  label: string,
  key = 'binding'
): void {
  const binding = ownField(owner, key);
  if (!isObjectRecord(binding)) reject('ir-shape', at, `${label} requires a binding object.`);
  requireBindingFields(binding, sourceSpanOf(binding.source) ?? at, label);
}

function requireArray(
  owner: Raw,
  key: string,
  source: SourceSpan | undefined,
  optional: boolean,
  what: string,
  accepts: (item: unknown) => boolean
): readonly unknown[] {
  const value = optional ? owner[key] : ownField(owner, key);
  if (optional && value === undefined) return [];
  if (!Array.isArray(value))
    reject('ir-shape', source, `Component IR field ${key} must be an array.`);
  for (let i = 0; i < value.length; i++)
    if (!Object.hasOwn(value, i) || !accepts(value[i]))
      reject('ir-shape', source, `Component IR field ${key}[${i}] must be ${what}.`);
  return value;
}

const requireStrings = (
  owner: Raw,
  key: string,
  source: SourceSpan | undefined,
  optional = false
): readonly unknown[] =>
  requireArray(owner, key, source, optional, 'a string', (item) => typeof item === 'string');

const requireObjects = (
  owner: Raw,
  key: string,
  source: SourceSpan | undefined,
  optional = false
) => requireArray(owner, key, source, optional, 'an object', isObjectRecord) as readonly Raw[];

/** Each record of an array field with its own span, or the owner's when it has none. */
export function* requireRecords(
  owner: Raw,
  key: string,
  source: SourceSpan | undefined,
  optional = false
): IterableIterator<readonly [Raw, SourceSpan | undefined]> {
  const records = requireObjects(owner, key, source, optional);
  for (let i = 0; i < records.length; i++) {
    const item = records[i]!;
    yield [item, sourceSpanOf(item.source) ?? source] as const;
  }
}

function validateBodyShape(body: Raw, source: SourceSpan | undefined): void {
  requireText(body, 'id', source, 'Component IR body requires a nonempty id.');
  requireText(body, 'name', source, 'Component IR body requires a nonempty name.');
  requireStrings(body, 'created', source);
  requireStrings(body, 'mounted', source, true);
  requireStrings(body, 'unmounted', source, true);
  for (const [prop, at] of requireRecords(body, 'props', source))
    requireBindingFields(prop, at, 'Prop');
  for (const [signal, at] of requireRecords(body, 'signals', source))
    requireBindingFields(signal, at, 'Signal');
  for (const [provide, at] of requireRecords(body, 'provides', source)) {
    requireText(provide, 'key', at, 'Context provide key must be a nonempty string.');
    requireText(provide, 'fn', at, 'Context provide requires a behavior id.');
  }
  for (const [field, at] of requireRecords(body, 'fields', source)) {
    requireBindingRecord(field, at, 'Field');
    requireText(field, 'init', at, 'Field init must be a behavior id.');
  }
  for (const [read, at] of requireRecords(body, 'consumes', source)) {
    requireBindingRecord(read, at, 'Context read');
    requireText(read, 'key', at, 'Context read key must be a nonempty string.');
    if (read.optional !== undefined && read.optional !== true)
      reject('ir-shape', at, 'Context read optional must be true when present.');
  }
  for (const [behavior, at] of requireRecords(body, 'behaviors', source)) {
    requireBindingRecord(behavior, at, 'Behavior');
    for (const [parameter, parameterAt] of requireRecords(behavior, 'params', at))
      requireBindingFields(parameter, parameterAt, 'Behavior parameter');
    requireObjects(behavior, 'body', at);
    requireStrings(behavior, 'dependencies', at);
  }
  for (const [task, at] of requireRecords(body, 'tasks', source)) {
    requireText(task, 'fn', at, 'Task requires a behavior id.');
    requireText(task, 'policy', at, 'Task requires a policy.');
    if (task.lifetime !== undefined && task.lifetime !== 'view')
      reject('ir-shape', at, `Unknown task lifetime ${String(task.lifetime)}.`);
  }
  for (const [key, label] of [
    ['projections', 'Projection'],
    ['actions', 'Action'],
  ] as const)
    for (const [item, at] of requireRecords(body, key, source)) {
      requireText(item, 'name', at, `${label} requires a nonempty name.`);
      requireText(item, 'fn', at, `${label} requires a behavior id.`);
      if (item.disposed !== undefined && item.convention !== 'synchronous')
        reject('ir-shape', at, 'Only a synchronous method can declare a disposed fallback.');
      if (item.convention !== undefined && (key !== 'actions' || item.convention !== 'synchronous'))
        reject('ir-shape', at, 'Unknown exposed calling convention.');
    }
  for (const [capability, at] of requireRecords(body, 'capabilities', source)) {
    requireText(capability, 'kind', at, 'Capability requires a nonempty kind.');
    requireText(capability, 'callback', at, 'Capability callback must be a behavior id.', true);
    for (const key of ['meta', 'policies'])
      if (capability[key] !== undefined && !isObjectRecord(capability[key]))
        reject('ir-shape', at, `Capability ${key} must be an object.`);
    if (capability.kind === 'control-label' && isObjectRecord(capability.meta)) {
      const { kind, naming, activation } = capability.meta;
      if (kind === undefined && (typeof naming === 'boolean' || typeof activation === 'boolean'))
        reject('ir-shape', at, 'Static control label options require kind=label.');
    }
    for (const [input, inputAt] of requireRecords(capability, 'inputs', at)) {
      requireText(input, 'name', inputAt, 'Capability input requires a nonempty name.');
      requireText(input, 'fn', inputAt, 'Capability input requires a behavior id.');
    }
  }
  for (const [observer, at] of requireRecords(body, 'observers', source, true)) {
    requireStrings(observer, 'watched', at);
    requireText(observer, 'fn', at, 'Observer requires a behavior id.');
  }
  for (const [connection, at] of requireRecords(body, 'connections', source, true)) {
    requireText(connection, 'event', at, 'Connection requires an input event.');
    requireText(connection, 'fn', at, 'Connection requires a behavior id.');
    if (connection.scope !== undefined && connection.scope !== 'global')
      reject('ir-shape', at, `Unknown connection scope ${String(connection.scope)}.`);
    requireText(
      connection,
      'payload',
      at,
      'Connection payload must be a data type reference.',
      true
    );
    if (connection.response !== undefined) {
      if (!isObjectRecord(connection.response))
        reject('ir-shape', at, 'Input response must be an object.');
      requireText(
        connection.response,
        'when',
        at,
        'Input response predicate must be a behavior id.'
      );
      if (ownField(connection.response, 'kind') !== 'prevent-default')
        reject('ir-shape', at, 'Input response kind must be prevent-default.');
    }
  }
  for (const [pair, at] of requireRecords(body, 'controlled', source, true)) {
    requireText(pair, 'prop', at, 'Controlled pair requires a prop id.');
    requireText(pair, 'signal', at, 'Controlled pair requires a signal id.');
    requireText(pair, 'local', at, 'Controlled pair local must be a state id.', true);
  }
  for (const [domain, at] of requireRecords(body, 'domains', source, true)) {
    if (domain.kind === 'focus') {
      requireBindingRecord(domain, at, 'Focus domain focused', 'focused');
      requireBindingRecord(domain, at, 'Focus domain focusVisible', 'focusVisible');
    } else if (domain.kind === 'preferences' || domain.kind === 'scroll')
      for (const [entry, entryAt] of requireRecords(domain, 'entries', at)) {
        const label = domain.kind === 'scroll' ? 'Scroll' : 'Preference';
        requireText(entry, 'key', entryAt, `${label} entry requires a key.`);
        requireBindingRecord(entry, entryAt, `${label} entry`);
      }
    else reject('ir-shape', at, `Unknown domain ${String(domain.kind)}.`);
  }
  if (!isObjectRecord(body.view))
    reject('ir-shape', source, 'Component IR field view must be an object.');
}

function isPartScalar(value: unknown): boolean {
  return value === 'bool' || value === 'number' || value === 'text';
}

function validateFamilyShape(family: Raw, at: SourceSpan | undefined): void {
  requireText(family, 'debugName', at, 'Anatomy family requires a debugName.');
  const roleNames = new Set<unknown>();
  for (const [role, roleAt] of requireRecords(family, 'roles', at)) {
    requireText(role, 'name', roleAt, 'Anatomy role requires a nonempty name.');
    if (roleNames.has(role.name))
      reject('ir-shape', roleAt, `Duplicate anatomy role ${role.name}.`);
    roleNames.add(role.name);
    if (typeof role.focusSelf !== 'boolean')
      reject('ir-shape', roleAt, 'Anatomy role requires focusSelf boolean.');
    if (role.cardinality !== undefined) {
      if (!isObjectRecord(role.cardinality))
        reject('ir-shape', roleAt, 'Anatomy role cardinality must be an object.');
      const { min, max, source } = role.cardinality;
      if (
        !Number.isInteger(min) ||
        (min as number) < 0 ||
        (max !== '*' && (!Number.isInteger(max) || (max as number) < (min as number)))
      )
        reject('ir-shape', sourceSpanOf(source) ?? roleAt, 'Invalid anatomy cardinality.');
    }
    const requests = new Set<unknown>();
    const members = new Set<unknown>(role.focusSelf ? ['focusSelf'] : []);
    for (const [state, stateAt] of requireRecords(role, 'states', roleAt)) {
      members.add(state.name);
      requireText(state, 'name', stateAt, 'Anatomy role state requires a name.');
      requireText(state, 'type', stateAt, 'Anatomy role state requires a type.');
    }
    for (const [action, actionAt] of requireRecords(role, 'actions', roleAt)) {
      requireText(action, 'name', actionAt, 'Anatomy role action requires a name.');
      const params = requireStrings(action, 'params', actionAt);
      if ((action.result !== undefined && members.has(action.name)) || requests.has(action.name))
        reject('ir-shape', actionAt, 'Duplicate anatomy member.');
      members.add(action.name);
      if (action.result !== undefined) requests.add(action.name);
      if (
        action.result !== undefined &&
        (!isPartScalar(action.result) || !params.every(isPartScalar))
      )
        reject('ir-shape', actionAt, 'Anatomy requests require scalar parameters and result.');
    }
  }
  if (family.scrollbars !== undefined) {
    const bars = isObjectRecord(family.scrollbars) ? family.scrollbars : {};
    const track = (family.roles as Raw[]).find(({ name }) => name === bars.scrollbar);
    const ways = (track?.states ?? []) as Raw[];
    if (
      bars.scrollbar === bars.thumb ||
      !roleNames.has(bars.thumb) ||
      !ways.some(({ name, type }) => name === bars.orientation && type === 'text')
    )
      reject('ir-shape', at, 'Scrollbars need two roles and a text state for the orientation.');
  }
  const isRepeatedRelation = repeatCheck();
  for (const [relation, relationAt] of requireRecords(family, 'relations', at, true)) {
    const { kind, parent, child } = relation;
    if (kind !== 'contains' || typeof parent !== 'string' || typeof child !== 'string')
      reject(
        'ir-shape',
        relationAt,
        'Anatomy relation requires contains kind and string endpoints.'
      );
    if (!roleNames.has(parent) || !roleNames.has(child))
      reject('ir-shape', relationAt, 'Anatomy relation endpoints must reference declared roles.');
    const key = `${kind}:${parent}:${child}`;
    if (isRepeatedRelation(key))
      reject('ir-shape', relationAt, `Duplicate anatomy relation ${key}.`);
  }
}

export function validateRootShape(raw: unknown): SourceSpan | undefined {
  if (!isObjectRecord(raw)) reject('ir-shape', undefined, 'Component IR root must be an object.');
  const rootSource = sourceSpanOf(raw.source);
  if (raw.version !== IR_VERSION)
    reject('ir-shape', rootSource, `Unsupported IR version ${String(raw.version)}.`);
  for (const [type, at] of requireRecords(raw, 'types', rootSource))
    if (type.kind === 'record') requireObjects(type, 'fields', at);
    else if (type.kind === 'tagged') requireObjects(type, 'cases', at);
  for (const [key, at] of requireRecords(raw, 'keys', rootSource)) {
    requireBindingRecord(key, at, 'Context key');
    requireText(key, 'debugName', at, 'Context key requires a debugName.');
    requireText(key, 'exportName', at, 'Context key exportName must be a nonempty string.', true);
  }
  for (const [extern, at] of requireRecords(raw, 'externs', rootSource)) {
    requireBindingRecord(extern, at, 'Extern');
    requireText(extern, 'name', at, 'Extern requires a name.');
    for (const [parameter, parameterAt] of requireRecords(extern, 'params', at))
      requireBindingFields(parameter, parameterAt, 'Extern parameter');
    requireStrings(extern, 'targets', at);
  }
  const isRepeatedBody = repeatCheck();
  for (const [body, at] of [
    [raw, rootSource],
    ...requireRecords(raw, 'components', rootSource),
  ] as const) {
    validateBodyShape(body, at);
    if (isRepeatedBody(body.id)) reject('ir-shape', at, `Duplicate component id ${body.id}.`);
  }
  const isRepeatedFamily = repeatCheck();
  for (const [family, at] of requireRecords(raw, 'families', rootSource, true)) {
    requireText(family, 'id', at, 'Anatomy family requires a nonempty id.');
    if (isRepeatedFamily(family.id))
      reject('ir-shape', at, `Duplicate anatomy family ${family.id}.`);
    validateFamilyShape(family, at);
  }
  return rootSource;
}

export function validateViewShape(
  view: unknown,
  bodySource: SourceSpan | undefined,
  fail: BodyFail
): void {
  const viewText = (owner: Raw, key: string, at: SourceSpan | undefined, detail: string) => {
    if (typeof owner[key] !== 'string' || !owner[key]) fail('ir-shape', at, detail);
  };
  const viewItems = (
    owner: Raw,
    key: string,
    at: SourceSpan | undefined,
    detail: string
  ): readonly unknown[] =>
    Array.isArray(owner[key]) ? owner[key] : fail('ir-shape', at, `${detail}.`);
  const viewRecords = (...args: Parameters<typeof viewItems>) =>
    Array.from(viewItems(args[0], args[1], args[2], `${args[3]}s`), (item) =>
      isObjectRecord(item)
        ? ([item, sourceSpanOf(item.source) ?? args[2]] as const)
        : fail('ir-shape', args[2], `${args[3]}.`)
    );
  const activeViews = new Set<object>();
  const enterView = (node: object, at: SourceSpan | undefined, visit: () => void): void => {
    if (activeViews.has(node)) fail('ir-shape', at, 'Cyclic view node.');
    activeViews.add(node);
    visit();
    activeViews.delete(node);
  };
  const validateViewTraversal = (node: unknown, fallback: SourceSpan | undefined): void => {
    if (!isObjectRecord(node)) fail('ir-shape', fallback, 'Invalid view node.');
    const source = sourceSpanOf(node.source) ?? fallback;
    enterView(node, source, () => {
      const { kind } = node;
      if (kind === 'element' || kind === 'svg')
        for (const child of viewItems(node, 'children', source, `Invalid ${kind} children`))
          validateViewTraversal(child, source);
      if (kind === 'svg')
        for (const [item, at] of viewRecords(node, 'attributes', source, 'Invalid svg attribute')) {
          viewText(item, 'name', at, 'SVG attribute requires a name.');
          viewText(item, 'fn', at, 'SVG attribute requires a behavior id.');
        }
      else if (kind === 'child') {
        viewText(node, 'component', source, 'Child view requires a component id.');
        viewText(node, 'key', source, 'Child view requires a key id.');
        for (const [item, at] of viewRecords(node, 'props', source, 'Invalid child prop')) {
          viewText(item, 'name', at, 'Child prop requires a name.');
          viewText(item, 'fn', at, 'Child prop requires a behavior id.');
        }
      } else if (kind === 'geometry-choice') {
        viewText(node, 'selector', source, 'Geometry choice requires a selector id.');
        for (const [arm, at] of viewRecords(
          node,
          'cases',
          source,
          'Invalid geometry-choice case'
        )) {
          viewText(arm, 'key', at, 'Geometry choice case requires a key.');
          enterView(arm, at, () => {
            for (const child of viewItems(
              arm,
              'children',
              at,
              'Invalid geometry-choice case children'
            ))
              validateViewTraversal(child, at);
          });
        }
      } else if (kind === 'view-choice') {
        viewText(node, 'selector', source, 'View choice requires a selector id.');
        for (const key of ['whenTrue', 'whenFalse'] as const)
          for (const child of viewItems(node, key, source, `Invalid view-choice ${key} children`))
            validateViewTraversal(child, source);
      }
    });
  };
  validateViewTraversal(view, bodySource);
}
