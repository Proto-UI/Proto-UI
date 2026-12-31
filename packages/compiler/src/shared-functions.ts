/**
 * Cross-component sharing of pure derived functions. Candidates are self-contained
 * pure functions whose structure, captured binding names/types, parameter types, and
 * return type match across components; callers import them from one shared module.
 */
import { NameAllocator } from './emit/names.ts';
import {
  lookupDataType,
  trivialPureValue,
  type Behavior,
  type Binding,
  type ComponentIR,
  type DataType,
  type Expr,
  type LiteralValue,
  type ProtoTarget,
  type Stmt,
  type ValueType,
} from './ir.ts';
import { analyzeComponent, type BodyAnalysis, type LoweredUnit } from './middle.ts';

/** Module specifier and exported name of one shared pure function. */
export interface SharedFunctionImport {
  readonly specifier: string;
  readonly exportName: string;
}

type SharedKey = string | readonly string[];
export type SharedFunctions = ReadonlyMap<SharedKey, SharedFunctionImport>;

export type SharedPureModuleItem =
  | { readonly exportName: string; readonly options: readonly string[] }
  | SharedBehavior;

interface SharedBehavior {
  readonly exportName: string;
  readonly ir: ComponentIR;
  readonly unit: LoweredUnit;
  readonly info: BodyAnalysis;
  readonly fn: Behavior;
  readonly captured: readonly Binding[];
}

/** Cross-component plan: local behavior ids mapped to export names plus one item per group. */
export interface SharedPureFunctionPlan {
  readonly components: readonly ReadonlyMap<SharedKey, string>[];
  readonly moduleItems: readonly SharedPureModuleItem[];
}

const UNSUPPORTED = Symbol('unsupported-shared-pure-function');
const unsupported = (): never => {
  throw UNSUPPORTED;
};

/** Structural type key independent of component-local `data:N` numbering. */
function canonicalTypeKey(types: readonly DataType[], type: ValueType): string {
  const valueKey = (inner: ValueType, path: ReadonlySet<ValueType>): string => {
    const data = lookupDataType(types, inner);
    if (!data) return JSON.stringify(inner);
    if (data.kind === 'part' || data.kind === 'parts')
      return `${data.kind}(${JSON.stringify(data.family)},${JSON.stringify(data.role)})`;
    if (path.has(inner)) return 'recursive';
    const next = new Set(path).add(inner);
    switch (data.kind) {
      case 'admission':
        return `admission(${data.shape})`;
      case 'text-list':
      case 'number-list':
        return data.kind;
      case 'dynamic':
        return `dynamic(${JSON.stringify(data.shape)})`;
      case 'open-record':
      case 'optional':
      case 'nullable':
      case 'presence':
        return `${data.kind}(${valueKey(data.value, next)})`;
      case 'record':
        return `record({${data.fields
          .map(
            (field) =>
              `${JSON.stringify(field.name)}${field.optional ? '?' : ''}:${valueKey(field.type, next)}`
          )
          .join(',')}})`;
      case 'text-literal':
        return `text-literal(${JSON.stringify(data.value)})`;
      case 'tagged':
        return `tagged(${JSON.stringify(data.discriminant)}){${data.cases
          .map((arm) => `${JSON.stringify(arm.tag)}:${valueKey(arm.payload, next)}`)
          .join(',')}}`;
    }
  };
  return valueKey(type, new Set());
}

function optionalTypeKey(types: readonly DataType[], type: ValueType | undefined): string {
  return type === undefined ? '' : canonicalTypeKey(types, type);
}

