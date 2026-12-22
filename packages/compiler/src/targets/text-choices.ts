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
  return (id) => {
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
}
