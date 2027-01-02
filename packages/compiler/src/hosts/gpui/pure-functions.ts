/**
 * Post-lowering cleanup for pure behavior helpers and pure values in generated GPUI Rust items.
 *
 * Pure behavior helpers (`__pui_fn_N`) take every read as an explicit parameter and cannot write
 * state, publish context, or run effects. This pass therefore drops forwarding wrappers and
 * unreachable helpers, and shares repeated pure expressions that read snapshots or call helpers
 * inside one lexical block.
 */
import {
  copyRustOrigin,
  type Block,
  type Expr,
  type Item,
  type Pat,
  type Stmt,
  type Type,
} from '../../emit/rust-ast.ts';
import { rCall, rMethod, rPath } from '../../emit/rust-data.ts';

type FnItem = Extract<Item, { kind: 'fn' }>;
type Cond = Expr | { kind: 'let'; pat: Pat; expr: Expr };

const COPY_PRIMITIVES = new Set([
  'bool',
  'f64',
  'f32',
  'i32',
  'i64',
  'u32',
  'u64',
  'usize',
  'isize',
]);
const PURE_METHODS = new Set([
  'as_str',
  'as_ref',
  'as_deref',
  'clone',
  'to_string',
  'kind',
  'is_some',
  'is_none',
  'as_some',
  'as_none',
]);
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '^=', '|=', '<<=', '>>=']);

function withOrigin<T extends object>(from: object, to: T): T {
  copyRustOrigin(from, to);
  return to;
}

function helperIndexOfName(name: string): number | undefined {
  const m = /^__pui_fn_(\d+)$/.exec(name);
  return m ? Number(m[1]) : undefined;
}

function helperIndexOfPath(path: { segments: readonly { name: string }[] }): number | undefined {
  const s = path.segments;
  if (s.length === 2 && s[0]!.name === 'Self' && s[1]) return helperIndexOfName(s[1].name);
  return undefined;
}

function isHelperCall(
  e: Expr
): { index: number; call: Extract<Expr, { kind: 'call' }> } | undefined {
  if (e.kind !== 'call' || e.fn.kind !== 'path') return undefined;
  const index = helperIndexOfPath(e.fn.path);
  return index === undefined ? undefined : { index, call: e };
}

function isConstructorPath(path: {
  global?: boolean;
  segments: readonly { name: string }[];
}): boolean {
  if (path.global) return false;
  const segs = path.segments;
  if (segs.length < 2) return false;
  const first = segs[0]!.name;
  const last = segs[segs.length - 1]!.name;
  if (first === 'Self') return false;
  return /^[A-Z]/.test(first) && /^[A-Z]/.test(last);
}

function singleIdent(pat: Pat): string | undefined {
  return pat.kind === 'ident' ? pat.name : undefined;
}

function isCopyType(t: Type | undefined): boolean {
  if (!t) return false;
  if (t.kind === 'tuple') return t.items.length === 0;
  if (t.kind !== 'path') return false;
  const last = t.path.segments[t.path.segments.length - 1];
  return last !== undefined && COPY_PRIMITIVES.has(last.name);
}

// ---------------------------------------------------------------------------
// AST mapping with origin preservation
// ---------------------------------------------------------------------------

function mapBlockChildren(b: Block, f: (e: Expr) => Expr): Block {
  return {
    ...b,
    stmts: b.stmts.map((s): Stmt => {
      if (s.kind === 'let') {
        return withOrigin(s, {
          ...s,
          init: s.init ? f(s.init) : undefined,
          else: s.else ? mapBlockChildren(s.else, f) : undefined,
        });
      }
      if (s.kind === 'expr') return withOrigin(s, { ...s, expr: f(s.expr) });
      return s;
    }),
    tail: b.tail ? f(b.tail) : undefined,
  };
}

function mapCond(e: Cond, f: (e: Expr) => Expr): Cond {
  return e.kind === 'let' ? { ...e, expr: f(e.expr) } : f(e);
}

function mapChildrenExpr(e: Expr, f: (c: Expr) => Expr): Expr {
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
    case 'path':
      return e;
    case 'field':
      return withOrigin(e, { ...e, on: f(e.on) });
    case 'call':
      return withOrigin(e, { ...e, fn: f(e.fn), args: e.args.map(f) });
    case 'method':
      return withOrigin(e, { ...e, on: f(e.on), args: e.args.map(f) });
    case 'unary':
    case 'try':
    case 'await':
    case 'cast':
      return withOrigin(e, { ...e, expr: f(e.expr) } as Expr);
    case 'binary':
      return withOrigin(e, { ...e, left: f(e.left), right: f(e.right) });
    case 'struct':
      return withOrigin(e, {
        ...e,
        fields: e.fields.map((fld) => ({ ...fld, value: fld.value ? f(fld.value) : undefined })),
      });
    case 'tuple':
    case 'array':
      return withOrigin(e, { ...e, items: e.items.map(f) } as Expr);
    case 'match':
      return withOrigin(e, {
        ...e,
        on: f(e.on),
        arms: e.arms.map((a) => ({
          ...a,
          guard: a.guard ? f(a.guard) : undefined,
          body: f(a.body),
        })),
      });
    case 'closure':
      return withOrigin(e, { ...e, body: f(e.body) });
    case 'block':
      return withOrigin(e, { ...e, block: mapBlockChildren(e.block, f) });
    case 'for':
      return withOrigin(e, { ...e, iter: f(e.iter), body: mapBlockChildren(e.body, f) });
    case 'while':
      return withOrigin(e, {
        ...e,
        cond: mapCond(e.cond, f),
        body: mapBlockChildren(e.body, f),
      });
    case 'if':
      return withOrigin(e, {
        ...e,
        cond: mapCond(e.cond, f),
        then: mapBlockChildren(e.then, f),
        else: e.else
          ? 'stmts' in e.else
            ? mapBlockChildren(e.else, f)
            : (f(e.else) as Extract<Expr, { kind: 'if' }>)
          : undefined,
      });
    case 'return':
    case 'break':
      return e.value ? withOrigin(e, { ...e, value: f(e.value) }) : e;
    case 'macro':
      return e;
  }
}

function rewriteExpr(e: Expr, visit: (e: Expr) => Expr): Expr {
  return visit(mapChildrenExpr(e, (c) => rewriteExpr(c, visit)));
}

function rewriteItemsExpr(items: Item[], visit: (e: Expr) => Expr): Item[] {
  const walkItems = (list: Item[]): Item[] =>
    list.map((item): Item => {
      if (item.kind === 'fn' && item.body)
        return { ...item, body: mapBlockChildren(item.body, (e) => rewriteExpr(e, visit)) };
      if (item.kind === 'const' || item.kind === 'static')
        return { ...item, value: rewriteExpr(item.value, visit) };
      if (item.kind === 'impl' || item.kind === 'trait') {
        return { ...item, items: walkItems(item.items) };
      }
      if (item.kind === 'mod' && item.items) return { ...item, items: walkItems(item.items) };
      return item;
    });
  return walkItems(items);
}

// ---------------------------------------------------------------------------
// Purity predicates and dependency roots
// ---------------------------------------------------------------------------

