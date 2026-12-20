/**
 * Rust syntax tree and printer for generated host code. Lowering decides what the tree says; the
 * printer only lays it out: parentheses where Rust's grammar requires them and rustfmt's default
 * line-width heuristics (edition 2021). Strings carry identifiers, lifetimes, labels and literal
 * or doc text only, never Rust syntax.
 */

export type Lifetime = { kind: 'lifetime'; name: string };
export type Path = { global?: boolean; segments: Segment[] };
/** `fn` is the parenthesized form of trait arguments: `Fn(&str) -> bool`. */
export type Segment = { name: string; args?: GenericArg[]; fn?: { params: Type[]; ret?: Type } };
export type GenericArg = Type | Lifetime;
export type Bound = Lifetime | { kind: 'path'; path: Path };
export type Type =
  | { kind: 'path'; path: Path }
  | { kind: 'ref'; to: Type; mut?: boolean; lifetime?: string }
  | { kind: 'tuple'; items: Type[] }
  | { kind: 'slice'; of: Type }
  | { kind: 'fn'; params: Type[]; ret?: Type }
  | { kind: 'impl' | 'dyn'; bounds: Bound[] };

export type UnaryOp = '-' | '!' | '*' | '&' | '&mut';
// prettier-ignore
export type BinaryOp =
  | '*' | '/' | '%' | '+' | '-' | '<<' | '>>' | '&' | '^' | '|'
  | '==' | '!=' | '<' | '>' | '<=' | '>=' | '&&' | '||'
  | '=' | '+=' | '-=' | '*=' | '/=' | '%=' | '&=' | '^=' | '|=' | '<<=' | '>>=';
export type Literal =
  | { kind: 'bool'; value: boolean }
  | { kind: 'int'; value: bigint | number; hex?: boolean; suffix?: string }
  | { kind: 'float'; value: number; suffix?: string }
  | { kind: 'str'; value: string };
export type Block = { stmts: Stmt[]; tail?: Expr };
export type Cond = Expr | { kind: 'let'; pat: Pat; expr: Expr };
export type If = { kind: 'if'; cond: Cond; then: Block; else?: Block | If };
export type Arm = { pat: Pat; guard?: Expr; body: Expr };
export type ClosureParam = { pat: Pat; type?: Type };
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
export type Meta = { path: Path; args?: Meta[]; value?: Literal };
export type Attr = { meta: Meta };
type Decorated = { doc?: string; attrs?: Attr[] };
type Common = Decorated & { vis?: Vis };
export type GenericParam = Lifetime | { kind: 'type'; name: string; bounds?: Bound[] };
export type WherePred = { type: Type; bounds: Bound[] };
export type Field = Common & { name: string; type: Type };
export type Fields =
  | { kind: 'named'; fields: Field[] }
  | { kind: 'tuple'; fields: (Common & { type: Type })[] }
  | { kind: 'unit' };
export type Variant = Decorated & { name: string; fields: Fields };
export type Param =
  | { kind: 'self'; ref?: boolean; mut?: boolean; lifetime?: string }
  | { kind: 'param'; pat: Pat; type: Type };
export type UseTree = { path: string[] } & (
  | { alias?: string }
  | { glob: true }
  | { group: UseTree[] }
);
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

export function type(t: Type): string {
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
    case 'fn':
      return `fn(${join(t.params.map(type))})${t.ret ? ` -> ${type(t.ret)}` : ''}`;
    case 'impl':
    case 'dyn':
      return `${t.kind} ${bounds(t.bounds)}`;
  }
}

export function pat(p: Pat): string {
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
  return inner === undefined ? undefined : `(${inner})`;
}

function stmtExpr(e: Expr, ind: number, trail = 0, used = 0): string {
  return expr(e, { ind, stmt: true, lead: !blockLike(e), used, trail })!;
}

