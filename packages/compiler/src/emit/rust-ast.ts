/**
 * Rust syntax tree and printer for generated host code. Lowering decides what the tree says; the
 * printer only lays it out: parentheses where Rust's grammar requires them and rustfmt's default
 * line-width heuristics (edition 2021). Strings carry identifiers, lifetimes, labels and literal
 * or doc text only, never Rust syntax.
 */
import type { SourceSpan } from '../ir.ts';
import {
  buildEmittedArtifact,
  computeLineStarts,
  offsetToLineCol,
  type EmittedArtifact,
  type GeneratedSpanMark,
  type NodeOrigin,
  type SourceMapEmitOptions,
} from '../source-map.ts';

type RelativeMark = { offset: number; origin: NodeOrigin };
const rustOrigins = new WeakMap<object, NodeOrigin>();

/** Attach an authored SourceSpan provenance record to an emitted Rust AST node. */
export function withRustOrigin<T extends object>(
  node: T,
  source: SourceSpan | undefined,
  name?: string
): T {
  if (source && !rustOrigins.has(node)) {
    rustOrigins.set(node, name ? { source, name } : { source });
  }
  return node;
}

/** Attach an authored SourceSpan to every Rust AST node in `nodes` without one. */
export function withRustOriginAll<T extends object>(
  nodes: readonly T[],
  source: SourceSpan | undefined,
  name?: string
): readonly T[] {
  if (source) {
    for (const node of nodes) withRustOrigin(node, source, name);
  }
  return nodes;
}

export function copyRustOrigin(from: object, to: object): void {
  const origin = rustOrigins.get(from);
  if (origin && !rustOrigins.has(to)) rustOrigins.set(to, origin);
}

let tracking = false;
let lastMarks: RelativeMark[] = [];

function takeMarks(): RelativeMark[] {
  if (!tracking) return [];
  const marks = lastMarks;
  lastMarks = [];
  return marks;
}

function shiftMarks(marks: readonly RelativeMark[], delta: number, into: RelativeMark[]): void {
  if (!tracking || !marks.length) return;
  for (const m of marks) into.push({ offset: m.offset + delta, origin: m.origin });
}

type Lifetime = { kind: 'lifetime'; name: string };
type Path = { global?: boolean; segments: Segment[] };
/** `fn` is the parenthesized form of trait arguments: `Fn(&str) -> bool`. */
type Segment = { name: string; args?: GenericArg[]; fn?: { params: Type[]; ret?: Type } };
export type GenericArg = Type | Lifetime;
export type Bound = Lifetime | { kind: 'path'; path: Path };
export type Type =
  | { kind: 'path'; path: Path }
  | { kind: 'ref'; to: Type; mut?: boolean; lifetime?: string }
  | { kind: 'tuple'; items: Type[] }
  | { kind: 'slice'; of: Type }
  | { kind: 'fn'; params: Type[]; ret?: Type }
  | { kind: 'impl' | 'dyn'; bounds: Bound[] };

type UnaryOp = '-' | '!' | '*' | '&' | '&mut';
// prettier-ignore
type BinaryOp =
  | '*' | '/' | '%' | '+' | '-' | '<<' | '>>' | '&' | '^' | '|'
  | '==' | '!=' | '<' | '>' | '<=' | '>=' | '&&' | '||'
  | '=' | '+=' | '-=' | '*=' | '/=' | '%=' | '&=' | '^=' | '|=' | '<<=' | '>>=';
export type Literal =
  | { kind: 'bool'; value: boolean }
  | { kind: 'int'; value: bigint | number; hex?: boolean; suffix?: string }
  | { kind: 'float'; value: number; suffix?: string }
  | { kind: 'str'; value: string };
export type Block = { stmts: Stmt[]; tail?: Expr };
type Cond = Expr | { kind: 'let'; pat: Pat; expr: Expr };
type If = { kind: 'if'; cond: Cond; then: Block; else?: Block | If };
export type Arm = { pat: Pat; guard?: Expr; body: Expr };
type ClosureParam = { pat: Pat; type?: Type };
export type Expr =
  | Literal
  | If
  | { kind: 'path'; path: Path }
  | { kind: 'field'; on: Expr; name: string }
  | { kind: 'call'; fn: Expr; args: Expr[] }
  | { kind: 'method'; on: Expr; name: string; args: Expr[]; generics?: GenericArg[] }
  | { kind: 'unary'; op: UnaryOp; expr: Expr }
  | { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { kind: 'struct'; path: Path; fields: { name: string; value?: Expr }[] }
  | { kind: 'tuple'; items: Expr[] }
  | { kind: 'array'; items: Expr[] }
  | { kind: 'cast'; expr: Expr; to: Type }
  | { kind: 'block'; block: Block; label?: string; async?: boolean; move?: boolean }
  | { kind: 'for'; pat: Pat; iter: Expr; body: Block }
  | { kind: 'while'; cond: Cond; body: Block }
  | { kind: 'match'; on: Expr; arms: Arm[] }
  | { kind: 'closure'; params: ClosureParam[]; body: Expr; ret?: Type; move?: boolean }
  | { kind: 'macro'; path: Path; args: Expr[]; brackets?: boolean }
  | { kind: 'return'; value?: Expr }
  | { kind: 'break'; label?: string; value?: Expr }
  | { kind: 'try'; expr: Expr }
  | { kind: 'await'; expr: Expr };

export type Pat =
  | { kind: 'wild' }
  | { kind: 'ident'; name: string; mut?: boolean; ref?: boolean }
  | { kind: 'lit'; value: Literal; neg?: boolean }
  | { kind: 'path'; path: Path }
  | { kind: 'tuple'; items: Pat[] }
  | { kind: 'tupleStruct'; path: Path; items: Pat[] }
  | { kind: 'struct'; path: Path; fields: { name: string; pat?: Pat }[]; rest?: boolean }
  | { kind: 'ref'; pat: Pat; mut?: boolean }
  | { kind: 'or'; alts: Pat[] };

export type Stmt =
  | { kind: 'let'; pat: Pat; type?: Type; init?: Expr; else?: Block }
  | { kind: 'expr'; expr: Expr }
  | { kind: 'item'; item: Item };

export type Vis = 'pub' | 'pub(crate)' | 'pub(super)';
type Meta = { path: Path; args?: Meta[]; value?: Literal };
type Attr = { meta: Meta };
type Decorated = { doc?: string; attrs?: Attr[] };
type Common = Decorated & { vis?: Vis };
type GenericParam = Lifetime | { kind: 'type'; name: string; bounds?: Bound[] };
type WherePred = { type: Type; bounds: Bound[] };
export type Field = Common & { name: string; type: Type };
type Fields =
  | { kind: 'named'; fields: Field[] }
  | { kind: 'tuple'; fields: (Common & { type: Type })[] }
  | { kind: 'unit' };
type Variant = Decorated & { name: string; fields: Fields };
export type Param =
  | { kind: 'self'; ref?: boolean; mut?: boolean; lifetime?: string }
  | { kind: 'param'; pat: Pat; type: Type };
type UseTree = { path: string[] } & ({ alias?: string } | { glob: true } | { group: UseTree[] });
export type Item = Common &
  (
    | { kind: 'struct'; name: string; generics?: GenericParam[]; fields: Fields }
    | { kind: 'enum'; name: string; generics?: GenericParam[]; variants: Variant[] }
    | { kind: 'type'; name: string; generics?: GenericParam[]; bounds?: Bound[]; type?: Type }
    | { kind: 'const' | 'static'; name: string; type: Type; value: Expr }
    | {
        kind: 'fn';
        name: string;
        generics?: GenericParam[];
        params: Param[];
        ret?: Type;
        where?: WherePred[];
        body?: Block;
        const?: boolean;
      }
    | {
        kind: 'trait';
        name: string;
        generics?: GenericParam[];
        supertraits?: Bound[];
        where?: WherePred[];
        items: Item[];
      }
    | {
        kind: 'impl';
        generics?: GenericParam[];
        trait?: Path;
        self: Type;
        where?: WherePred[];
        items: Item[];
      }
    | { kind: 'mod'; name: string; items?: Item[] }
    | { kind: 'use'; tree: UseTree; global?: boolean }
  );

// ---------------------------------------------------------------------------
// Construction helpers
// ---------------------------------------------------------------------------

/** `a::b::C` with optional generic arguments on the last segment. */
export function path(text: string, args?: GenericArg[]): Path {
  const global = text.startsWith('::');
  const segments: Segment[] = (global ? text.slice(2) : text).split('::').map((name) => ({ name }));
  if (args) segments[segments.length - 1]!.args = args;
  return global ? { global, segments } : { segments };
}

// ---------------------------------------------------------------------------
// Literals, types and patterns (always single-line)
// ---------------------------------------------------------------------------

const MAX = 100;
const CALL = 60; // fn_call_width, array_width, chain_width
const STRUCT_LIT = 18;
const VARIANT = 35;
const ATTR = 70;
const SHORT_IF = 50; // single_line_if_else_max_width, single_line_let_else_max_width
const pad = (ind: number) => '    '.repeat(ind);
const join = (parts: string[], sep = ', ') => parts.join(sep);

/** Rust string literal of exactly these scalar values. Hosts reject lone surrogates with a source
 * span before building the tree. Control, line/paragraph separators and bidirectional controls
 * (rustc denies them raw in literals) are written as escapes. */
export function strLit(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff)
      throw new Error('Rust strings cannot hold lone surrogates');
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    )
      out += `\\u{${code.toString(16)}}`;
    else out += ch;
  }
  return `${out}"`;
}