function isPureValueExpr(e: Expr): boolean {
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
    case 'path':
      return true;
    case 'field':
      return isPureValueExpr(e.on);
    case 'unary':
      return e.op === '&' || e.op === '*' || e.op === '!' ? isPureValueExpr(e.expr) : false;
    case 'cast':
      return isPureValueExpr(e.expr);
    case 'binary':
      return !ASSIGN_OPS.has(e.op) && isPureValueExpr(e.left) && isPureValueExpr(e.right);
    case 'tuple':
    case 'array':
      return e.items.every(isPureValueExpr);
    case 'struct':
      return e.fields.every((fld) => !fld.value || isPureValueExpr(fld.value));
    case 'method': {
      const readOnBinding =
        e.name === 'read' &&
        e.on.kind === 'path' &&
        !e.on.path.global &&
        e.on.path.segments.length === 1;
      if (!PURE_METHODS.has(e.name) && !readOnBinding) return false;
      return isPureValueExpr(e.on) && e.args.every(isPureValueExpr);
    }
    case 'call':
      if (isHelperCall(e)) return e.args.every(isPureValueExpr);
      if (e.fn.kind === 'path' && isConstructorPath(e.fn.path))
        return e.args.every(isPureValueExpr);
      return false;
    case 'match':
      return isContextSnapshotMatch(e);
    default:
      return false;
  }
}

/** Context read lowered as `match &...context_N { ... }` producing an owned value. */
function isContextSnapshotMatch(e: Expr): boolean {
  if (e.kind !== 'match') return false;
  let on = e.on;
  if (on.kind === 'unary' && on.op === '&') on = on.expr;
  let name: string | undefined;
  if (on.kind === 'field') name = on.name;
  else if (on.kind === 'path' && on.path.segments.length === 1) name = on.path.segments[0]!.name;
  if (!name || !/^context_\d+$/.test(name)) return false;
  if (e.arms.length !== 2) return false;
  return e.arms.every((a) => !a.guard && isPureValueExpr(a.body));
}

function rootOfPlace(e: Expr): string | undefined {
  if (e.kind === 'path') {
    if (e.path.global) return undefined;
    return e.path.segments[0]?.name;
  }
  if (e.kind === 'field') return rootOfPlace(e.on);
  return undefined;
}

function addReadRoots(e: Expr, roots: Set<string>): void {
  switch (e.kind) {
    case 'path':
      if (!e.path.global && e.path.segments.length >= 1) {
        const first = e.path.segments[0]!.name;
        if (first !== 'Self' && first !== 'self') roots.add(first);
        else if (first === 'self') roots.add('self');
      }
      return;
    case 'field':
      addReadRoots(e.on, roots);
      return;
    case 'call':
      if (isHelperCall(e)) {
        for (const a of e.args) addReadRoots(a, roots);
        return;
      }
      if (e.fn.kind === 'path' && isConstructorPath(e.fn.path)) {
        for (const a of e.args) addReadRoots(a, roots);
        return;
      }
      addReadRoots(e.fn, roots);
      for (const a of e.args) addReadRoots(a, roots);
      return;
    case 'method':
      addReadRoots(e.on, roots);
      for (const a of e.args) addReadRoots(a, roots);
      return;
    case 'unary':
    case 'cast':
    case 'try':
    case 'await':
      addReadRoots(e.expr, roots);
      return;
    case 'binary':
      addReadRoots(e.left, roots);
      addReadRoots(e.right, roots);
      return;
    case 'struct':
      for (const fld of e.fields) if (fld.value) addReadRoots(fld.value, roots);
      return;
    case 'tuple':
    case 'array':
      for (const it of e.items) addReadRoots(it, roots);
      return;
    case 'match':
      if (isContextSnapshotMatch(e)) {
        const root = rootOfPlace(e.on);
        if (root) roots.add(root);
        return;
      }
      addReadRoots(e.on, roots);
      for (const arm of e.arms) {
        if (arm.guard) addReadRoots(arm.guard, roots);
        addReadRoots(arm.body, roots);
      }
      return;
    case 'if':
      if (e.cond.kind === 'let') addReadRoots(e.cond.expr, roots);
      else addReadRoots(e.cond, roots);
      return;
    case 'block':
      for (const s of e.block.stmts) {
        if (s.kind === 'let') {
          if (s.init) addReadRoots(s.init, roots);
        } else if (s.kind === 'expr') addReadRoots(s.expr, roots);
      }
      if (e.block.tail) addReadRoots(e.block.tail, roots);
      return;
    case 'return':
    case 'break':
      if (e.value) addReadRoots(e.value, roots);
      return;
    default:
      return;
  }
}

// ---------------------------------------------------------------------------
// Mutation detection between a hoisted value's definition and its later uses
// ---------------------------------------------------------------------------

function exprMutates(e: Expr, roots: ReadonlySet<string>): boolean {
  if (!roots.size) return false;
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
      return false;
    case 'path':
      return false;
    case 'field':
      return exprMutates(e.on, roots);
    case 'unary':
      if (e.op === '&mut') {
        const root = rootOfPlace(e.expr);
        if (root && roots.has(root)) return true;
      }
      return e.op === '!' || e.op === '&' || e.op === '*' || e.op === '-' || e.op === '&mut'
        ? exprMutates(e.expr, roots)
        : false;
    case 'binary': {
      if (ASSIGN_OPS.has(e.op)) {
        const root = rootOfPlace(e.left);
        if (root && roots.has(root)) return true;
        return exprMutates(e.left, roots) || exprMutates(e.right, roots);
      }
      return exprMutates(e.left, roots) || exprMutates(e.right, roots);
    }
    case 'method': {
      const pure = PURE_METHODS.has(e.name);
      if (!pure) {
        const root = rootOfPlace(e.on);
        if (root && roots.has(root)) return true;
        for (const a of e.args) {
          const ar = rootOfPlace(a);
          if (ar && roots.has(ar)) return true;
        }
      }
      return exprMutates(e.on, roots) || e.args.some((a) => exprMutates(a, roots));
    }
    case 'call': {
      if (isHelperCall(e)) return e.args.some((a) => exprMutates(a, roots));
      if (e.fn.kind === 'path' && isConstructorPath(e.fn.path))
        return e.args.some((a) => exprMutates(a, roots));
      for (const a of e.args) {
        const ar = rootOfPlace(a);
        if ((ar && roots.has(ar)) || exprMutates(a, roots)) return true;
      }
      return e.fn.kind !== 'path' && exprMutates(e.fn, roots);
    }
    case 'struct':
      return e.fields.some((fld) => Boolean(fld.value && exprMutates(fld.value, roots)));
    case 'tuple':
    case 'array':
      return e.items.some((it) => exprMutates(it, roots));
    case 'cast':
    case 'try':
    case 'await':
      return exprMutates(e.expr, roots);
    case 'block':
      return blockMutates(e.block, roots);
    case 'if': {
      const condMutates =
        e.cond.kind === 'let' ? exprMutates(e.cond.expr, roots) : exprMutates(e.cond, roots);
      return (
        condMutates ||
        blockMutates(e.then, roots) ||
        (e.else
          ? 'stmts' in e.else
            ? blockMutates(e.else, roots)
            : exprMutates(e.else, roots)
          : false)
      );
    }
    case 'for':
      return patShadows(e.pat, roots) || exprMutates(e.iter, roots) || blockMutates(e.body, roots);
    case 'while':
      return (
        (e.cond.kind === 'let' ? exprMutates(e.cond.expr, roots) : exprMutates(e.cond, roots)) ||
        blockMutates(e.body, roots)
      );
    case 'match':
      return (
        exprMutates(e.on, roots) ||
        e.arms.some(
          (a) => (a.guard ? exprMutates(a.guard, roots) : false) || exprMutates(a.body, roots)
        )
      );
    case 'closure':
      return exprMutates(e.body, roots);
    case 'return':
    case 'break':
      return e.value ? exprMutates(e.value, roots) : false;
    case 'macro':
      return e.args.some((a) => exprMutates(a, roots));
  }
}

