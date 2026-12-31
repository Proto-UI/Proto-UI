import { walkStmts, type Stmt } from '../ir.ts';

/** What statements may change: the targets they set, or everything where the fields are read again. */
export function writes(stmts: readonly Stmt[]): ReadonlySet<string> | 'everything' {
  const targets = new Set<string>();
  let everything = false;
  walkStmts(stmts, (stmt) => {
    if (stmt.kind === 'set') targets.add(stmt.target);
    // A publication or a wait reads the fields again.
    else if (stmt.kind === 'commit' || stmt.kind === 'await') everything = true;
  });
  return everything ? 'everything' : targets;
}
