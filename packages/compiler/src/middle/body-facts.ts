/** Pure body/IR fact queries shared by middle lowering and target printers. */
import {
  childExprs,
  lookupDataType,
  walkStmts,
  type ChangeObserver,
  type ComponentBody,
  type DataType,
  type Expr,
  type Stmt,
  type ValueType,
} from '../ir.ts';
import type { BodyAnalysis } from '../middle.ts';

export interface ObserverPlan {
  observers: readonly ChangeObserver[];
  reads: ReadonlyMap<string, ReadonlySet<string>>;
  fieldDependencies: ReadonlySet<string>;
  inputDependencies: readonly string[];
}

/** Authoritative control-flow termination check over checked HIR statements. */
export function statementsTerminate(
  stmts: readonly Stmt[],
  types: readonly DataType[],
  typeOf: (expr: Expr) => ValueType | undefined,
  innerScopes: ReadonlySet<string> = new Set()
): boolean {
  for (const s of stmts) {
    if (s.kind === 'return' || s.kind === 'fail') return true;
    if (s.kind === 'exit') return !innerScopes.has(s.label);
    if (s.kind === 'scope') {
      if (statementsTerminate(s.body, types, typeOf, new Set(innerScopes).add(s.label)))
        return true;
    } else if (s.kind === 'if') {
      if (
        statementsTerminate(s.then, types, typeOf, innerScopes) &&
        statementsTerminate(s.else, types, typeOf, innerScopes)
      )
        return true;
    } else if (s.kind === 'match') {
      const valueType = typeOf(s.value);
      const dt = valueType ? lookupDataType(types, valueType) : undefined;
      const total = s.mode === 'presence' ? 2 : dt?.kind === 'tagged' ? dt.cases.length : undefined;
      if (
        total !== undefined &&
        s.cases.length === total &&
        s.cases.every((arm) => statementsTerminate(arm.body, types, typeOf, innerScopes))
      )
        return true;
    }
  }
  return false;
}

export const affectedObservers = (
  plan: ObserverPlan,
  published: readonly string[]
): ChangeObserver[] =>
  plan.observers.flatMap((obs) => {
    const matched = obs.watched.filter((fnId) =>
      published.some((id) => plan.reads.get(fnId)?.has(id))
    );
    return matched.length > 0 ? [{ ...obs, watched: matched }] : [];
  });

/** A single nullary button commit needs no native sampling or press phases. */
export function buttonCommit(body: ComponentBody) {
  const connections = body.connections;
  if (connections?.length !== 1 || body.view.kind !== 'element' || body.view.tag !== 'button')
    return;
  const connection = connections[0]!;
  if (
    connection.event === 'press.commit' &&
    !connection.scope &&
    !connection.payload &&
    !connection.response &&
    !body.mounted?.length &&
    !body.updated?.length &&
    !body.unmounted?.length &&
    !body.beforeDispose?.length &&
    !body.tasks.some((task) => task.lifetime === 'view') &&
    body.behaviors.find((fn) => fn.binding.id === connection.fn)?.params.length === 0
  )
    return connection;
}

interface LiveStorageFacts {
  readonly reads: ReadonlySet<string>;
  readonly usedLocals: ReadonlySet<string>;
}

export interface LiveStorageInfo {
  readonly behaviors: ReadonlyMap<string, LiveStorageFacts>;
  readonly reachedBehaviors: ReadonlySet<string>;
}

const PURE_EXPR =
  /^(lit|ref|prop|state|capture|prepared|unary|tag|hasValue|bin|cond|record|tagged|list)$/;
/** Whether nothing notices that a value is not computed: it only reads, and cannot fail. */
const isPure = (expr: Expr): boolean => PURE_EXPR.test(expr.kind) && childExprs(expr).every(isPure);

/** A boolean literal, possibly behind negations, known without flow state. */
export function staticConstBool(expr: Expr): boolean | undefined {
  if (expr.kind === 'lit' && expr.value.kind === 'bool') return expr.value.value;
  if (expr.kind === 'unary' && expr.op === 'not') {
    const inner = staticConstBool(expr.value);
    return inner === undefined ? undefined : !inner;
  }
  if (expr.kind === 'bin' && (expr.op === 'and' || expr.op === 'or')) {
    const left = staticConstBool(expr.left);
    // `and` goes on after true, and `or` after false.
    return left === (expr.op === 'and') ? staticConstBool(expr.right) : left;
  }
  return undefined;
}

