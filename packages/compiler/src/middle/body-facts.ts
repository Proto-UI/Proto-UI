/** Pure body/IR fact queries shared by middle lowering and target printers. */
import {
  lookupDataType,
  walkExpr,
  walkStmts,
  type ChangeObserver,
  type ComponentBody,
  type DataType,
  type Expr,
  type Stmt,
  type ValueType,
} from '../ir.ts';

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

/** The local native-button slice only projects one boolean disabled state, not other semantics. */
export function localButtonAccessibility(body: ComponentBody): boolean {
  if (
    body.rootSurface.resolution.kind !== 'declared' ||
    body.rootSurface.resolution.tag !== 'button' ||
    body.rootSurface.contentModel ||
    body.capabilities.length !== 1
  )
    return false;
  const cap = body.capabilities[0]!;
  return (
    cap.kind === 'accessible' &&
    cap.inputs.length === 1 &&
    cap.inputs[0]!.name === 'disabled' &&
    body.behaviors.find((fn) => fn.binding.id === cap.inputs[0]!.fn)?.binding.type === 'bool' &&
    !cap.callback &&
    !cap.mode &&
    !cap.meta &&
    !cap.policies
  );
}

/** A single nullary button commit needs no native sampling or press phases. */
export function buttonCommit(body: ComponentBody) {
  const connections = body.connections;
  if (
    connections?.length !== 1 ||
    body.rootSurface.resolution.kind !== 'declared' ||
    body.rootSurface.resolution.tag !== 'button'
  )
    return;
  const connection = connections[0]!;
  if (
    connection.event === 'press.commit' &&
    !connection.scope &&
    !connection.payload &&
    !connection.response &&
    !body.unmounted?.length &&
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

const PURE_LEAF_EXPR = /^(lit|ref|prop|state|capture|prepared)$/;

/**
 * Live fields and per-behavior live locals after eliminating dead stores and locals whose
 * values only feed unread storage.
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
    walkExpr(e, (node) => {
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
          if (liveFields.has(stmt.target) || !PURE_LEAF_EXPR.test(stmt.value.kind))
            recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'let') {
          if (prevLocals.has(stmt.binding.id) || !PURE_LEAF_EXPR.test(stmt.value.kind))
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