function patternNames(pat: Pat, out: Set<string>): void {
  switch (pat.kind) {
    case 'ident':
      out.add(pat.name);
      return;
    case 'tuple':
      for (const it of pat.items) patternNames(it, out);
      return;
    case 'tupleStruct':
      for (const it of pat.items) patternNames(it, out);
      return;
    case 'struct':
      for (const fld of pat.fields) if (fld.pat) patternNames(fld.pat, out);
      return;
    case 'ref':
      patternNames(pat.pat, out);
      return;
    case 'or':
      for (const alt of pat.alts) patternNames(alt, out);
      return;
    default:
      return;
  }
}

function patShadows(pat: Pat, roots: ReadonlySet<string>): boolean {
  if (!roots.size) return false;
  const names = new Set<string>();
  patternNames(pat, names);
  for (const name of names) if (roots.has(name)) return true;
  return false;
}

function blockMutates(b: Block, roots: ReadonlySet<string>): boolean {
  for (const s of b.stmts) {
    if (s.kind === 'let') {
      if (patShadows(s.pat, roots)) return true;
      if (s.init && exprMutates(s.init, roots)) return true;
      if (s.else && blockMutates(s.else, roots)) return true;
    } else if (s.kind === 'expr') {
      if (exprMutates(s.expr, roots)) return true;
    } else if (s.kind === 'item') {
      if (itemMutates(s.item, roots)) return true;
    }
  }
  return Boolean(b.tail && exprMutates(b.tail, roots));
}

function itemMutates(item: Item, roots: ReadonlySet<string>): boolean {
  if (item.kind === 'const' || item.kind === 'static') return exprMutates(item.value, roots);
  if (item.kind === 'fn' && item.body) return blockMutates(item.body, roots);
  return false;
}

// ---------------------------------------------------------------------------
// Pure helper discovery and alias / reachability pruning
// ---------------------------------------------------------------------------

function findPureHelpers(items: Item[]): Map<number, FnItem> {
  const out = new Map<number, FnItem>();
  const walk = (list: Item[]) => {
    for (const item of list) {
      if (item.kind === 'fn' && item.body && item.vis === undefined) {
        const idx = helperIndexOfName(item.name);
        if (idx !== undefined && !item.generics?.length) out.set(idx, item);
      }
      if (item.kind === 'impl' || item.kind === 'trait') walk(item.items);
      else if (item.kind === 'mod' && item.items) walk(item.items);
    }
  };
  walk(items);
  return out;
}

function mapModuleFnBodies(
  items: Item[],
  f: (body: Block, isPureHelper: boolean) => Block
): Item[] {
  const walkItems = (list: Item[]): Item[] =>
    list.map((item): Item => {
      if (item.kind === 'fn' && item.body) {
        const isHelper = item.vis === undefined && helperIndexOfName(item.name) !== undefined;
        return { ...item, body: f(item.body, isHelper) };
      }
      if (item.kind === 'impl' || item.kind === 'trait') {
        return { ...item, items: walkItems(item.items) };
      }
      if (item.kind === 'mod' && item.items) return { ...item, items: walkItems(item.items) };
      return item;
    });
  return walkItems(items);
}

function collectHelperRefsFromValue(value: unknown, into: Set<number>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const v of value) collectHelperRefsFromValue(v, into);
    return;
  }
  const rec = value as Record<string, unknown>;
  if (rec.kind === 'path' && rec.path && typeof rec.path === 'object') {
    const p = rec.path as { segments?: { name: string }[] };
    if (p.segments) {
      const idx = helperIndexOfPath({ segments: p.segments });
      if (idx !== undefined) into.add(idx);
    }
  }
  for (const v of Object.values(rec)) collectHelperRefsFromValue(v, into);
}

function forwardingTarget(fn: FnItem, helpers: ReadonlyMap<number, FnItem>): number | undefined {
  const body = fn.body;
  if (!body || !body.tail) return undefined;
  let tail: Expr | undefined;
  if (body.stmts.length === 0) {
    tail = body.tail;
  } else if (
    body.stmts.length === 1 &&
    body.stmts[0]!.kind === 'expr' &&
    body.stmts[0]!.expr.kind === 'return' &&
    body.stmts[0]!.expr.value
  ) {
    tail = body.stmts[0]!.expr.value;
  }
  if (!tail || tail.kind !== 'call' || tail.args.length !== fn.params.length) return undefined;
  if (tail.fn.kind !== 'path') return undefined;
  const target = helperIndexOfPath(tail.fn.path);
  if (target === undefined || !helpers.has(target)) return undefined;
  for (let i = 0; i < fn.params.length; i++) {
    const p = fn.params[i]!;
    if (p.kind !== 'param') return undefined;
    const name = singleIdent(p.pat);
    const arg = tail.args[i]!;
    if (!name || arg.kind !== 'path' || arg.path.global) return undefined;
    const seg = arg.path.segments.length === 1 ? arg.path.segments[0] : undefined;
    if (!seg || seg.name !== name || seg.args) return undefined;
  }
  return target;
}

function dropUnreachableHelpers(items: Item[]): Item[] {
  const helpers = findPureHelpers(items);
  if (!helpers.size) return items;
  const reachable = new Set<number>();
  const walkAll = (list: Item[]) => {
    for (const item of list) {
      if (item.kind === 'fn') {
        const idx = item.vis === undefined ? helperIndexOfName(item.name) : undefined;
        if (idx === undefined || !helpers.has(idx))
          collectHelperRefsFromValue(item.body, reachable);
        continue;
      }
      if (item.kind === 'impl' || item.kind === 'trait') walkAll(item.items);
      else if (item.kind === 'mod' && item.items) walkAll(item.items);
      else collectHelperRefsFromValue(item, reachable);
    }
  };
  walkAll(items);
  for (let grew = true; grew; ) {
    grew = false;
    for (const idx of [...reachable]) {
      const fn = helpers.get(idx);
      if (!fn) continue;
      const refs = new Set<number>();
      collectHelperRefsFromValue(fn.body, refs);
      for (const r of refs) {
        if (!reachable.has(r)) {
          reachable.add(r);
          grew = true;
        }
      }
    }
  }
  const filterItems = (list: Item[]): Item[] =>
    list
      .filter((item) => {
        if (item.kind === 'fn' && item.vis === undefined) {
          const idx = helperIndexOfName(item.name);
          if (idx !== undefined && helpers.has(idx) && !reachable.has(idx)) return false;
        }
        return true;
      })
      .map((item): Item => {
        if (item.kind === 'impl' || item.kind === 'trait') {
          return { ...item, items: filterItems(item.items) };
        }
        if (item.kind === 'mod' && item.items) return { ...item, items: filterItems(item.items) };
        return item;
      });
  return filterItems(items);
}

function resolveAliasesAndDropDead(items: Item[]): Item[] {
  const helpers = findPureHelpers(items);
  if (!helpers.size) return items;
  const alias = new Map<number, number>();
  for (const [idx, fn] of helpers) {
    const target = forwardingTarget(fn, helpers);
    if (target !== undefined && target !== idx) alias.set(idx, target);
  }
  if (!alias.size) return dropUnreachableHelpers(items);
  const canonical = (idx: number): number => {
    let cur = idx;
    const seen = new Set<number>();
    while (alias.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = alias.get(cur)!;
    }
    return cur;
  };
  const next = rewriteItemsExpr(items, (e) => {
    if (e.kind !== 'path') return e;
    const idx = helperIndexOfPath(e.path);
    if (idx === undefined || canonical(idx) === idx) return e;
    const replacement = rPath(`Self::__pui_fn_${canonical(idx)}`);
    return withOrigin(e, replacement);
  });
  return dropUnreachableHelpers(next);
}

// ---------------------------------------------------------------------------
// Per-block common-subexpression sharing of pure values
// ---------------------------------------------------------------------------

type Candidate = {
  key: string;
  expr: Expr;
  copy: boolean;
  deps: Set<string>;
};

