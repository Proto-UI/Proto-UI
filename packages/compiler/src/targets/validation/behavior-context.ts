/**
 * Shared validation state, scope refinement, assignability, and lookup helpers
 * for typed Component IR behavior validation.
 */
import {
  lookupDataType,
  type Behavior,
  type Binding,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type Expr,
  type InputBinding,
  type SourceSpan,
  type Stmt,
  type ValueType,
} from '../../ir.ts';
import type { UnitValidationContext } from './types-and-bindings.ts';

export interface BehaviorValidationContext extends Pick<
  UnitValidationContext,
  | 'externs'
  | 'families'
  | 'recordFields'
  | 'partTypes'
  | 'resultTypes'
  | 'checkBinding'
  | 'checkDeclaration'
> {
  expanded?: boolean;
  realized?: boolean;
  expressionTypes?: Map<Expr, ValueType>;
  readonly functions: ReadonlyMap<string, Behavior>;
  readonly props: ReadonlyMap<string, InputBinding>;
  readonly states: ReadonlyMap<string, Binding>;
  /** Validated domain handles are readable until the domain-lowering pass supplies storage. */
  readonly domainStates: ReadonlyMap<string, Binding>;
  readonly captures: ReadonlyMap<string, Binding>;
  readonly consumes: ReadonlyMap<string, Binding>;
  readonly signals: ReadonlyMap<string, Binding>;
  readonly claimedFamilies: ReadonlySet<string>;
  fail(code: string, source: SourceSpan | undefined, detail: string, path?: string[]): never;
  checkType(type: ValueType, source: SourceSpan): void;
}

export interface CheckedPath {
  readonly key: string;
  readonly root: string;
  readonly type: ValueType;
}

export interface BehaviorScope {
  locals: Map<string, ValueType>;
  paths: Map<string, CheckedPath>;
  tags: Map<string, ReadonlySet<string>>;
  discriminants: Map<string, string>;
  preparedSlot?: string;
}

export type EffectScope = 'body' | 'commit-effect';

export interface BehaviorCheckState {
  readonly ir: ComponentIR;
  readonly body: ComponentBody;
  readonly context: BehaviorValidationContext;
  readonly references: WeakMap<Expr, CheckedPath>;
  readonly effectSlots: Map<string, readonly ValueType[]>;
  readonly activeScopes: Map<string, BehaviorScope[]>;
  readonly pureCalls: Map<string, Map<string, SourceSpan>>;
  readonly fail: BehaviorValidationContext['fail'];
  caller: string | undefined;
  /** The behavior being checked. */
  behavior: Behavior;
}

export function createBehaviorCheckState(
  ir: ComponentIR,
  body: ComponentBody,
  context: BehaviorValidationContext,
  initialBehavior: Behavior
): BehaviorCheckState {
  return {
    ir,
    body,
    context,
    references: new WeakMap<Expr, CheckedPath>(),
    effectSlots: new Map<string, readonly ValueType[]>(),
    activeScopes: new Map<string, BehaviorScope[]>(),
    pureCalls: new Map<string, Map<string, SourceSpan>>(),
    fail: context.fail,
    caller: undefined,
    behavior: initialBehavior,
  };
}

export function dataTypeOf(state: BehaviorCheckState, type?: ValueType): DataType | undefined {
  return type ? lookupDataType(state.ir.types, type) : undefined;
}

/** Pure and init behaviors compute a value and nothing else. */
export function isComputesPhase(state: BehaviorCheckState): boolean {
  return state.behavior.phase === 'pure' || state.behavior.phase === 'init';
}

export function isTextType(state: BehaviorCheckState, type: ValueType): boolean {
  return type === 'text' || dataTypeOf(state, type)?.kind === 'text-literal';
}

export function requireEffectful(state: BehaviorCheckState, stmt: Stmt): void {
  if (isComputesPhase(state))
    state.fail(
      'illegal-effect',
      stmt.source,
      `${stmt.kind} is not allowed in ${state.behavior.phase} behavior ${state.behavior.binding.id}.`
    );
}

