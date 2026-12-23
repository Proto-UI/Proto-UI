import type { ComponentBody, DataType, Expr, Stmt, ValueType } from '../ir.ts';
import { lookupDataType } from '../ir.ts';

/** The finite set of texts a pure behaviour can return, or `undefined` when it has no known bound. */
export function textChoices(
  types: readonly DataType[],
  body: ComponentBody
): (id: string) => ReadonlySet<string> | undefined {
  const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
  const props = new Map(body.props.map((p) => [p.id, p]));
  const dtOf = (t?: ValueType) => (t ? lookupDataType(types, t) : undefined);
  // A behavior without parameters has one range: validation rejects every cycle through it.
  const ranges = new Map<string, ReadonlySet<string> | undefined>();
  return (id) => {
    function keysOfBehavior(
      fnId: string,
      params: ReadonlyMap<string, ReadonlySet<string>>,
      active: ReadonlySet<string>
    ): ReadonlySet<string> | undefined {
      if (fns.get(fnId)?.params.length) return readRange(fnId, params, active);
      if (!ranges.has(fnId)) ranges.set(fnId, readRange(fnId, params, active));
      return ranges.get(fnId);
    }

    function readRange(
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
      /** Whether the statements can complete; undefined when a value they return is not known. */
      function keysOfStmts(
        stmts: readonly Stmt[],
        locals: ReadonlyMap<string, Expr>
      ): boolean | undefined {
        let current = locals;
        for (const stmt of stmts) {
          if (stmt.kind === 'let') {
            current = new Map(current).set(stmt.binding.id, stmt.value);
          } else if (stmt.kind === 'return') {
            const value =
              stmt.value && keysOfExpr(stmt.value, current, params, nextActive, new Set());
            value?.forEach((key) => keys.add(key));
            return value && false;
          } else if (stmt.kind === 'fail') return false;
          else if (stmt.kind === 'if' || stmt.kind === 'match') {
            const arms =
              stmt.kind === 'if' ? [stmt.then, stmt.else] : stmt.cases.map((arm) => arm.body);
            if (!arms.length) return undefined;
            let completes = false;
            for (const arm of arms) {
              const armCompletes = keysOfStmts(arm, current);
              if (armCompletes === undefined) return undefined;
              completes ||= armCompletes;
            }
            if (!completes) return false;
          } else return undefined;
        }
        return true;
      }
      return keysOfStmts(fn.body, new Map()) === false && keys.size ? keys : undefined;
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
}
