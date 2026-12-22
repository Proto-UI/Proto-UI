import { validateBehaviors } from './validation/behavior.ts';
import { literalType, validSequence } from './validation/literal.ts';
import { isScalarText } from '../support/value-domain.ts';
/** Compact structural IR checks and extern reachability validator for HIR v6. */
import {
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_PROP_EMPTY_MODES,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
} from '@proto.ui/core/internal';
import {
  CAPABILITY_REGISTRY,
  capabilityInputIssue,
  capabilityMetadataIssue,
  isSvgAttribute,
  isSvgTag,
  materialError,
  nativeControlIssue,
  PREFERENCE_KEYS,
  SVG_REQUIRED,
} from '../capabilities.ts';
import {
  bitsToNumber,
  componentBodies,
  HTML_TAGS,
  INPUT_EVENTS,
  lookupDataType,
  PROTO_TARGETS,
  viewNodes,
  walkReachable,
  walkStmts,
  type Behavior,
  type Binding,
  type ComponentIR,
  type Expr,
  type ExternIR,
  type SourceSpan,
  type Stmt,
  type ValueType,
} from '../ir.ts';

export type DiagnosticCategory =
  | 'extern-unbound'
  | 'invalid-ir'
  | 'source-invalid'
  | 'backend-missing'
  | 'compiler-missing';
export type DiagnosticCode = string;
export interface ValidateOptions {
  /** Lexical scope/exit nodes are introduced by action-helper expansion. */
  expanded?: boolean;
  /** Commit nodes are produced only by segment realization. */
  realized?: boolean;
  /** Checked expression types for the immediately following lowering pass. */
  expressionTypes?: Map<Expr, ValueType>;
}
export interface ReachedExtern {
  extern: ExternIR;
  source: SourceSpan;
  callPath: readonly string[];
}

/** Diagnostic meaning is declared explicitly; spelling never determines a category. */
const DIAGNOSTIC_CATEGORIES: Readonly<Record<string, DiagnosticCategory>> = {
  'extern-unbound': 'extern-unbound',
  'host-name': 'backend-missing',
  'host-lowering': 'backend-missing',
  'child-parent-topology': 'backend-missing',
};

export class ComponentIRDiagnostic extends Error {
  readonly code: DiagnosticCode;
  readonly category: DiagnosticCategory;
  readonly source?: SourceSpan;
  readonly bindings: readonly string[];

  constructor(
    code: DiagnosticCode,
    source: SourceSpan | undefined,
    detail: string,
    bindings: readonly string[] = [],
    category: DiagnosticCategory = DIAGNOSTIC_CATEGORIES[code] ?? 'invalid-ir'
  ) {
    super(source ? `${source.file}:${source.start}-${source.end}: ${detail}` : detail);
    this.name = 'ComponentIRDiagnostic';
    this.code = code;
    this.category = category;
    this.source = source;
    this.bindings = bindings;
  }
}

export function reject(...args: ConstructorParameters<typeof ComponentIRDiagnostic>): never {
  throw new ComponentIRDiagnostic(...args);
}

export function unsupportedHostName(
  target: string,
  name: string,
  source: SourceSpan,
  reason: string,
  bindings = [name]
): never {
  reject(
    'host-name',
    source,
    `${target} cannot expose ${JSON.stringify(name)}. ${reason}`,
    bindings
  );
}

