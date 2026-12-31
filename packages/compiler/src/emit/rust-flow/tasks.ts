/** Task segment context assembly and segment method emission for Rust flow. */
import type { Stmt as IrStmt, ValueType } from '../../ir.ts';
import type { BehaviorFacts } from '../../middle.ts';
import { path, type Block, type Expr, type Stmt } from '../rust-ast.ts';
import type { NarrowedTags, RustEnv, Val } from '../rust-expr.ts';
import { rIdent, rMethod, rPath } from '../rust-data.ts';
import type { FlowMode, RustFlowHost, RustTaskSegment } from '../rust-flow.ts';
import { exprStmt } from './statements.ts';
import type { RustFlowContext, RustTaskCapture } from './types.ts';

export interface TaskSegmentDeps {
  host: RustFlowHost;
  facts: BehaviorFacts;
  failAs: (mode: FlowMode) => (reason: string, source: IrStmt['source']) => Expr;
  foundAs: (mode: FlowMode) => (result: Expr) => Expr;
  finishBlock: (stmts: Stmt[], tail?: Expr) => Block;
}

export function emitTaskSegment(
  name: string,
  captures: readonly RustTaskCapture[],
  awaited: RustTaskSegment['awaited'],
  carryState: boolean,
  inherited: { read: RustEnv['read']; tags?: RustEnv['tags'] },
  emitSegment: (ctx: RustFlowContext) => void,
  deps: TaskSegmentDeps
): void {
  const { host, facts, failAs, foundAs, finishBlock } = deps;
  const task = host.task!;
  const out: Stmt[] = [];
  for (const w of task.writtenFields) {
    out.push(task.initPending(w.index));
    if (carryState) {
      out.push(
        exprStmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('value')] },
            expr: rPath(`write_${w.index}`),
          },
          then: {
            stmts: [exprStmt(rMethod(rPath(`pending_${w.index}`), 'write', [rPath('value')]))],
          },
        })
      );
    }
  }
  const locals = new Map<string, Val>();
  const slots = new Map<string, { name: string; operands: readonly ValueType[] }>();
  captures.forEach((cap, i) => {
    if (cap.kind === 'local')
      locals.set(cap.id, { e: rPath(`cap_${i}`), t: cap.type, owned: true });
    else slots.set(cap.id, { name: `cap_${i}`, operands: cap.operands });
  });
  if (awaited) locals.set(awaited.id, { e: rPath(awaited.name), t: awaited.type, owned: true });
  // Pattern bindings do not cross method boundaries; keep only the narrowed tags for carried roots.
  const tags = new Map<string, NarrowedTags>();
  for (const [key, entry] of inherited.tags ?? []) {
    if (locals.has(entry.path.root)) tags.set(key, { path: entry.path, tags: entry.tags });
  }
  const segCtx: RustFlowContext = {
    locals,
    tags,
    discriminants: new Map(),
    read: inherited.read,
    lastUse: facts.lastUse,
    mode: 'task',
    fail: failAs('task'),
    found: foundAs('task'),
    out,
    seq: { n: 0 },
    labels: new Map(),
    slots,
  };
  emitSegment(segCtx);
  task.addSegment({
    name,
    fnIndex: task.fnIndex,
    captures,
    awaited,
    carryState,
    body: finishBlock(segCtx.out),
  });
}
