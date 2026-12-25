/** Narrowing tag environments, context forks and branch-exit merges for Rust flow. */
import { statementsTerminate } from '../../middle/body-facts.ts';
import type { Expr as IrExpr, Stmt as IrStmt, ValueType } from '../../ir.ts';
import type { FlowBranch } from '../flow.ts';
import type { Expr, Stmt } from '../rust-ast.ts';
import type { NarrowedTags, RustEnv, RustExprs, RustPath } from '../rust-expr.ts';
import type { RustTypes } from '../rust-data.ts';
import type { RustFlowContext } from './types.ts';

export function createFlowNarrowing(types: RustTypes, x: RustExprs) {
  const declaredTags = (type: ValueType): readonly string[] => {
    const dt = types.data(type);
    return dt?.kind === 'presence'
      ? ['omitted', 'present']
      : dt?.kind === 'tagged'
        ? dt.cases.map((c) => c.tag)
        : [];
  };
  const fork = (
    ctx: RustFlowContext,
    out: Stmt[],
    extra: Partial<RustFlowContext> = {}
  ): RustFlowContext => ({
    ...ctx,
    out,
    locals: new Map(ctx.locals),
    tags: new Map<string, NarrowedTags>(ctx.tags),
    discriminants: new Map<string, RustPath>(ctx.discriminants),
    slots: new Map(ctx.slots),
    ...extra,
  });
  const setPathTags = (
    ctx: RustFlowContext,
    target: RustPath,
    tags: ReadonlySet<string>,
    payload?: Expr
  ): void => {
    const tagsMap = ctx.tags as Map<string, NarrowedTags>;
    const prev = tagsMap.get(target.key);
    const only = tags.size === 1 ? [...tags][0] : undefined;
    const kept =
      only !== undefined
        ? (payload ??
          (prev?.payload && prev.tags.size === 1 && prev.tags.has(only) ? prev.payload : undefined))
        : undefined;
    tagsMap.set(target.key, kept ? { path: target, tags, payload: kept } : { path: target, tags });
  };
  const mergeLive = (ctx: RustFlowContext, live: readonly RustFlowContext[]): void => {
    const keys = new Set<string>([
      ...(ctx.tags?.keys() ?? []),
      ...live.flatMap((b) => [...(b.tags?.keys() ?? [])]),
    ]);
    const outTags = ctx.tags as Map<string, NarrowedTags>;
    for (const key of keys) {
      const entries = [ctx.tags?.get(key), ...live.map((b) => b.tags?.get(key))].filter(
        (entry): entry is NarrowedTags => entry !== undefined && ctx.locals.has(entry.path.root)
      );
      const first = entries[0];
      if (!first || entries.some((e) => e.path.type !== first.path.type)) {
        outTags.delete(key);
        continue;
      }
      const declared = declaredTags(first.path.type);
      if (!declared.length) continue;
      const union = new Set(live.flatMap((b) => [...(b.tags?.get(key)?.tags ?? declared)]));
      const prev = outTags.get(key);
      const kept =
        union.size === 1 && prev?.payload && prev.tags.size === 1 && prev.tags.has([...union][0]!)
          ? prev.payload
          : undefined;
      outTags.set(
        key,
        kept ? { path: first.path, tags: union, payload: kept } : { path: first.path, tags: union }
      );
    }
  };

  const narrowAfterBranch = (s: FlowBranch, ctx: RustFlowContext): RustEnv['tags'] => {
    const typeOf = (expr: IrExpr) => (expr.kind === 'ref' ? ctx.locals.get(expr.id)?.t : undefined);
    const terminates = (stmts: readonly IrStmt[]) =>
      statementsTerminate(stmts, types.ir.types, typeOf);
    if (s.kind === 'if') {
      const leftEnds = terminates(s.then);
      const rightEnds = terminates(s.else);
      if (leftEnds && !rightEnds) return x.narrow(s.test, false, ctx).tags;
      if (!leftEnds && rightEnds) return x.narrow(s.test, true, ctx).tags;
      return ctx.tags;
    }
    if (s.mode === 'tagged') {
      const target = x.pathOf(s.value, ctx);
      const dt = target ? types.data(target.type) : undefined;
      if (target && dt?.kind === 'tagged') {
        const ended = new Set(s.cases.filter((arm) => terminates(arm.body)).map((arm) => arm.tag));
        const surviving = dt.cases.map((c) => c.tag).filter((tag) => !ended.has(tag));
        if (surviving.length === 1) {
          const tags = new Map<string, NarrowedTags>(ctx.tags);
          tags.set(target.key, { path: target, tags: new Set(surviving) });
          return tags;
        }
      }
    }
    return ctx.tags;
  };

  return { fork, setPathTags, mergeLive, narrowAfterBranch };
}
