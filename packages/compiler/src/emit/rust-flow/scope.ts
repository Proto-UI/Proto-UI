/** Labeled scope block lowering and live-exit tag merging for Rust flow. */
import { withRustOrigin, type Stmt } from '../rust-ast.ts';
import { exprStmt } from './statements.ts';
import type { FlowLoweringDeps, FlowScopeBody, RustFlowContext } from './types.ts';
import type { FlowScope } from '../flow.ts';

export function lowerFlowScope(
  s: FlowScope,
  ctx: RustFlowContext,
  body: FlowScopeBody,
  deps: FlowLoweringDeps
): boolean {
  const { fork, mergeLive, scopeExits } = deps;
  const label = `scope_${++ctx.seq.n}`;
  const out: Stmt[] = [];
  const exits: RustFlowContext[] = [];
  scopeExits.set(s.label, exits);
  const inner = fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) });
  let done: boolean;
  try {
    done = body(s.body, inner);
  } finally {
    scopeExits.delete(s.label);
  }
  ctx.out.push(withRustOrigin(exprStmt({ kind: 'block', label, block: { stmts: out } }), s.source));
  const live = [...exits, ...(done ? [] : [inner])];
  if (live.length) mergeLive(ctx, live);
  return !live.length;
}