function literal(l: Literal): string {
  const suffix = 'suffix' in l && l.suffix ? `_${l.suffix}` : '';
  switch (l.kind) {
    case 'bool':
      return String(l.value);
    case 'str':
      return strLit(l.value);
    case 'int':
      if (typeof l.value === 'number' && !Number.isSafeInteger(l.value))
        throw new Error('Integer literal must be a safe integer or a bigint');
      if (l.value < 0) throw new Error('Negative integer literal; use unary minus');
      return (l.hex ? `0x${l.value.toString(16)}` : String(l.value)) + suffix;
    case 'float': {
      if (!Number.isFinite(l.value) || l.value < 0 || Object.is(l.value, -0))
        throw new Error('Float literal must be finite and non-negative; use unary minus');
      const text = String(l.value);
      return (/[.e]/.test(text) ? text : `${text}.0`) + suffix;
    }
  }
}

const lifetime = (name: string) => `'${name}`;
const genericArg = (a: GenericArg): string => (a.kind === 'lifetime' ? lifetime(a.name) : type(a));

function pathText(p: Path, expr = false): string {
  const segs = p.segments.map((s) => {
    let text = s.name;
    if (s.args?.length) text += `${expr ? '::' : ''}<${join(s.args.map(genericArg))}>`;
    if (s.fn) text += `(${join(s.fn.params.map(type))})${s.fn.ret ? ` -> ${type(s.fn.ret)}` : ''}`;
    return text;
  });
  return (p.global ? '::' : '') + segs.join('::');
}

const bounds = (bs: Bound[]): string =>
  bs.map((b) => (b.kind === 'lifetime' ? lifetime(b.name) : pathText(b.path))).join(' + ');

function type(t: Type): string {
  switch (t.kind) {
    case 'path':
      return pathText(t.path);
    case 'ref': {
      const inner = type(t.to);
      const wrap = (t.to.kind === 'impl' || t.to.kind === 'dyn') && t.to.bounds.length > 1;
      return `&${t.lifetime ? `${lifetime(t.lifetime)} ` : ''}${t.mut ? 'mut ' : ''}${wrap ? `(${inner})` : inner}`;
    }
    case 'tuple':
      return t.items.length === 1 ? `(${type(t.items[0]!)},)` : `(${join(t.items.map(type))})`;
    case 'slice':
      return `[${type(t.of)}]`;
    case 'fn': {
      const params = t.params.map(type);
      const signature =
        params.length >= 4
          ? `fn(\n${params.map((param) => `        ${param}`).join(',\n')},\n    )`
          : `fn(${join(params)})`;
      return `${signature}${t.ret ? ` -> ${type(t.ret)}` : ''}`;
    }
    case 'impl':
    case 'dyn':
      return `${t.kind} ${bounds(t.bounds)}`;
  }
}

function pat(p: Pat): string {
  switch (p.kind) {
    case 'wild':
      return '_';
    case 'ident':
      return `${p.ref ? 'ref ' : ''}${p.mut ? 'mut ' : ''}${p.name}`;
    case 'lit':
      if (p.neg && p.value.kind !== 'int' && p.value.kind !== 'float')
        throw new Error('Only numeric literal patterns may be negated');
      return `${p.neg ? '-' : ''}${literal(p.value)}`;
    case 'path':
      return pathText(p.path, true);
    case 'tuple':
      return p.items.length === 1 ? `(${pat(p.items[0]!)},)` : `(${join(p.items.map(pat))})`;
    case 'tupleStruct':
      return `${pathText(p.path, true)}(${join(p.items.map(pat))})`;
    case 'struct': {
      const fields = p.fields.map((f) => (f.pat ? `${f.name}: ${pat(f.pat)}` : f.name));
      if (p.rest) fields.push('..');
      return `${pathText(p.path, true)} {${fields.length ? ` ${join(fields)} ` : ''}}`;
    }
    case 'ref': {
      const inner = pat(p.pat);
      const wrap = p.pat.kind === 'or' || (p.pat.kind === 'ident' && p.pat.mut && !p.pat.ref);
      return `&${p.mut ? 'mut ' : ''}${wrap ? `(${inner})` : inner}`;
    }
    case 'or':
      return p.alts.map(pat).join(' | ');
  }
}

/** Rust requires PatternNoTopAlt in let statements and function or closure parameters. */
function binding(p: Pat, annotation?: Type): string {
  const pattern = p.kind === 'or' ? `(${pat(p)})` : pat(p);
  return annotation ? `${pattern}: ${type(annotation)}` : pattern;
}

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

// prettier-ignore
const BIN: Record<BinaryOp, number> = {
  '*': 11, '/': 11, '%': 11, '+': 10, '-': 10, '<<': 9, '>>': 9, '&': 8, '^': 7, '|': 6,
  '==': 5, '!=': 5, '<': 5, '>': 5, '<=': 5, '>=': 5, '&&': 4, '||': 3,
  '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '&=': 1, '^=': 1, '|=': 1, '<<=': 1, '>>=': 1,
};
const UNARY = 13;
const CAST = 12;
const POSTFIX = 14;

function prec(e: Expr): number {
  switch (e.kind) {
    case 'binary':
      return BIN[e.op];
    case 'unary':
      return UNARY;
    case 'cast':
      return CAST;
    case 'field':
    case 'method':
    case 'call':
    case 'try':
    case 'await':
      return POSTFIX;
    case 'closure':
    case 'return':
    case 'break':
      return 0;
    default:
      return 16;
  }
}

const blockLike = (e: Expr) =>
  e.kind === 'if' ||
  e.kind === 'match' ||
  e.kind === 'block' ||
  e.kind === 'for' ||
  e.kind === 'while';

/** `a as T < b` or `x + a as T < b` would open generic arguments on `T`. */
function endsWithCast(e: Expr): boolean {
  if (e.kind === 'cast') return true;
  if (e.kind === 'binary') {
    const p = BIN[e.op];
    const rmin = p === 1 ? 1 : p === 5 ? 6 : p + 1;
    return prec(e.right) >= rmin && endsWithCast(e.right);
  }
  return false;
}

/** `let ... else` forbids an initializer that ends in `}`. */
function endsWithBrace(e: Expr): boolean {
  if (blockLike(e) || e.kind === 'struct') return true;
  if (e.kind === 'binary') return endsWithBrace(e.right);
  if (e.kind === 'unary') return endsWithBrace(e.expr);
  if (e.kind === 'closure') return e.ret !== undefined || endsWithBrace(e.body);
  if (e.kind === 'return' || e.kind === 'break') return e.value ? endsWithBrace(e.value) : false;
  return false;
}

/** `flat`: return a single line or undefined. `noStruct`: an `if`/`match` head. `stmt`: an
 * expression in statement, tail or arm position, where an `if` never takes the one-line form.
 * `lead`: the leftmost operand of such an expression, where a block-like operand would end it.
 * `used`: columns already taken on the first line after the indentation; `trail`: columns the
 * enclosing syntax still needs after the expression (`;`, `,`, `)` or ` {`). */
type Ctx = {
  ind: number;
  flat?: boolean;
  noStruct?: boolean;
  stmt?: boolean;
  lead?: boolean;
  used?: number;
  trail?: number;
  /** The outermost argument list must break: its one-line form was already refused. */
  brk?: boolean;
  /** A closure takes a block, because its arguments do not fit on the line without one. */
  block?: boolean;
};
type Out = string | undefined;

const start = (c: Ctx) => pad(c.ind).length + (c.used ?? 0);
const fits = (text: string, c: Ctx, limit = MAX) =>
  !text.includes('\n') && start(c) + text.length + (c.trail ?? 0) <= limit;
const firstFits = (text: string, c: Ctx) => start(c) + text.split('\n')[0]!.length <= MAX;
const lineCount = (text: string) => text.split('\n').length;
/** The context continuing on the same line after `prefix`. */
function after(c: Ctx, prefix: string, trail = c.trail): Ctx {
  const nl = prefix.lastIndexOf('\n');
  const used = nl < 0 ? (c.used ?? 0) + prefix.length : prefix.length - nl - 1 - pad(c.ind).length;
  return { ...c, used, trail };
}