/** `lhs = rhs`: the value on the same line when its first line fits, else on the next line
 * when that is a single line or saves more than one line, as rustfmt does. A struct field
 * (`field`) moves its value to the next line only when the same line cannot hold it. */
function assign(lhs: string, e: Expr, c: Ctx, field = false): string {
  const same = expr(e, after({ ...c, stmt: false, lead: false }, `${lhs} `));
  if (same !== undefined && fits(`${lhs} ${same}`, c)) return `${lhs} ${same}`;
  const nextCtx: Ctx = { ind: c.ind + 1, trail: c.trail };
  const next = expr(e, nextCtx)!;
  const broken = `${lhs}\n${pad(c.ind + 1)}${next}`;
  if (same === undefined || !same.includes('\n') || !firstFits(`${lhs} ${same}`, c)) return broken;
  if (field) return `${lhs} ${same}`;
  if (fits(next, nextCtx) || lineCount(same) > lineCount(next) + 1) return broken;
  return `${lhs} ${same}`;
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
  if (!items.length) return `${open}${close}`;
  const flat = items.map((a) => expr(a, { ind: c.ind, flat: true }));
  if (!c.brk && flat.every((a) => a !== undefined)) {
    const text = join(flat as string[]);
    if (
      ((items.length === 1 && items[0]!.kind === 'binary') || text.length <= limit) &&
      (c.flat || fits(`${open}${text}${close}`, c))
    )
      return `${open}${text}${close}`;
  }
  if (c.flat) return undefined;
  const last = items.at(-1)!;
  const head = flat.slice(0, -1);
  // rustfmt overflows a trailing closure or block-like argument, and the only argument when
  // it is itself a call, literal, tuple or control expression (`combine_control_expr`).
  // A borrow, dereference, cast or `?` overflows as its operand would.
  let inner: Expr = last;
  while (inner.kind === 'unary' || inner.kind === 'cast' || inner.kind === 'try')
    inner = inner.expr;
  const overflow =
    (['closure', 'struct', 'block', 'match'].includes(inner.kind) &&
      !(inner.kind === 'closure' && items.slice(0, -1).some((a) => a.kind === 'closure'))) ||
    (items.length === 1 &&
      ['call', 'method', 'macro', 'tuple', 'array', 'if', 'for', 'while'].includes(inner.kind));
  // A lone closure that does not overflow stays on one line whenever the line holds it,
  // beyond the argument width.
  if (items.length === 1 && inner.kind === 'closure' && flat[0] !== undefined) {
    const text = `${open}${flat[0]}${close}`;
    if (!c.brk && fits(text, c)) return text;
  }
  if (overflow && head.every((a) => a !== undefined)) {
    const lead = `${open}${head.length ? `${join(head as string[])}, ` : ''}`;
    // A chain that must break is not overflowed: the arguments go one per line.
    if (
      inner.kind === 'method' &&
      (chainLength(inner) > 1 || expr(inner.on, { ind: c.ind, flat: true }) === undefined)
    )
      return vertical(items, c, open, close);
    const tail = expr(last, {
      ...after({ ind: c.ind, used: c.used }, lead, (c.trail ?? 0) + close.length),
      brk: true,
    })!;
    const text = `${lead}${tail}${close}`;
    const reserve = (c.trail ?? 0) + close.length + (inner.kind === 'closure' ? 1 : 0);
    if (tail.includes('\n') && start(c) + text.split('\n')[0]!.length + reserve <= MAX) return text;
  }
  return vertical(items, c, open, close);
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
    let current = '';
    for (const a of items) {
      const name = (a as Extract<Expr, { kind: 'path' }>).path.segments[0]!.name;
      const next = current ? `${current}, ${name}` : name;
      if (current && prefix.length + next.length + 2 > MAX) {
        packedLines.push(`${prefix}${current},`);
        current = name;
      } else {
        current = next;
      }
    }
    if (current) packedLines.push(`${prefix}${current},`);
    return `${open}\n${packedLines.join('\n')}\n${pad(c.ind)}${close}`;
  }
  const lines = items.map((a) => `${pad(c.ind + 1)}${expr(a, { ind: c.ind + 1, trail: 1 })!},`);
  return `${open}\n${lines.join('\n')}\n${pad(c.ind)}${close}`;
}

