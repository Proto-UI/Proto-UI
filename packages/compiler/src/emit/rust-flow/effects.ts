/** Committed effect delivery, including guarded effect-slot delivery, in Rust flow. */
import type { CommitEffect } from '../../ir.ts';
import { path, withRustOrigin, withRustOriginAll, type Expr, type Stmt } from '../rust-ast.ts';
import { rIdent, rPath } from '../rust-data.ts';
import type { RustExprs } from '../rust-expr.ts';
import type { RustFlowHost } from '../rust-flow.ts';
import { exprStmt } from './statements.ts';
import type { FlowLoweringDeps, RustFlowContext, RustFnInfo } from './types.ts';

export interface EffectDeps {
  host: RustFlowHost;
  x: RustExprs;
  fn: (id: string) => RustFnInfo;
}

/** One committed effect, after its publication; a guarded one only when its slot was filled. */
export function lowerCommitEffect(
  e: CommitEffect,
  ctx: RustFlowContext,
  deps: EffectDeps | FlowLoweringDeps
): Stmt[] {
  const { host, x, fn } = deps;
  const deliver = (effectCtx: RustFlowContext): Stmt[] => {
    if (e.kind === 'emit')
      return [host.emit(e.target, x.own(x.expr(e.value, effectCtx, true), host.typeOf(e.target)))];
    if (e.effect === 'start' && host.startTask) {
      const argStmts: Stmt[] = [];
      const argPaths: Expr[] = e.args.map((arg, i) => {
        const name = `start_arg_${++ctx.seq.n}`;
        argStmts.push({
          kind: 'let',
          pat: rIdent(name),
          init: x.own(x.expr(arg, effectCtx, true), fn(e.fn).params[i]!),
        });
        return rPath(name);
      });
      return [...argStmts, host.startTask(e.fn, argPaths)];
    }
    if (e.effect === 'cancel' && host.cancelTask) return [host.cancelTask(e.fn)];
    if (e.effect === 'cap' && e.cap === 'anatomy' && host.callPart) {
      const [part, action, ...args] = e.args;
      const name = action?.kind === 'lit' && action.value.kind === 'text' ? action.value.value : '';
      return host.callPart(
        x.expr(part!, effectCtx, true),
        e.op!,
        name,
        e.op === 'focusSelf'
          ? []
          : args.map((arg) => (type) => x.own(x.expr(arg, effectCtx, true), type)),
        () => `call_arg_${++ctx.seq.n}`,
        e.op === 'request' ? e.fn : undefined
      );
    }
    if (e.effect === 'cap' && host.capEffect)
      return [
        host.capEffect(
          e.cap ?? '',
          e.op ?? e.fn,
          e.args.map((arg) => x.expr(arg, effectCtx, true).e)
        ),
      ];
    throw new Error(`${e.effect} effects are not admitted to Rust lowering`);
  };
  if (!e.guard) return [...withRustOriginAll(deliver(ctx), e.source)];
  const slot = ctx.slots.get(e.guard)!;
  const held = `prepared_${++ctx.seq.n}`;
  const prepared = new Map(ctx.prepared).set(e.guard, {
    e: rPath(held),
    operands: slot.operands,
  });
  return [
    withRustOrigin(
      exprStmt({
        kind: 'if',
        cond: {
          kind: 'let',
          pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent(held)] },
          expr: { kind: 'method', on: rPath(slot.name), name: 'take', args: [] },
        },
        then: { stmts: [...withRustOriginAll(deliver({ ...ctx, prepared }), e.source)] },
      }),
      e.source
    ),
  ];
}