type Occurrence = Candidate & {
  sites: { expr: Expr; stmtIdx: number; eager: boolean }[];
  firstStmt: number;
  lastStmt: number;
};
type CseEntry = { name: string; copy: boolean };

function stableKey(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec)
    .filter((k) => rec[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableKey(rec[k])}`).join(',')}}`;
}

function fieldPlace(e: Expr): boolean {
  if (e.kind === 'field') return e.on.kind === 'path' || fieldPlace(e.on);
  return false;
}

const BORROW_METHODS = new Set(['as_str', 'as_ref', 'as_deref']);

function candidateFor(e: Expr, helpers: ReadonlyMap<number, FnItem>): Candidate | undefined {
  if (e.kind === 'method' && BORROW_METHODS.has(e.name) && fieldPlace(e.on) && isPureValueExpr(e)) {
    const deps = new Set<string>();
    addReadRoots(e, deps);
    return { key: stableKey(e), expr: e, copy: true, deps };
  }
  if (isContextSnapshotMatch(e)) {
    const deps = new Set<string>();
    const match = e as Extract<Expr, { kind: 'match' }>;
    const target = match.on.kind === 'unary' && match.on.op === '&' ? match.on.expr : match.on;
    const root = rootOfPlace(target);
    if (root) deps.add(root);
    return { key: stableKey(e), expr: e, copy: false, deps };
  }
  const info = isHelperCall(e);
  if (info && helpers.has(info.index) && info.call.args.every(isPureValueExpr)) {
    const def = helpers.get(info.index)!;
    const deps = new Set<string>();
    for (const a of info.call.args) addReadRoots(a, deps);
    return { key: stableKey(e), expr: e, copy: isCopyType(def.ret), deps };
  }
  return undefined;
}

function isEffectFreeSibling(e: Expr): boolean {
  return isPureValueExpr(e);
}

type VisitState = { eager: boolean; safe: boolean };

function scanBlockCandidates(
  b: Block,
  helpers: ReadonlyMap<number, FnItem>,
  add: (c: Candidate, stmtIdx: number, eager: boolean) => void
): void {
  const visit = (e: Expr, stmtIdx: number, st: VisitState): void => {
    if (st.safe) {
      const c = candidateFor(e, helpers);
      if (c) add(c, stmtIdx, st.eager);
    }
    switch (e.kind) {
      case 'bool':
      case 'int':
      case 'float':
      case 'str':
      case 'path':
        return;
      case 'field':
        visit(e.on, stmtIdx, { eager: st.eager, safe: st.safe });
        return;
      case 'unary':
      case 'cast':
      case 'try':
      case 'await':
        visit(e.expr, stmtIdx, { eager: st.eager, safe: st.safe });
        return;
      case 'binary': {
        const lazyRight = e.op === '&&' || e.op === '||';
        visit(e.left, stmtIdx, { eager: st.eager, safe: st.safe });
        visit(e.right, stmtIdx, {
          eager: lazyRight ? false : st.eager,
          safe: st.safe && isEffectFreeSibling(e.left),
        });
        return;
      }
      case 'call': {
        let safe = st.safe;
        for (const arg of e.args) {
          visit(arg, stmtIdx, { eager: st.eager, safe });
          if (safe && !isEffectFreeSibling(arg)) safe = false;
        }
        return;
      }
      case 'method': {
        visit(e.on, stmtIdx, { eager: st.eager, safe: st.safe });
        let safe = st.safe && isEffectFreeSibling(e.on);
        for (const arg of e.args) {
          visit(arg, stmtIdx, { eager: st.eager, safe });
          if (safe && !isEffectFreeSibling(arg)) safe = false;
        }
        return;
      }
      case 'struct': {
        let safe = st.safe;
        for (const fld of e.fields) {
          if (!fld.value) continue;
          visit(fld.value, stmtIdx, { eager: st.eager, safe });
          if (safe && !isEffectFreeSibling(fld.value)) safe = false;
        }
        return;
      }
      case 'tuple':
      case 'array': {
        let safe = st.safe;
        for (const it of e.items) {
          visit(it, stmtIdx, { eager: st.eager, safe });
          if (safe && !isEffectFreeSibling(it)) safe = false;
        }
        return;
      }
      case 'match':
        visit(e.on, stmtIdx, { eager: st.eager, safe: st.safe });
        return;
      case 'if': {
        if (e.cond.kind === 'let') visit(e.cond.expr, stmtIdx, { eager: st.eager, safe: st.safe });
        else visit(e.cond, stmtIdx, { eager: st.eager, safe: st.safe });
        return;
      }
      case 'return':
      case 'break':
        if (e.value) visit(e.value, stmtIdx, { eager: st.eager, safe: st.safe });
        return;
      case 'closure':
      case 'block':
      case 'for':
      case 'while':
      case 'macro':
        return;
    }
  };
  b.stmts.forEach((s, i) => {
    if (s.kind === 'let' && s.init) visit(s.init, i, { eager: true, safe: true });
    else if (s.kind === 'expr') visit(s.expr, i, { eager: true, safe: true });
  });
  if (b.tail) visit(b.tail, b.stmts.length, { eager: true, safe: true });
}

function replaceEager(
  e: Expr,
  table: ReadonlyMap<Expr, CseEntry>,
  mode: 'normal' | 'borrow' | 'methodRecv' = 'normal'
): Expr {
  const hit = table.get(e);
  if (hit) {
    const replacement =
      hit.copy || mode === 'borrow' || mode === 'methodRecv'
        ? rPath(hit.name)
        : rMethod(rPath(hit.name), 'clone');
    return withOrigin(e, replacement);
  }
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
    case 'path':
    case 'block':
    case 'closure':
    case 'for':
    case 'while':
    case 'macro':
      return e;
    case 'field':
      return withOrigin(e, { ...e, on: replaceEager(e.on, table, 'normal') });
    case 'unary':
      return withOrigin(e, {
        ...e,
        expr: replaceEager(e.expr, table, e.op === '&' ? 'borrow' : 'normal'),
      });
    case 'cast':
    case 'try':
    case 'await':
      return withOrigin(e, { ...e, expr: replaceEager(e.expr, table, 'normal') });
    case 'binary': {
      return withOrigin(e, {
        ...e,
        left: replaceEager(e.left, table, 'normal'),
        right: replaceEager(e.right, table, 'normal'),
      });
    }
    case 'call':
      return withOrigin(e, {
        ...e,
        fn: replaceEager(e.fn, table, 'normal'),
        args: e.args.map((a) => replaceEager(a, table, 'normal')),
      });
    case 'method': {
      const onMode = PURE_METHODS.has(e.name) ? 'methodRecv' : 'normal';
      return withOrigin(e, {
        ...e,
        on: replaceEager(e.on, table, onMode),
        args: e.args.map((a) => replaceEager(a, table, 'normal')),
      });
    }
    case 'struct':
      return withOrigin(e, {
        ...e,
        fields: e.fields.map((fld) => ({
          ...fld,
          value: fld.value ? replaceEager(fld.value, table, 'normal') : undefined,
        })),
      });
    case 'tuple':
    case 'array':
      return withOrigin(e, {
        ...e,
        items: e.items.map((it) => replaceEager(it, table, 'normal')),
      } as Expr);
    case 'match':
      return withOrigin(e, { ...e, on: replaceEager(e.on, table, 'normal') });
    case 'if':
      return withOrigin(e, {
        ...e,
        cond:
          e.cond.kind === 'let'
            ? { ...e.cond, expr: replaceEager(e.cond.expr, table, 'normal') }
            : replaceEager(e.cond, table, 'normal'),
      });
    case 'return':
    case 'break':
      return e.value ? withOrigin(e, { ...e, value: replaceEager(e.value, table) }) : e;
  }
}