export function childScope(scope: BehaviorScope): BehaviorScope {
  return {
    locals: new Map(scope.locals),
    paths: new Map(scope.paths),
    tags: new Map(scope.tags),
    discriminants: new Map(scope.discriminants),
    ...(scope.preparedSlot ? { preparedSlot: scope.preparedSlot } : {}),
  };
}

/** Extend the checked local path one field at a time. Quote each segment independently. */
export function referencePath(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType
): CheckedPath | undefined {
  if (value.kind === 'ref') return { key: JSON.stringify(value.id), root: value.id, type };
  if (value.kind !== 'field') return undefined;
  const parent = state.references.get(value.value);
  if (parent)
    return { key: `${parent.key}.${JSON.stringify(value.field)}`, root: parent.root, type };
}

export function declaredTags(
  state: BehaviorCheckState,
  id: string,
  scope: BehaviorScope
): readonly string[] {
  const type = dataTypeOf(state, scope.paths.get(id)?.type);
  return type?.kind === 'presence' || type?.kind === 'nullable'
    ? ['omitted', 'present']
    : type?.kind === 'tagged'
      ? type.cases.map((arm) => arm.tag)
      : [];
}

function refineTag(
  state: BehaviorCheckState,
  scope: BehaviorScope,
  id: string,
  tag: string,
  equals: boolean
): void {
  const possible = scope.tags.get(id) ?? new Set(declaredTags(state, id, scope));
  scope.tags.set(id, new Set([...possible].filter((item) => (item === tag) === equals)));
}

export function testScope(
  state: BehaviorCheckState,
  scope: BehaviorScope,
  test: Expr,
  truth: boolean
): BehaviorScope {
  if (test.kind === 'unary' && test.op === 'not')
    return testScope(state, scope, test.value, !truth);
  if (test.kind === 'bin' && ((test.op === 'and' && truth) || (test.op === 'or' && !truth)))
    return testScope(state, testScope(state, scope, test.left, truth), test.right, truth);
  const refined = childScope(scope);
  const reference = (value: Expr): string | undefined => {
    const path = state.references.get(value);
    if (path) refined.paths.set(path.key, path);
    return path?.key;
  };
  if (test.kind === 'hasValue') {
    const key = reference(test.value);
    if (key) refineTag(state, refined, key, 'present', truth);
  }
  if (test.kind === 'bin') {
    if (test.op === 'eq' || test.op === 'neq') {
      const discriminated = (value: Expr): string | undefined =>
        value.kind === 'tag'
          ? reference(value.value)
          : value.kind === 'ref'
            ? scope.discriminants.get(value.id)
            : undefined;
      const left = discriminated(test.left),
        right = discriminated(test.right);
      const id = left ?? right,
        value = left ? test.right : test.left;
      if (id && value.kind === 'lit' && value.value.kind === 'text')
        refineTag(state, refined, id, value.value.value, test.op === 'eq' ? truth : !truth);
    }
  }
  return refined;
}

/** Continues in `scope` with what every branch that completes agrees on; true when none does. */
export function endsAfter(
  state: BehaviorCheckState,
  scope: BehaviorScope,
  live: readonly BehaviorScope[]
): boolean {
  if (!live.length) return true;
  const paths = new Set(scope.paths.keys());
  for (const branch of live) for (const id of branch.paths.keys()) paths.add(id);
  for (const id of paths) {
    // Scan the parent, then the completing branches, without materializing a
    // filtered array of references for every path. The first in-scope path
    // and any disagreement in its type determine the same refinement.
    let reference = scope.paths.get(id);
    if (reference && !scope.locals.has(reference.root)) reference = undefined;
    let conflicting = false;
    for (const branch of live) {
      const item = branch.paths.get(id);
      if (!item || !scope.locals.has(item.root)) continue;
      if (reference && item.type !== reference.type) {
        conflicting = true;
        break;
      }
      reference ??= item;
    }
    if (!reference || conflicting) {
      scope.tags.delete(id);
      continue;
    }
    scope.paths.set(id, reference);
    const declared = declaredTags(state, id, scope);
    if (!declared.length) continue;
    const union = new Set<string>();
    for (const branch of live) for (const tag of branch.tags.get(id) ?? declared) union.add(tag);
    scope.tags.set(id, union);
  }
  return false;
}

