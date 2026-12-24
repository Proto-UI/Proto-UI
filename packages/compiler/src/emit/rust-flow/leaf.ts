/** Leaf statement lowering (locals, slots, assignments, calls, commits and exits) for Rust flow. */
import type { CommitEffect } from '../../ir.ts';
import { path, withRustOrigin, type Stmt } from '../rust-ast.ts';
import { rCall, rIdent, rPath } from '../rust-data.ts';
import type { RustPath, Val } from '../rust-expr.ts';
import { lowerCommitEffect } from './effects.ts';
import { exprStmt, returnStmt } from './statements.ts';
import type { FlowLeafStmt, FlowLoweringDeps, RustFlowContext } from './types.ts';

export function lowerFlowLeaf(s: FlowLeafStmt, ctx: RustFlowContext, deps: FlowLoweringDeps): void {
  const {
    types,
    x,
    host,
    fn,
    result,
    outcome,
    scopeExits,
    fork,
    rustNumberInvalid,
    rustNumberListInvalid,
  } = deps;
  const effect = (e: CommitEffect, effectCtx: RustFlowContext): Stmt[] =>
    lowerCommitEffect(e, effectCtx, deps);
  const startOut = ctx.out.length;
  const locals = ctx.locals as Map<string, Val>;
  if (s.kind === 'let') {
    const name = `local_${++ctx.seq.n}`;
    const disc = x.discriminant(s.value, ctx);
    const v = x.expr(s.value, ctx, true);
    const init = x.own(v, s.binding.type);
    ctx.out.push({ kind: 'let', pat: rIdent(name), type: types.type(s.binding.type), init });
    locals.set(s.binding.id, { e: rPath(name), t: s.binding.type, owned: true });
    const discs = ctx.discriminants as Map<string, RustPath>;
    if (disc) discs.set(s.binding.id, disc);
    else discs.delete(s.binding.id);
  } else if (s.kind === 'effect-slot') {
    const name = `effect_${++ctx.seq.n}`;
    ctx.slots.set(s.id, { name, operands: s.operands });
    ctx.out.push({
      kind: 'let',
      pat: rIdent(name, true),
      type: {
        kind: 'path',
        path: path('Option', [{ kind: 'tuple', items: s.operands.map((t) => types.type(t)) }]),
      },
      init: rPath('None'),
    });
  } else if (s.kind === 'prepare') {
    const { operands } = ctx.slots.get(s.slot)!;
    const values = s.values.map((v, i) => x.own(x.expr(v, ctx, true), operands[i]!));
    ctx.out.push(
      exprStmt({
        kind: 'binary',
        op: '=',
        left: rPath(ctx.slots.get(s.slot)!.name),
        right: rCall('Some', [{ kind: 'tuple', items: values }]),
      })
    );
  } else if (s.kind === 'exit') {
    scopeExits.get(s.label)?.push(fork(ctx, []));
    ctx.out.push(exprStmt({ kind: 'break', label: ctx.labels.get(s.label)! }));
  } else if (s.kind === 'set') {
    const val = x.own(x.expr(s.value, ctx, true), host.typeOf(s.target));
    const constrained = host.fieldConstraints?.(s.target);
    if (constrained) {
      const tmp = `__pui_checked_${++ctx.seq.n}`;
      ctx.out.push(
        { kind: 'let', pat: rIdent(tmp), type: types.type(host.typeOf(s.target)), init: val },
        exprStmt({
          kind: 'if',
          cond: constrained.isList
            ? rustNumberListInvalid(rPath(tmp), constrained.constraints)
            : rustNumberInvalid(rPath(tmp), constrained.constraints),
          then: {
            stmts: [
              withRustOrigin(
                returnStmt(outcome(ctx.mode, host.failure('constraint-violation', s.source), true)),
                s.source
              ),
            ],
          },
        }),
        exprStmt(host.write(s.target, rPath(tmp)))
      );
    } else {
      ctx.out.push(exprStmt(host.write(s.target, val)));
    }
  } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
    const callee = fn(s.fn);
    if (callee.phase !== 'pure' && callee.phase !== 'init')
      throw new Error('an action invocation reached Rust lowering unresolved');
    ctx.out.push(exprStmt(x.expr({ kind: 'call', fn: s.fn, args: s.args }, ctx).e));
  } else if (s.kind === 'commit') {
    ctx.out.push(
      ...host.commit(
        s.fields,
        s.effects.flatMap((e) => effect(e, ctx))
      )
    );
  } else if (s.kind === 'fail') {
    ctx.out.push(returnStmt(outcome(ctx.mode, host.failure(s.reason, s.source), true)));
  } else if (s.kind === 'return') {
    const value = s.value ? x.own(x.expr(s.value, ctx, true), result) : undefined;
    ctx.out.push(returnStmt(outcome(ctx.mode, value)));
  } else {
    throw new Error(`${s.kind} statements are not admitted to Rust lowering`);
  }
  const leafName =
    s.kind === 'let' ? s.binding.name : s.kind === 'effect-slot' ? s.name : undefined;
  for (let i = startOut; i < ctx.out.length; i++) {
    withRustOrigin(ctx.out[i]!, s.source, leafName);
  }
}