function applyCseToBlock(
  b: Block,
  helpers: ReadonlyMap<number, FnItem>,
  nameCounter: { n: number }
): Block {
  const occurrences = new Map<string, Occurrence>();
  scanBlockCandidates(b, helpers, (c, stmtIdx, eager) => {
    const cur = occurrences.get(c.key);
    const reusesEagerReadInStatement = cur?.lastStmt === stmtIdx;
    if (!eager && !reusesEagerReadInStatement) return;
    const site = { expr: c.expr, stmtIdx, eager };
    if (cur) {
      cur.sites.push(site);
      cur.lastStmt = stmtIdx;
    } else {
      occurrences.set(c.key, { ...c, sites: [site], firstStmt: stmtIdx, lastStmt: stmtIdx });
    }
  });
  const selected = [...occurrences.values()]
    .filter(
      (v) =>
        v.sites.some((site, i) => i > 0 && site.eager) &&
        !blockMutates(
          {
            stmts: b.stmts.slice(v.firstStmt, v.lastStmt + 1),
            tail: v.lastStmt === b.stmts.length ? b.tail : undefined,
          },
          v.deps
        )
    )
    .sort((a, c) => a.firstStmt - c.firstStmt || a.key.length - c.key.length);
  if (!selected.length) return b;

  // A structurally equal read can also occur before the binding, after a
  // mutation, or behind an effectful sibling. Rewrite only the sites we proved safe.
  const sites = new Map<number, Map<Expr, CseEntry>>();
  const inserts = new Map<number, Stmt[]>();
  for (const v of selected) {
    const earlier = sites.get(v.firstStmt);
    const init = earlier ? replaceEager(v.expr, earlier) : v.expr;
    const name = `__pui_cse_${nameCounter.n++}`;
    const entry = { name, copy: v.copy };
    for (const { expr, stmtIdx } of v.sites) {
      if (!sites.has(stmtIdx)) sites.set(stmtIdx, new Map());
      sites.get(stmtIdx)!.set(expr, entry);
    }
    const stmt: Stmt = {
      kind: 'let',
      pat: { kind: 'ident', name },
      init,
    };
    const list = inserts.get(v.firstStmt) ?? [];
    list.push(stmt);
    inserts.set(v.firstStmt, list);
  }

  const stmts: Stmt[] = [];
  for (let i = 0; i < b.stmts.length; i++) {
    const pre = inserts.get(i);
    if (pre) stmts.push(...pre);
    const s = b.stmts[i]!;
    const table = sites.get(i);
    if (!table) stmts.push(s);
    else if (s.kind === 'let')
      stmts.push(withOrigin(s, { ...s, init: s.init ? replaceEager(s.init, table) : undefined }));
    else if (s.kind === 'expr')
      stmts.push(withOrigin(s, { ...s, expr: replaceEager(s.expr, table) }));
    else stmts.push(s);
  }
  const trailing = inserts.get(b.stmts.length);
  if (trailing) stmts.push(...trailing);
  const tailSites = sites.get(b.stmts.length);
  return { stmts, tail: b.tail && tailSites ? replaceEager(b.tail, tailSites) : b.tail };
}

function mapEveryBlockInBlock(b: Block, f: (blk: Block) => Block): Block {
  const fExpr = (e: Expr): Expr => mapEveryBlockInExpr(e, fExpr, f);
  const mapped: Block = {
    stmts: b.stmts.map((s): Stmt => {
      if (s.kind === 'let') {
        return withOrigin(s, {
          ...s,
          init: s.init ? fExpr(s.init) : undefined,
          else: s.else ? mapEveryBlockInBlock(s.else, f) : undefined,
        });
      }
      if (s.kind === 'expr') return withOrigin(s, { ...s, expr: fExpr(s.expr) });
      if (s.kind === 'item' && s.item.kind === 'fn' && s.item.body) {
        return { ...s, item: { ...s.item, body: mapEveryBlockInBlock(s.item.body, f) } };
      }
      return s;
    }),
    tail: b.tail ? fExpr(b.tail) : undefined,
  };
  return withOrigin(b, f(mapped));
}

function mapEveryBlockInExpr(e: Expr, fe: (e: Expr) => Expr, fb: (b: Block) => Block): Expr {
  switch (e.kind) {
    case 'if':
      return withOrigin(e, {
        ...e,
        cond: e.cond.kind === 'let' ? { ...e.cond, expr: fe(e.cond.expr) } : fe(e.cond),
        then: mapEveryBlockInBlock(e.then, fb),
        else: e.else
          ? 'stmts' in e.else
            ? mapEveryBlockInBlock(e.else, fb)
            : (fe(e.else) as Extract<Expr, { kind: 'if' }>)
          : undefined,
      });
    case 'block':
      return withOrigin(e, { ...e, block: mapEveryBlockInBlock(e.block, fb) });
    case 'for':
      return withOrigin(e, { ...e, iter: fe(e.iter), body: mapEveryBlockInBlock(e.body, fb) });
    case 'while':
      return withOrigin(e, {
        ...e,
        cond: e.cond.kind === 'let' ? { ...e.cond, expr: fe(e.cond.expr) } : fe(e.cond),
        body: mapEveryBlockInBlock(e.body, fb),
      });
    case 'closure':
      return withOrigin(e, { ...e, body: fe(e.body) });
    case 'match':
      return withOrigin(e, {
        ...e,
        on: fe(e.on),
        arms: e.arms.map((a) => ({
          ...a,
          guard: a.guard ? fe(a.guard) : undefined,
          body: fe(a.body),
        })),
      });
    default:
      return mapChildrenExpr(e, fe);
  }
}

function applyCsePass(items: Item[], nameCounter: { n: number } = { n: 0 }): Item[] {
  const helpers = findPureHelpers(items);
  if (!helpers.size) return items;
  return mapModuleFnBodies(items, (body) => {
    let cur = body;
    for (let round = 0; round < 2; round++) {
      cur = mapEveryBlockInBlock(cur, (blk) => applyCseToBlock(blk, helpers, nameCounter));
    }
    return cur;
  });
}

// ---------------------------------------------------------------------------
// Single-use pure helper inlining and boolean normalization
// ---------------------------------------------------------------------------

type CallExpr = Extract<Expr, { kind: 'call' }>;

function isCopyOrRefType(t: Type | undefined): boolean {
  if (!t) return false;
  return t.kind === 'ref' || isCopyType(t);
}

/** Visit exactly the helper references carried by a Rust AST value. */
function visitValueRefs(value: unknown, visit: (idx: number) => boolean): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => visitValueRefs(v, visit));
  const rec = value as Record<string, unknown>;
  if (rec.kind === 'path' && rec.path && typeof rec.path === 'object') {
    const p = rec.path as { segments?: { name: string }[] };
    const idx = p.segments && helperIndexOfPath({ segments: p.segments });
    if (idx !== undefined && visit(idx)) return true;
  }
  return Object.values(rec).some((v) => visitValueRefs(v, visit));
}

/** One index for the current, unchanged item tree; a successful inline invalidates it. */
function indexValueRefs(items: Item[]): (idx: number, def: FnItem) => number {
  const counts = new Map<number, number>();
  // A definition's own references were excluded by identity by refsOutsideItems.
  const inside = new Map<FnItem, number>();
  const walk = (list: Item[]): void => {
    for (const item of list) {
      if (item.kind === 'impl' || item.kind === 'trait') walk(item.items);
      else if (item.kind === 'mod' && item.items) walk(item.items);
      else {
        const owner = item.kind === 'fn' ? helperIndexOfName(item.name) : undefined;
        visitValueRefs(item, (idx) => {
          counts.set(idx, (counts.get(idx) ?? 0) + 1);
          if (item.kind === 'fn' && idx === owner) inside.set(item, (inside.get(item) ?? 0) + 1);
          return false;
        });
      }
    }
  };
  walk(items);
  return (idx, def) => (counts.get(idx) ?? 0) - (inside.get(def) ?? 0);
}