function operand(e: Expr, min: number, c: Ctx, leading = false): Out {
  const lead = leading && c.lead;
  if (prec(e) >= min && !(c.noStruct && e.kind === 'struct') && !(lead && blockLike(e)))
    return expr(e, { ...c, stmt: false, lead, brk: false });
  const inner = expr(e, {
    ind: c.ind,
    flat: c.flat,
    used: (c.used ?? 0) + 1,
    trail: (c.trail ?? 0) + 1,
  });
  if (inner === undefined) {
    if (tracking) lastMarks = [];
    return undefined;
  }
  if (tracking) {
    const shifted: RelativeMark[] = [];
    shiftMarks(takeMarks(), 1, shifted);
    lastMarks = shifted;
  }
  return `(${inner})`;
}

function stmtExpr(e: Expr, ind: number, trail = 0, used = 0): string {
  return expr(e, { ind, stmt: true, lead: !blockLike(e), used, trail })!;
}

/** `lhs = rhs`: the value on the same line when its first line fits, else on the next line
 * when that is a single line, saves more than one line or opens no argument list at the end of
 * its first line, as rustfmt does. A struct field
 * (`field`) moves its value to the next line only when the same line cannot hold it. */
function assign(lhs: string, e: Expr, c: Ctx, field = false): string {
  const same = expr(e, after({ ...c, stmt: false, lead: false }, `${lhs} `));
  const sameMarks = takeMarks();
  const finishSame = () => {
    if (tracking) {
      const merged: RelativeMark[] = [];
      shiftMarks(sameMarks, lhs.length + 1, merged);
      lastMarks = merged;
    }
    return `${lhs} ${same}`;
  };
  if (same !== undefined && (fits(`${lhs} ${same}`, c) || lhs.includes('\n'))) return finishSame();
  const nextCtx: Ctx = { ind: c.ind + 1, trail: c.trail, noStruct: c.noStruct };
  const next = expr(e, nextCtx)!;
  const nextMarks = takeMarks();
  const brokenPrefix = `${lhs}\n${pad(c.ind + 1)}`;
  const finishBroken = () => {
    if (tracking) {
      const merged: RelativeMark[] = [];
      shiftMarks(nextMarks, brokenPrefix.length, merged);
      lastMarks = merged;
    }
    return `${brokenPrefix}${next}`;
  };
  if (same === undefined || !same.includes('\n') || !firstFits(`${lhs} ${same}`, c))
    return finishBroken();
  // A value that is too wide on its own line too, such as by a long string, stays.
  if (
    field ||
    next.split('\n').some((line, i) => (i ? 0 : pad(c.ind + 1).length) + line.length > MAX)
  )
    return finishSame();
  const opens = (text: string) => /[([{]$/.exec(text.split('\n')[0]!)?.[0];
  if (
    fits(next, nextCtx) ||
    lineCount(same) > lineCount(next) + 1 ||
    (opens(same) && opens(same) !== opens(next))
  )
    return finishBroken();
  return finishSame();
}

/** Closure and arm bodies may span lines only as these expressions; others take a block. */
function multiLineBody(e: Expr): boolean {
  if (e.kind === 'match' || e.kind === 'block' || e.kind === 'struct') return true;
  if (e.kind === 'unary') return multiLineBody(e.expr);
  if (e.kind === 'cast') return multiLineBody(e.expr);
  if (e.kind === 'try') return multiLineBody(e.expr);
  return false;
}

/** Call-like argument list: one line within `limit`, else overflow a trailing block-like
 * argument, else one argument per line with a trailing comma. */
function list(items: Expr[], c: Ctx, open: string, close: string, limit = CALL): Out {
  if (!items.length) {
    if (tracking) lastMarks = [];
    return `${open}${close}`;
  }
  const flatMarks: RelativeMark[][] = [];
  const flat = items.map((a) => {
    const out = expr(a, { ind: c.ind, flat: true });
    flatMarks.push(takeMarks());
    return out;
  });
  if (!c.brk && flat.every((a) => a !== undefined)) {
    const text = join(flat as string[]);
    if (
      ((items.length === 1 &&
        (['binary', 'cast'].includes(items[0]!.kind) ||
          (open === '[' && chainLength(items[0]!) === 1))) ||
        text.length <= limit) &&
      (c.flat || fits(`${open}${text}${close}`, c))
    ) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        let cursor = open.length;
        for (let i = 0; i < flat.length; i++) {
          if (i > 0) cursor += 2;
          shiftMarks(flatMarks[i]!, cursor, merged);
          cursor += flat[i]!.length;
        }
        lastMarks = merged;
      }
      return `${open}${text}${close}`;
    }
  }
  if (c.flat) {
    if (tracking) lastMarks = [];
    return undefined;
  }
  const last = items.at(-1)!;
  const head = flat.slice(0, -1);
  // rustfmt overflows a trailing closure or block, and the only argument when it is itself a
  // call, literal, tuple or control expression (`can_be_overflowed_expr`).
  // A borrow, dereference, cast or `?` overflows as its operand would.
  let inner: Expr = last;
  while (inner.kind === 'unary' || inner.kind === 'cast' || inner.kind === 'try')
    inner = inner.expr;
  const overflow =
    (['closure', 'block'].includes(inner.kind) &&
      !(inner.kind === 'closure' && items.slice(0, -1).some((a) => a.kind === 'closure'))) ||
    (items.length === 1 &&
      [
        'call',
        'method',
        'macro',
        'tuple',
        'array',
        'struct',
        'match',
        'if',
        'for',
        'while',
      ].includes(inner.kind));
  // A lone closure that does not overflow stays on one line whenever the line holds it,
  // beyond the argument width.
  if (items.length === 1 && inner.kind === 'closure' && flat[0] !== undefined) {
    const text = `${open}${flat[0]}${close}`;
    if (!c.brk && fits(text, c)) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(flatMarks[0]!, open.length, merged);
        lastMarks = merged;
      }
      return text;
    }
  }
  if (overflow && head.every((a) => a !== undefined)) {
    const lead = `${open}${head.length ? `${join(head as string[])}, ` : ''}`;
    // A chain that must break hangs from a bracket. In a call it is not overflowed: the
    // arguments go one per line.
    if (
      inner.kind === 'method' &&
      open !== '[' &&
      (chainLength(inner) > 1 || expr(inner.on, { ind: c.ind, flat: true }) === undefined)
    ) {
      takeMarks();
      return vertical(items, c, open, close);
    }
    takeMarks();
    const at = after({ ind: c.ind, used: c.used }, lead, (c.trail ?? 0) + close.length);
    let tail = expr(last, { ...at, brk: true })!;
    if (last.kind === 'closure' && !last.ret && head.length && !tail.includes('\n')) {
      takeMarks();
      tail = expr(last, { ...at, block: true })!;
    }
    const tailMarks = takeMarks();
    const text = `${lead}${tail}${close}`;
    const [first, second] = text.split('\n');
    // rustfmt first tries a lone closure that holds only an `if`-`else` without the braces around it.
    const unbraced =
      items.length === 1 && inner.kind === 'closure' && holdsOnlyIfElse(inner.body)
        ? second!.trim().length - 1
        : 0;
    const reserve = (c.trail ?? 0) + close.length + (inner.kind === 'closure' ? 1 : 0) + unbraced;
    if (tail.includes('\n') && start(c) + first!.length + reserve <= MAX) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        let cursor = open.length;
        for (let i = 0; i < head.length; i++) {
          if (i > 0) cursor += 2;
          shiftMarks(flatMarks[i]!, cursor, merged);
          cursor += head[i]!.length;
        }
        shiftMarks(tailMarks, lead.length, merged);
        lastMarks = merged;
      }
      return text;
    }
  }
  return vertical(items, c, open, close);
}

function holdsOnlyIfElse(body: Expr): boolean {
  if (body.kind !== 'block') return false;
  const { stmts, tail } = body.block;
  const only = tail ?? (stmts[0]?.kind === 'expr' ? stmts[0].expr : undefined);
  return stmts.length + (tail ? 1 : 0) === 1 && only?.kind === 'if' && only.else !== undefined;
}