/** Walk live expression nodes: a statically constant conditional has one reachable arm. */
function walkLiveExpr(expr: Expr, visit: (node: Expr) => void): void {
  if (expr.kind === 'cond') {
    const known = staticConstBool(expr.test);
    if (known !== undefined) {
      walkLiveExpr(known ? expr.then : expr.else, visit);
      return;
    }
  }
  visit(expr);
  for (const child of childExprs(expr)) walkLiveExpr(child, visit);
}

/**
 * Live fields and per-behavior live locals after eliminating dead stores and locals whose
 * values only feed unread storage. Arms of statically constant conditionals are unreachable.
 */
export function liveStorage(
  body: ComponentBody,
  info: LiveStorageInfo
): {
  readonly liveFields: ReadonlySet<string>;
  readonly liveLocals: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const read = new Set([...info.behaviors.values()].flatMap((f) => [...f.reads]));
  const liveFields = new Set(body.fields.map((f) => f.binding.id).filter((id) => read.has(id)));
  const liveLocals = new Map<string, Set<string>>(
    body.behaviors.map((fn) => [
      fn.binding.id,
      new Set(info.behaviors.get(fn.binding.id)?.usedLocals ?? []),
    ])
  );
  const recordExpr = (
    e: Expr,
    fieldsOut: Set<string>,
    localsOut: Set<string>,
    origLocals: ReadonlySet<string>
  ) => {
    walkLiveExpr(e, (node) => {
      if ((node.kind === 'state' || node.kind === 'capture') && read.has(node.id))
        fieldsOut.add(node.id);
      else if (node.kind === 'ref' && origLocals.has(node.id)) localsOut.add(node.id);
      else if (node.kind === 'prepared' && origLocals.has(node.slot)) localsOut.add(node.slot);
    });
  };
  for (;;) {
    const nextFields = new Set<string>();
    let changed = false;
    for (const fn of body.behaviors) {
      if (!info.reachedBehaviors.has(fn.binding.id)) continue;
      const origLocals = info.behaviors.get(fn.binding.id)?.usedLocals ?? new Set<string>();
      const prevLocals = liveLocals.get(fn.binding.id)!;
      const nextLocals = new Set<string>();
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind === 'set') {
          if (liveFields.has(stmt.target) || !isPure(stmt.value))
            recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'let') {
          if (prevLocals.has(stmt.binding.id) || !isPure(stmt.value))
            recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'if') {
          recordExpr(stmt.test, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'match') {
          recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'return') {
          if (stmt.value) recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'emit') {
          recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'prepare') {
          stmt.values.forEach((v) => recordExpr(v, nextFields, nextLocals, origLocals));
        } else if (stmt.kind === 'call' || stmt.kind === 'await') {
          stmt.args.forEach((a) => recordExpr(a, nextFields, nextLocals, origLocals));
        } else if (stmt.kind === 'commit') {
          for (const effect of stmt.effects) {
            if (effect.guard && origLocals.has(effect.guard)) nextLocals.add(effect.guard);
            if (effect.kind === 'emit')
              recordExpr(effect.value, nextFields, nextLocals, origLocals);
            else if (effect.kind === 'call')
              effect.args.forEach((a) => recordExpr(a, nextFields, nextLocals, origLocals));
          }
        }
      });
      if (nextLocals.size !== prevLocals.size) changed = true;
      liveLocals.set(fn.binding.id, nextLocals);
    }
    if (nextFields.size !== liveFields.size) changed = true;
    liveFields.clear();
    for (const id of nextFields) liveFields.add(id);
    if (!changed) break;
  }
  return { liveFields, liveLocals };
}

/**
 * Whether a last action before the end only changes the part itself, and what observes the change
 * does too. The part is gone then, so nothing can tell whether the action ran.
 */
export function endsUnseen(
  { behaviors, observers }: Pick<BodyAnalysis, 'behaviors' | 'observers'>,
  action: string
): boolean {
  const run = new Set([action]);
  // Set iteration also visits what is added here.
  for (const id of run) {
    const facts = behaviors.get(id);
    // A derived value has no effects.
    if (!facts) continue;
    const { calls, writes, emits, starts, capOps } = facts;
    if (emits.size || starts.size || capOps.size) return false;
    for (const called of calls) run.add(called);
    for (const { fn } of affectedObservers(observers, [...writes])) run.add(fn);
  }
  return true;
}

/** Whether the part, or a native control in it, can hold the focus. */
export const holdsFocus = (body: ComponentBody): boolean =>
  body.capabilities.some(({ kind }) =>
    ['focus', 'focusEntry', 'focusRoving', 'text-control'].includes(kind)
  );