function hasEarlyExit(e: Expr): boolean {
  if (e.kind === 'return' || e.kind === 'break') return true;
  let found = false;
  mapChildrenExpr(e, (c) => {
    if (hasEarlyExit(c)) found = true;
    return c;
  });
  return found;
}

type HelperCallSites = { calls: CallExpr[]; other: boolean };

/** Record the call and non-call uses of every helper in the unchanged tree. */
function indexHelperCallSites(
  items: Item[],
  helpers: ReadonlyMap<number, FnItem>
): ReadonlyMap<number, HelperCallSites> {
  const sites = new Map<number, HelperCallSites>();
  const excluded = new Set<number>();
  const record = (idx: number | undefined): HelperCallSites | undefined => {
    if (idx === undefined || excluded.has(idx) || !helpers.has(idx)) return undefined;
    let site = sites.get(idx);
    if (!site) sites.set(idx, (site = { calls: [], other: false }));
    return site;
  };
  const visitExpr = (e: Expr, eligible: boolean): void => {
    const helper = isHelperCall(e);
    if (helper) {
      const site = record(helper.index);
      if (site) {
        if (!eligible) site.other = true;
        site.calls.push(helper.call);
      }
      // A helper call's path is a call site for that helper, not a separate non-call use.
      for (const a of helper.call.args) visitExpr(a, eligible);
      return;
    }
    if (e.kind === 'path') {
      const site = record(helperIndexOfPath(e.path));
      if (site) site.other = true;
      return;
    }
    // A helper in a match scrutinee can carry an if-expression that rustfmt
    // formats differently once inlined into that scrutinee.
    if (e.kind === 'match') {
      visitExpr(e.on, false);
      for (const arm of e.arms) {
        if (arm.guard) visitExpr(arm.guard, eligible);
        visitExpr(arm.body, eligible);
      }
      return;
    }
    mapChildrenExpr(e, (c) => {
      visitExpr(c, eligible);
      return c;
    });
  };
  const visitBlock = (b: Block, eligible: boolean): void => {
    for (const s of b.stmts) {
      if (s.kind === 'let') {
        if (s.init) visitExpr(s.init, eligible);
        if (s.else) visitBlock(s.else, eligible);
      } else if (s.kind === 'expr') visitExpr(s.expr, eligible);
      else if (s.kind === 'item') walkItems([s.item]);
    }
    if (b.tail) visitExpr(b.tail, eligible);
  };
  const walkItems = (list: Item[]): void => {
    for (const item of list) {
      const idx = item.kind === 'fn' ? helperIndexOfName(item.name) : undefined;
      // Skip a definition's subtree only for that exact helper, not for other helpers
      // referenced from it. Preserve the exclusion through any nested items.
      const own = idx !== undefined && helpers.get(idx) === item ? idx : undefined;
      const newlyExcluded = own !== undefined && !excluded.has(own);
      if (newlyExcluded) excluded.add(own);
      if (item.kind === 'fn' && item.body) {
        const eligible = item.name !== 'projection' && idx === undefined;
        visitBlock(item.body, eligible);
      } else if (item.kind === 'const' || item.kind === 'static') visitExpr(item.value, false);
      else if (item.kind === 'impl' || item.kind === 'trait') walkItems(item.items);
      else if (item.kind === 'mod' && item.items) walkItems(item.items);
      if (newlyExcluded) excluded.delete(own);
    }
  };
  walkItems(items);
  return sites;
}

function substituteHelperParams(body: Expr, args: ReadonlyMap<string, Expr>): Expr {
  return rewriteExpr(body, (node) => {
    if (
      node.kind === 'path' &&
      !node.path.global &&
      node.path.segments.length === 1 &&
      !node.path.segments[0]!.args
    ) {
      const arg = args.get(node.path.segments[0]!.name);
      if (arg) return withOrigin(node, arg);
    }
    return node;
  });
}

function removeHelperDefinition(items: Item[], idx: number): Item[] {
  const walk = (list: Item[]): Item[] =>
    list.flatMap((item): Item[] => {
      if (item.kind === 'fn' && item.vis === undefined && helperIndexOfName(item.name) === idx) {
        return [];
      }
      if (item.kind === 'impl' || item.kind === 'trait') {
        return [{ ...item, items: walk(item.items) }];
      }
      if (item.kind === 'mod' && item.items) return [{ ...item, items: walk(item.items) }];
      return [item];
    });
  return walk(items);
}

