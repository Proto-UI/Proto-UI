/** Small Rust statement builders shared by flow lowering helpers. */
import type { Expr, Stmt } from '../rust-ast.ts';

export const exprStmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
export const returnStmt = (value?: Expr): Stmt => exprStmt({ kind: 'return', value });