function vertical(items: Expr[], c: Ctx, open: string, close: string): string {
  const simple =
    items.length > 1 &&
    items.every(
      (a) =>
        a.kind === 'path' &&
        !a.path.global &&
        a.path.segments.length === 1 &&
        !a.path.segments[0]!.args &&
        a.path.segments[0]!.name.length <= 10
    );
  if (simple) {
    const prefix = pad(c.ind + 1);
    const packedLines: string[] = [];
    const merged: RelativeMark[] = [];
    let current = '';
    let lineOffset = open.length + 1;
    for (const a of items) {
      const name = (a as Extract<Expr, { kind: 'path' }>).path.segments[0]!.name;
      const next = current ? `${current}, ${name}` : name;
      if (current && prefix.length + next.length + 2 > MAX) {
        const lineText = `${prefix}${current},`;
        packedLines.push(lineText);
        lineOffset += lineText.length + 1;
        current = name;
        if (tracking) {
          const o = rustOrigins.get(a);
          if (o) merged.push({ offset: lineOffset + prefix.length, origin: o });
        }
      } else {
        if (tracking) {
          const o = rustOrigins.get(a);
          if (o) {
            merged.push({
              offset: lineOffset + prefix.length + (current ? current.length + 2 : 0),
              origin: o,
            });
          }
        }
        current = next;
      }
    }
    if (current) packedLines.push(`${prefix}${current},`);
    if (tracking) lastMarks = merged;
    return `${open}\n${packedLines.join('\n')}\n${pad(c.ind)}${close}`;
  }
  const merged: RelativeMark[] = [];
  const indent = pad(c.ind + 1);
  let out = `${open}\n`;
  for (let i = 0; i < items.length; i++) {
    if (i > 0) out += '\n';
    const itemText = expr(items[i]!, { ind: c.ind + 1, trail: 1 })!;
    shiftMarks(takeMarks(), out.length + indent.length, merged);
    out += `${indent}${itemText},`;
  }
  out += `\n${pad(c.ind)}${close}`;
  if (tracking) lastMarks = merged;
  return out;
}

function block(
  b: Block,
  ind: number,
  label?: string,
  asyncBlock?: boolean,
  move?: boolean
): string {
  const head = `${asyncBlock ? (move ? 'async move ' : 'async ') : ''}${label ? `${lifetime(label)}: ` : ''}`;
  if (!b.stmts.length && !b.tail) {
    if (tracking) lastMarks = [];
    return `${head}{}`;
  }
  const merged: RelativeMark[] = [];
  const indent = pad(ind + 1);
  let out = `${head}{\n`;
  for (let i = 0; i < b.stmts.length; i++) {
    if (i > 0) out += '\n';
    const text = stmt(b.stmts[i]!, ind + 1);
    shiftMarks(takeMarks(), out.length + indent.length, merged);
    out += indent + text;
  }
  if (b.tail) {
    if (b.stmts.length) out += '\n';
    const diverges = b.tail.kind === 'return' || b.tail.kind === 'break';
    const text = stmtExpr(b.tail, ind + 1, diverges ? 1 : 0);
    shiftMarks(takeMarks(), out.length + indent.length, merged);
    out += indent + text + (diverges ? ';' : '');
  }
  out += `\n${pad(ind)}}`;
  if (tracking) lastMarks = merged;
  return out;
}

function cond(k: Cond, c: Ctx): Out {
  const head = { ind: c.ind, flat: c.flat, noStruct: true, used: c.used, trail: c.trail };
  if (k.kind !== 'let') return operand(k, 0, head);
  if (!c.flat && prec(k.expr) >= 5 && k.expr.kind !== 'struct')
    return assign(`let ${pat(k.pat)} =`, k.expr, head);
  const value = operand(k.expr, 5, head);
  if (value === undefined) {
    if (tracking) lastMarks = [];
    return undefined;
  }
  const prefix = `let ${pat(k.pat)} = `;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(takeMarks(), prefix.length, merged);
    lastMarks = merged;
  }
  return `${prefix}${value}`;
}

function ifExpr(e: If, c: Ctx): Out {
  const els = e.else;
  if (!c.stmt && els && !('kind' in els) && !e.then.stmts.length && !els.stmts.length) {
    const flat = { ind: c.ind, flat: true };
    const tail = (b: Block) => {
      if (!b.tail) {
        if (tracking) lastMarks = [];
        return '';
      }
      return expr(b.tail, flat);
    };
    const kOut = cond(e.cond, flat);
    const kMarks = takeMarks();
    const aOut = tail(e.then);
    const aMarks = takeMarks();
    const bOut = tail(els);
    const bMarks = takeMarks();
    if (kOut !== undefined && aOut !== undefined && bOut !== undefined) {
      const k = kOut ? ` ${kOut} ` : '';
      const a = aOut ? ` ${aOut} ` : '';
      const b = bOut ? ` ${bOut} ` : '';
      const text = `if${k}{${a}} else {${b}}`;
      if (text.length <= SHORT_IF) {
        if (tracking) {
          const merged: RelativeMark[] = [];
          if (kOut) shiftMarks(kMarks, 3, merged);
          if (aOut) shiftMarks(aMarks, 2 + k.length + 2, merged);
          if (bOut) shiftMarks(bMarks, 2 + k.length + 1 + a.length + 8 + 1, merged);
          lastMarks = merged;
        }
        return text;
      }
    }
  }
  if (c.flat) {
    if (tracking) lastMarks = [];
    return undefined;
  }
  // A condition that spans lines puts the opening brace on its own line, unless its last line
  // only closes brackets at the `if` indentation.
  const head = cond(e.cond, after({ ind: c.ind, used: c.used }, 'if ', 2))!;
  const headMarks = takeMarks();
  const last = head.slice(head.lastIndexOf('\n') + 1);
  const own =
    head.includes('\n') &&
    (!/^\s*[)\]}?>]+$/.test(last) || /^\s*/.exec(last)![0].length > pad(c.ind).length);
  // Beside an else, rustfmt opens an empty block over two lines.
  const arm = (b: Block) => {
    if (els && !b.stmts.length && !b.tail) {
      if (tracking) lastMarks = [];
      return `{\n${pad(c.ind)}}`;
    }
    return block(b, c.ind);
  };
  const merged: RelativeMark[] = [];
  shiftMarks(headMarks, 3, merged);
  const thenPrefix = `if ${head}${own ? `\n${pad(c.ind)}` : ' '}`;
  const thenText = arm(e.then);
  shiftMarks(takeMarks(), thenPrefix.length, merged);
  let text = `${thenPrefix}${thenText}`;
  if (els) {
    const elsePrefix = `${text} else `;
    const elseText =
      'kind' in els
        ? ifExpr(els, { ...after({ ind: c.ind, used: c.used }, elsePrefix), stmt: true })!
        : arm(els);
    const elseMarks = takeMarks();
    if ('kind' in els) {
      const o = rustOrigins.get(els);
      if (o && tracking) merged.push({ offset: elsePrefix.length, origin: o });
    }
    shiftMarks(elseMarks, elsePrefix.length, merged);
    text = `${elsePrefix}${elseText}`;
  }
  if (tracking) lastMarks = merged;
  return text;
}

/** One line when it fits, a broken call or struct body after `=>`, else a block body. */
function arm(a: Arm, ind: number): string {
  let guardText = '';
  let guardMarks: RelativeMark[] = [];
  if (a.guard) {
    guardText = expr(a.guard, { ind })!;
    guardMarks = takeMarks();
  }
  const patText = pat(a.pat);
  const head = `${patText}${a.guard ? ` if ${guardText}` : ''} =>`;
  const merged: RelativeMark[] = [];
  if (a.guard) shiftMarks(guardMarks, patText.length + 4, merged);
  const body = a.body;
  if (body.kind === 'block' && !body.label) {
    const bodyText = block(body.block, ind);
    shiftMarks(takeMarks(), head.length + 1, merged);
    if (tracking) {
      const o = rustOrigins.get(body);
      if (o) merged.push({ offset: head.length + 1, origin: o });
      lastMarks = merged;
    }
    return `${head} ${bodyText}`;
  }
  const diverges = body.kind === 'return' || body.kind === 'break';
  const text = stmtExpr(body, ind, 1, head.length + 1);
  const textMarks = takeMarks();
  const next = stmtExpr(body, ind + 1, diverges ? 1 : 0);
  const nextMarks = takeMarks();
  const wrapPrefix = `${head} {\n${pad(ind + 1)}`;
  const finishWrapped = () => {
    shiftMarks(nextMarks, wrapPrefix.length, merged);
    if (tracking) lastMarks = merged;
    return `${wrapPrefix}${next}${diverges ? ';' : ''}\n${pad(ind)}}`;
  };
  const finishInline = () => {
    shiftMarks(textMarks, head.length + 1, merged);
    if (tracking) lastMarks = merged;
    return `${head} ${text},`;
  };
  if (body.kind === 'if') return finishWrapped();
  if (fits(`${head} ${text},`, { ind })) return finishInline();
  if (!next.includes('\n')) return finishWrapped();
  const open = ['struct', 'call', 'method', 'macro', 'match'].includes(body.kind);
  if (open && fits(`${head} ${text.split('\n')[0]}`, { ind })) return finishInline();
  return finishWrapped();
}

/** Chain items after the root: methods and fields both count, as in rustfmt's chains. */
function chainLength(e: Expr): number {
  if (e.kind === 'method' || e.kind === 'field') return 1 + chainLength(e.on);
  if (e.kind === 'await') return 1 + chainLength(e.expr);
  return e.kind === 'try' ? chainLength(e.expr) : 0;
}

const suffix = (e: Extract<Expr, { kind: 'method' }>) =>
  `.${e.name}${e.generics?.length ? `::<${join(e.generics.map(genericArg))}>` : ''}`;