function inlineSingleUseHelpers(items: Item[]): Item[] {
  let current = items;
  for (let guard = 0; guard < 128; guard++) {
    const helpers = findPureHelpers(current);
    let references: ReturnType<typeof indexValueRefs> | undefined;
    let callSites: ReadonlyMap<number, HelperCallSites> | undefined;
    let changed = false;
    for (const [idx, def] of helpers) {
      if (def.generics?.length || !def.body || def.body.stmts.length !== 0 || !def.body.tail)
        continue;
      if (visitValueRefs(def.body, (ref) => ref === idx) || hasEarlyExit(def.body.tail)) continue;
      const params: string[] = [];
      let ok = true;
      for (const p of def.params) {
        if (p.kind !== 'param') {
          ok = false;
          break;
        }
        const name = singleIdent(p.pat);
        if (!name || params.includes(name) || !isCopyOrRefType(p.type)) {
          ok = false;
          break;
        }
        params.push(name);
      }
      if (!ok) continue;
      const total = (references ??= indexValueRefs(current))(idx, def);
      if (total !== 1) continue;
      const sites = (callSites ??= indexHelperCallSites(current, helpers)).get(idx);
      if (!sites || sites.other || sites.calls.length !== 1) continue;
      const call = sites.calls[0]!;
      if (call.args.length !== params.length || !call.args.every(isPureValueExpr)) continue;
      const map = new Map<string, Expr>();
      params.forEach((name, i) => map.set(name, call.args[i]!));
      const inlined = substituteHelperParams(def.body.tail, map);
      const withoutDef = removeHelperDefinition(current, idx);
      current = rewriteItemsExpr(withoutDef, (e) => {
        if (e.kind === 'call' && e.fn.kind === 'path' && helperIndexOfPath(e.fn.path) === idx) {
          return withOrigin(e, inlined);
        }
        return e;
      });
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return current;
}

function simplifyBooleans(items: Item[]): Item[] {
  return rewriteItemsExpr(items, (e) => {
    if (e.kind === 'unary' && e.op === '!') {
      if (e.expr.kind === 'bool') return withOrigin(e, { kind: 'bool', value: !e.expr.value });
      return e;
    }
    if (e.kind !== 'binary' || (e.op !== '==' && e.op !== '!=')) return e;
    const neg = (x: Expr): Expr => withOrigin(e, { kind: 'unary', op: '!', expr: x } as Expr);
    if (e.right.kind === 'bool') {
      if (e.op === '==' && e.right.value) return withOrigin(e, e.left);
      if (e.op === '==' && !e.right.value) return neg(e.left);
      if (e.op === '!=' && e.right.value) return neg(e.left);
      return withOrigin(e, e.left);
    }
    if (e.left.kind === 'bool') {
      if (e.op === '==' && e.left.value) return withOrigin(e, e.right);
      if (e.op === '==' && !e.left.value) return neg(e.right);
      if (e.op === '!=' && e.left.value) return neg(e.right);
      return withOrigin(e, e.right);
    }
    return e;
  });
}

// ---------------------------------------------------------------------------
// Style rule table folding
// ---------------------------------------------------------------------------

type StyleCall = { tokens: Expr; resolver: Expr; style: Expr; timing?: Expr; cond?: Expr };
type StyleEntry = StyleCall & { stmt: Stmt };

function isLiteralTokenArray(e: Expr): boolean {
  if (e.kind !== 'unary' || e.op !== '&' || e.expr.kind !== 'array') return false;
  return e.expr.items.every((it) => it.kind === 'str');
}

function styleCallOf(e: Expr): StyleCall | undefined {
  if (e.kind !== 'call' || e.fn.kind !== 'path') return undefined;
  const segs = e.fn.path.segments;
  if (segs.length !== 2 || segs[0]!.name !== 'p') return undefined;
  const timed = segs[1]!.name === 'style_tokens_timed';
  if (!timed && segs[1]!.name !== 'style_tokens') return undefined;
  if (e.args.length !== (timed ? 4 : 3)) return undefined;
  const tokens = e.args[0]!;
  if (!isLiteralTokenArray(tokens)) return undefined;
  return {
    tokens,
    resolver: e.args[1]!,
    style: e.args[2]!,
    ...(timed ? { timing: e.args[3]! } : {}),
  };
}

function isPureConditionExpr(e: Expr): boolean {
  switch (e.kind) {
    case 'binary':
      return isPureConditionExpr(e.left) && isPureConditionExpr(e.right);
    case 'unary':
      return (e.op === '!' || e.op === '&' || e.op === '*') && isPureConditionExpr(e.expr);
    case 'field':
      return isPureConditionExpr(e.on);
    case 'method': {
      const readOnBinding =
        e.name === 'read' &&
        e.on.kind === 'path' &&
        !e.on.path.global &&
        e.on.path.segments.length === 1;
      return (
        (PURE_METHODS.has(e.name) || readOnBinding) &&
        isPureConditionExpr(e.on) &&
        e.args.every(isPureConditionExpr)
      );
    }
    case 'call':
      if (isHelperCall(e) || (e.fn.kind === 'path' && isConstructorPath(e.fn.path)))
        return e.args.every(isPureConditionExpr);
      return false;
    case 'tuple':
    case 'array':
      return e.items.every(isPureConditionExpr);
    case 'struct':
      return e.fields.every((fld) => !fld.value || isPureConditionExpr(fld.value));
    case 'match':
      return isContextSnapshotMatch(e);
    default:
      return isPureValueExpr(e);
  }
}

function styleEntryOfStmt(s: Stmt): StyleEntry | undefined {
  if (s.kind !== 'expr') return undefined;
  const direct = styleCallOf(s.expr);
  if (direct) return { ...direct, stmt: s };
  if (s.expr.kind === 'if' && !s.expr.else && s.expr.cond.kind !== 'let') {
    if (!isPureConditionExpr(s.expr.cond)) return undefined;
    if (s.expr.then.stmts.length !== 1 || s.expr.then.tail) return undefined;
    const innerStmt = s.expr.then.stmts[0]!;
    if (innerStmt.kind !== 'expr') return undefined;
    const inner = styleCallOf(innerStmt.expr);
    if (!inner) return undefined;
    return { ...inner, cond: s.expr.cond, stmt: s };
  }
  return undefined;
}

function foldStyleRuleTablesInBlock(b: Block): Block {
  const out: Stmt[] = [];
  let group: StyleEntry[] = [];
  let groupKey: string | undefined;
  const flush = (): void => {
    if (group.length >= 2) {
      const first = group[0]!;
      const items = group.map(
        (entry): Expr => ({
          kind: 'tuple',
          items: [entry.cond ?? { kind: 'bool', value: true }, entry.tokens],
        })
      );
      const call = withOrigin(
        first.stmt,
        rCall(first.timing ? 'p::style_rules_timed' : 'p::style_rules', [
          { kind: 'unary', op: '&', expr: { kind: 'array', items } },
          first.resolver,
          first.style,
          ...(first.timing ? [first.timing] : []),
        ])
      );
      out.push(withOrigin(first.stmt, { kind: 'expr', expr: call }));
    } else {
      for (const entry of group) out.push(entry.stmt);
    }
    group = [];
    groupKey = undefined;
  };
  for (const s of b.stmts) {
    const entry = styleEntryOfStmt(s);
    if (!entry) {
      flush();
      out.push(s);
      continue;
    }
    const key = `${stableKey(entry.resolver)}|${stableKey(entry.style)}|${entry.timing ? stableKey(entry.timing) : ''}`;
    if (group.length && key !== groupKey) flush();
    groupKey = key;
    group.push(entry);
  }
  flush();
  if (out.length === b.stmts.length && out.every((s, i) => s === b.stmts[i])) return b;
  return { ...b, stmts: out };
}

function applyStyleRuleTables(items: Item[]): Item[] {
  const walk = (list: Item[]): Item[] =>
    list.map((item): Item => {
      if (item.kind === 'fn' && item.body) {
        return { ...item, body: mapEveryBlockInBlock(item.body, foldStyleRuleTablesInBlock) };
      }
      if (item.kind === 'impl' || item.kind === 'trait') {
        return { ...item, items: walk(item.items) };
      }
      if (item.kind === 'mod' && item.items) return { ...item, items: walk(item.items) };
      return item;
    });
  return walk(items);
}

// ---------------------------------------------------------------------------
// Unreachable private generated item pruning
// ---------------------------------------------------------------------------

function isPrivateGeneratedName(name: string): boolean {
  return name.startsWith('__pui_');
}

function collectStrings(value: unknown, names: ReadonlySet<string>, into: Set<string>): void {
  if (typeof value === 'string') {
    if (names.has(value)) into.add(value);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, names, into);
    return;
  }
  for (const v of Object.values(value as Record<string, unknown>)) collectStrings(v, names, into);
}

function pruneUnreachablePrivateItems(items: Item[]): Item[] {
  type Candidate = { item: FnItem; name: string };
  const candidates: Candidate[] = [];
  const collect = (list: Item[], inTrait: boolean): void => {
    for (const item of list) {
      if (item.kind === 'fn') {
        if (!inTrait && item.vis === undefined && item.body && isPrivateGeneratedName(item.name)) {
          candidates.push({ item, name: item.name });
        }
      } else if (item.kind === 'impl' || item.kind === 'trait') {
        collect(item.items, inTrait || item.kind === 'trait' || item.trait !== undefined);
      } else if (item.kind === 'mod' && item.items) collect(item.items, inTrait);
    }
  };
  collect(items, false);
  if (!candidates.length) return items;
  const candidateItems = new Map<object, Candidate>();
  for (const c of candidates) candidateItems.set(c.item, c);
  const names = new Set(candidates.map((c) => c.name));
  const reachable = new Set<string>();
  const roots: unknown[] = [];
  const collectRoots = (list: Item[]): void => {
    for (const item of list) {
      if (candidateItems.has(item)) continue;
      if (item.kind === 'impl' || item.kind === 'trait') collectRoots(item.items);
      else if (item.kind === 'mod' && item.items) collectRoots(item.items);
      else roots.push(item);
    }
  };
  collectRoots(items);
  for (const root of roots) collectStrings(root, names, reachable);
  const byName = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const list = byName.get(c.name) ?? [];
    list.push(c);
    byName.set(c.name, list);
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const name of [...reachable]) {
      for (const c of byName.get(name) ?? []) {
        const found = new Set<string>();
        collectStrings(c.item.body, names, found);
        for (const f of found) {
          if (!reachable.has(f)) {
            reachable.add(f);
            grew = true;
          }
        }
      }
    }
  }
  const removable = new Set<object>(
    candidates.filter((c) => !reachable.has(c.name)).map((c) => c.item)
  );
  if (!removable.size) return items;
  const filter = (list: Item[]): Item[] =>
    list
      .filter((item) => !removable.has(item))
      .map((item): Item => {
        if (item.kind === 'impl' || item.kind === 'trait') {
          return { ...item, items: filter(item.items) };
        }
        if (item.kind === 'mod' && item.items) return { ...item, items: filter(item.items) };
        return item;
      });
  return filter(items);
}