/** Body bindings readable by a behavior (props, fields, context reads), matching `captured`. */
function readableBindings(body: {
  readonly props: readonly Binding[];
  readonly fields: readonly { readonly binding: Binding }[];
  readonly consumes: readonly { readonly binding: Binding }[];
}): readonly Binding[] {
  return [
    ...body.props,
    ...body.fields.map((field) => field.binding),
    ...body.consumes.map((item) => item.binding),
  ];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Captured parameter order shared by the hoisted declaration and every importing call site. */
export function canonicalCapturedBindings(
  types: readonly DataType[],
  bindings: readonly Binding[],
  reads: ReadonlySet<string>
): readonly Binding[] {
  return bindings
    .map((binding, index) => ({ binding, index, key: canonicalTypeKey(types, binding.type) }))
    .filter(({ binding }) => reads.has(binding.id))
    .sort(
      (left, right) =>
        compareText(left.binding.name, right.binding.name) ||
        compareText(left.key, right.key) ||
        left.index - right.index
    )
    .map(({ binding }) => binding);
}

function literalKey(value: LiteralValue): string {
  switch (value.kind) {
    case 'unit':
      return 'unit';
    case 'bool':
      return `bool:${value.value}`;
    case 'number':
      return `number:${value.bits}`;
    case 'text':
      return `text:${JSON.stringify(value.value)}`;
    case 'tokens':
      return `tokens:${JSON.stringify(value.values)}`;
    case 'texts':
      return `texts:${JSON.stringify(value.values)}`;
    case 'numbers':
      return `numbers:${JSON.stringify(value.values)}`;
  }
}

function pureBodyKey(
  types: readonly DataType[],
  expressionTypes: ReadonlyMap<Expr, ValueType>,
  fn: Behavior,
  env: Map<string, string>,
  captured: readonly Binding[]
): string {
  const exprKey = (expr: Expr, locals: Map<string, string>): string => {
    const resultType = optionalTypeKey(types, expressionTypes.get(expr));
    switch (expr.kind) {
      case 'lit':
        return `lit(${literalKey(expr.value)})`;
      case 'ref': {
        const local = locals.get(expr.id);
        if (local === undefined) unsupported();
        return `ref(${local},${resultType})`;
      }
      case 'prop':
      case 'state':
      case 'capture':
      case 'context': {
        const slot = env.get(expr.id);
        if (slot === undefined) unsupported();
        return `env(${slot},${resultType})`;
      }
      case 'bin':
        return `bin(${expr.op},${optionalTypeKey(types, expr.operandType)},${resultType},${exprKey(
          expr.left,
          locals
        )},${exprKey(expr.right, locals)})`;
      case 'unary':
        return `unary(${expr.op},${resultType},${exprKey(expr.value, locals)})`;
      case 'field':
        return `field(${JSON.stringify(expr.field)},${resultType},${exprKey(expr.value, locals)})`;
      case 'tag':
        return `tag(${JSON.stringify(expr.discriminant ?? 'kind')},${exprKey(expr.value, locals)})`;
      case 'hasValue':
        return `hasValue(${exprKey(expr.value, locals)})`;
      case 'cond':
        return `cond(${exprKey(expr.test, locals)},${exprKey(expr.then, locals)},${exprKey(
          expr.else,
          locals
        )})`;
      case 'record':
        return `record(${canonicalTypeKey(types, expr.type)},${expr.fields
          .map((field) => `${JSON.stringify(field.name)}=${exprKey(field.value, locals)}`)
          .join(',')})`;
      case 'tagged':
        return `tagged(${canonicalTypeKey(types, expr.type)},${JSON.stringify(
          expr.tag
        )},${exprKey(expr.payload, locals)})`;
      case 'list':
        return `list(${optionalTypeKey(types, expr.type)},${expr.items
          .map((item) => exprKey(item, locals))
          .join(',')})`;
      default:
        return unsupported();
    }
  };
  const letSeq = { next: 0 };
  const stmtsKey = (list: readonly Stmt[], outerLocals: ReadonlyMap<string, string>): string => {
    const locals = new Map(outerLocals);
    return list
      .map((stmt) => {
        switch (stmt.kind) {
          case 'let': {
            const value = exprKey(stmt.value, locals);
            const slot = `l${letSeq.next++}`;
            locals.set(stmt.binding.id, slot);
            return `let(${slot},${canonicalTypeKey(types, stmt.binding.type)},${value})`;
          }
          case 'if': {
            const test = exprKey(stmt.test, locals);
            const thenKey = stmtsKey(stmt.then, locals);
            const elseKey = stmtsKey(stmt.else, locals);
            return `if(${test},${thenKey},${elseKey})`;
          }
          case 'return':
            return `return(${stmt.value ? exprKey(stmt.value, locals) : ''})`;
          default:
            return unsupported();
        }
      })
      .join(';');
  };
  return JSON.stringify({
    c: captured.map((binding) => [binding.name, canonicalTypeKey(types, binding.type)]),
    params: fn.params.map((param) => canonicalTypeKey(types, param.type)),
    returns: canonicalTypeKey(types, fn.binding.type),
    body: stmtsKey(fn.body, new Map(fn.params.map((param, index) => [param.id, `p${index}`]))),
  });
}

/**
 * Structure key of a self-contained pure function, or `undefined` when it cannot be hoisted
 * (reaches host effects, calls another non-inlined behavior, uses anatomy, or reads non-canonical state).
 */
export function pureFunctionShape(
  ir: ComponentIR,
  unit: LoweredUnit,
  info: BodyAnalysis,
  fn: Behavior
): { readonly key: string; readonly captured: readonly Binding[] } | undefined {
  const id = fn.binding.id;
  if (
    fn.phase !== 'pure' ||
    !info.reachedBehaviors.has(id) ||
    info.inlinedPureBehaviors.has(id) ||
    trivialPureValue(fn)
  )
    return undefined;
  const facts = info.behaviors.get(id);
  if (
    !facts ||
    facts.hasEffects ||
    facts.mayFail ||
    facts.calls.size > 0 ||
    facts.capOps.size > 0 ||
    facts.emits.size > 0 ||
    facts.starts.size > 0 ||
    facts.cancels.size > 0 ||
    facts.awaits.size > 0
  )
    return undefined;
  const captured = canonicalCapturedBindings(ir.types, readableBindings(ir), facts.reads);
  try {
    const env = new Map(captured.map((binding, index) => [binding.id, `c${index}`]));
    return {
      key: pureBodyKey(ir.types, unit.expressionTypes, fn, env, captured),
      captured,
    };
  } catch (error) {
    if (error === UNSUPPORTED) return undefined;
    throw error;
  }
}

/**
 * Find pure functions with the same structure across at least `minUsers` distinct components.
 * Deterministic for a given component list: groups and export names are ordered canonically.
 */
export function planSharedPureFunctions(
  irs: readonly ComponentIR[],
  target: ProtoTarget,
  options: { readonly minUsers?: number } = {}
): SharedPureFunctionPlan {
  const minUsers = Math.max(2, options.minUsers ?? 2);
  interface Candidate {
    readonly componentIndex: number;
    readonly ir: ComponentIR;
    readonly unit: LoweredUnit;
    readonly info: BodyAnalysis;
    readonly fn: Behavior;
    readonly captured: readonly Binding[];
    readonly key: string;
  }
  const groups = new Map<string, Candidate[]>();
  type EnumUse = { componentIndex: number; options: readonly string[] };
  const enums = new Map<string, EnumUse[]>();
  irs.forEach((ir, componentIndex) => {
    const unit = analyzeComponent(ir, target, () => {});
    for (const { options } of unit.ir.props) {
      if (!options) continue;
      const key = JSON.stringify(options);
      const uses = enums.get(key) ?? [];
      uses.push({ componentIndex, options });
      enums.set(key, uses);
    }
    const info = unit.bodies.get(ir.id)!;
    for (const fn of ir.behaviors) {
      const shape = pureFunctionShape(ir, unit, info, fn);
      if (!shape) continue;
      const candidate: Candidate = {
        componentIndex,
        ir,
        unit,
        info,
        fn,
        captured: shape.captured,
        key: shape.key,
      };
      const list = groups.get(shape.key) ?? [];
      list.push(candidate);
      groups.set(shape.key, list);
    }
  });

  const selected = [...groups.values()]
    .filter((list) => new Set(list.map((item) => item.componentIndex)).size >= minUsers)
    .sort((left, right) => compareText(left[0]!.key, right[0]!.key));

  const exportNames = new NameAllocator();
  const byComponent = irs.map(() => new Map<SharedKey, string>());
  const moduleItems: SharedPureModuleItem[] = [];
  const allocated = selected.map((list) => {
    const first = list[0]!;
    const base = first.fn.binding.name.replace(/[^A-Za-z0-9_$]+/g, '_') || '_pure';
    return { list, first, exportName: exportNames.take(base) };
  });
  allocated.sort((left, right) => compareText(left.exportName, right.exportName));

  for (const { list, first, exportName } of allocated) {
    moduleItems.push({
      exportName,
      ir: first.ir,
      unit: first.unit,
      info: first.info,
      fn: first.fn,
      captured: first.captured,
    });
    for (const candidate of list)
      byComponent[candidate.componentIndex]!.set(candidate.fn.binding.id, exportName);
  }
  for (const key of [...enums.keys()].sort()) {
    const uses = enums.get(key)!;
    const users = new Set(uses.map((use) => use.componentIndex));
    if (users.size < minUsers) continue;
    const inlineTypeAndValue = 2 * uses.length * key.length;
    const frozenDeclaration = 50 + key.length;
    const typeQueriesAndReferences = 32 * uses.length;
    let imports = 0;
    for (const index of users) imports += byComponent[index]!.size ? 10 : 50;
    if (inlineTypeAndValue <= frozenDeclaration + typeQueriesAndReferences + imports) continue;
    const exportName = exportNames.take('$options');
    moduleItems.push({ exportName, options: uses[0]!.options });
    for (const use of uses) byComponent[use.componentIndex]!.set(use.options, exportName);
  }
  return { components: byComponent, moduleItems };
}

/** Convert planner export-name mappings into emitter `SharedFunctions` for one module specifier. */
export function sharedFunctionsForModule(
  exportNames: ReadonlyMap<SharedKey, string>,
  specifier: string
): SharedFunctions {
  return new Map(
    [...exportNames].map(([behaviorId, exportName]) => [
      behaviorId,
      { specifier, exportName } satisfies SharedFunctionImport,
    ])
  );
}