function block(
  b: Block,
  ind: number,
  label?: string,
  asyncBlock?: boolean,
  move?: boolean
): string {
  const head = `${asyncBlock ? (move ? 'async move ' : 'async ') : ''}${label ? `${lifetime(label)}: ` : ''}`;
  if (!b.stmts.length && !b.tail) return `${head}{}`;
  const lines = b.stmts.map((s) => pad(ind + 1) + stmt(s, ind + 1));
  if (b.tail) {
    const diverges = b.tail.kind === 'return' || b.tail.kind === 'break';
    lines.push(pad(ind + 1) + stmtExpr(b.tail, ind + 1, diverges ? 1 : 0) + (diverges ? ';' : ''));
  }
  return `${head}{\n${lines.join('\n')}\n${pad(ind)}}`;
}

function cond(k: Cond, c: Ctx): Out {
  const head = { ind: c.ind, flat: c.flat, noStruct: true, used: c.used, trail: c.trail };
  if (k.kind !== 'let') return operand(k, 0, head);
  const value = operand(k.expr, 5, head);
  return value === undefined ? undefined : `let ${pat(k.pat)} = ${value}`;
}

function ifExpr(e: If, c: Ctx): Out {
  const els = e.else;
  if (!c.stmt && els && !('kind' in els) && !e.then.stmts.length && !els.stmts.length) {
    const flat = { ind: c.ind, flat: true };
    const tail = (b: Block) => (b.tail ? expr(b.tail, flat) : '');
    const parts = [cond(e.cond, flat), tail(e.then), tail(els)];
    if (parts.every((p) => p !== undefined)) {
      const [k, a, b] = parts.map((p) => (p ? ` ${p} ` : ''));
      const text = `if${k}{${a}} else {${b}}`;
      if (text.length <= SHORT_IF) return text;
    }
  }
  if (c.flat) return undefined;
  // A condition that spans lines puts the opening brace on its own line, unless its last line
  // only closes brackets at the `if` indentation.
  const head = cond(e.cond, after({ ind: c.ind, used: c.used }, 'if ', 2))!;
  const last = head.slice(head.lastIndexOf('\n') + 1);
  const own =
    head.includes('\n') &&
    (!/^\s*[)\]}?>]+$/.test(last) || /^\s*/.exec(last)![0].length > pad(c.ind).length);
  // Beside an else, rustfmt opens an empty block over two lines.
  const arm = (b: Block) =>
    els && !b.stmts.length && !b.tail ? `{\n${pad(c.ind)}}` : block(b, c.ind);
  let text = `if ${head}${own ? `\n${pad(c.ind)}` : ' '}${arm(e.then)}`;
  if (els)
    text += ` else ${'kind' in els ? ifExpr(els, { ...after({ ind: c.ind, used: c.used }, `${text} else `), stmt: true })! : arm(els)}`;
  return text;
}