/** A call chain stays on one line within the chain width, else breaks before every method. */
function method(e: Extract<Expr, { kind: 'method' }>, c: Ctx): Out {
  const chained = chainLength(e) > 1;
  const flatOn = operand(e.on, POSTFIX, { ...c, flat: true }, true);
  const flatOnMarks = takeMarks();
  const flatArgs = flatOn === undefined ? undefined : list(e.args, { ...c, flat: true }, '(', ')');
  const flatArgsMarks = flatOn === undefined ? [] : takeMarks();
  if (flatArgs !== undefined) {
    const suf = suffix(e);
    const text = `${flatOn}${suf}${flatArgs}`;
    if ((!chained || text.length <= CALL) && (c.flat || fits(text, c))) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(flatOnMarks, 0, merged);
        shiftMarks(flatArgsMarks, flatOn!.length + suf.length, merged);
        lastMarks = merged;
      }
      return text;
    }
  }
  if (c.flat) {
    if (tracking) lastMarks = [];
    return undefined;
  }
  if (!chained) {
    const receiver = operand(e.on, POSTFIX, { ...c, trail: 0, brk: false }, true)!;
    const recvMarks = takeMarks();
    // After a multiline receiver call or match expression, the method starts the next line.
    const broken =
      receiver.includes('\n') && ['call', 'method', 'macro', 'array', 'match'].includes(e.on.kind)
        ? `\n${pad(c.ind)}`
        : '';
    const on = `${receiver}${broken}${suffix(e)}`;
    const overArgs = list(e.args, after(c, on), '(', ')')!;
    const overArgsMarks = takeMarks();
    const over = `${on}${overArgs}`;
    const finishOver = () => {
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(recvMarks, 0, merged);
        shiftMarks(overArgsMarks, on.length, merged);
        lastMarks = merged;
      }
      return over;
    };
    // rustfmt (`format_last_child`): a receiver wider than one indent starts a chain whose
    // one call overflows only when that spans five lines or the call alone on the next line
    // takes as many lines.
    if (receiver.includes('\n') || receiver.length <= 4) return finishOver();
    const lines = lineCount(over);
    if (firstFits(over, c) && lines >= 5) return finishOver();
    const name = suffix(e);
    const ind = c.ind + 1;
    const ownArgs = list(e.args, { ind, used: name.length, trail: c.trail }, '(', ')')!;
    const ownArgsMarks = takeMarks();
    const own = `${name}${ownArgs}`;
    if (!firstFits(over, c) || lineCount(own) < lines) {
      const prefix = `${receiver}\n${pad(ind)}${name}`;
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(recvMarks, 0, merged);
        shiftMarks(ownArgsMarks, prefix.length, merged);
        lastMarks = merged;
      }
      return `${receiver}\n${pad(ind)}${own}`;
    }
    return finishOver();
  }
  // rustfmt (`format_last_child`): the last call overflows from a one-line receiver when its
  // opening stays within the chain width and it spans five lines, or no fewer on its own line.
  if (flatOn !== undefined) {
    const on = `${flatOn}${suffix(e)}`;
    const args = list(e.args, after(c, on), '(', ')')!;
    const argsMarks = takeMarks();
    const over = `${on}${args}`;
    const lines = lineCount(over);
    if (lines > 1 && over.indexOf('\n') <= CALL && firstFits(over, c)) {
      const ind = c.ind + 1;
      const own = list(e.args, { ind, used: suffix(e).length, trail: c.trail }, '(', ')')!;
      takeMarks();
      if (lines >= 5 || lineCount(own) >= lines) {
        if (tracking) {
          const merged: RelativeMark[] = [];
          shiftMarks(flatOnMarks, 0, merged);
          shiftMarks(argsMarks, on.length, merged);
          lastMarks = merged;
        }
        return over;
      }
    }
  }
  const parts: Extract<Expr, { kind: 'method' | 'field' | 'try' | 'await' }>[] = [];
  let root: Expr = e as Expr;
  while (
    root.kind === 'method' ||
    root.kind === 'field' ||
    root.kind === 'try' ||
    root.kind === 'await'
  ) {
    parts.unshift(root);
    root = root.kind === 'try' || root.kind === 'await' ? root.expr : root.on;
  }
  let out = operand(root, POSTFIX, { ...c, trail: 0 }, true)!;
  const merged: RelativeMark[] = [];
  shiftMarks(takeMarks(), 0, merged);
  // A root no wider than one indent keeps the first item on its line; every other item,
  // field or method, starts its own line.
  const joined = !out.includes('\n') && out.length <= 4 && !c.used;
  parts.forEach((part, i) => {
    if (part.kind === 'try') {
      out += '?';
      return;
    }
    const name =
      part.kind === 'await' ? '.await' : part.kind === 'field' ? `.${part.name}` : suffix(part);
    const lead = i === 0 && joined ? out : '';
    const used = (lead ? (c.used ?? 0) : 0) + lead.length + name.length;
    const ind = lead ? c.ind : c.ind + 1;
    const argsText =
      part.kind === 'field' || part.kind === 'await'
        ? ''
        : list(part.args, { ind, used, trail: c.trail }, '(', ')')!;
    const argsMarks = part.kind === 'field' || part.kind === 'await' ? [] : takeMarks();
    const text = `${name}${argsText}`;
    const partOffset = lead ? out.length : out.length + 1 + pad(c.ind + 1).length;
    if (tracking && part !== e) {
      const o = rustOrigins.get(part);
      if (o) merged.push({ offset: partOffset, origin: o });
    }
    shiftMarks(argsMarks, partOffset + name.length, merged);
    out = lead ? `${out}${text}` : `${out}\n${pad(c.ind + 1)}${text}`;
  });
  if (tracking) lastMarks = merged;
  return out;
}

function expr(e: Expr, c: Ctx): Out {
  const out = exprInner(e, c);
  if (tracking) {
    if (out === undefined) {
      lastMarks = [];
    } else {
      const o = rustOrigins.get(e);
      if (o) lastMarks = [{ offset: 0, origin: o }, ...lastMarks];
    }
  }
  return out;
}

function exprInner(e: Expr, c: Ctx): Out {
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
      if (tracking) lastMarks = [];
      return literal(e);
    case 'path':
      if (tracking) lastMarks = [];
      return pathText(e.path, true);
    case 'field': {
      const on = operand(e.on, POSTFIX, c, true);
      if (on === undefined) return undefined;
      // After a receiver that spans lines, the field starts the next line.
      const broken =
        on.includes('\n') &&
        ['call', 'method', 'macro', 'struct', 'match', 'field'].includes(e.on.kind)
          ? `\n${pad(c.ind)}`
          : '';
      return `${on}${broken}.${e.name}`;
    }
    case 'try': {
      const on = operand(e.expr, POSTFIX, c, true);
      return on === undefined ? undefined : `${on}?`;
    }
    case 'await':
      return exprAwait(e, c);
    case 'call':
      return exprCall(e, c);
    case 'method':
      return method(e, c);
    case 'unary':
      return exprUnary(e, c);
    case 'binary':
      return exprBinary(e, c);
    case 'struct':
      return exprStruct(e, c);
    case 'tuple':
      if (e.items.length === 1) {
        const one = expr(e.items[0]!, { ind: c.ind, flat: c.flat });
        if (one === undefined) return undefined;
        if (tracking) {
          const merged: RelativeMark[] = [];
          shiftMarks(takeMarks(), 1, merged);
          lastMarks = merged;
        }
        return `(${one},)`;
      }
      return list(e.items, c, '(', ')');
    case 'array':
      return list(e.items, c, '[', ']');
    case 'cast': {
      const inner = operand(e.expr, CAST, c, true);
      if (inner === undefined) return undefined;
      const text = `${inner} as ${type(e.to)}`;
      return c.flat || inner.includes('\n') || fits(text, c)
        ? text
        : `${inner}\n${pad(c.ind + 1)}as ${type(e.to)}`;
    }
    case 'for':
      return exprFor(e, c);
    case 'while':
      return exprWhile(e, c);
    case 'block':
      return c.flat && (e.block.stmts.length || e.block.tail)
        ? undefined
        : block(e.block, c.ind, e.label, e.async, e.move);
    case 'if':
      return ifExpr(e, c);
    case 'match':
      return exprMatch(e, c);
    case 'closure':
      return exprClosure(e, c);
    case 'macro': {
      const head = `${pathText(e.path, true)}!`;
      const args = e.brackets ? list(e.args, c, '[', ']') : list(e.args, c, '(', ')');
      if (args === undefined) return undefined;
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(takeMarks(), head.length, merged);
        lastMarks = merged;
      }
      return `${head}${args}`;
    }
    case 'return':
    case 'break':
      return exprReturnOrBreak(e, c);
  }
}