export function requireFn(state: BehaviorCheckState, id: string, src: SourceSpan): Behavior {
  return (
    state.context.functions.get(id) ?? state.fail('unknown-binding', src, `Unknown behavior ${id}.`)
  );
}

export function recordPureCall(state: BehaviorCheckState, id: string, source: SourceSpan): void {
  if (state.caller === undefined) return;
  let calls = state.pureCalls.get(state.caller);
  if (!calls) state.pureCalls.set(state.caller, (calls = new Map()));
  if (!calls.has(id)) calls.set(id, source);
}

function isAssignable(
  state: BehaviorCheckState,
  value: Expr,
  actual: ValueType,
  expected: ValueType
): boolean {
  if (actual === expected || (expected === 'text' && isTextType(state, actual))) return true;
  const literal = dataTypeOf(state, expected);
  if (literal?.kind === 'nullable') return isAssignable(state, value, actual, literal.value);
  if (literal?.kind === 'text-literal') {
    if (value.kind === 'lit' && value.value.kind === 'text')
      return value.value.value === literal.value;
    if (value.kind === 'cond')
      return (
        isAssignable(state, value.then, actual, expected) &&
        isAssignable(state, value.else, actual, expected)
      );
  }
  return false;
}

export function requireAssignable(
  state: BehaviorCheckState,
  value: Expr,
  actual: ValueType,
  expected: ValueType,
  src: SourceSpan,
  detail: string
): void {
  if (!isAssignable(state, value, actual, expected))
    state.fail('type-mismatch', src, `${detail}: expected ${expected}, received ${actual}.`);
}

export function literalText(
  state: BehaviorCheckState,
  value: Expr | undefined,
  src: SourceSpan
): string {
  if (value?.kind !== 'lit' || value.value.kind !== 'text')
    state.fail('ir-shape', src, 'This operation requires a literal text name.');
  return value.value.value;
}

/** Check the indexed operands lowering consumes, including positions skipped by array methods. */
export function forEachArgument<T>(
  state: BehaviorCheckState,
  args: readonly T[],
  src: SourceSpan,
  visit: (arg: T, index: number) => void
): void {
  for (let i = 0; i < args.length; i++) {
    if (!Object.hasOwn(args, i)) state.fail('ir-shape', src, `Missing argument ${i}.`);
    visit(args[i]!, i);
  }
}

export function checkArity(
  state: BehaviorCheckState,
  actual: number,
  expected: number,
  src: SourceSpan,
  name: string
): void {
  if (actual !== expected)
    state.fail('wrong-arity', src, `${name} expects ${expected} arguments, received ${actual}.`);
}

/** The reference to the data type of `kind` that `matches`. */
export function typeOfData<K extends DataType['kind']>(
  state: BehaviorCheckState,
  kind: K,
  source: SourceSpan,
  matches: (type: DataType & { kind: K }) => boolean = () => true
): ValueType {
  const index = state.ir.types.findIndex(
    (type) => type.kind === kind && matches(type as DataType & { kind: K })
  );
  return index < 0
    ? state.fail('ir-shape', source, `The component declares no matching ${kind} type.`)
    : `data:${index}`;
}

export function roleOf(
  state: BehaviorCheckState,
  { family, role }: { family: string; role: string }
) {
  return state.context.families.get(family)?.roles.find((item) => item.name === role);
}

export function bindLocal(state: BehaviorCheckState, binding: Binding, scope: BehaviorScope): void {
  // let, await and match check the binding before checking its value, then introduce it here.
  if (scope.locals.has(binding.id) || state.effectSlots.has(binding.id))
    state.fail('ir-shape', binding.source, `Duplicate local ${binding.id}.`);
  scope.locals.set(binding.id, binding.type);
}