/** One line when it fits, a broken call or struct body after `=>`, else a block body. */
function arm(a: Arm, ind: number): string {
  const head = `${pat(a.pat)}${a.guard ? ` if ${expr(a.guard, { ind })!}` : ''} =>`;
  const body = a.body;
  if (body.kind === 'block' && !body.label) return `${head} ${block(body.block, ind)}`;
  const diverges = body.kind === 'return' || body.kind === 'break';
  const text = stmtExpr(body, ind, 1, head.length + 1);
  const next = stmtExpr(body, ind + 1, diverges ? 1 : 0);
  const wrapped = `${head} {\n${pad(ind + 1)}${next}${diverges ? ';' : ''}\n${pad(ind)}}`;
  if (body.kind === 'if') return wrapped;
  if (fits(`${head} ${text},`, { ind })) return `${head} ${text},`;
  if (!next.includes('\n')) return wrapped;
  const open = ['struct', 'call', 'method', 'macro', 'match'].includes(body.kind);
  if (open && fits(`${head} ${text.split('\n')[0]}`, { ind })) return `${head} ${text},`;
  return wrapped;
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
  const flatArgs = flatOn === undefined ? undefined : list(e.args, { ...c, flat: true }, '(', ')');
  if (flatArgs !== undefined) {
    const text = `${flatOn}${suffix(e)}${flatArgs}`;
    if ((!chained || text.length <= CALL) && (c.flat || fits(text, c))) return text;
  }
  if (c.flat) return undefined;
  if (!chained) {
    const receiver = operand(e.on, POSTFIX, { ...c, trail: 0, brk: false }, true)!;
    // After a multiline receiver call or match expression, the method starts the next line.
    const broken =
      receiver.includes('\n') && ['call', 'method', 'macro', 'array', 'match'].includes(e.on.kind)
        ? `\n${pad(c.ind)}`
        : '';
    const on = `${receiver}${broken}${suffix(e)}`;
    const over = `${on}${list(e.args, after(c, on), '(', ')')!}`;
    // rustfmt (`format_last_child`): a receiver wider than one indent starts a chain whose
    // one call overflows only when that spans five lines or the call alone on the next line
    // takes as many lines.
    if (receiver.includes('\n') || receiver.length <= 4) return over;
    const lines = lineCount(over);
    if (firstFits(over, c) && lines >= 5) return over;
    const name = suffix(e);
    const ind = c.ind + 1;
    const own = `${name}${list(e.args, { ind, used: name.length, trail: c.trail }, '(', ')')!}`;
    return !firstFits(over, c) || lineCount(own) < lines ? `${receiver}\n${pad(ind)}${own}` : over;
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
    const text =
      part.kind === 'field' || part.kind === 'await'
        ? name
        : `${name}${list(part.args, { ind, used, trail: c.trail }, '(', ')')!}`;
    out = lead ? `${out}${text}` : `${out}\n${pad(c.ind + 1)}${text}`;
  });
  return out;
}