function exprAwait(e: Extract<Expr, { kind: 'await' }>, c: Ctx): Out {
  if (chainLength(e) > 1 && !c.flat) {
    const flat = operand(e.expr, POSTFIX, { ...c, flat: true }, true);
    const flatMarks = takeMarks();
    if (flat !== undefined) {
      const text = `${flat}.await`;
      if (text.length <= CALL && fits(text, c)) {
        if (tracking) lastMarks = flatMarks;
        return text;
      }
    }
    const parts: Extract<Expr, { kind: 'method' | 'field' | 'try' | 'await' }>[] = [];
    let root: Expr = e;
    while (
      root.kind === 'method' ||
      root.kind === 'field' ||
      root.kind === 'try' ||
      root.kind === 'await'
    ) {
      parts.unshift(root);
      root = root.kind === 'try' || root.kind === 'await' ? root.expr : root.on;
    }
    let out = operand(root, POSTFIX, { ...c, trail: 0 }, true)!;
    const merged: RelativeMark[] = [];
    shiftMarks(takeMarks(), 0, merged);
    const joined = !out.includes('\n') && out.length <= 4 && !c.used;
    parts.forEach((part, i) => {
      if (part.kind === 'try') {
        out += '?';
        return;
      }
      const name =
        part.kind === 'await' ? '.await' : part.kind === 'field' ? `.${part.name}` : suffix(part);
      const lead = i === 0 && joined ? out : '';
      const used = (lead ? (c.used ?? 0) : 0) + lead.length + name.length;
      const ind = lead ? c.ind : c.ind + 1;
      const argsText =
        part.kind === 'field' || part.kind === 'await'
          ? ''
          : list(part.args, { ind, used, trail: c.trail }, '(', ')')!;
      const argsMarks = part.kind === 'field' || part.kind === 'await' ? [] : takeMarks();
      const text = `${name}${argsText}`;
      const partOffset = lead ? out.length : out.length + 1 + pad(c.ind + 1).length;
      if (tracking && part !== e) {
        const o = rustOrigins.get(part);
        if (o) merged.push({ offset: partOffset, origin: o });
      }
      shiftMarks(argsMarks, partOffset + name.length, merged);
      out = lead ? `${out}${text}` : `${out}\n${pad(c.ind + 1)}${text}`;
    });
    if (tracking) lastMarks = merged;
    return out;
  }
  const on = operand(e.expr, POSTFIX, c, true);
  if (on === undefined) return undefined;
  const broken =
    on.includes('\n') && ['call', 'method', 'macro', 'struct'].includes(e.expr.kind)
      ? `\n${pad(c.ind)}`
      : '';
  return `${on}${broken}.await`;
}

function exprCall(e: Extract<Expr, { kind: 'call' }>, c: Ctx): Out {
  const callee = operand(
    e.fn,
    e.fn.kind === 'field' ? 16 : POSTFIX,
    { ...c, trail: 0, brk: false },
    true
  );
  const calleeMarks = takeMarks();
  if (callee === undefined) return undefined;
  // rustfmt formats the only argument of a callee no wider than one indent as if the
  // callee were part of it.
  const [only] = e.args;
  if (e.args.length === 1 && callee.length <= 4 && !c.flat) {
    const arg = expr(only!, after(c, `${callee}(`, (c.trail ?? 0) + 1));
    const argMarks = takeMarks();
    if (arg !== undefined) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(calleeMarks, 0, merged);
        shiftMarks(argMarks, callee.length + 1, merged);
        lastMarks = merged;
      }
      return `${callee}(${arg})`;
    }
  }
  const args = list(e.args, after(c, callee), '(', ')');
  const argsMarks = takeMarks();
  if (args === undefined) return undefined;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(calleeMarks, 0, merged);
    shiftMarks(argsMarks, callee.length, merged);
    lastMarks = merged;
  }
  return `${callee}${args}`;
}

function exprUnary(e: Extract<Expr, { kind: 'unary' }>, c: Ctx): Out {
  const prefix = e.op === '&mut' ? '&mut ' : e.op;
  const inner = operand(e.expr, UNARY, after(c, prefix));
  if (inner === undefined) return undefined;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(takeMarks(), prefix.length, merged);
    lastMarks = merged;
  }
  return `${prefix}${inner}`;
}

function exprBinary(e: Extract<Expr, { kind: 'binary' }>, c: Ctx): Out {
  const p = BIN[e.op];
  const [lmin, rmin] = p === 1 ? [2, 1] : p === 5 ? [6, 6] : [p, p + 1];
  const flat = { ...c, flat: true };
  // `a as T < b` (or `x + a as T < b`) would open generic arguments on `T`.
  const lm = endsWithCast(e.left) && (e.op === '<' || e.op === '<<') ? CAST + 1 : lmin;
  const l = operand(e.left, lm, flat, true);
  const lMarks = takeMarks();
  const r = l === undefined ? undefined : operand(e.right, rmin, flat);
  const rMarks = l === undefined ? [] : takeMarks();
  if (r !== undefined) {
    const text = `${l} ${e.op} ${r}`;
    if (c.flat || fits(text, c)) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        shiftMarks(lMarks, 0, merged);
        shiftMarks(rMarks, l!.length + e.op.length + 2, merged);
        lastMarks = merged;
      }
      return text;
    }
  }
  if (c.flat) return undefined;
  if (p === 1) {
    const lhs = operand(e.left, lmin, { ...c, trail: 0 }, true)!;
    const lhsMarks = takeMarks();
    const assigned = assign(`${lhs} ${e.op}`, e.right, c);
    const assignMarks = takeMarks();
    if (tracking) {
      const merged: RelativeMark[] = [];
      shiftMarks(lhsMarks, 0, merged);
      shiftMarks(assignMarks, 0, merged);
      lastMarks = merged;
    }
    return assigned;
  }
  // Break before every operator of a same-precedence chain, as rustfmt does.
  const rest: [BinaryOp, Expr][] = [];
  let first: Expr = e;
  while (first.kind === 'binary' && BIN[first.op] === p && (first === e || (p !== 1 && p !== 5))) {
    rest.unshift([first.op, first.right]);
    first = first.left;
  }
  const firstOp = rest[0]![0];
  const firstMin = endsWithCast(first) && (firstOp === '<' || firstOp === '<<') ? CAST + 1 : lmin;
  let out = operand(first, firstMin, { ...c, trail: 0 }, true)!;
  const merged: RelativeMark[] = [];
  shiftMarks(takeMarks(), 0, merged);
  rest.forEach(([op, r], i) => {
    const trail = i === rest.length - 1 ? c.trail : 0;
    // rustfmt (`rewrite_pairs_multiline`) keeps an operand, possibly multi-line, on the
    // previous line when that line, indentation included, ends before the nested indent
    // (`}) + if …`), so the operand would otherwise be orphaned.
    const broken = out.includes('\n');
    const line = broken ? out.slice(out.lastIndexOf('\n') + 1) : out;
    const last = line.trimStart();
    const width = last.length + (broken ? 0 : (c.used ?? 0));
    if ((broken ? line.length : start(c) + line.length) <= pad(c.ind + 1).length) {
      const snug = operand(r, rmin, { ind: c.ind, used: width + op.length + 2, trail });
      const snugMarks = takeMarks();
      if (snug !== undefined) {
        shiftMarks(snugMarks, out.length + op.length + 2, merged);
        out += ` ${op} ${snug}`;
        return;
      }
    }
    const inner = { ind: c.ind + 1, used: op.length + 1, trail };
    const rhs = operand(r, rmin, inner)!;
    const sep = `\n${pad(c.ind + 1)}${op} `;
    shiftMarks(takeMarks(), out.length + sep.length, merged);
    out += `${sep}${rhs}`;
  });
  if (tracking) lastMarks = merged;
  return out;
}

function exprStruct(e: Extract<Expr, { kind: 'struct' }>, c: Ctx): Out {
  const head = pathText(e.path, true);
  if (!e.fields.length) {
    if (tracking) lastMarks = [];
    return `${head} {}`;
  }
  const fieldFlatMarks: RelativeMark[][] = [];
  const field = (f: { name: string; value?: Expr }, k: Ctx) => {
    if (!f.value) {
      fieldFlatMarks.push([]);
      return f.name;
    }
    const v = expr(f.value, k);
    const vMarks = takeMarks();
    const shifted: RelativeMark[] = [];
    shiftMarks(vMarks, f.name.length + 2, shifted);
    fieldFlatMarks.push(shifted);
    return v === undefined ? undefined : `${f.name}: ${v}`;
  };
  const flat = e.fields.map((f) => field(f, { ind: c.ind, flat: true }));
  if (flat.every((f) => f !== undefined)) {
    const body = join(flat as string[]);
    const text = `${head} { ${body} }`;
    if (body.length <= STRUCT_LIT && (c.flat || fits(text, c))) {
      if (tracking) {
        const merged: RelativeMark[] = [];
        let cursor = head.length + 3;
        for (let i = 0; i < flat.length; i++) {
          if (i > 0) cursor += 2;
          shiftMarks(fieldFlatMarks[i]!, cursor, merged);
          cursor += flat[i]!.length;
        }
        lastMarks = merged;
      }
      return text;
    }
  }
  if (c.flat) return undefined;
  const merged: RelativeMark[] = [];
  const indent = pad(c.ind + 1);
  let out = `${head} {\n`;
  for (let i = 0; i < e.fields.length; i++) {
    if (i > 0) out += '\n';
    const f = e.fields[i]!;
    const k = { ind: c.ind + 1, trail: 1 };
    const entry = f.value ? assign(`${f.name}:`, f.value, k, true) : f.name;
    const entryMarks = f.value ? takeMarks() : [];
    shiftMarks(entryMarks, out.length + indent.length, merged);
    out += `${indent}${entry},`;
  }
  out += `\n${pad(c.ind)}}`;
  if (tracking) lastMarks = merged;
  return out;
}