function sourceSpanOf(value: unknown): SourceSpan | undefined {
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

function displayKind(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  return `<${typeof value}>`;
}

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function requireBindingRecord(
  binding: unknown,
  at: SourceSpan | undefined,
  label: string
): Record<string, unknown> {
  if (!isObjectRecord(binding)) reject('ir-shape', at, `${label} requires a binding object.`);
  const bindingAt = sourceSpanOf(binding.source) ?? at;
  if (typeof binding.id !== 'string' || !binding.id)
    reject('ir-shape', bindingAt, `${label} binding requires a nonempty id.`);
  if (typeof binding.name !== 'string' || !binding.name)
    reject('ir-shape', bindingAt, `${label} binding requires a nonempty name.`);
  if (typeof binding.type !== 'string' || !binding.type)
    reject('ir-shape', bindingAt, `${label} binding requires a type.`);
  return binding;
}

function requireArrayField(
  owner: Record<string, unknown>,
  key: string,
  element: 'object' | 'string',
  source: SourceSpan | undefined,
  optional = false
): readonly unknown[] {
  const value = owner[key];
  if (optional && value === undefined) return [];
  if (!Array.isArray(value))
    reject('ir-shape', source, `Component IR field ${key} must be an array.`);
  for (let index = 0; index < value.length; index++) {
    const item: unknown = value[index];
    if (element === 'string' ? typeof item !== 'string' : !isObjectRecord(item))
      reject(
        'ir-shape',
        source,
        `Component IR field ${key}[${index}] must be ${element === 'string' ? 'a string' : 'an object'}.`
      );
  }
  return value;
}

function validateBodyShape(value: unknown, fallback: SourceSpan | undefined): void {
  if (!isObjectRecord(value)) reject('ir-shape', fallback, 'Component IR body must be an object.');
  const source = sourceSpanOf(value.source) ?? fallback;
  if (typeof value.id !== 'string' || !value.id)
    reject('ir-shape', source, 'Component IR body requires a nonempty id.');
  if (typeof value.name !== 'string' || !value.name)
    reject('ir-shape', source, 'Component IR body requires a nonempty name.');
  for (const key of ['props', 'provides', 'signals', 'tasks', 'projections', 'actions'])
    requireArrayField(value, key, 'object', source);
  requireArrayField(value, 'created', 'string', source);
  requireArrayField(value, 'unmounted', 'string', source, true);
  const requireBinding = (binding: unknown, at: SourceSpan | undefined, label: string): void => {
    requireBindingRecord(binding, at, label);
  };
  for (const prop of requireArrayField(value, 'props', 'object', source))
    if (isObjectRecord(prop)) requireBinding(prop, sourceSpanOf(prop.source) ?? source, 'Prop');
  for (const signal of requireArrayField(value, 'signals', 'object', source))
    if (isObjectRecord(signal))
      requireBinding(signal, sourceSpanOf(signal.source) ?? source, 'Signal');
  for (const provide of requireArrayField(value, 'provides', 'object', source))
    if (isObjectRecord(provide)) {
      const at = sourceSpanOf(provide.source) ?? source;
      if (typeof provide.key !== 'string' || !provide.key)
        reject('ir-shape', at, 'Context provide key must be a nonempty string.');
      if (typeof provide.fn !== 'string' || !provide.fn)
        reject('ir-shape', at, 'Context provide requires a behavior id.');
    }
  const fields = requireArrayField(value, 'fields', 'object', source);
  for (const field of fields)
    if (isObjectRecord(field)) {
      const at = sourceSpanOf(field.source) ?? source;
      requireBinding(field.binding, at, 'Field');
      if (typeof field.init !== 'string')
        reject('ir-shape', at, 'Field init must be a behavior id.');
    }
  const consumes = requireArrayField(value, 'consumes', 'object', source);
  for (const read of consumes)
    if (isObjectRecord(read)) {
      const at = sourceSpanOf(read.source) ?? source;
      requireBinding(read.binding, at, 'Context read');
      if (typeof read.key !== 'string' || !read.key)
        reject('ir-shape', at, 'Context read key must be a nonempty string.');
      if (read.optional !== undefined && read.optional !== true)
        reject('ir-shape', at, 'Context read optional must be true when present.');
    }
  const behaviors = requireArrayField(value, 'behaviors', 'object', source);
  for (const behavior of behaviors)
    if (isObjectRecord(behavior)) {
      const at = sourceSpanOf(behavior.source) ?? source;
      requireBinding(behavior.binding, at, 'Behavior');
      for (const parameter of requireArrayField(behavior, 'params', 'object', at))
        if (isObjectRecord(parameter))
          requireBinding(parameter, sourceSpanOf(parameter.source) ?? at, 'Behavior parameter');
      requireArrayField(behavior, 'body', 'object', at);
      requireArrayField(behavior, 'dependencies', 'string', at);
    }
  for (const task of requireArrayField(value, 'tasks', 'object', source))
    if (isObjectRecord(task)) {
      const at = sourceSpanOf(task.source) ?? source;
      if (typeof task.fn !== 'string' || !task.fn)
        reject('ir-shape', at, 'Task requires a behavior id.');
      if (typeof task.policy !== 'string' || !task.policy)
        reject('ir-shape', at, 'Task requires a policy.');
      if (task.lifetime !== undefined && task.lifetime !== 'view')
        reject('ir-shape', at, `Unknown task lifetime ${String(task.lifetime)}.`);
    }
  for (const [key, label] of [
    ['projections', 'Projection'],
    ['actions', 'Action'],
  ] as const)
    for (const item of requireArrayField(value, key, 'object', source))
      if (isObjectRecord(item)) {
        const at = sourceSpanOf(item.source) ?? source;
        if (typeof item.name !== 'string' || !item.name)
          reject('ir-shape', at, `${label} requires a nonempty name.`);
        if (typeof item.fn !== 'string' || !item.fn)
          reject('ir-shape', at, `${label} requires a behavior id.`);
      }
  const capabilities = requireArrayField(value, 'capabilities', 'object', source);
  for (const capability of capabilities)
    if (isObjectRecord(capability)) {
      const at = sourceSpanOf(capability.source) ?? source;
      if (typeof capability.kind !== 'string' || !capability.kind)
        reject('ir-shape', at, 'Capability requires a nonempty kind.');
      if (
        capability.callback !== undefined &&
        (typeof capability.callback !== 'string' || !capability.callback)
      )
        reject('ir-shape', at, 'Capability callback must be a behavior id.');
      if (capability.meta !== undefined && !isObjectRecord(capability.meta))
        reject('ir-shape', at, 'Capability meta must be an object.');
      if (capability.policies !== undefined && !isObjectRecord(capability.policies))
        reject('ir-shape', at, 'Capability policies must be an object.');
      for (const input of requireArrayField(capability, 'inputs', 'object', at))
        if (isObjectRecord(input)) {
          const inputAt = sourceSpanOf(input.source) ?? at;
          if (typeof input.name !== 'string' || !input.name)
            reject('ir-shape', inputAt, 'Capability input requires a nonempty name.');
          if (typeof input.fn !== 'string' || !input.fn)
            reject('ir-shape', inputAt, 'Capability input requires a behavior id.');
        }
    }
  const observers = requireArrayField(value, 'observers', 'object', source, true);
  for (const observer of observers)
    if (isObjectRecord(observer)) {
      const at = sourceSpanOf(observer.source) ?? source;
      requireArrayField(observer, 'watched', 'string', at);
      if (typeof observer.fn !== 'string' || !observer.fn)
        reject('ir-shape', at, 'Observer requires a behavior id.');
    }
  const connections = requireArrayField(value, 'connections', 'object', source, true);
  for (const connection of connections)
    if (isObjectRecord(connection)) {
      const at = sourceSpanOf(connection.source) ?? source;
      if (typeof connection.event !== 'string' || !connection.event)
        reject('ir-shape', at, 'Connection requires an input event.');
      if (typeof connection.fn !== 'string' || !connection.fn)
        reject('ir-shape', at, 'Connection requires a behavior id.');
      if (connection.scope !== undefined && connection.scope !== 'global')
        reject('ir-shape', at, `Unknown connection scope ${String(connection.scope)}.`);
      if (connection.payload !== undefined && typeof connection.payload !== 'string')
        reject('ir-shape', at, 'Connection payload must be a data type reference.');
      if (connection.response !== undefined) {
        if (!isObjectRecord(connection.response))
          reject('ir-shape', at, 'Input response must be an object.');
        if (typeof connection.response.when !== 'string')
          reject('ir-shape', at, 'Input response predicate must be a behavior id.');
      }
    }
  for (const pair of requireArrayField(value, 'controlled', 'object', source, true))
    if (isObjectRecord(pair)) {
      const at = sourceSpanOf(pair.source) ?? source;
      if (typeof pair.prop !== 'string' || !pair.prop)
        reject('ir-shape', at, 'Controlled pair requires a prop id.');
      if (typeof pair.signal !== 'string' || !pair.signal)
        reject('ir-shape', at, 'Controlled pair requires a signal id.');
      if (pair.local !== undefined && (typeof pair.local !== 'string' || !pair.local))
        reject('ir-shape', at, 'Controlled pair local must be a state id.');
    }
  const domains = requireArrayField(value, 'domains', 'object', source, true);
  for (const domain of domains)
    if (isObjectRecord(domain)) {
      const at = sourceSpanOf(domain.source) ?? source;
      if (domain.kind !== 'focus' && domain.kind !== 'preferences')
        reject('ir-shape', at, `Unknown domain ${String(domain.kind)}.`);
      if (domain.kind === 'focus') {
        requireBinding(domain.focused, at, 'Focus domain focused');
        requireBinding(domain.focusVisible, at, 'Focus domain focusVisible');
      } else {
        for (const entry of requireArrayField(domain, 'entries', 'object', at))
          if (isObjectRecord(entry)) {
            const entryAt = sourceSpanOf(entry.source) ?? at;
            if (typeof entry.key !== 'string' || !entry.key)
              reject('ir-shape', entryAt, 'Preference entry requires a key.');
            requireBinding(entry.binding, entryAt, 'Preference entry');
          }
      }
    }
  if (!isObjectRecord(value.view))
    reject('ir-shape', source, 'Component IR field view must be an object.');
}

export function validateComponent(ir: ComponentIR, options: ValidateOptions = {}): ReachedExtern[] {
  const raw: unknown = ir;
  if (!isObjectRecord(raw)) reject('ir-shape', undefined, 'Component IR root must be an object.');
  const rootSource = sourceSpanOf(raw.source);
  if (raw.version !== 6)
    reject('ir-shape', rootSource, `Unsupported IR version ${String(raw.version)}.`);
  const rootTypes = requireArrayField(raw, 'types', 'object', rootSource);
  for (const type of rootTypes)
    if (isObjectRecord(type)) {
      const at = sourceSpanOf(type.source) ?? rootSource;
      if (type.kind === 'record') requireArrayField(type, 'fields', 'object', at);
      else if (type.kind === 'tagged') requireArrayField(type, 'cases', 'object', at);
    }
  const rootKeys = requireArrayField(raw, 'keys', 'object', rootSource);
  for (const key of rootKeys)
    if (isObjectRecord(key)) {
      const at = sourceSpanOf(key.source) ?? rootSource;
      requireBindingRecord(key.binding, at, 'Context key');
      if (typeof key.debugName !== 'string' || !key.debugName)
        reject('ir-shape', at, 'Context key requires a debugName.');
      if (key.exportName !== undefined && (typeof key.exportName !== 'string' || !key.exportName))
        reject('ir-shape', at, 'Context key exportName must be a nonempty string.');
    }
  const rootExterns = requireArrayField(raw, 'externs', 'object', rootSource);
  for (const extern of rootExterns)
    if (isObjectRecord(extern)) {
      const at = sourceSpanOf(extern.source) ?? rootSource;
      requireBindingRecord(extern.binding, at, 'Extern');
      if (typeof extern.name !== 'string' || !extern.name)
        reject('ir-shape', at, 'Extern requires a name.');
      for (const parameter of requireArrayField(extern, 'params', 'object', at))
        if (isObjectRecord(parameter))
          requireBindingRecord(parameter, sourceSpanOf(parameter.source) ?? at, 'Extern parameter');
      requireArrayField(extern, 'targets', 'string', at);
    }
  const components = requireArrayField(raw, 'components', 'object', rootSource);
  const rawFamilies = requireArrayField(raw, 'families', 'object', rootSource, true);
  validateBodyShape(raw, rootSource);
  for (const component of components) validateBodyShape(component, rootSource);
  const bodyIds = new Set<string>();
  for (const body of [raw, ...components])
    if (isObjectRecord(body)) {
      const id = body.id as string;
      if (bodyIds.has(id))
        reject(
          'ir-shape',
          sourceSpanOf(body.source) ?? rootSource,
          `Duplicate component id ${id}.`
        );
      bodyIds.add(id);
    }
  const seenFamilies = new Set<string>();
  for (const family of rawFamilies)
    if (isObjectRecord(family)) {
      const at = sourceSpanOf(family.source) ?? rootSource;
      if (typeof family.id !== 'string' || !family.id)
        reject('ir-shape', at, 'Anatomy family requires a nonempty id.');
      if (seenFamilies.has(family.id))
        reject('ir-shape', at, `Duplicate anatomy family ${family.id}.`);
      seenFamilies.add(family.id);
      if (typeof family.debugName !== 'string' || !family.debugName)
        reject('ir-shape', at, 'Anatomy family requires a debugName.');
      const roleNames = new Set<string>();
      for (const role of requireArrayField(family, 'roles', 'object', at))
        if (isObjectRecord(role)) {
          const roleAt = sourceSpanOf(role.source) ?? at;
          if (typeof role.name !== 'string' || !role.name)
            reject('ir-shape', roleAt, 'Anatomy role requires a nonempty name.');
          if (roleNames.has(role.name))
            reject('ir-shape', roleAt, `Duplicate anatomy role ${role.name}.`);
          roleNames.add(role.name);
          if (typeof role.focusSelf !== 'boolean')
            reject('ir-shape', roleAt, 'Anatomy role requires focusSelf boolean.');
          if (role.cardinality !== undefined) {
            if (!isObjectRecord(role.cardinality))
              reject('ir-shape', roleAt, 'Anatomy role cardinality must be an object.');
            else {
              const min = role.cardinality.min;
              const max = role.cardinality.max;
              if (
                typeof min !== 'number' ||
                !Number.isInteger(min) ||
                min < 0 ||
                (typeof max !== 'number' && max !== '*') ||
                (typeof max === 'number' && (!Number.isInteger(max) || max < min))
              )
                reject(
                  'ir-shape',
                  sourceSpanOf(role.cardinality.source) ?? roleAt,
                  'Invalid anatomy cardinality.'
                );
            }
          }
          for (const state of requireArrayField(role, 'states', 'object', roleAt))
            if (isObjectRecord(state)) {
              const stateAt = sourceSpanOf(state.source) ?? roleAt;
              if (typeof state.name !== 'string' || !state.name)
                reject('ir-shape', stateAt, 'Anatomy role state requires a name.');
              if (typeof state.type !== 'string' || !state.type)
                reject('ir-shape', stateAt, 'Anatomy role state requires a type.');
            }
          for (const action of requireArrayField(role, 'actions', 'object', roleAt))
            if (isObjectRecord(action)) {
              const actionAt = sourceSpanOf(action.source) ?? roleAt;
              if (typeof action.name !== 'string' || !action.name)
                reject('ir-shape', actionAt, 'Anatomy role action requires a name.');
              requireArrayField(action, 'params', 'string', actionAt);
            }
        }
      const relationKeys = new Set<string>();
      const rawRelations =
        family.relations === undefined ? [] : requireArrayField(family, 'relations', 'object', at);
      for (const relation of rawRelations)
        if (isObjectRecord(relation)) {
          const relationAt = sourceSpanOf(relation.source) ?? at;
          if (
            relation.kind !== 'contains' ||
            typeof relation.parent !== 'string' ||
            typeof relation.child !== 'string'
          )
            reject(
              'ir-shape',
              relationAt,
              'Anatomy relation requires contains kind and string endpoints.'
            );
          if (!roleNames.has(relation.parent) || !roleNames.has(relation.child))
            reject(
              'ir-shape',
              relationAt,
              'Anatomy relation endpoints must reference declared roles.'
            );
          const key = `${relation.kind}:${relation.parent}:${relation.child}`;
          if (relationKeys.has(key))
            reject('ir-shape', relationAt, `Duplicate anatomy relation ${key}.`);
          relationKeys.add(key);
        }
    }
  const families = new Map((ir.families ?? []).map((f) => [f.id, f]));
  const dtOf = (t?: ValueType) => (t ? lookupDataType(ir.types, t) : undefined);
  const partTypes = new Set<ValueType>();
  const isText = (t: ValueType): boolean => t === 'text' || dtOf(t)?.kind === 'text-literal';
  const checkPrior = (t: ValueType, before: number, src: SourceSpan | undefined): void => {
    if (
      !['bool', 'number', 'text', 'unit', 'tokens'].includes(t) &&
      !lookupDataType(ir.types, t, before)
    ) {
      reject('ir-shape', src, `Invalid or forward type reference ${t}.`);
    }
  };
  const checkBinding = (binding: Binding): void => {
    if (!isObjectRecord(binding)) reject('ir-shape', rootSource, 'Binding must be an object.');
    const at = sourceSpanOf(binding.source) ?? rootSource;
    if (typeof binding.id !== 'string' || !binding.id)
      reject('ir-shape', at, 'Binding requires a nonempty id.');
    if (typeof binding.name !== 'string' || !binding.name)
      reject('ir-shape', at, 'Binding requires a nonempty name.');
    if (typeof binding.type !== 'string' || !binding.type)
      reject('ir-shape', at, 'Binding requires a type.');
    checkPrior(binding.type, ir.types.length, at);
  };
  const uniqueBindings = (bindings: readonly Binding[]): ReadonlySet<string> => {
    const ids = new Set<string>();
    for (const binding of bindings) {
      checkBinding(binding);
      if (ids.has(binding.id))
        reject(
          'ir-shape',
          sourceSpanOf(binding.source) ?? rootSource,
          `Duplicate binding ${binding.id}.`
        );
      ids.add(binding.id);
    }
    return ids;
  };
  ir.types.forEach((dt, i) => {
    if (
      ![
        'presence',
        'record',
        'tagged',
        'text-literal',
        'text-list',
        'number-list',
        'part',
        'parts',
      ].includes(dt.kind)
    )
      reject('ir-shape', dt.source, `Unknown data type ${dt.kind}.`);
    if (dt.kind === 'text-literal' && !isScalarText(dt.value))
      reject('ir-shape', dt.source, 'Invalid text literal type.');
    if (dt.kind === 'presence') checkPrior(dt.value, i, dt.source);
    else if (dt.kind === 'record') {
      const seen = new Set<string>();
      for (const f of dt.fields) {
        if (!isScalarText(f.name)) reject('ir-shape', f.source, 'Invalid record field name.');
        if (seen.has(f.name)) reject('ir-shape', dt.source, `Duplicate field ${f.name}.`);
        seen.add(f.name);
        checkPrior(f.type, i, f.source);
      }
    } else if (dt.kind === 'tagged') {
      if (!isScalarText(dt.discriminant) || !dt.cases.length)
        reject(
          'ir-shape',
          dt.source,
          'A tagged type requires a discriminant and at least one case.'
        );
      const tags = new Set<string>();
      for (const arm of dt.cases) {
        if (!isScalarText(arm.tag)) reject('ir-shape', arm.source, 'Invalid tag text.');
        if (tags.has(arm.tag)) reject('ir-shape', arm.source, `Duplicate tag ${arm.tag}.`);
        tags.add(arm.tag);
        checkPrior(arm.payload, i, arm.source);
        const payload = lookupDataType(ir.types, arm.payload, i);
        if (payload?.kind !== 'record')
          reject('ir-shape', arm.source, `Tagged arm ${arm.tag} requires record payload.`);
        if (payload.fields.some((field) => field.name === dt.discriminant))
          reject(
            'ir-shape',
            arm.source,
            `Payload would overwrite discriminant ${dt.discriminant}.`
          );
      }
    }
    if (
      dt.kind === 'part' ||
      dt.kind === 'parts' ||
      (dt.kind === 'presence'
        ? partTypes.has(dt.value)
        : dt.kind === 'record'
          ? dt.fields.some((f) => partTypes.has(f.type))
          : dt.kind === 'tagged' && dt.cases.some((c) => partTypes.has(c.payload)))
    )
      partTypes.add(`data:${i}`);
  });

  uniqueBindings(ir.externs.map((ext) => ext.binding));
  uniqueBindings(ir.keys.map((key) => key.binding));
  const keyMap = new Map(ir.keys.map((key) => [key.binding.id, key.binding]));
  const externs = new Map(ir.externs.map((ext) => [ext.binding.id, ext]));
  let externalCount = 0;
  for (const ext of ir.externs) {
    uniqueBindings(ext.params);
    if (ext.intrinsic !== undefined) {
      if (ext.intrinsic !== 'delay')
        reject('ir-shape', ext.binding.source, `Unknown intrinsic ${ext.intrinsic}.`);
      if (ext.binding.type !== 'unit' || ext.params.length > 0) {
        const rt = dtOf(ext.binding.type);
        const errArm = rt?.kind === 'tagged' ? rt.cases.find((c) => c.tag === 'err') : undefined;
        const errRec = dtOf(errArm?.payload);
        const errLit =
          errRec?.kind === 'record' ? dtOf(errRec.fields[0]?.type ?? 'unit') : undefined;
        if (
          ext.params.length !== 1 ||
          ext.params[0]!.type !== 'number' ||
          ext.targets.length !== PROTO_TARGETS.length ||
          rt?.kind !== 'tagged' ||
          !errArm ||
          errLit?.kind !== 'text-literal' ||
          errLit.value !== 'invalid-duration'
        ) {
          reject('ir-shape', ext.binding.source, 'Invalid intrinsic delay signature.');
        }
      }
    } else externalCount++;
  }
  const reached = new Map<string, ReachedExtern>();
  const unwrapPres = (t: ValueType): ValueType => {
    const dt = dtOf(t);
    return dt?.kind === 'presence' ? dt.value : t;
  };
  const bodies = componentBodies(ir);
  for (const body of bodies) {
    function fail(
      code: DiagnosticCode,
      src: SourceSpan | undefined,
      detail: string,
      path?: string[]
    ): never {
      return reject(code, src, detail, path ? [body.id, ...path] : [body.id]);
    }
    const activeViews = new Set<object>();
    const validateViewTraversal = (value: unknown, fallback: SourceSpan | undefined): void => {
      if (value === null || typeof value !== 'object')
        fail('ir-shape', fallback, 'Invalid view node.');
      const object = value;
      const source = sourceSpanOf(Reflect.get(object, 'source')) ?? fallback;
      if (activeViews.has(object)) fail('ir-shape', source, 'Cyclic view node.');
      activeViews.add(object);
      try {
        const kind = Reflect.get(object, 'kind');
        if (kind === 'element' || kind === 'svg') {
          const children = Reflect.get(object, 'children');
          if (!Array.isArray(children)) fail('ir-shape', source, `Invalid ${kind} children.`);
          for (const child of children) validateViewTraversal(child, source);
          if (kind === 'svg') {
            const attributes = Reflect.get(object, 'attributes');
            if (!Array.isArray(attributes)) fail('ir-shape', source, 'Invalid svg attributes.');
            for (const attribute of attributes) {
              if (!isObjectRecord(attribute)) fail('ir-shape', source, 'Invalid svg attribute.');
              const attributeSource = sourceSpanOf(attribute.source) ?? source;
              if (typeof attribute.name !== 'string' || !attribute.name)
                fail('ir-shape', attributeSource, 'SVG attribute requires a name.');
              if (typeof attribute.fn !== 'string' || !attribute.fn)
                fail('ir-shape', attributeSource, 'SVG attribute requires a behavior id.');
            }
          }
        } else if (kind === 'child') {
          if (
            typeof Reflect.get(object, 'component') !== 'string' ||
            !Reflect.get(object, 'component')
          )
            fail('ir-shape', source, 'Child view requires a component id.');
          if (typeof Reflect.get(object, 'key') !== 'string' || !Reflect.get(object, 'key'))
            fail('ir-shape', source, 'Child view requires a key id.');
          const props = Reflect.get(object, 'props');
          if (!Array.isArray(props)) fail('ir-shape', source, 'Invalid child props.');
          for (const prop of props) {
            if (!isObjectRecord(prop)) fail('ir-shape', source, 'Invalid child prop.');
            const propSource = sourceSpanOf(prop.source) ?? source;
            if (typeof prop.name !== 'string' || !prop.name)
              fail('ir-shape', propSource, 'Child prop requires a name.');
            if (typeof prop.fn !== 'string' || !prop.fn)
              fail('ir-shape', propSource, 'Child prop requires a behavior id.');
          }
        } else if (kind === 'geometry-choice') {
          if (
            typeof Reflect.get(object, 'selector') !== 'string' ||
            !Reflect.get(object, 'selector')
          )
            fail('ir-shape', source, 'Geometry choice requires a selector id.');
          const cases = Reflect.get(object, 'cases');
          if (!Array.isArray(cases)) fail('ir-shape', source, 'Invalid geometry-choice cases.');
          for (const arm of cases) {
            if (!isObjectRecord(arm)) fail('ir-shape', source, 'Invalid geometry-choice case.');
            const armSource = sourceSpanOf(Reflect.get(arm, 'source')) ?? source;
            if (typeof Reflect.get(arm, 'key') !== 'string' || !Reflect.get(arm, 'key'))
              fail('ir-shape', armSource, 'Geometry choice case requires a key.');
            if (activeViews.has(arm)) fail('ir-shape', armSource, 'Cyclic view node.');
            activeViews.add(arm);
            try {
              const children = Reflect.get(arm, 'children');
              if (!Array.isArray(children))
                fail('ir-shape', armSource, 'Invalid geometry-choice case children.');
              for (const child of children) validateViewTraversal(child, armSource);
            } finally {
              activeViews.delete(arm);
            }
          }
        }
      } finally {
        activeViews.delete(object);
      }
    };
    validateViewTraversal(body.view, sourceSpanOf(Reflect.get(body, 'source')));
    const domainBindings: Binding[] = [];
    const domainKinds = new Set<string>();
    for (const domain of body.domains ?? []) {
      if (options.realized)
        fail('ir-shape', domain.source, 'Domain declarations must be lowered before realization.');
      if (!['focus', 'preferences'].includes(domain.kind))
        fail('ir-shape', domain.source, `Unknown domain ${domain.kind}.`);
      if (domainKinds.has(domain.kind))
        fail('ir-shape', domain.source, `Duplicate domain ${domain.kind}.`);
      domainKinds.add(domain.kind);
      const capabilities = body.capabilities.filter(
        (capability) => capability.kind === domain.kind
      );
      if (capabilities.length !== 1)
        fail(
          'ir-shape',
          domain.source,
          `Domain ${domain.kind} requires exactly one matching capability.`
        );
      const capability = capabilities[0]!;
      if (
        (capability.kind === 'focus' || capability.kind === 'preferences') &&
        capability.meta?.publish !== undefined
      )
        fail('ir-shape', domain.source, `Domain ${domain.kind} cannot declare its own publisher.`);
      if (domain.kind === 'focus') {
        for (const binding of [domain.focused, domain.focusVisible]) {
          if (binding.type !== 'bool')
            fail('type-mismatch', binding.source, `Focus domain ${binding.id} must be bool.`);
          domainBindings.push(binding);
        }
      } else {
        const keys = new Set<string>();
        if (!domain.entries.length)
          fail('ir-shape', domain.source, 'Preferences domain requires at least one entry.');
        for (const entry of domain.entries) {
          if (!PREFERENCE_KEYS.includes(entry.key as (typeof PREFERENCE_KEYS)[number]))
            fail('ir-shape', entry.binding.source, `Unknown preference ${entry.key}.`);
          if (keys.has(entry.key))
            fail('ir-shape', entry.binding.source, `Duplicate preference ${entry.key}.`);
          keys.add(entry.key);
          if (entry.binding.type !== 'text')
            fail('type-mismatch', entry.binding.source, `Preference ${entry.key} must be text.`);
          domainBindings.push(entry.binding);
        }
      }
    }
    const bindingIds = uniqueBindings([
      ...body.props,
      ...body.signals,
      ...body.fields.map((f) => f.binding),
      ...domainBindings,
      ...body.consumes.map((c) => c.binding),
      ...body.behaviors.map((b) => b.binding),
    ]);
    const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
    const props = new Map(body.props.map((p) => [p.id, p]));
    const sigs = new Map(body.signals.map((s) => [s.id, s]));
    const states = new Map<string, Binding>();
    const captures = new Map<string, Binding>();
    for (const { kind, binding } of body.fields)
      (kind === 'state' ? states : captures).set(binding.id, binding);
    const ctxs = new Map(body.consumes.map((c) => [c.binding.id, c.binding]));
    const claimedFams = new Set<string>();
    const behaviorRef = (id: string, source: SourceSpan, phase?: Behavior['phase']) => {
      const fn = fns.get(id) ?? fail('unknown-binding', source, `Unknown behavior ${id}.`);
      if (phase && fn.phase !== phase)
        fail('invalid-phase', source, `Behavior ${id} must be ${phase}.`);
      return fn;
    };
    const pureRef = (id: string, source: SourceSpan, expected?: ValueType) => {
      const fn = behaviorRef(id, source, 'pure');
      if (fn.params.length)
        fail('wrong-arity', source, `Pure binding ${id} takes no arguments here.`);
      if (
        expected &&
        fn.binding.type !== expected &&
        !(expected === 'text' && isText(fn.binding.type))
      )
        fail('type-mismatch', source, `Pure binding ${id} must return ${expected}.`);
      return fn;
    };
    const actionRef = (id: string, source: SourceSpan, noParams = false) => {
      const fn = behaviorRef(id, source, 'action');
      if (noParams && fn.params.length)
        fail('wrong-arity', source, `Action ${id} takes no arguments here.`);
      return fn;
    };
    for (const field of body.fields) {
      if (field.kind !== 'state' && field.kind !== 'capture')
        fail('ir-shape', field.binding.source, `Unknown field kind ${field.kind}.`);
      const init = behaviorRef(field.init, field.binding.source, 'init');
      if (init.params.length)
        fail('wrong-arity', field.binding.source, `Initializer ${field.init} takes no arguments.`);
      if (init.binding.type !== field.binding.type)
        fail('type-mismatch', field.binding.source, `Initializer ${field.init} type mismatch.`);
      if (field.constraints !== undefined) {
        const isNum = field.binding.type === 'number';
        const isNumList = dtOf(field.binding.type)?.kind === 'number-list';
        if (field.kind !== 'state' || (!isNum && !isNumList)) {
          fail(
            'type-mismatch',
            field.binding.source,
            `Field ${field.binding.name} constraints require a number or number-list state.`
          );
        }
        try {
          if (isNum) validateNumberConstraintsSpec(field.constraints, field.binding.name);
          else validateNumberListConstraintsSpec(field.constraints, field.binding.name);
        } catch (error) {
          fail('ir-shape', field.binding.source, (error as Error).message);
        }
      }
    }
    for (const context of body.consumes) {
      const key =
        keyMap.get(context.key) ??
        fail('unknown-binding', context.binding.source, `Unknown context key ${context.key}.`);
      if (context.optional) {
        const opt = lookupDataType(ir.types, context.binding.type);
        const noneArm =
          opt?.kind === 'tagged' && opt.discriminant === 'kind'
            ? opt.cases.find((c) => c.tag === 'none')
            : undefined;
        const someArm =
          opt?.kind === 'tagged' && opt.discriminant === 'kind'
            ? opt.cases.find((c) => c.tag === 'some')
            : undefined;
        const noneRec = noneArm && lookupDataType(ir.types, noneArm.payload);
        const someRec = someArm && lookupDataType(ir.types, someArm.payload);
        const validOption =
          opt?.kind === 'tagged' &&
          opt.cases.length === 2 &&
          noneRec?.kind === 'record' &&
          noneRec.fields.length === 0 &&
          someRec?.kind === 'record' &&
          someRec.fields.length === 1 &&
          someRec.fields[0]!.name === 'value' &&
          someRec.fields[0]!.type === key.type;
        if (!validOption)
          fail(
            'type-mismatch',
            context.binding.source,
            `Optional context ${context.binding.id} must have Option<${key.type}> type.`
          );
      } else if (key.type !== context.binding.type) {
        fail(
          'type-mismatch',
          context.binding.source,
          `Context ${context.binding.id} type mismatch.`
        );
      }
    }
    for (const provided of body.provides) {
      const key =
        keyMap.get(provided.key) ??
        fail('unknown-binding', provided.source, `Unknown context key ${provided.key}.`);
      pureRef(provided.fn, provided.source, key.type);
    }
    for (const projection of body.projections)
      pureRef(projection.fn, fns.get(projection.fn)?.binding.source ?? body.source);
    for (const action of body.actions)
      actionRef(action.fn, fns.get(action.fn)?.binding.source ?? body.source);
    for (const created of body.created)
      actionRef(created, fns.get(created)?.binding.source ?? body.source, true);
    for (const behavior of body.behaviors)
      for (const dependency of behavior.dependencies) {
        if (!bindingIds.has(dependency) || sigs.has(dependency))
          fail('unknown-binding', behavior.binding.source, `Unknown dependency ${dependency}.`);
      }

    if (body.connections && !body.connections.length)
      fail('ir-shape', body.source, 'Omit connections when empty.');

    for (const p of body.props) {
      if (partTypes.has(p.type))
        fail('type-mismatch', p.source, `Public prop ${p.name} cannot expose part.`);
      if (
        p.options !== undefined &&
        (p.type !== 'text' || !validSequence(p.options) || !p.options.length)
      )
        fail('ir-shape', p.source, `Invalid enum options for ${p.name}.`);
      const unwrappedPropType = unwrapPres(p.type);
      const isNumProp = unwrappedPropType === 'number';
      const isNumListProp = dtOf(unwrappedPropType)?.kind === 'number-list';
      if (p.constraints !== undefined) {
        if (!isNumProp && !isNumListProp) {
          fail(
            'type-mismatch',
            p.source,
            `Prop ${p.name} constraints require a number or number-list prop.`
          );
        }
        try {
          if (isNumProp) validateNumberConstraintsSpec(p.constraints, p.name);
          else validateNumberListConstraintsSpec(p.constraints, p.name);
        } catch (error) {
          fail('ir-shape', p.source, (error as Error).message);
        }
      }
      const defaultType = p.default === undefined ? undefined : literalType(p.default);
      if (p.empty !== undefined) {
        if (
          typeof p.empty !== 'string' ||
          !(AUTHORING_PROP_EMPTY_MODES as readonly string[]).includes(p.empty)
        ) {
          fail('ir-shape', p.source, `Invalid empty policy ${String(p.empty)} for ${p.name}.`);
        }
        if (dtOf(p.type)?.kind === 'presence') {
          fail('ir-shape', p.source, `Optional prop ${p.name} cannot declare empty fallback.`);
        }
        if (p.default === undefined) {
          fail('ir-shape', p.source, `Prop ${p.name} with empty: 'fallback' requires a default.`);
        }
        if (!defaultType) fail('ir-shape', p.source, `Invalid default literal for ${p.name}.`);
        if (p.default.kind === 'number' && !Number.isFinite(bitsToNumber(p.default.bits))) {
          fail(
            'ir-shape',
            p.source,
            `Prop ${p.name} with empty: 'fallback' requires a finite default.`
          );
        }
        if (
          p.default.kind === 'numbers' &&
          p.default.values.some((bits) => !Number.isFinite(bitsToNumber(bits)))
        ) {
          fail(
            'ir-shape',
            p.source,
            `Prop ${p.name} with empty: 'fallback' requires finite numeric defaults.`
          );
        }
      }
      if (p.default !== undefined) {
        const actual = defaultType;
        if (!actual) fail('ir-shape', p.source, `Invalid default literal for ${p.name}.`);
        const type = dtOf(p.type);
        const matchesDefault =
          type?.kind === 'text-literal'
            ? p.default.kind === 'text' && type.value === p.default.value
            : type?.kind === 'text-list'
              ? p.default.kind === 'texts'
              : type?.kind === 'number-list'
                ? p.default.kind === 'numbers'
                : p.type === actual;
        if (!matchesDefault) fail('type-mismatch', p.source, 'Default value mismatch.');
        if (p.options && p.default.kind === 'text' && !p.options.includes(p.default.value))
          fail('ir-shape', p.source, `Invalid enum default ${p.default.value}.`);
        if (p.constraints !== undefined) {
          if (p.default.kind === 'number') {
            const err = numberConstraintViolation(bitsToNumber(p.default.bits), p.constraints);
            if (err)
              fail('ir-shape', p.source, `Invalid constrained default for ${p.name}: ${err}.`);
          } else if (p.default.kind === 'numbers') {
            const nums = p.default.values.map(bitsToNumber);
            const err = numberListConstraintViolation(nums, p.constraints);
            if (err)
              fail('ir-shape', p.source, `Invalid constrained default for ${p.name}: ${err}.`);
          }
        }
      }
    }
    for (const s of body.signals)
      if (partTypes.has(s.type))
        fail('type-mismatch', s.source, `Public signal ${s.name} cannot expose part.`);
    for (const proj of body.projections) {
      const fn = fns.get(proj.fn);
      if (fn && partTypes.has(fn.binding.type))
        fail(
          'type-mismatch',
          fn.binding.source,
          `Public projection ${proj.name} cannot expose part.`
        );
    }
    // One runtime expose registry holds every public name: projections, actions, events and handle commands.
    const exposed = new Set<string>();
    const commands = body.capabilities.flatMap((cap) => {
      const out: { name: unknown; source: SourceSpan }[] = [];
      if (cap.kind === 'focus') {
        const meta = cap.meta as Partial<Record<'command' | 'blurCommand', unknown>> | undefined;
        if (meta && 'command' in meta) out.push({ name: meta.command, source: cap.source });
        if (meta && 'blurCommand' in meta) out.push({ name: meta.blurCommand, source: cap.source });
      } else if (cap.kind === 'file-picker' || cap.kind === 'text-control') {
        const meta = cap.meta as Partial<Record<'reset', unknown>> | undefined;
        if (meta && 'reset' in meta) out.push({ name: meta.reset, source: cap.source });
      }
      return out;
    });
    for (const { name, source } of [
      ...body.projections.map((p) => ({
        name: p.name,
        source: fns.get(p.fn)?.binding.source ?? body.source,
      })),
      ...body.actions.map((a) => ({
        name: a.name,
        source: fns.get(a.fn)?.binding.source ?? body.source,
      })),
      ...body.signals,
      ...commands,
    ]) {
      if (typeof name !== 'string' || !name || exposed.has(name))
        fail('ir-shape', source, `Exposed name ${JSON.stringify(name)} is empty or not unique.`);
      exposed.add(name);
    }
    for (const act of body.actions) {
      const fn = fns.get(act.fn);
      if (fn && (partTypes.has(fn.binding.type) || fn.params.some((p) => partTypes.has(p.type)))) {
        fail('type-mismatch', fn.binding.source, `Public action ${act.name} cannot expose part.`);
      }
    }
    for (const prov of body.provides) {
      const fn = fns.get(prov.fn);
      if (fn && partTypes.has(fn.binding.type))
        fail('type-mismatch', prov.source, 'Context provider cannot expose part.');
    }

    for (const obs of body.observers ?? []) {
      if (!obs.watched.length)
        fail('ir-shape', obs.source, 'Observer requires at least one watched binding.');
      for (const w of obs.watched) {
        const b =
          fns.get(w) ?? fail('unknown-binding', obs.source, `Unknown watched binding ${w}.`);
        if (b.phase !== 'pure')
          fail('invalid-phase', obs.source, `Observer watched ${w} must be pure.`);
      }
      const fn =
        fns.get(obs.fn) ??
        fail('unknown-binding', obs.source, `Unknown observer action ${obs.fn}.`);
      if (fn.phase !== 'action')
        fail('invalid-phase', obs.source, `Observer callback ${obs.fn} must be action.`);
      if (fn.params.length)
        fail('wrong-arity', obs.source, `Observer callback ${obs.fn} takes no params.`);
    }
    for (const c of body.connections ?? []) {
      if (!INPUT_EVENTS.includes(c.event))
        fail('ir-shape', c.source, `Unknown input event ${c.event}.`);
      const fn =
        fns.get(c.fn) ?? fail('unknown-binding', c.source, `Unknown connected action ${c.fn}.`);
      if (fn.phase !== 'action')
        fail('invalid-phase', c.source, `Connected ${c.fn} must be action.`);
      if (c.response && fns.get(c.response.when)?.phase !== 'pure')
        fail('unknown-binding', c.source, `Unknown input response predicate ${c.response.when}.`);
    }
    for (const u of body.unmounted ?? []) {
      const fn =
        fns.get(u) ?? fail('unknown-binding', body.source, `Unknown unmounted action ${u}.`);
      if (fn.phase !== 'action')
        fail('invalid-phase', fn.binding.source ?? body.source, `Unmounted ${u} must be action.`);
      if (fn.params.length)
        fail('wrong-arity', fn.binding.source ?? body.source, `Unmounted ${u} takes no params.`);
    }
    const controlledProps = new Set<string>();
    for (const pair of body.controlled ?? []) {
      const prop =
        props.get(pair.prop) ??
        fail('unknown-binding', pair.source, `Unknown controlled prop ${pair.prop}.`);
      if (!sigs.has(pair.signal))
        fail('unknown-binding', pair.source, `Unknown controlled signal ${pair.signal}.`);
      controlledProps.add(pair.prop);
      if (pair.local !== undefined) {
        const st =
          states.get(pair.local) ??
          fail('unknown-binding', pair.source, `Unknown controlled state ${pair.local}.`);
        if (st.type !== unwrapPres(prop.type))
          fail('type-mismatch', pair.source, `Controlled state ${pair.local} type mismatch.`);
        if (prop.controlMode === 'fixed-instance')
          fail(
            'ir-shape',
            pair.source,
            'Fixed-instance controlled prop cannot declare local state.'
          );
      } else if (prop.controlMode === 'dynamic') {
        fail('ir-shape', pair.source, 'Dynamic controlled prop requires local state.');
      }
    }
    const seenCaps = new Set<string>();
    const privatePublishers = new Map<
      string,
      { kind: 'focus' | 'preferences'; source: SourceSpan }
    >();
    for (const cap of body.capabilities) {
      const shapeFail: (detail: string) => never = (detail) => fail('ir-shape', cap.source, detail);
      const spec = Object.hasOwn(CAPABILITY_REGISTRY, cap.kind)
        ? CAPABILITY_REGISTRY[cap.kind]
        : shapeFail(`Unknown capability ${cap.kind}.`);
      if (spec.singleton && seenCaps.has(cap.kind)) shapeFail(`Duplicate ${cap.kind} capability.`);
      seenCaps.add(cap.kind);
      if (cap.mode !== undefined && (!spec.modes || !spec.modes.includes(cap.mode)))
        shapeFail(`Invalid ${cap.kind} mode ${cap.mode}.`);
      if (cap.callback !== undefined && !spec.callbackKey)
        shapeFail(`${cap.kind} does not declare a callback.`);
      const metadataIssue = capabilityMetadataIssue(cap);
      if (metadataIssue) shapeFail(metadataIssue);
      if (cap.kind === 'accessible') {
        const checkAccessiblePartKey = (key: unknown) => {
          if (typeof key === 'string' && key.length > 0) return;
          if (isObjectRecord(key) && typeof key.fn === 'string') {
            pureRef(key.fn, cap.source, 'text');
            return;
          }
          shapeFail('Invalid accessible part key.');
        };
        if (cap.meta?.parts !== undefined) {
          for (const entry of requireArrayField(cap.meta, 'parts', 'object', cap.source)) {
            if (!isObjectRecord(entry)) shapeFail('Invalid accessible part metadata.');
            const fam = typeof entry.family === 'string' ? families.get(entry.family) : undefined;
            if (
              !fam ||
              typeof entry.role !== 'string' ||
              !fam.roles.some((item) => item.name === entry.role)
            ) {
              shapeFail('Accessible part metadata requires a declared family and role.');
            }
            checkAccessiblePartKey(entry.key);
          }
        }
        if (cap.meta?.relations !== undefined) {
          for (const entry of requireArrayField(cap.meta, 'relations', 'object', cap.source)) {
            if (!isObjectRecord(entry) || typeof entry.key !== 'string' || !entry.key)
              shapeFail('Invalid accessible relation key.');
            if (entry.mode !== undefined && entry.mode !== 'replace' && entry.mode !== 'append')
              shapeFail('Invalid accessible relation mode.');
            const target = entry.target;
            if (typeof target === 'string' && target.length > 0) continue;
            if (isObjectRecord(target) && 'kind' in target && target.kind === 'part') {
              const fam =
                typeof target.family === 'string' ? families.get(target.family) : undefined;
              if (
                !fam ||
                typeof target.role !== 'string' ||
                !fam.roles.some((item) => item.name === target.role)
              ) {
                shapeFail('Accessible relation part target requires a declared family and role.');
              }
              checkAccessiblePartKey(target.key);
              continue;
            }
            if (isObjectRecord(target) && typeof target.fn === 'string') {
              pureRef(target.fn, cap.source, 'text');
              continue;
            }
            shapeFail('Invalid accessible relation target.');
          }
        }
      }
      if (cap.policies)
        for (const [k, v] of Object.entries(cap.policies)) {
          if (!spec.policies?.[k]?.includes?.(v))
            shapeFail(`Invalid ${cap.kind} policy ${k}=${v}.`);
        }
      if (
        cap.kind === 'overlay' &&
        cap.meta?.regions !== undefined &&
        !isObjectRecord(cap.meta.regions)
      ) {
        shapeFail('Invalid overlay region declaration.');
      }
      if (cap.kind === 'overlay' && cap.meta?.regions) {
        const reg = cap.meta.regions;
        const fam = typeof reg.family === 'string' ? families.get(reg.family) : undefined;
        if (
          !fam ||
          typeof reg.trigger !== 'string' ||
          !fam.roles.some((r) => r.name === reg.trigger) ||
          (reg.anchor !== undefined &&
            (typeof reg.anchor !== 'string' || !fam.roles.some((r) => r.name === reg.anchor)))
        ) {
          shapeFail('Invalid overlay region declaration.');
        }
      }
      const materialWhy =
        cap.kind === 'material-rule'
          ? materialError('candidate', cap.meta?.candidate)
          : cap.kind === 'material'
            ? materialError('slot', cap.meta?.material)
            : undefined;
      if (materialWhy)
        shapeFail(
          `${cap.kind === 'material' ? 'Material slot' : 'Material rule candidate'} is not portable: ${materialWhy}.`
        );
      if (cap.kind === 'boundary' && !cap.callback)
        shapeFail('Boundary capability requires callback.');
      if (cap.kind === 'axis' && !cap.callback) shapeFail('Axis capability requires callback.');
      if (cap.callback) {
        const cb =
          fns.get(cap.callback) ??
          fail('unknown-binding', cap.source, `Unknown capability callback ${cap.callback}.`);
        if (cb.phase !== 'action')
          fail('invalid-phase', cap.source, `Capability callback ${cap.callback} must be action.`);
      }
      const seenIn = new Set<string>();
      for (const inp of cap.inputs) {
        if (!Object.hasOwn(spec.inputs, inp.name))
          fail('type-mismatch', inp.source, `Unknown ${cap.kind} input ${inp.name}.`);
        if (seenIn.has(inp.name))
          fail('ir-shape', inp.source, `Duplicate ${cap.kind} input ${inp.name}.`);
        seenIn.add(inp.name);
        const fn = pureRef(inp.fn, inp.source);
        const expType = spec.inputs[inp.name] === 'optional-text' ? 'text' : spec.inputs[inp.name];
        if (inp.name === 'when' && fn.binding.type !== 'bool')
          fail('type-mismatch', cap.source, 'Rule predicate must return bool.');
        else if (spec.inputs[inp.name] === 'optional-text') {
          const dt = dtOf(fn.binding.type);
          if (dt?.kind !== 'presence' || dt.value !== 'text')
            fail(
              'type-mismatch',
              inp.source,
              `Capability input ${inp.name} requires optional-text.`
            );
        } else if (spec.inputs[inp.name] === 'bool-or-text') {
          if (fn.binding.type !== 'bool' && !isText(fn.binding.type))
            fail(
              'type-mismatch',
              inp.source,
              `Capability input ${inp.name} requires bool or text.`
            );
        } else if (spec.inputs[inp.name] === 'text-list') {
          if (dtOf(fn.binding.type)?.kind !== 'text-list')
            fail('type-mismatch', inp.source, `Capability input ${inp.name} requires text-list.`);
        } else if (
          expType &&
          fn.binding.type !== expType &&
          !(expType === 'text' && isText(fn.binding.type))
        ) {
          fail('type-mismatch', inp.source, `Capability input ${inp.name} type mismatch.`);
        }
      }
      const inputIssue = capabilityInputIssue(cap.kind, seenIn);
      if (inputIssue) shapeFail(inputIssue);
      if (cap.kind === 'file-picker') {
        if (
          cap.meta &&
          'reset' in cap.meta &&
          (typeof cap.meta.reset !== 'string' || !cap.meta.reset.trim())
        )
          shapeFail('Invalid file-picker reset command.');
        const cb = cap.callback ? fns.get(cap.callback) : undefined;
        const rec = dtOf(cb?.params[0]?.type);
        const nf = rec?.kind === 'record' ? rec.fields.find((f) => f.name === 'names') : undefined;
        if (cb && (!nf || dtOf(nf.type)?.kind !== 'text-list'))
          fail('type-mismatch', cap.source, 'Invalid file-picker callback type.');
      }
      if (cap.kind === 'text-control') {
        if (
          cap.meta &&
          'reset' in cap.meta &&
          (typeof cap.meta.reset !== 'string' || !cap.meta.reset.trim())
        )
          shapeFail('Invalid text-control reset command.');
        if (
          cap.mode === 'single' &&
          cap.inputs.some(
            (inp) => inp.name === 'rows' || inp.name === 'cols' || inp.name === 'wrap'
          )
        ) {
          shapeFail('text-control rows, cols, and wrap require multiline mode.');
        }
        if (cap.callback) {
          const cb = fns.get(cap.callback),
            rec = dtOf(cb?.params[0]?.type);
          const selF =
            rec?.kind === 'record' ? rec.fields.find((f) => f.name === 'selection') : undefined;
          if (selF) {
            const selT = dtOf(selF.type);
            if (!selT || selT.kind !== 'tagged' || !selT.cases.some((c) => c.tag === 'none'))
              fail('type-mismatch', cap.source, 'Invalid text-control callback type.');
          }
        }
      }
      if (
        cap.kind === 'image-view' &&
        cap.callback &&
        fns.get(cap.callback)?.params[0]?.type !== 'text'
      ) {
        fail('type-mismatch', cap.source, 'Invalid image-view callback type.');
      }
      if (cap.kind === 'anatomy') {
        const famId = typeof cap.meta?.family === 'string' ? cap.meta.family : undefined;
        const role = typeof cap.meta?.role === 'string' ? cap.meta.role : undefined;
        const fam = famId ? families.get(famId) : undefined;
        const roleSpec = fam && role ? fam.roles.find((r) => r.name === role) : undefined;
        if (!fam || !roleSpec) shapeFail('Anatomy capability requires valid family and role.');
        if (claimedFams.has(famId!)) shapeFail(`Duplicate anatomy claim for ${famId}.`);
        claimedFams.add(famId!);
        for (const st of roleSpec.states) {
          const p = body.projections.find((x) => x.name === st.name);
          if (!p || fns.get(p.fn)?.binding.type !== st.type)
            shapeFail(`Missing role state ${st.name}.`);
        }
        for (const act of roleSpec.actions) {
          const a = body.actions.find((x) => x.name === act.name),
            b = a && fns.get(a.fn);
          if (
            !b ||
            b.params.length !== act.params.length ||
            b.params.some((p, i) => p.type !== act.params[i])
          )
            shapeFail(`Missing role action ${act.name}.`);
        }
        if (
          roleSpec.focusSelf &&
          !body.capabilities.some((c) => c.kind === 'focus' && c.meta?.command === 'focusSelf')
        ) {
          shapeFail('Role requires focusSelf capability.');
        }
        if (Array.isArray(cap.meta?.subscriptions)) {
          for (const sub of cap.meta.subscriptions as {
            role?: unknown;
            fn?: unknown;
            source?: SourceSpan;
          }[]) {
            if (!isObjectRecord(sub)) fail('ir-shape', cap.source, 'Invalid anatomy subscription.');
            const subFn = typeof sub.fn === 'string' ? fns.get(sub.fn) : undefined;
            const p0 = dtOf(subFn?.params[0]?.type);
            if (
              !subFn ||
              subFn.phase !== 'action' ||
              subFn.params.length > 1 ||
              typeof sub.role !== 'string' ||
              !fam.roles.some((r) => r.name === sub.role) ||
              (subFn.params.length === 1 &&
                (p0?.kind !== 'parts' || p0.family !== famId || p0.role !== sub.role))
            ) {
              fail('ir-shape', sub.source ?? cap.source, 'Invalid anatomy subscription.');
            }
          }
        }
      }
      if (cap.kind === 'focus' && cap.meta?.publish !== undefined) {
        if (typeof cap.meta.publish !== 'string')
          shapeFail('Focus publisher requires a behavior id.');
        const pub = actionRef(cap.meta.publish, cap.source);
        if (pub.params.length !== 2)
          fail('wrong-arity', cap.source, 'Focus publisher expects 2 params.');
        if (pub.params.some((parameter) => parameter.type !== 'bool'))
          fail('type-mismatch', cap.source, 'Focus publisher params must be bool.');
        const targets = pub.body
          .filter((s): s is Extract<Stmt, { target: string }> => s.kind === 'set')
          .map((s) => s.target);
        if (targets.some((t) => !states.has(t)))
          fail('unknown-binding', cap.source, 'Focus publisher writes unknown state.');
        if (targets.length === 2 && targets[0] === targets[1])
          fail('illegal-effect', cap.source, 'Focus publisher must write distinct states.');
        privatePublishers.set(cap.meta.publish, { kind: 'focus', source: cap.source });
      }
      if (cap.kind === 'preferences' && cap.meta?.publish !== undefined) {
        if (typeof cap.meta.publish !== 'string')
          shapeFail('Preferences publisher requires a behavior id.');
        const pub = actionRef(cap.meta.publish, cap.source);
        const items = cap.meta.items;
        if (!Array.isArray(items) || !items.length)
          shapeFail('Preferences publisher requires declared preference keys.');
        const keys = new Set<string>();
        for (const item of items) {
          if (!isObjectRecord(item)) shapeFail('Invalid preference entry.');
          if (!PREFERENCE_KEYS.includes(item.key as (typeof PREFERENCE_KEYS)[number]))
            shapeFail(`Unknown preference ${item.key}.`);
          if (keys.has(item.key)) shapeFail(`Duplicate preference ${item.key}.`);
          keys.add(item.key);
        }
        if (pub.params.length !== items.length)
          fail('wrong-arity', cap.source, 'Preferences publisher params must match declared keys.');
        if (pub.params.some((parameter) => parameter.type !== 'text'))
          fail('type-mismatch', cap.source, 'Preferences publisher params must be text.');
        privatePublishers.set(cap.meta.publish, { kind: 'preferences', source: cap.source });
      }
      if (cap.kind === 'window') {
        if (!body.capabilities.some((c) => c.kind === 'scroll'))
          shapeFail('Window capability requires scroll.');
        if (
          body.view.kind === 'element' &&
          body.view.children.length === 1 &&
          body.view.children[0]!.kind === 'slot'
        ) {
          shapeFail('Window capability does not allow slot children.');
        }
        const keysIn = cap.inputs.find((i) => i.name === 'keys'),
          extIn = cap.inputs.find((i) => i.name === 'itemExtent');
        const keysType = keysIn && fns.get(keysIn.fn)?.binding.type;
        if (keysType && keysType !== 'tokens' && dtOf(keysType)?.kind !== 'text-list') {
          fail('type-mismatch', keysIn!.source, 'window.keys requires text-list.');
        }
        if (extIn && fns.get(extIn.fn)!.binding.type !== 'number')
          fail('type-mismatch', extIn.source, 'window.itemExtent requires number.');
      }
    }
    for (const [id, publisher] of privatePublishers) {
      if (
        body.actions.some((action) => action.fn === id) ||
        body.capabilities.some((capability) => capability.callback === id) ||
        body.connections?.some((connection) => connection.fn === id)
      ) {
        fail(
          'illegal-effect',
          publisher.source,
          `${publisher.kind} publisher is a private host entry.`,
          [id]
        );
      }
    }
    const firstPres = body.capabilities.find(
      (c) => CAPABILITY_REGISTRY[c.kind]?.category === 'presentation'
    );
    if (firstPres && body.view.kind === 'slot')
      fail('ir-shape', firstPres.source, 'Presentation capability requires element root.');
    const nodes = [...viewNodes(body.view)];
    const controlIssue = nativeControlIssue(body.capabilities, body.view, nodes);
    if (controlIssue) fail('ir-shape', body.view.source, controlIssue);
    validateBehaviors(ir, body, {
      ...options,
      functions: fns,
      props,
      states,
      domainStates: new Map(domainBindings.map((binding) => [binding.id, binding])),
      captures,
      consumes: ctxs,
      signals: sigs,
      externs,
      families,
      claimedFamilies: claimedFams,
      fail,
      checkType: (type, source) => checkPrior(type, ir.types.length, source),
      checkBinding,
      uniqueBindings,
    });
    if (privatePublishers.size) {
      for (const behavior of body.behaviors) {
        walkStmts(behavior.body, (stmt) => {
          if (stmt.kind !== 'call' || stmt.effect === 'cap') return;
          const publisher = privatePublishers.get(stmt.fn);
          if (publisher) {
            fail(
              'illegal-effect',
              stmt.source,
              `${publisher.kind} publisher is a private host entry.`,
              [stmt.fn]
            );
          }
        });
      }
    }
    // A single dependency does not prove that a selector returns that prop unchanged.
    const projectedValue = (id: string): Expr | undefined => {
      let fn = fns.get(id);
      while (fn && !fn.params.length && fn.body.length === 1) {
        const stmt = fn.body[0]!;
        const value = stmt.kind === 'return' ? stmt.value : undefined;
        if (value?.kind === 'derived') fn = fns.get(value.id);
        else if (value?.kind === 'call' && !value.args.length) fn = fns.get(value.fn);
        else return value;
      }
      return undefined;
    };
    // Geometry selectors and child enum inputs need a finite range for every returned value.
    const choiceKeys = (id: string): ReadonlySet<string> | undefined => {
      function keysOfBehavior(
        fnId: string,
        params: ReadonlyMap<string, ReadonlySet<string>>,
        active: ReadonlySet<string>
      ): ReadonlySet<string> | undefined {
        const fn = fns.get(fnId);
        if (!fn || fn.phase !== 'pure' || active.has(fnId)) return undefined;
        const resultType = dtOf(fn.binding.type);
        if (resultType?.kind === 'text-literal') return new Set([resultType.value]);
        const nextActive = new Set(active).add(fnId);
        const keys = new Set<string>();
        function keysOfStmts(
          stmts: readonly Stmt[],
          locals: ReadonlyMap<string, Expr>
        ): { open: boolean; valid: boolean } {
          let open = true;
          let current = locals;
          for (const stmt of stmts) {
            if (!open) break;
            if (stmt.kind === 'let') {
              current = new Map(current).set(stmt.binding.id, stmt.value);
            } else if (stmt.kind === 'return') {
              const value = stmt.value
                ? keysOfExpr(stmt.value, current, params, nextActive, new Set<string>())
                : undefined;
              if (!value) return { open: false, valid: false };
              for (const key of value) keys.add(key);
              open = false;
            } else if (stmt.kind === 'fail') {
              open = false;
            } else if (stmt.kind === 'if') {
              const thenResult = keysOfStmts(stmt.then, current);
              if (!thenResult.valid) return thenResult;
              const elseResult = keysOfStmts(stmt.else, current);
              if (!elseResult.valid) return elseResult;
              open = thenResult.open || elseResult.open;
            } else if (stmt.kind === 'match') {
              if (!stmt.cases.length) return { open: false, valid: false };
              let anyOpen = false;
              for (const arm of stmt.cases) {
                const armResult = keysOfStmts(arm.body, current);
                if (!armResult.valid) return armResult;
                if (armResult.open) anyOpen = true;
              }
              open = anyOpen;
            } else {
              return { open: false, valid: false };
            }
          }
          return { open, valid: true };
        }
        const result = keysOfStmts(fn.body, new Map<string, Expr>());
        return result.valid && !result.open && keys.size ? keys : undefined;
      }

      function keysOfExpr(
        expr: Expr,
        locals: ReadonlyMap<string, Expr>,
        params: ReadonlyMap<string, ReadonlySet<string>>,
        active: ReadonlySet<string>,
        seenLocals: ReadonlySet<string>
      ): ReadonlySet<string> | undefined {
        if (expr.kind === 'lit')
          return expr.value.kind === 'text' ? new Set([expr.value.value]) : undefined;
        if (expr.kind === 'prop') {
          const prop = props.get(expr.id);
          const type = dtOf(prop?.type);
          if (type?.kind === 'text-literal') return new Set([type.value]);
          return prop?.options ? new Set(prop.options) : undefined;
        }
        if (expr.kind === 'ref') {
          const local = locals.get(expr.id);
          if (local) {
            if (seenLocals.has(expr.id)) return undefined;
            return keysOfExpr(local, locals, params, active, new Set(seenLocals).add(expr.id));
          }
          const param = params.get(expr.id);
          return param ? new Set(param) : undefined;
        }
        if (expr.kind === 'derived')
          return keysOfBehavior(expr.id, new Map<string, ReadonlySet<string>>(), active);
        if (expr.kind === 'call') {
          const callee = fns.get(expr.fn);
          const argKeys = new Map<string, ReadonlySet<string>>();
          if (callee) {
            for (let i = 0; i < callee.params.length && i < expr.args.length; i++) {
              const keys = keysOfExpr(expr.args[i]!, locals, params, active, seenLocals);
              if (keys) argKeys.set(callee.params[i]!.id, keys);
            }
          }
          return keysOfBehavior(expr.fn, argKeys, active);
        }
        if (expr.kind === 'cond') {
          const thenKeys = keysOfExpr(expr.then, locals, params, active, seenLocals);
          if (!thenKeys) return undefined;
          const elseKeys = keysOfExpr(expr.else, locals, params, active, seenLocals);
          if (!elseKeys) return undefined;
          return new Set([...thenKeys, ...elseKeys]);
        }
        return undefined;
      }

      return keysOfBehavior(id, new Map<string, ReadonlySet<string>>(), new Set<string>());
    };
    for (const cap of body.capabilities) {
      if (cap.kind === 'accessible') {
        if (
          cap.meta?.role !== undefined &&
          !(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(cap.meta.role)
        ) {
          fail('ir-shape', cap.source, `Invalid accessible role ${JSON.stringify(cap.meta.role)}.`);
        }
        if (
          cap.inputs.some((inp) => inp.name === 'hidden') &&
          cap.inputs.some((inp) => inp.name === 'treeHidden')
        ) {
          fail(
            'ir-shape',
            cap.source,
            'Accessible capability cannot declare both state("hidden") and tree({ hidden }).'
          );
        }
        for (const inp of cap.inputs) {
          if (inp.name === 'role') {
            if (cap.meta?.role !== undefined) {
              fail(
                'ir-shape',
                inp.source,
                'Accessible capability cannot declare both static and dynamic role.'
              );
            }
            const keys = choiceKeys(inp.fn);
            if (keys) {
              for (const value of keys) {
                if (
                  value !== '' &&
                  !(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(value)
                ) {
                  fail(
                    'type-mismatch',
                    inp.source,
                    `Accessible role received invalid value ${JSON.stringify(value)}.`
                  );
                }
              }
            }
            continue;
          }
          if (!Object.hasOwn(AUTHORING_ACCESSIBLE_STATE_SPECS, inp.name)) continue;
          const spec =
            AUTHORING_ACCESSIBLE_STATE_SPECS[
              inp.name as keyof typeof AUTHORING_ACCESSIBLE_STATE_SPECS
            ];
          if (spec.kind !== 'enum' && spec.kind !== 'bool-or-enum') continue;
          const fn = fns.get(inp.fn);
          if (!fn || fn.binding.type === 'bool') continue;
          const keys = choiceKeys(inp.fn);
          if (keys) {
            for (const value of keys) {
              if (
                !(inp.name === 'orientation' && value === '') &&
                !(spec.values as readonly string[]).includes(value)
              ) {
                fail(
                  'type-mismatch',
                  inp.source,
                  `Accessible state ${inp.name} received invalid enum value ${JSON.stringify(value)}.`
                );
              }
            }
          }
        }
      }
      if (cap.kind === 'control-label') {
        if (cap.inputs.length > 0 && cap.meta?.kind !== 'label') {
          fail('ir-shape', cap.source, 'Control label inputs require kind=label.');
        }
        if (cap.inputs.some((inp) => inp.name === 'naming') && cap.meta?.naming !== undefined) {
          fail(
            'ir-shape',
            cap.source,
            'Control label cannot declare both static and dynamic naming.'
          );
        }
        if (
          cap.inputs.some((inp) => inp.name === 'activation') &&
          cap.meta?.activation !== undefined
        ) {
          fail(
            'ir-shape',
            cap.source,
            'Control label cannot declare both static and dynamic activation.'
          );
        }
      }
      if (CAPABILITY_REGISTRY[cap.kind]?.category !== 'native') continue;
      for (const inp of cap.inputs) {
        const value = projectedValue(inp.fn);
        if (value?.kind === 'prop') controlledProps.add(value.id);
      }
    }
    for (const prop of body.props) {
      if (prop.controlMode === 'dynamic' && !controlledProps.has(prop.id)) {
        fail(
          'ir-shape',
          prop.source,
          `Dynamic prop ${prop.name} must be bound by expose.controlled.`
        );
      }
    }
    for (const task of body.tasks) {
      if (!['latest', 'parallel', 'serial'].includes(task.policy))
        fail('ir-shape', task.source, `Invalid task policy ${task.policy}.`);
      const tf = fns.get(task.fn);
      if (!tf || tf.phase !== 'task')
        fail('unknown-binding', task.source, `Invalid task behavior ${task.fn}.`);
    }
    const bodySource = sourceSpanOf(Reflect.get(body, 'source'));
    if (!['element', 'svg', 'slot'].includes(body.view.kind))
      fail('ir-shape', body.view.source ?? bodySource, 'Invalid root view kind.');
    let slots = 0;
    for (const node of nodes) {
      const nodeSource = node.source ?? bodySource;
      if (!['element', 'text', 'slot', 'child', 'svg', 'geometry-choice'].includes(node.kind))
        fail('ir-shape', nodeSource, `Unknown view node ${displayKind(node.kind)}.`);
      if (node.kind === 'element') {
        if (!HTML_TAGS.includes(node.tag))
          fail('ir-shape', nodeSource, `Invalid element tag ${node.tag}.`);
        if (node.style) pureRef(node.style, nodeSource, 'tokens');
        if (node.disabled) pureRef(node.disabled, nodeSource, 'bool');
        if (node.tabIndex) pureRef(node.tabIndex, nodeSource, 'number');
        if (node.activate) actionRef(node.activate, nodeSource, true);
      }
      if (node.kind === 'text') {
        if (typeof node.value !== 'string')
          fail('ir-shape', nodeSource, 'Text view requires a string value.');
        pureRef(node.value, nodeSource, 'text');
      }
      if (node.kind === 'child') {
        const child =
          bodies.find((component) => component.id === node.component) ??
          fail('unknown-binding', nodeSource, `Unknown component ${node.component}.`);
        pureRef(node.key, nodeSource, 'text');
        const seen = new Set<string>();
        for (const input of node.props) {
          const inputSource = input.source ?? nodeSource;
          const prop =
            child.props.find((prop) => prop.name === input.name) ??
            fail('unknown-binding', inputSource, `Unknown child prop ${input.name}.`);
          if (seen.has(input.name))
            fail('ir-shape', inputSource, `Duplicate child prop ${input.name}.`);
          seen.add(input.name);
          pureRef(input.fn, inputSource, prop.type);
          const allowed = prop.options;
          if (Array.isArray(allowed)) {
            const values = choiceKeys(input.fn);
            if (!values?.size || [...values].some((value) => !allowed.includes(value)))
              fail(
                'type-mismatch',
                inputSource,
                `Child prop ${input.name} must stay within its declared enum options.`
              );
          }
        }
      }
      if (node.kind === 'slot' && ++slots > 1) fail('ir-shape', nodeSource, 'Duplicate slot node.');
      if (node.kind === 'svg') {
        if (!isSvgTag(node.tag)) fail('ir-shape', nodeSource, `Invalid SVG tag ${node.tag}.`);
        if (node.tag !== 'svg' && node.tag !== 'g' && node.children.length > 0)
          fail('ir-shape', nodeSource, `SVG ${node.tag} cannot have children.`);
        const children: readonly unknown[] = node.children;
        for (const child of children) {
          const kind =
            child !== null && typeof child === 'object' ? Reflect.get(child, 'kind') : undefined;
          if (kind === 'svg' || kind === 'geometry-choice') continue;
          const childSource =
            child !== null && typeof child === 'object'
              ? sourceSpanOf(Reflect.get(child, 'source'))
              : undefined;
          fail('ir-shape', childSource ?? nodeSource, `Invalid SVG child ${displayKind(kind)}.`);
        }
        if (node.tag !== 'svg')
          for (const req of SVG_REQUIRED[node.tag])
            if (!node.attributes.some((a) => a.name === req))
              fail('ir-shape', nodeSource, `SVG ${node.tag} requires ${req}.`);
        for (const attr of node.attributes) {
          const attrSource = attr.source ?? nodeSource;
          const fn = pureRef(attr.fn, attrSource);
          if (
            !isSvgAttribute(node.tag, attr.name, isText(fn.binding.type) ? 'text' : fn.binding.type)
          )
            fail('type-mismatch', attrSource, `Invalid SVG attr ${attr.name}.`);
        }
      }
      if (node.kind === 'geometry-choice') {
        const keys = node.cases.map((c) => c.key);
        if (!keys.length || new Set(keys).size !== keys.length)
          fail('ir-shape', nodeSource, 'Duplicate or empty geometry choice case.');
        pureRef(node.selector, nodeSource, 'text');
        const options = choiceKeys(node.selector);
        if (!options || keys.length !== options.size || keys.some((key) => !options.has(key))) {
          fail('ir-shape', nodeSource, 'Geometry choice cases do not match selector values.');
        }
      }
    }

    // Every await was checked above. Only the first path to each external binding is needed.
    if (reached.size === externalCount) continue;
    walkReachable(body, (stmt, callPath) => {
      if (stmt.kind !== 'await') return;
      const ext =
        externs.get(stmt.extern) ??
        reject('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
      if (!ext.intrinsic && !reached.has(stmt.extern)) {
        reached.set(stmt.extern, {
          extern: ext,
          source: stmt.source,
          callPath: [...callPath, stmt.extern],
        });
      }
    });
  }
  return [...reached.values()];
}