function expr(e: Expr, c: Ctx): Out {
  switch (e.kind) {
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
      return literal(e);
    case 'path':
      return pathText(e.path, true);
    case 'field': {
      const on = operand(e.on, POSTFIX, c, true);
      if (on === undefined) return undefined;
      // After a receiver that spans lines, the field starts the next line.
      const broken =
        on.includes('\n') && ['call', 'method', 'macro', 'struct'].includes(e.on.kind)
          ? `\n${pad(c.ind)}`
          : '';
      return `${on}${broken}.${e.name}`;
    }
    case 'try': {
      const on = operand(e.expr, POSTFIX, c, true);
      return on === undefined ? undefined : `${on}?`;
    }
    case 'await': {
      if (chainLength(e) > 1 && !c.flat) {
        const flat = operand(e.expr, POSTFIX, { ...c, flat: true }, true);
        if (flat !== undefined) {
          const text = `${flat}.await`;
          if (text.length <= CALL && fits(text, c)) return text;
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
        const joined = !out.includes('\n') && out.length <= 4 && !c.used;
        parts.forEach((part, i) => {
          if (part.kind === 'try') {
            out += '?';
            return;
          }
          const name =
            part.kind === 'await'
              ? '.await'
              : part.kind === 'field'
                ? `.${part.name}`
                : suffix(part);
          const lead = i === 0 && joined ? out : '';
          const used = (lead ? (c.used ?? 0) : 0) + lead.length + name.length;
          const ind = lead ? c.ind : c.ind + 1;
          const text =
            part.kind === 'field' || part.kind === 'await'
              ? name
              : `${name}${list(part.args, { ind, used, trail: c.trail }, '(', ')')!}`;
          out = lead ? `${out}${text}` : `${out}\n${pad(c.ind + 1)}${text}`;
        });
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
    case 'call': {
      const callee = operand(
        e.fn,
        e.fn.kind === 'field' ? 16 : POSTFIX,
        { ...c, trail: 0, brk: false },
        true
      );
      if (callee === undefined) return undefined;
      // rustfmt formats the only argument of a callee no wider than one indent as if the
      // callee were part of it.
      const [only] = e.args;
      if (e.args.length === 1 && callee.length <= 4 && !c.flat) {
        const arg = expr(only!, after(c, `${callee}(`, (c.trail ?? 0) + 1));
        if (arg !== undefined) return `${callee}(${arg})`;
      }
      const args = list(e.args, after(c, callee), '(', ')');
      return args === undefined ? undefined : `${callee}${args}`;
    }
    case 'method':
      return method(e, c);
    case 'unary': {
      const inner = operand(e.expr, UNARY, c);
      return inner === undefined ? undefined : `${e.op === '&mut' ? '&mut ' : e.op}${inner}`;
    }
    case 'binary': {
      const p = BIN[e.op];
      const [lmin, rmin] = p === 1 ? [2, 1] : p === 5 ? [6, 6] : [p, p + 1];
      const flat = { ...c, flat: true };
      // `a as T < b` (or `x + a as T < b`) would open generic arguments on `T`.
      const lm = endsWithCast(e.left) && (e.op === '<' || e.op === '<<') ? CAST + 1 : lmin;
      const l = operand(e.left, lm, flat, true);
      const r = l === undefined ? undefined : operand(e.right, rmin, flat);
      if (r !== undefined) {
        const text = `${l} ${e.op} ${r}`;
        if (c.flat || fits(text, c)) return text;
      }
      if (c.flat) return undefined;
      if (p === 1)
        return assign(`${operand(e.left, lmin, { ...c, trail: 0 }, true)!} ${e.op}`, e.right, c);
      // Break before every operator of a same-precedence chain, as rustfmt does.
      const rest: [BinaryOp, Expr][] = [];
      let first: Expr = e;
      while (
        first.kind === 'binary' &&
        BIN[first.op] === p &&
        (first === e || (p !== 1 && p !== 5))
      ) {
        rest.unshift([first.op, first.right]);
        first = first.left;
      }
      const firstOp = rest[0]![0];
      const firstMin =
        endsWithCast(first) && (firstOp === '<' || firstOp === '<<') ? CAST + 1 : lmin;
      let out = operand(first, firstMin, { ...c, trail: 0 }, true)!;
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
          if (snug !== undefined) {
            out += ` ${op} ${snug}`;
            return;
          }
        }
        const inner = { ind: c.ind + 1, used: op.length + 1, trail };
        out += `\n${pad(c.ind + 1)}${op} ${operand(r, rmin, inner)!}`;
      });
      return out;
    }
    case 'struct': {
      const head = pathText(e.path, true);
      if (!e.fields.length) return `${head} {}`;
      const field = (f: { name: string; value?: Expr }, k: Ctx) => {
        if (!f.value) return f.name;
        const v = expr(f.value, k);
        return v === undefined ? undefined : `${f.name}: ${v}`;
      };
      const flat = e.fields.map((f) => field(f, { ind: c.ind, flat: true }));
      if (flat.every((f) => f !== undefined)) {
        const body = join(flat as string[]);
        const text = `${head} { ${body} }`;
        if (body.length <= STRUCT_LIT && (c.flat || fits(text, c))) return text;
      }
      if (c.flat) return undefined;
      const lines = e.fields.map((f) => {
        const k = { ind: c.ind + 1, trail: 1 };
        return `${pad(c.ind + 1)}${f.value ? assign(`${f.name}:`, f.value, k, true) : f.name},`;
      });
      return `${head} {\n${lines.join('\n')}\n${pad(c.ind)}}`;
    }
    case 'tuple':
      if (e.items.length === 1) {
        const one = expr(e.items[0]!, { ind: c.ind, flat: c.flat });
        return one === undefined ? undefined : `(${one},)`;
      }
      return list(e.items, c, '(', ')');
    case 'array':
      return list(e.items, c, '[', ']');
    case 'cast': {
      const inner = operand(e.expr, CAST, c, true);
      return inner === undefined ? undefined : `${inner} as ${type(e.to)}`;
    }
    case 'for': {
      if (c.flat) return undefined;
      const iter = operand(e.iter, 0, { ind: c.ind, noStruct: true })!;
      return `for ${pat(e.pat)} in ${iter} ${block(e.body, c.ind)}`;
    }
    case 'while': {
      if (c.flat) return undefined;
      return `while ${cond(e.cond, { ind: c.ind })!} ${block(e.body, c.ind)}`;
    }
    case 'block':
      return c.flat && (e.block.stmts.length || e.block.tail)
        ? undefined
        : block(e.block, c.ind, e.label, e.async, e.move);
    case 'if':
      return ifExpr(e, c);
    case 'match': {
      if (c.flat) return undefined;
      const on = operand(e.on, 0, { ind: c.ind, noStruct: true })!;
      if (!e.arms.length) return `match ${on} {}`;
      const arms = e.arms.map((a) => pad(c.ind + 1) + arm(a, c.ind + 1));
      return `match ${on} {\n${arms.join('\n')}\n${pad(c.ind)}}`;
    }
    case 'closure': {
      const params = e.params.map((p) => (p.type ? `${pat(p.pat)}: ${type(p.type)}` : pat(p.pat)));
      let head = `${e.move ? 'move ' : ''}|${join(params)}|`;
      let body: Out;
      if (e.ret) {
        head += ` -> ${type(e.ret)}`;
        const b = e.body.kind === 'block' ? e.body.block : { stmts: [], tail: e.body };
        const tail = !b.stmts.length && b.tail && expr(b.tail, { ind: c.ind, flat: true });
        if (tail) body = `{ ${tail} }`;
        else body = c.flat && (b.stmts.length || b.tail) ? undefined : block(b, c.ind);
      } else {
        body = operand(e.body, 0, { ...c, flat: true });
        if (body === undefined || (!c.flat && !fits(`${head} ${body}`, c))) {
          if (c.flat) return undefined;
          const inline = multiLineBody(e.body) && operand(e.body, 0, after(c, `${head} `));
          body = inline || block({ stmts: [], tail: e.body }, c.ind);
        }
      }
      return body === undefined ? undefined : `${head} ${body}`;
    }
    case 'macro': {
      const args = e.brackets ? list(e.args, c, '[', ']') : list(e.args, c, '(', ')');
      return args === undefined ? undefined : `${pathText(e.path, true)}!${args}`;
    }
    case 'return':
    case 'break': {
      let head: string = e.kind;
      if (e.kind === 'break' && e.label) head += ` ${lifetime(e.label)}`;
      if (!e.value) return head;
      const value = operand(e.value, 0, after(c, `${head} `));
      return value === undefined ? undefined : `${head} ${value}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Statements and items
// ---------------------------------------------------------------------------

function stmt(s: Stmt, ind: number): string {
  if (s.kind === 'item') return item(s.item, ind);
  if (s.kind === 'expr')
    return blockLike(s.expr) ? stmtExpr(s.expr, ind) : `${stmtExpr(s.expr, ind, 1)};`;
  let text = `let ${pat(s.pat)}${s.type ? `: ${type(s.type)}` : ''}`;
  if (!s.init) return `${text};`;
  if (!s.else) return `${assign(`${text} =`, s.init, { ind, trail: 1 })};`;
  const wrap = endsWithBrace(s.init) || (s.init.kind === 'binary' && BIN[s.init.op] <= 4);
  const init = wrap ? `(${expr(s.init, { ind })!})` : expr(s.init, { ind })!;
  text += ` = ${init} else `;
  const tail = !s.else.stmts.length && s.else.tail && expr(s.else.tail, { ind, flat: true });
  if (tail && `${text}{ ${tail} };`.length <= SHORT_IF) return `${text}{ ${tail} };`;
  return `${text}${block(s.else, ind)};`;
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
  if (p.kind === 'param') return `${pat(p.pat)}: ${type(p.type)}`;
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
  switch (it.kind) {
    case 'struct': {
      const sig = `${vis}struct ${it.name}${generics(it.generics)}`;
      const body = fields(it.fields, ind, 0, sig.length + 1);
      return `${deco}${sig}${body}${it.fields.kind === 'named' ? '' : ';'}`;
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
      return `${head}enum ${it.name}${generics(it.generics)} ${body}`;
    }
    case 'type': {
      const bound = it.bounds?.length ? `: ${bounds(it.bounds)}` : '';
      const rhs = it.type ? ` = ${type(it.type)}` : '';
      return `${head}type ${it.name}${generics(it.generics)}${bound}${rhs};`;
    }
    case 'const':
    case 'static':
      return `${deco}${assign(`${vis}${it.kind} ${it.name}: ${type(it.type)} =`, it.value, { ind, trail: 1 })};`;
    case 'fn': {
      const name = `${vis}${it.const ? 'const ' : ''}fn ${it.name}${generics(it.generics)}`;
      const ret = it.ret ? ` -> ${type(it.ret)}` : '';
      const params = it.params.map(param);
      const where = whereClause(it.where, ind, !it.body);
      let sig = `${name}(${join(params)})${ret}`;
      const tail = where ? '' : it.body ? ' {' : ';';
      if (params.length && pad(ind).length + sig.length + tail.length > MAX)
        sig = `${name}(\n${params.map((p) => `${pad(ind + 1)}${p},`).join('\n')}\n${pad(ind)})${ret}`;
      if (!it.body) return `${deco}${sig}${where || ';'}`;
      const body = block(it.body, ind);
      return `${deco}${sig}${where}${where ? body.replace(/^\{\}$/, `{\n${pad(ind)}}`) : ` ${body}`}`;
    }
    case 'trait': {
      const supers = it.supertraits?.length ? `: ${bounds(it.supertraits)}` : '';
      const where = whereClause(it.where, ind);
      const body = items(it.items, ind + 1);
      return `${head}trait ${it.name}${generics(it.generics)}${supers}${where}${where ? '' : ' '}${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`;
    }
    case 'impl': {
      const target = `${it.trait ? `${pathText(it.trait)} for ` : ''}${type(it.self)}`;
      const where = whereClause(it.where, ind);
      const body = items(it.items, ind + 1);
      return `${head}impl${generics(it.generics)} ${target}${where}${where ? '' : ' '}${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`;
    }
    case 'mod': {
      if (!it.items) return `${head}mod ${it.name};`;
      const body = items(it.items, ind + 1);
      return `${head}mod ${it.name} ${body ? `{\n${body}\n${pad(ind)}}` : '{}'}`;
    }
    case 'use':
      return `${head}use ${it.global ? '::' : ''}${useTree(it.tree)};`;
  }
}

/** Items at one indentation level; a blank line separates them unless both are one-line items
 * of the same kind. */
function items(list: Item[], ind: number): string {
  const texts = list.map((it) => pad(ind) + item(it, ind));
  const oneLine = (i: number) => !texts[i]!.includes('\n');
  return texts
    .map((text, i) => {
      if (!i) return text;
      const compact = list[i - 1]!.kind === list[i]!.kind && oneLine(i - 1) && oneLine(i);
      return `${compact ? '\n' : '\n\n'}${text}`;
    })
    .join('');
}

export const printExpr = (e: Expr, ind = 0): string => expr(e, { ind })!;
export const printItems = (list: Item[]): string => `${items(list, 0)}\n`;