function exprFor(e: Extract<Expr, { kind: 'for' }>, c: Ctx): Out {
  if (c.flat) return undefined;
  const patText = pat(e.pat);
  const iter = operand(e.iter, 0, { ind: c.ind, noStruct: true })!;
  const iterMarks = takeMarks();
  const bodyText = block(e.body, c.ind);
  const bodyMarks = takeMarks();
  const prefix = `for ${patText} in `;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(iterMarks, prefix.length, merged);
    shiftMarks(bodyMarks, prefix.length + iter.length + 1, merged);
    lastMarks = merged;
  }
  return `${prefix}${iter} ${bodyText}`;
}

function exprWhile(e: Extract<Expr, { kind: 'while' }>, c: Ctx): Out {
  if (c.flat) return undefined;
  const condText = cond(e.cond, { ind: c.ind })!;
  const condMarks = takeMarks();
  const bodyText = block(e.body, c.ind);
  const bodyMarks = takeMarks();
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(condMarks, 6, merged);
    shiftMarks(bodyMarks, 6 + condText.length + 1, merged);
    lastMarks = merged;
  }
  return `while ${condText} ${bodyText}`;
}

function exprMatch(e: Extract<Expr, { kind: 'match' }>, c: Ctx): Out {
  if (c.flat) return undefined;
  const on = operand(e.on, 0, {
    ...after({ ind: c.ind, used: c.used }, 'match '),
    noStruct: true,
    trail: 2,
  })!;
  const onMarks = takeMarks();
  if (!e.arms.length) {
    if (tracking) {
      const merged: RelativeMark[] = [];
      shiftMarks(onMarks, 6, merged);
      lastMarks = merged;
    }
    return `match ${on} {}`;
  }
  const merged: RelativeMark[] = [];
  shiftMarks(onMarks, 6, merged);
  const indent = pad(c.ind + 1);
  let out = `match ${on} {\n`;
  for (let i = 0; i < e.arms.length; i++) {
    if (i > 0) out += '\n';
    const armText = arm(e.arms[i]!, c.ind + 1);
    shiftMarks(takeMarks(), out.length + indent.length, merged);
    out += indent + armText;
  }
  out += `\n${pad(c.ind)}}`;
  if (tracking) lastMarks = merged;
  return out;
}

function exprClosure(e: Extract<Expr, { kind: 'closure' }>, c: Ctx): Out {
  const params = e.params.map((p) => binding(p.pat, p.type));
  let head = `${e.move ? 'move ' : ''}|${join(params)}|`;
  let body: Out;
  let bodyMarks: RelativeMark[] = [];
  if (e.ret) {
    head += ` -> ${type(e.ret)}`;
    const b = e.body.kind === 'block' ? e.body.block : { stmts: [], tail: e.body };
    const tail = !b.stmts.length && b.tail ? expr(b.tail, { ind: c.ind, flat: true }) : undefined;
    const tailMarks = !b.stmts.length && b.tail ? takeMarks() : [];
    if (tail) {
      body = `{ ${tail} }`;
      shiftMarks(tailMarks, 2, bodyMarks);
    } else if (c.flat && (b.stmts.length || b.tail)) {
      body = undefined;
    } else {
      body = block(b, c.ind);
      bodyMarks = takeMarks();
    }
  } else if (c.block) {
    body = block({ stmts: [], tail: e.body }, c.ind);
    bodyMarks = takeMarks();
  } else {
    body = operand(e.body, 0, { ...c, flat: true });
    bodyMarks = takeMarks();
    if (body === undefined || (!c.flat && !fits(`${head} ${body}`, c))) {
      if (c.flat) return undefined;
      const inline = multiLineBody(e.body) ? operand(e.body, 0, after(c, `${head} `)) : undefined;
      const inlineMarks = multiLineBody(e.body) ? takeMarks() : [];
      if (inline) {
        body = inline;
        bodyMarks = inlineMarks;
      } else {
        body = block({ stmts: [], tail: e.body }, c.ind);
        bodyMarks = takeMarks();
      }
    }
  }
  if (body === undefined) return undefined;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(bodyMarks, head.length + 1, merged);
    lastMarks = merged;
  }
  return `${head} ${body}`;
}

function exprReturnOrBreak(e: Extract<Expr, { kind: 'return' | 'break' }>, c: Ctx): Out {
  let head: string = e.kind;
  if (e.kind === 'break' && e.label) head += ` ${lifetime(e.label)}`;
  if (!e.value) {
    if (tracking) lastMarks = [];
    return head;
  }
  const value = operand(e.value, 0, after(c, `${head} `));
  if (value === undefined) return undefined;
  if (tracking) {
    const merged: RelativeMark[] = [];
    shiftMarks(takeMarks(), head.length + 1, merged);
    lastMarks = merged;
  }
  return `${head} ${value}`;
}

// ---------------------------------------------------------------------------
// Statements and items
// ---------------------------------------------------------------------------

function stmt(s: Stmt, ind: number): string {
  const out = stmtInner(s, ind);
  if (tracking) {
    const o = rustOrigins.get(s);
    if (o) lastMarks = [{ offset: 0, origin: o }, ...lastMarks];
  }
  return out;
}

function stmtInner(s: Stmt, ind: number): string {
  if (s.kind === 'item') return item(s.item, ind);
  if (s.kind === 'expr')
    return blockLike(s.expr) ? stmtExpr(s.expr, ind) : `${stmtExpr(s.expr, ind, 1)};`;
  let text = `let ${binding(s.pat, s.type)}`;
  if (!s.init) {
    if (tracking) lastMarks = [];
    return `${text};`;
  }
  if (!s.else) return `${assign(`${text} =`, s.init, { ind, trail: 1 })};`;
  const wrap = endsWithBrace(s.init) || (s.init.kind === 'binary' && BIN[s.init.op] <= 4);
  const rawInit = expr(s.init, { ind })!;
  const initMarks = takeMarks();
  const init = wrap ? `(${rawInit})` : rawInit;
  const initPrefix = `${text} = `;
  const merged: RelativeMark[] = [];
  shiftMarks(initMarks, initPrefix.length + (wrap ? 1 : 0), merged);
  text += ` = ${init} else `;
  const tail =
    !s.else.stmts.length && s.else.tail ? expr(s.else.tail, { ind, flat: true }) : undefined;
  const tailMarks = !s.else.stmts.length && s.else.tail ? takeMarks() : [];
  if (tail && `${text}{ ${tail} };`.length <= SHORT_IF) {
    shiftMarks(tailMarks, text.length + 2, merged);
    if (tracking) lastMarks = merged;
    return `${text}{ ${tail} };`;
  }
  const elseText = block(s.else, ind);
  shiftMarks(takeMarks(), text.length, merged);
  if (tracking) lastMarks = merged;
  return `${text}${elseText};`;
}

function meta(m: Meta, ind: number, limit: number): string {
  const head = pathText(m.path);
  if (m.value) return `${head} = ${literal(m.value)}`;
  if (!m.args) return head;
  const args = m.args.map((a) => meta(a, ind + 1, Infinity));
  const flat = join(args);
  if (flat.length <= limit) return `${head}(${flat})`;
  return `${head}(\n${args.map((a) => pad(ind + 1) + a).join(',\n')}\n${pad(ind)})`;
}

function decorations(d: Decorated, ind: number): string {
  let out = '';
  if (d.doc !== undefined)
    for (const line of d.doc.split(/\r\n|\r|\n/))
      out += `///${line ? ` ${line}` : ''}\n${pad(ind)}`;
  for (const a of d.attrs ?? []) out += `#[${meta(a.meta, ind, ATTR)}]\n${pad(ind)}`;
  return out;
}

function generics(gs: GenericParam[] | undefined): string {
  if (!gs?.length) return '';
  const params = gs.map((g) =>
    g.kind === 'lifetime'
      ? lifetime(g.name)
      : g.bounds?.length
        ? `${g.name}: ${bounds(g.bounds)}`
        : g.name
  );
  return `<${join(params)}>`;
}