// ---------------------------------------------------------------------------
// Module-wide helper identity
// ---------------------------------------------------------------------------

type HelperScope = { indices: Set<number>; rename: Map<number, number> };

function implScopeKey(prefix: string, self: Type): string {
  return `${prefix}\0impl:${stableKey(self)}`;
}

function childModulePrefix(prefix: string, name: string): string {
  return `${prefix}\0mod:${name}`;
}

function renameHelperIndexPath(e: Expr, map: ReadonlyMap<number, number>): Expr {
  if (e.kind !== 'path') return e;
  const idx = helperIndexOfPath(e.path);
  if (idx === undefined) return e;
  const next = map.get(idx);
  if (next === undefined || next === idx) return e;
  const last = e.path.segments.length - 1;
  const segments = e.path.segments.map((seg, i) =>
    i === last ? { ...seg, name: `__pui_fn_${next}` } : seg
  );
  return withOrigin(e, { ...e, path: { ...e.path, segments } });
}

function canonicalizePureHelperScopes(items: Item[]): {
  items: Item[];
  restore: Map<number, number>;
} {
  const scopes = new Map<string, HelperScope>();
  let maxIndex = -1;
  const ensureScope = (key: string): HelperScope => {
    let scope = scopes.get(key);
    if (!scope) {
      scope = { indices: new Set(), rename: new Map() };
      scopes.set(key, scope);
    }
    return scope;
  };
  const addIndex = (
    scope: HelperScope,
    name: string,
    generics: readonly unknown[] | undefined
  ): void => {
    if (generics && generics.length) return;
    const idx = helperIndexOfName(name);
    if (idx === undefined) return;
    scope.indices.add(idx);
    if (idx > maxIndex) maxIndex = idx;
  };
  const scan = (list: Item[], prefix: string): void => {
    const moduleScope = ensureScope(prefix);
    for (const item of list) {
      if (item.kind === 'fn' && item.vis === undefined && item.body) {
        addIndex(moduleScope, item.name, item.generics);
      } else if (item.kind === 'impl') {
        const scope = ensureScope(implScopeKey(prefix, item.self));
        for (const sub of item.items) {
          if (sub.kind === 'fn' && sub.vis === undefined && sub.body)
            addIndex(scope, sub.name, sub.generics);
        }
      } else if (item.kind === 'mod' && item.items) {
        scan(item.items, childModulePrefix(prefix, item.name));
      }
    }
  };
  scan(items, '');

  const used = new Set<number>();
  let nextFree = maxIndex + 1;
  const restore = new Map<number, number>();
  for (const scope of scopes.values()) {
    for (const idx of [...scope.indices].sort((a, b) => a - b)) {
      let gid = idx;
      if (used.has(gid)) {
        while (used.has(nextFree)) nextFree += 1;
        gid = nextFree;
        nextFree += 1;
      }
      used.add(gid);
      scope.rename.set(idx, gid);
      if (gid !== idx) restore.set(gid, idx);
    }
  }
  if (!restore.size) return { items, restore };

  const renameExpr = (e: Expr, map: ReadonlyMap<number, number>): Expr =>
    rewriteExpr(e, (node) => renameHelperIndexPath(node, map));
  const walkItems = (list: Item[], rename: ReadonlyMap<number, number>): Item[] =>
    list.map((item): Item => {
      if (item.kind === 'fn' && item.body) {
        const idx = helperIndexOfName(item.name);
        const gid = idx !== undefined && item.vis === undefined ? rename.get(idx) : undefined;
        const name = gid !== undefined && gid !== idx ? `__pui_fn_${gid}` : item.name;
        return withOrigin(item, {
          ...item,
          name,
          body: mapBlockChildren(item.body, (e) => renameExpr(e, rename)),
        });
      }
      if (item.kind === 'const' || item.kind === 'static') {
        return withOrigin(item, { ...item, value: renameExpr(item.value, rename) });
      }
      if (item.kind === 'impl') {
        const scoped = scopes.get(implScopeKey('', item.self))?.rename ?? rename;
        return withOrigin(item, { ...item, items: walkItems(item.items, scoped) });
      }
      if (item.kind === 'trait') {
        return withOrigin(item, { ...item, items: walkItems(item.items, rename) });
      }
      return item;
    });
  const walkModule = (list: Item[], prefix: string): Item[] => {
    const moduleRename = scopes.get(prefix)?.rename ?? new Map<number, number>();
    return list.map((item): Item => {
      if (item.kind === 'impl') {
        const scoped = scopes.get(implScopeKey(prefix, item.self))?.rename ?? moduleRename;
        return withOrigin(item, { ...item, items: walkItems(item.items, scoped) });
      }
      if (item.kind === 'mod' && item.items) {
        return withOrigin(item, {
          ...item,
          items: walkModule(item.items, childModulePrefix(prefix, item.name)),
        });
      }
      if (item.kind === 'fn' && item.body) {
        const idx = helperIndexOfName(item.name);
        const gid = idx !== undefined && item.vis === undefined ? moduleRename.get(idx) : undefined;
        const name = gid !== undefined && gid !== idx ? `__pui_fn_${gid}` : item.name;
        return withOrigin(item, {
          ...item,
          name,
          body: mapBlockChildren(item.body, (e) => renameExpr(e, moduleRename)),
        });
      }
      if (item.kind === 'const' || item.kind === 'static') {
        return withOrigin(item, { ...item, value: renameExpr(item.value, moduleRename) });
      }
      if (item.kind === 'trait') {
        return withOrigin(item, { ...item, items: walkItems(item.items, moduleRename) });
      }
      return item;
    });
  };
  return { items: walkModule(items, ''), restore };
}

function restorePureHelperNames(items: Item[], restore: ReadonlyMap<number, number>): Item[] {
  if (!restore.size) return items;
  const restoreExpr = (e: Expr): Expr =>
    rewriteExpr(e, (node) => renameHelperIndexPath(node, restore));
  const walk = (list: Item[]): Item[] =>
    list.map((item): Item => {
      if (item.kind === 'fn' && item.body) {
        const idx = helperIndexOfName(item.name);
        const orig = idx !== undefined ? restore.get(idx) : undefined;
        const name = orig !== undefined && orig !== idx ? `__pui_fn_${orig}` : item.name;
        return withOrigin(item, {
          ...item,
          name,
          body: mapBlockChildren(item.body, restoreExpr),
        });
      }
      if (item.kind === 'const' || item.kind === 'static') {
        return withOrigin(item, { ...item, value: restoreExpr(item.value) });
      }
      if (item.kind === 'impl' || item.kind === 'trait') {
        return withOrigin(item, { ...item, items: walk(item.items) });
      }
      if (item.kind === 'mod' && item.items) {
        return withOrigin(item, { ...item, items: walk(item.items) });
      }
      return item;
    });
  return walk(items);
}

/** Entry point used by the GPUI target after module lowering. */
export function optimizeGpuiPureItems(items: Item[]): Item[] {
  const scoped = canonicalizePureHelperScopes(items);
  let out = resolveAliasesAndDropDead(scoped.items);
  const cseNames = { n: 0 };
  out = applyCsePass(out, cseNames);
  out = inlineSingleUseHelpers(out);
  out = simplifyBooleans(out);
  out = applyStyleRuleTables(out);
  out = applyCsePass(out, cseNames);
  out = resolveAliasesAndDropDead(out);
  out = pruneUnreachablePrivateItems(out);
  return restorePureHelperNames(out, scoped.restore);
}