function whereClause(preds: WherePred[] | undefined, ind: number, semi = false): string {
  if (!preds?.length) return '';
  if (semi) {
    const lines = preds.map(
      (w, i) =>
        `${pad(ind + 1)}${type(w.type)}: ${bounds(w.bounds)}${i === preds.length - 1 ? ';' : ','}`
    );
    return `\n${pad(ind)}where\n${lines.join('\n')}`;
  }
  const lines = preds.map((w) => `${pad(ind + 1)}${type(w.type)}: ${bounds(w.bounds)},`);
  return `\n${pad(ind)}where\n${lines.join('\n')}\n${pad(ind)}`;
}

/** Fields of a struct or variant; `limit` is the one-line width for named fields (0: never). */
function fields(f: Fields, ind: number, limit: number, used = 0): string {
  if (f.kind === 'unit') return '';
  const vis = (v?: Vis) => (v ? `${v} ` : '');
  if (f.kind === 'tuple') {
    const items = f.fields.map((x) => `${decorations(x, ind + 1)}${vis(x.vis)}${type(x.type)}`);
    const flat = join(items);
    if (!flat.includes('\n') && pad(ind).length + used + flat.length + 2 <= MAX) return `(${flat})`;
    return `(\n${items.map((x) => `${pad(ind + 1)}${x},`).join('\n')}\n${pad(ind)})`;
  }
  if (!f.fields.length) return ' {}';
  const items = f.fields.map(
    (x) => `${decorations(x, ind + 1)}${vis(x.vis)}${x.name}: ${type(x.type)}`
  );
  const flat = join(items);
  if (!flat.includes('\n') && flat.length <= limit) return ` { ${flat} }`;
  return ` {\n${items.map((x) => `${pad(ind + 1)}${x},`).join('\n')}\n${pad(ind)}}`;
}

function param(p: Param): string {
  if (p.kind === 'param') return binding(p.pat, p.type);
  const ref = p.ref ? `&${p.lifetime ? `${lifetime(p.lifetime)} ` : ''}` : '';
  return `${ref}${p.mut ? 'mut ' : ''}self`;
}

function useTree(u: UseTree): string {
  const prefix = u.path.join('::');
  const sep = prefix ? '::' : '';
  if ('glob' in u) return `${prefix}${sep}*`;
  if ('group' in u) return `${prefix}${sep}{${join(u.group.map(useTree))}}`;
  return u.alias ? `${prefix} as ${u.alias}` : prefix;
}

function item(it: Item, ind: number): string {
  const deco = decorations(it, ind);
  const vis = it.vis ? `${it.vis} ` : '';
  const head = `${deco}${vis}`;
  const finish = (out: string, childMarks: RelativeMark[] = [], childOffset = 0): string => {
    if (tracking) {
      const merged: RelativeMark[] = [];
      const o = rustOrigins.get(it);
      if (o) merged.push({ offset: deco.length, origin: o });
      shiftMarks(childMarks, childOffset, merged);
      lastMarks = merged;
    }
    return out;
  };
  switch (it.kind) {
    case 'struct': {
      const sig = `${vis}struct ${it.name}${generics(it.generics)}`;
      const body = fields(it.fields, ind, 0, sig.length + 1);
      return finish(`${deco}${sig}${body}${it.fields.kind === 'named' ? '' : ';'}`);
    }
    case 'enum': {
      // Like rustfmt: once any variant spans lines, every struct variant does.
      const layout = (limit: number) =>
        it.variants.map(
          (v) =>
            `${pad(ind + 1)}${decorations(v, ind + 1)}${v.name}${fields(v.fields, ind + 1, limit, v.name.length + 1)},`
        );
      let variants = layout(VARIANT);
      if (variants.some((v) => v.includes('\n'))) variants = layout(0);
      const body = variants.length ? `{\n${variants.join('\n')}\n${pad(ind)}}` : '{}';
      return finish(`${head}enum ${it.name}${generics(it.generics)} ${body}`);
    }
    case 'type': {
      const bound = it.bounds?.length ? `: ${bounds(it.bounds)}` : '';
      const rhs = it.type ? ` = ${type(it.type)}` : '';
      return finish(`${head}type ${it.name}${generics(it.generics)}${bound}${rhs};`);
    }
    case 'const':
    case 'static': {
      const assigned = assign(`${vis}${it.kind} ${it.name}: ${type(it.type)} =`, it.value, {
        ind,
        trail: 1,
      });
      return finish(`${deco}${assigned};`, takeMarks(), deco.length);
    }
    case 'fn': {
      const name = `${vis}${it.const ? 'const ' : ''}fn ${it.name}${generics(it.generics)}`;
      const ret = it.ret ? ` -> ${type(it.ret)}` : '';
      const params = it.params.map(param);
      const where = whereClause(it.where, ind, !it.body);
      let sig = `${name}(${join(params)})${ret}`;
      const tail = where ? '' : it.body ? ' {' : ';';
      if (params.length && pad(ind).length + sig.length + tail.length > MAX)
        sig = `${name}(\n${params.map((p) => `${pad(ind + 1)}${p},`).join('\n')}\n${pad(ind)})${ret}`;
      if (!it.body) return finish(`${deco}${sig}${where || ';'}`);
      const body = block(it.body, ind);
      const bodyMarks = takeMarks();
      const prefix = `${deco}${sig}${where}${where ? '' : ' '}`;
      const formattedBody = where ? body.replace(/^\{\}$/, `{\n${pad(ind)}}`) : body;
      return finish(`${prefix}${formattedBody}`, bodyMarks, prefix.length);
    }
    case 'trait': {
      const supers = it.supertraits?.length ? `: ${bounds(it.supertraits)}` : '';
      const where = whereClause(it.where, ind);
      const body = items(it.items, ind + 1);
      const bodyMarks = takeMarks();
      const prefix = `${head}trait ${it.name}${generics(it.generics)}${supers}${where}${where ? '' : ' '}`;
      return finish(
        `${prefix}${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`,
        bodyMarks,
        prefix.length + 2
      );
    }
    case 'impl': {
      const target = `${it.trait ? `${pathText(it.trait)} for ` : ''}${type(it.self)}`;
      const where = whereClause(it.where, ind);
      const body = items(it.items, ind + 1);
      const bodyMarks = takeMarks();
      const prefix = `${head}impl${generics(it.generics)} ${target}${where}${where ? '' : ' '}`;
      return finish(
        `${prefix}${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`,
        bodyMarks,
        prefix.length + 2
      );
    }
    case 'mod': {
      if (!it.items) return finish(`${head}mod ${it.name};`);
      const body = items(it.items, ind + 1);
      const bodyMarks = takeMarks();
      const prefix = `${head}mod ${it.name} `;
      return finish(
        `${prefix}${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`,
        bodyMarks,
        prefix.length + 2
      );
    }
    case 'use':
      return finish(`${head}use ${it.global ? '::' : ''}${useTree(it.tree)};`);
  }
}

/** Items at one indentation level; a blank line separates them unless both are one-line items
 * of the same kind. */
function items(list: Item[], ind: number): string {
  const indent = pad(ind);
  const entries = list.map((it) => {
    const body = item(it, ind);
    return { text: indent + body, marks: takeMarks() };
  });
  const oneLine = (i: number) => !entries[i]!.text.includes('\n');
  let out = '';
  const merged: RelativeMark[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (i > 0) {
      const compact = list[i - 1]!.kind === list[i]!.kind && oneLine(i - 1) && oneLine(i);
      out += compact ? '\n' : '\n\n';
    }
    shiftMarks(entry.marks, out.length + indent.length, merged);
    out += entry.text;
  }
  if (tracking) lastMarks = merged;
  return out;
}

export const printExpr = (e: Expr, ind = 0): string => expr(e, { ind })!;
export const printItems = (list: Item[]): string => `${items(list, 0)}\n`;

/**
 * Print Rust AST items and emit both a standard Source Map v3 and structured
 * authored-origin table without changing a single byte of `printItems` output.
 */
export function printItemsWithOrigins(
  list: Item[],
  options: SourceMapEmitOptions = {}
): EmittedArtifact {
  tracking = true;
  lastMarks = [];
  let code: string;
  let rawMarks: RelativeMark[];
  try {
    code = `${items(list, 0)}\n`;
    rawMarks = takeMarks();
  } finally {
    tracking = false;
    lastMarks = [];
  }
  const lineStarts = computeLineStarts(code);
  const marks: GeneratedSpanMark[] = rawMarks.map((mark) => {
    const pos = offsetToLineCol(lineStarts, mark.offset);
    return {
      generatedLine: pos.line,
      generatedColumn: pos.column,
      source: mark.origin.source,
      ...(mark.origin.name ? { name: mark.origin.name } : {}),
    };
  });
  return buildEmittedArtifact(code, marks, options);
}
