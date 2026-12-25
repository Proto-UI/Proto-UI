/**
 * Dart syntax tree and printer for generated host code. Lowering decides what the tree says; the
 * printer only lays it out: parentheses where Dart's grammar requires them and the line breaks
 * `dart format` (tall style, language 3.7+) chooses at width 80. Strings carry identifiers,
 * labels and literal text only, never Dart syntax.
 */

/** A named type, or a record of positional `record`/`fields` elements. */
export type Type = {
  name: string;
  args?: Type[];
  nullable?: boolean;
  fields?: Type[];
  record?: Type[];
};
// prettier-ignore
type BinaryOp =
  | '*' | '/' | '+' | '-' | '<' | '>' | '<=' | '>=' | '==' | '!=' | '&&' | '||' | '??' | '=';
export type Arg = Expr | { kind: 'named'; name: string; value: Expr };
export type Expr =
  | { kind: 'null' }
  | { kind: 'bool'; value: boolean }
  | { kind: 'double'; value: number }
  | { kind: 'int'; value: number }
  | { kind: 'string'; value: string }
  /** An identifier, or a generic class with its type arguments before a named constructor. */
  | { kind: 'name'; name: string; types?: Type[] }
  /** `on.name`, or `on?.name` when `nullAware`. */
  | { kind: 'member'; on: Expr; name: string; nullAware?: boolean }
  /** A call; `types` are a generic method's type arguments. */
  | { kind: 'call'; fn: Expr; args: Arg[]; const?: boolean; types?: Type[] }
  | { kind: 'unary'; op: '-' | '!'; expr: Expr }
  | { kind: 'postfix'; op: '!'; expr: Expr }
  | { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { kind: 'cond'; test: Expr; then: Expr; else: Expr }
  | { kind: 'list'; type?: Type; items: Expr[]; const?: boolean }
  /** A statement closure, or an expression closure. */
  | { kind: 'closure'; params?: Param[]; body: Stmt[] | Expr }
  /** `() => value`. */
  | { kind: 'arrow'; value: Expr }
  /** A record of positional fields. */
  | { kind: 'record'; items: Expr[] }
  | { kind: 'throw'; expr: Expr }
  /** `on..member(args)..member = value`, one section per entry. */
  | { kind: 'cascade'; on: Expr; sections: Expr[] }
  /** A type test or a cast. */
  | { kind: 'is' | 'as'; expr: Expr; type: Type }
  /** Collection-literal spread `...expr` and conditional element `if (cond) item`. */
  | { kind: 'spread'; expr: Expr }
  | { kind: 'ifItem'; cond: Expr; item: Expr }
  | {
      kind: 'switchExpr';
      subject: Expr;
      cases: { type: Type; field?: string; bind?: string; value: Expr }[];
      fallback?: Expr;
    }
  /** Inserted by the printer where precedence requires it; lowering never builds one. */
  | { kind: 'paren'; expr: Expr };

export type Stmt =
  | { kind: 'expr'; expr: Expr }
  | { kind: 'final'; name: string; type?: Type; init: Expr }
  /** `var name = init;`, or `Type name;` for a variable that starts out null. */
  | { kind: 'var'; name: string; type?: Type; init?: Expr }
  /** A local function. */
  | { kind: 'function'; ret: Type; name: string; params: Param[]; body: Stmt[] }
  | { kind: 'fn'; ret: Type; name: string; params: Param[]; body: Stmt[] }
  | { kind: 'return'; value?: Expr }
  /** `if (cond)`, or `if (subject case final name?)` when `bind` names the non-null value, or
   * `if (subject case (final a, final b))` when `destructure` names a record's fields. */
  | {
      kind: 'if';
      cond: Expr;
      bind?: string;
      destructure?: string[];
      pattern?: { kind: 'emptyRecord' } | { kind: 'typedVar'; type: Type; name: string };
      then: Stmt[];
      else?: Stmt[];
    }
  | { kind: 'try'; body: Stmt[]; error: string; stack?: string; catchBody: Stmt[] }
  | { kind: 'forIn'; name: string; iterable: Expr; body: Stmt[] }
  | { kind: 'block'; label?: string; body: Stmt[] }
  /** `switch (subject)` with one object pattern `Type()` or constant per case. */
  | {
      kind: 'switch';
      subject: Expr;
      cases: (({ type: Type } | { value: Expr }) & { body: Stmt[] })[];
    }
  | { kind: 'break'; label?: string };

export type Param = {
  name: string;
  type?: Type;
  /** `this.name` or `super.name` initializing formals. */
  formal?: 'this' | 'super';
  covariant?: boolean;
  required?: boolean;
  default?: Expr;
};
export type Member =
  | { kind: 'field'; mods: string; type?: Type; name: string; init?: Expr }
  | {
      kind: 'ctor';
      const?: boolean;
      name: string;
      params: Param[];
      named?: Param[];
      inits?: { field: string; value: Expr }[];
    }
  | {
      kind: 'method';
      override?: boolean;
      ret?: Type;
      name: string;
      getter?: boolean;
      params?: Param[];
      optionalParams?: Param[];
      namedParams?: Param[];
      /** Absent for an abstract member. */
      body?: Stmt[] | Expr;
    };
export type Class = {
  kind: 'class';
  mods?: string;
  name: string;
  extends?: Type;
  implements?: Type[];
  /** Members; `undefined` prints a blank line between groups. */
  members: (Member | undefined)[];
};
type Const = { kind: 'const'; name: string; type?: Type; init: Expr };
export type Fn = { kind: 'fn'; ret: Type; name: string; params: Param[]; body: Expr };
export type Decl = Class | Const | Fn;
export type Library = {
  /** Comment lines before the imports. */
  header?: string[];
  imports: { uri: string; as?: string }[];
  decls: Decl[];
};

// ---------------------------------------------------------------------------
// Literals and types
// ---------------------------------------------------------------------------

function dartString(value: string): string {
  const escaped = JSON.stringify(value)
    .slice(1, -1)
    .replace(/'/g, "\\'")
    .replace(/\\"/g, '"')
    .replace(/\$/g, '\\$');
  return `'${escaped}'`;
}

/** The exact double as Dart source; non-finite values are `double` constants. */
function dartDouble(value: number): string {
  if (Number.isNaN(value)) return 'double.nan';
  if (!Number.isFinite(value)) return value > 0 ? 'double.infinity' : 'double.negativeInfinity';
  if (Object.is(value, -0)) return '-0.0';
  const text = `${value}`;
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

function printType(t: Type): string {
  if (t.record) return `${recordText(t.record.map(printType))}${t.nullable ? '?' : ''}`;
  if (t.fields) return `${recordText(t.fields.map(printType))}${t.nullable ? '?' : ''}`;
  const args = t.args ? `<${t.args.map(printType).join(', ')}>` : '';
  return `${t.name}${args}${t.nullable ? '?' : ''}`;
}

/** `(a,)` for one positional field, `(a, b)` for more. */
const recordText = (items: string[]) => `(${items.join(', ')}${items.length === 1 ? ',' : ''})`;

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

const WIDTH = 80;
const PREC: Record<string, number> = {
  '=': 1,
  '??': 3,
  '||': 4,
  '&&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '>': 7,
  '<=': 7,
  '>=': 7,
  '+': 12,
  '-': 12,
  '*': 13,
  '/': 13,
};

function prec(e: Expr): number {
  switch (e.kind) {
    case 'throw':
    case 'cascade':
      return 0;
    case 'closure':
      return Array.isArray(e.body) ? 16 : 0;
    case 'binary':
      return PREC[e.op]!;
    case 'cond':
      return 2;
    case 'is':
    case 'as':
      return 7;
    case 'unary':
      return 14;
    case 'double':
      return e.value < 0 || Object.is(e.value, -0) ? 14 : 16;
    default:
      return 16;
  }
}

/** The operand, parenthesized when its precedence is below `min`. */
function operand(e: Expr, min: number): Expr {
  return prec(e) < min ? { kind: 'paren', expr: e } : e;
}

/** Precedence-correct children for one node; layout never changes them. */
function children(e: Expr): Expr {
  switch (e.kind) {
    case 'binary': {
      const p = PREC[e.op]!;
      // Assignment is right-associative; equality and relational operators do not chain.
      const assoc = e.op === '=' ? 'right' : p === 6 || p === 7 ? 'none' : 'left';
      return {
        ...e,
        left: operand(e.left, assoc === 'left' ? p : p + 1),
        right: operand(e.right, assoc === 'right' ? p : p + 1),
      };
    }
    case 'cond':
      return { ...e, test: operand(e.test, 3) };
    case 'unary': {
      // `- -x` would lex as a decrement.
      const inner = e.expr;
      const clash =
        e.op === '-' && (prec(inner) === 14 || (inner.kind === 'unary' && inner.op === '-'));
      return { ...e, expr: clash ? { kind: 'paren', expr: inner } : operand(inner, 14) };
    }
    case 'postfix':
    case 'member':
      return e.kind === 'member'
        ? { ...e, on: operand(e.on, 15) }
        : { ...e, expr: operand(e.expr, 15) };
    case 'call':
      return { ...e, fn: operand(e.fn, 15) };
    case 'is':
    case 'as':
      return { ...e, expr: operand(e.expr, 8) };
    default:
      return e;
  }
}

const argValue = (a: Arg): Expr => (a.kind === 'named' ? a.value : a);

function flat(e0: Expr): string {
  const e = children(e0);
  switch (e.kind) {
    case 'paren':
      return `(${flat(e.expr)})`;
    case 'null':
      return 'null';
    case 'bool':
      return `${e.value}`;
    case 'double':
      return dartDouble(e.value);
    case 'int':
      return `${e.value}`;
    case 'string':
      // Direction controls would reorder the source text a reader sees; Dart warns on them.
      return dartString(e.value).replace(
        /[\u202a-\u202e\u2066-\u2069]/g,
        (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase()}`
      );
    case 'name':
      return e.types ? printType({ name: e.name, args: e.types }) : e.name;
    case 'member':
      return `${flat(e.on)}${e.nullAware ? '?.' : '.'}${e.name}`;
    case 'call':
      return `${e.const ? 'const ' : ''}${callHead(e)}(${e.args.map(flatArg).join(', ')})`;
    case 'record':
      return recordText(e.items.map(flat));
    case 'arrow':
      return `() => ${flat(e.value)}`;
    case 'unary':
      return `${e.op}${flat(e.expr)}`;
    case 'postfix':
      return `${flat(e.expr)}${e.op}`;
    case 'binary':
      return `${flat(e.left)} ${e.op} ${flat(e.right)}`;
    case 'cond':
      return `${flat(e.test)} ? ${flat(e.then)} : ${flat(e.else)}`;
    case 'list':
      return `${listHead(e)}${e.items.map(flat).join(', ')}]`;
    case 'closure': {
      const params = closureParams(e.params);
      return Array.isArray(e.body)
        ? e.body.length
          ? `${params} {...}`
          : `${params} {}`
        : `${params} => ${flat(e.body)}`;
    }
    case 'throw':
      return `throw ${flat(e.expr)}`;
    case 'cascade':
      return `${flat(e.on)}${e.sections.map((section) => `..${flat(section)}`).join('')}`;
    case 'is':
    case 'as':
      return `${flat(e.expr)} ${e.kind} ${printType(e.type)}`;
    case 'spread':
      return `...${flat(e.expr)}`;
    case 'ifItem':
      return `if (${flat(e.cond)}) ${flat(e.item)}`;
    case 'switchExpr': {
      const arms = e.cases.map(
        (c) =>
          `${printType(c.type)}(${c.field && c.bind ? `${c.field}: final ${c.bind}` : ''}) => ${flat(c.value)}`
      );
      if (e.fallback) arms.push(`_ => ${flat(e.fallback)}`);
      return `switch (${flat(e.subject)}) { ${arms.join(', ')} }`;
    }
  }
}

const flatArg = (a: Arg) => (a.kind === 'named' ? `${a.name}: ${flat(a.value)}` : flat(a));
const callHead = (e: Extract<Expr, { kind: 'call' }>) =>
  `${flat(e.fn)}${e.types ? `<${e.types.map(printType).join(', ')}>` : ''}`;
const listHead = (e: Extract<Expr, { kind: 'list' }>) =>
  `${e.const ? 'const ' : ''}${e.type ? `<${printType(e.type)}>` : ''}[`;
const closureParams = (params?: Param[]) => `(${(params ?? []).map(printParam).join(', ')})`;

const pad = (n: number) => ' '.repeat(n);
const fits = (col: number, text: string, tail: number) =>
  !text.includes('\n') && col + text.length + tail <= WIDTH;

/** `target.first(…).last()` on one line per call: a last call without arguments cannot split. A
 * getter after a call takes a line too; those before the first call stay with the target. */
function chain(e: Expr, indent: number, tail: number) {
  const links: string[] = [];
  let getters: string[] = [];
  let on: Expr = e;
  let target: Expr = e;
  for (;;) {
    if (on.kind === 'member' && !on.nullAware) {
      getters.unshift(`\n${pad(indent + 4)}.${on.name}`);
      on = children(on.on);
    } else if (on.kind === 'call' && on.fn.kind === 'member' && !on.fn.nullAware && !on.const) {
      const args = on.args.map(flatArg).join(', ');
      links.unshift(`\n${pad(indent + 4)}.${on.fn.name}(${args})`, ...getters);
      getters = [];
      target = on = children(on.fn.on);
    } else break;
  }
  return links.length > 1 && links.every((link) => link.length - 1 + tail <= WIDTH)
    ? `${flat(target)}${links.join('')}`
    : undefined;
}

/**
 * Lay out `e` starting at column `col`, with `indent` as the block indentation of the
 * statement or argument that holds it and `tail` characters that must follow on its last line.
 */
function layout(e0: Expr, indent: number, col: number, tail: number): string {
  const text = flat(e0);
  if (fits(col, text, tail) && !hasBlock(e0)) return text;
  const e = children(e0);
  switch (e.kind) {
    case 'paren':
      return `(${layout(e.expr, indent, col + 1, tail + 1)})`;
    case 'member':
      return chain(e, indent, tail) ?? text;
    case 'unary':
      return `${e.op}${layout(e.expr, indent, col + e.op.length, tail)}`;
    case 'call': {
      const head = `${e.const ? 'const ' : ''}${callHead(e)}(`;
      const on = e.fn.kind === 'member' && !e.const ? children(e.fn.on) : undefined;
      if (on?.kind === 'list' && e.fn.kind === 'member') {
        // The list splits before the arguments of a call on it.
        const rest = `${e.fn.nullAware ? '?' : ''}.${e.fn.name}(${e.args.map(flatArg).join(', ')})`;
        return `${layout(on, indent, col, rest.length + tail)}${rest}`;
      }
      const only = e.args.length === 1 ? e.args[0]! : undefined;
      if (
        only &&
        only.kind !== 'named' &&
        (only.kind === 'list' || (only.kind === 'closure' && Array.isArray(only.body)))
      )
        return `${head}${layout(only, indent, col + head.length, tail + 1)})`;
      if (!e.args.length) return chain(e, indent, tail) ?? text;
      const last = e.args[e.args.length - 1]!;
      if (
        e.args.length >= 2 &&
        last.kind === 'closure' &&
        Array.isArray(last.body) &&
        e.args.slice(0, -1).every((a) => !hasBlock(argValue(a)))
      ) {
        const prefix = `${head}${e.args.slice(0, -1).map(flatArg).join(', ')}, `;
        const open = `${closureParams(last.params)} {`;
        if (col + prefix.length + open.length <= WIDTH)
          return `${prefix}${layout(last, indent, col + prefix.length, tail + 1)})`;
        if (last.params?.length && col + prefix.length + 1 <= WIDTH) {
          const params = `(\n${last.params.map((p) => `${pad(indent + 2)}${printParam(p)},\n`).join('')}${pad(indent)})`;
          return `${prefix}${params} {\n${printStmts(last.body, indent + 2)}${pad(indent)}})`;
        }
      }
      return `${head}\n${e.args.map((a) => `${pad(indent + 2)}${layoutArg(a, indent + 2)},\n`).join('')}${pad(indent)})`;
    }
    case 'record':
      return `(\n${e.items.map((x) => `${pad(indent + 2)}${layout(x, indent + 2, indent + 2, 1)},\n`).join('')}${pad(indent)})`;
    case 'list': {
      const head = listHead(e);
      if (!e.items.length) return `${head}]`;
      return `${head}\n${e.items.map((x) => `${pad(indent + 2)}${layout(x, indent + 2, indent + 2, 1)},\n`).join('')}${pad(indent)}]`;
    }
    case 'closure': {
      const params = closureParams(e.params);
      if (Array.isArray(e.body) && e.params?.length && col + params.length + 2 > WIDTH) {
        const tall = `(\n${e.params.map((p) => `${pad(indent + 2)}${printParam(p)},\n`).join('')}${pad(indent)})`;
        return `${tall} {\n${printStmts(e.body, indent + 2)}${pad(indent)}}`;
      }
      return Array.isArray(e.body)
        ? `${params} {\n${printStmts(e.body, indent + 2)}${pad(indent)}}`
        : `${params} =>${arrowBody(e.body, indent, col + params.length + 4, tail)}`;
    }
    case 'arrow':
      return `() =>${arrowBody(e.value, indent, col + 6, tail)}`;
    case 'cond':
      return splitCond(e, indent, col, tail);
    case 'binary': {
      if (e.op === '=') {
        const left = flat(e.left);
        return `${left} =${assigned(e.right, indent, col + left.length + 3, tail)}`;
      }
      // Split every operator of the chain at this precedence; the operator ends its line.
      const ops: Expr[] = [];
      const collect = (x: Expr) => {
        const c = children(x);
        if (c.kind === 'binary' && c.op !== '=' && PREC[c.op] === PREC[e.op]) {
          collect(c.left);
          ops.push({ kind: 'name', name: c.op });
          ops.push(c.right);
        } else ops.push(x);
      };
      collect(e);
      const inner = indent + 4;
      const lines: string[] = [];
      for (let i = 0; i < ops.length; i += 2) {
        const last = i + 1 >= ops.length;
        const op = last ? '' : ` ${(ops[i + 1] as { name: string }).name}`;
        const start = i === 0 ? col : inner;
        const body = layout(ops[i]!, inner, start, last ? tail : op.length);
        lines.push(`${i === 0 ? '' : pad(inner)}${body}${op}`);
      }
      return lines.join('\n');
    }
    case 'throw':
      return `throw ${layout(e.expr, indent, col + 6, tail)}`;
    case 'cascade': {
      const lines = e.sections.map(
        (section, i) =>
          `\n${pad(indent + 2)}..${layout(section, indent + 2, indent + 4, i === e.sections.length - 1 ? tail : 0)}`
      );
      return `${flat(e.on)}${lines.join('')}`;
    }
    case 'spread':
      return `...${layout(e.expr, indent, col + 3, tail)}`;
    case 'ifItem': {
      // The condition shares its last line with the start of the item.
      const item = (from: number) => layout(e.item, indent, from + 2, tail);
      const start = item(col + 4 + flat(e.cond).length).split('\n', 1)[0]!;
      const cond = layout(e.cond, indent, col + 4, start.length + 2);
      const line = cond.lastIndexOf('\n');
      return `if (${cond}) ${item(line < 0 ? col + 4 + cond.length : cond.length - line - 1)}`;
    }
    case 'switchExpr': {
      const arms = e.cases.map((c) => {
        const head = `${printType(c.type)}(${c.field && c.bind ? `${c.field}: final ${c.bind}` : ''}) => `;
        return `${pad(indent + 2)}${head}${layout(c.value, indent + 2, indent + 2 + head.length, 1)},`;
      });
      if (e.fallback) {
        arms.push(`${pad(indent + 2)}_ => ${layout(e.fallback, indent + 2, indent + 7, 1)},`);
      }
      return `switch (${flat(e.subject)}) {\n${arms.join('\n')}\n${pad(indent)}}`;
    }
    default:
      return text;
  }
}

/** A conditional on several lines. */
function splitCond(e: Expr, indent: number, col: number, tail: number): string {
  if (e.kind !== 'cond') return layout(e, indent, col, tail);
  // An else-if chain prints every test and arm at one indentation.
  const inner = indent + 4;
  const lines = [layout(e.test, inner, col, 0)];
  let rest: Expr = e;
  for (; rest.kind === 'cond'; rest = rest.else) {
    const c = children(rest) as Extract<Expr, { kind: 'cond' }>;
    // An operand that splits is indented from its own start, after `? ` or `: `.
    if (rest !== e) lines.push(`${pad(inner)}: ${layout(c.test, inner + 2, inner + 2, 0)}`);
    // An arm that is a conditional itself splits with this one.
    const arm = c.then.kind === 'cond' ? splitCond : layout;
    lines.push(`${pad(inner)}? ${arm(c.then, inner + 2, inner + 2, 0)}`);
  }
  lines.push(`${pad(inner)}: ${layout(rest, inner + 2, inner + 2, tail)}`);
  return lines.join('\n');
}

/** Closures with statements always print as blocks, and nested conditionals always split. */
function hasBlock(e: Expr): boolean {
  switch (e.kind) {
    case 'closure':
      return Array.isArray(e.body) ? e.body.length > 0 : hasBlock(e.body);
    case 'call':
      return e.args.some((a) => hasBlock(argValue(a)));
    case 'cond':
      return (
        e.then.kind === 'cond' || e.else.kind === 'cond' || [e.test, e.then, e.else].some(hasBlock)
      );
    case 'binary':
      return hasBlock(e.left) || hasBlock(e.right);
    case 'list':
    case 'record':
      return e.items.some(hasBlock);
    case 'arrow':
      return hasBlock(e.value);
    case 'paren':
    case 'unary':
    case 'postfix':
    case 'throw':
    case 'is':
    case 'as':
    case 'spread':
      return hasBlock(e.expr);
    case 'ifItem':
      return true;
    case 'member':
      return hasBlock(e.on);
    // Several sections never share a line.
    case 'cascade':
      return e.sections.length > 1;
    case 'switchExpr':
      return true;
    default:
      return false;
  }
}

function layoutArg(a: Arg, indent: number): string {
  if (a.kind !== 'named') return layout(a, indent, indent, 1);
  const head = `${a.name}:`;
  // An operator chain that splits starts on its own line, as after `=`.
  if (a.value.kind === 'binary' || a.value.kind === 'cond')
    return `${head}${assigned(a.value, indent, indent + head.length + 1, 1)}`;
  return `${head} ${layout(a.value, indent, indent + head.length + 1, 1)}`;
}

/** An expression after `prefix` at `indent`, ending with `suffix`. */
function exprLine(prefix: string, e: Expr, suffix: string, indent: number): string {
  return `${pad(indent)}${prefix}${layout(e, indent, indent + prefix.length, suffix.length)}${suffix}\n`;
}

/** The value of `name = value` from column `col`: an operator chain or a leaf that does not
 * fit moves to its own lines; a call with arguments or a conditional stays after the `=`. */
function assigned(e: Expr, indent: number, col: number, tail: number): string {
  const text = flat(e);
  if (fits(col, text, tail) && !hasBlock(e)) return ` ${text}`;
  // A call with arguments keeps its head after `=`, splitting the arguments when needed,
  // provided the call head itself still fits within the line width.
  if (
    (e.kind === 'call' &&
      e.args.length > 0 &&
      col + (e.const ? 6 : 0) + callHead(e).length + 1 <= WIDTH) ||
    (e.kind === 'unary' &&
      e.expr.kind === 'call' &&
      e.expr.args.length > 0 &&
      col + e.op.length + (e.expr.const ? 6 : 0) + callHead(e.expr).length + 1 <= WIDTH) ||
    (e.kind === 'cond' && !layout(e.test, indent + 4, col, 0).includes('\n')) ||
    /^(list|closure|record|cascade)$/.test(e.kind)
  )
    return ` ${layout(e, indent, col, tail)}`;
  const split =
    e.kind === 'member' || (e.kind === 'call' && !e.args.length)
      ? chain(e, indent, tail)
      : undefined;
  if (split && col + split.indexOf('\n') <= WIDTH) return ` ${split}`;
  const next = e.kind === 'call' ? indent + 4 : indent;
  return `\n${pad(indent + 4)}${layout(e, next, indent + 4, tail)}`;
}

/** The body after `=>`: unlike after `=`, a call that fits on the next line moves there whole. */
function arrowBody(e: Expr, indent: number, col: number, tail: number): string {
  const text = flat(e);
  return e.kind === 'call' && !hasBlock(e) && !fits(col, text, tail) && fits(indent + 4, text, tail)
    ? `\n${pad(indent + 4)}${text}`
    : assigned(e, indent, col, tail);
}

// ---------------------------------------------------------------------------
// Statements and declarations
// ---------------------------------------------------------------------------

/** A local function is followed by a blank line unless it ends its block. */
function printStmts(stmts: readonly Stmt[], indent: number): string {
  return stmts
    .map(
      (s, i) =>
        `${printStmt(s, indent)}${s.kind === 'function' && i < stmts.length - 1 ? '\n' : ''}`
    )
    .join('');
}

function printStmt(s: Stmt, indent: number): string {
  const p = pad(indent);
  switch (s.kind) {
    case 'expr':
      return exprLine('', s.expr, ';', indent);
    case 'final': {
      const decl = `${p}final ${s.type ? `${printType(s.type)} ` : ''}${s.name}`;
      return `${decl} =${assigned(s.init, indent, decl.length + 3, 1)};\n`;
    }
    case 'var': {
      const decl = `${p}${s.type ? printType(s.type) : 'var'} ${s.name}`;
      return s.init ? `${decl} =${assigned(s.init, indent, decl.length + 3, 1)};\n` : `${decl};\n`;
    }
    case 'function':
    case 'fn':
      return printMember({ ...s, kind: 'method' }, indent);
    case 'return':
      return s.value ? exprLine('return ', s.value, ';', indent) : `${p}return;\n`;
    case 'try': {
      const stack = s.stack ? `, ${s.stack}` : '';
      return `${p}try {\n${printStmts(s.body, indent + 2)}${p}} catch (${s.error}${stack}) {\n${printStmts(s.catchBody, indent + 2)}${p}}\n`;
    }
    case 'forIn':
      return `${p}for (final ${s.name} in ${layout(s.iterable, indent, indent + 19, 1)}) {\n${printStmts(s.body, indent + 2)}${p}}\n`;
    case 'break':
      return `${p}break${s.label ? ` ${s.label}` : ''};\n`;
    case 'block':
      return `${p}${s.label ? `${s.label}:\n${p}` : ''}{\n${printStmts(s.body, indent + 2)}${p}}\n`;
    case 'switch': {
      const arms = s.cases.map(
        (c) =>
          `${pad(indent + 2)}case ${'type' in c ? `${printType(c.type)}()` : flat(c.value)}:\n${
            // An empty case would run the next one.
            printStmts(c.body.length ? c.body : [{ kind: 'break' }], indent + 4)
          }`
      );
      return `${p}switch (${layout(s.subject, indent, indent + 8, 3)}) {\n${arms.join('')}${p}}\n`;
    }
    case 'if': {
      const pattern = s.pattern
        ? s.pattern.kind === 'emptyRecord'
          ? ' case ()'
          : ` case final ${printType(s.pattern.type)} ${s.pattern.name}`
        : s.destructure
          ? ` case ${recordText(s.destructure.map((n) => `final ${n}`))}`
          : s.bind
            ? ` case final ${s.bind}?`
            : '';
      const condText = layout(s.cond, indent, indent + 4, pattern.length + 3);
      let head = `${p}if (${condText}${pattern}) {`;
      if (s.destructure && head.length > WIDTH) {
        const items = s.destructure.map((n) => `${pad(indent + 2)}final ${n},\n`).join('');
        head = `${p}if (${condText} case (\n${items}${p})) {`;
      }
      let out = head;
      out += s.then.length || s.else?.length ? `\n${printStmts(s.then, indent + 2)}${p}}` : '}';
      if (s.else?.length === 1 && s.else[0]!.kind === 'if')
        return `${out} else ${printStmt(s.else[0]!, indent).trimStart()}`;
      if (s.else?.length) out += ` else {\n${printStmts(s.else, indent + 2)}${p}}`;
      return `${out}\n`;
    }
  }
}

function printParam(param: Param): string {
  const head = param.formal
    ? `${param.formal}.${param.name}`
    : param.covariant
      ? `covariant ${printType(param.type!)} ${param.name}`
      : `${param.type ? `${printType(param.type)} ` : ''}${param.name}`;
  return `${param.required ? 'required ' : ''}${head}${param.default ? ` = ${flat(param.default)}` : ''}`;
}

/** `(a, b)` or `({a, b})`, split one parameter per line when it does not fit. */
function printParams(positional: Param[], named: Param[] | undefined, col: number, tail: number) {
  const list = [...positional.map(printParam)];
  const opts = named?.map(printParam) ?? [];
  const one = `(${list.join(', ')}${opts.length ? `${list.length ? ', ' : ''}{${opts.join(', ')}}` : ''})`;
  if (col + one.length + tail <= WIDTH) return { text: one, split: false };
  return { text: one, split: true, list, opts };
}

function printOptionalParams(positional: Param[], optional: Param[], col: number, tail: number) {
  const list = positional.map(printParam);
  const opts = optional.map(printParam);
  const one = `(${list.join(', ')}${opts.length ? `${list.length ? ', ' : ''}[${opts.join(', ')}]` : ''})`;
  if (col + one.length + tail <= WIDTH) return { text: one, split: false };
  return { text: one, split: true, list, opts };
}

function printMember(m: Member, indent: number): string {
  const p = pad(indent);
  switch (m.kind) {
    case 'field': {
      const decl = `${p}${m.mods ? `${m.mods} ` : ''}${m.type ? `${printType(m.type)} ` : ''}${m.name}`;
      return m.init ? `${decl} =${assigned(m.init, indent, decl.length + 3, 1)};\n` : `${decl};\n`;
    }
    case 'ctor': {
      const head = `${m.const ? 'const ' : ''}${m.name}`;
      const inits = m.inits?.map((i) => `${i.field} = ${flat(i.value)}`) ?? [];
      const initText = inits.length ? ` : ${inits.join(', ')}` : '';
      const params = printParams(m.params, m.named, indent + head.length, 1);
      const line = `${p}${head}${params.text}${initText};`;
      if (!params.split && line.length <= WIDTH) return `${line}\n`;
      // Initializers follow the parameters one per line: under them, or after a split list.
      const initLines = (first: string, col: number) =>
        m.inits!.map((i, n) => {
          const lead = n ? pad(col) : first;
          const at = (n ? col : first.length) + i.field.length + 3;
          const last = n === m.inits!.length - 1;
          return `${lead}${i.field} = ${layout(i.value, col, at, 1)}${last ? ';' : ','}\n`;
        });
      if (!params.split)
        return `${p}${head}${params.text}\n${initLines(`${pad(indent + 2)}: `, indent + 4).join('')}`;
      const items = [...params.list!, ...params.opts!]
        .map((x) => `${pad(indent + 2)}${x},\n`)
        .join('');
      const open = params.opts!.length ? '({' : '(';
      const close = params.opts!.length ? '})' : ')';
      if (!inits.length) return `${p}${head}${open}\n${items}${p}${close};\n`;
      return `${p}${head}${open}\n${items}${initLines(`${p}${close} : `, indent + close.length + 3).join('')}`;
    }
    case 'method': {
      const annot = m.override ? `${p}@override\n` : '';
      const head = `${m.ret ? `${printType(m.ret)} ` : ''}${m.getter ? 'get ' : ''}${m.name}`;
      const arrow = m.body !== undefined && !Array.isArray(m.body);
      let sig: string;
      if (m.getter) sig = `${p}${head}`;
      else {
        const params = m.optionalParams
          ? printOptionalParams(
              m.params ?? [],
              m.optionalParams,
              indent + head.length,
              arrow ? 3 : 2
            )
          : printParams(m.params ?? [], m.namedParams, indent + head.length, arrow ? 3 : 2);
        sig = params.split
          ? `${p}${head}${m.namedParams?.length && !m.params?.length ? '({' : '('}\n${params.list!.map((x) => `${pad(indent + 2)}${x},\n`).join('')}${
              m.optionalParams
                ? `${pad(indent + 2)}[\n${params.opts!.map((x) => `${pad(indent + 4)}${x},\n`).join('')}${pad(indent + 2)}]\n${p})`
                : m.namedParams?.length
                  ? `${params.opts!.map((x) => `${pad(indent + 2)}${x},\n`).join('')}${p}${m.params?.length ? '})' : '})'}`
                  : `${p})`
            }`
          : `${p}${head}${params.text}`;
      }
      if (m.body === undefined) return `${annot}${sig};\n`;
      if (arrow) {
        const col = sig.length - sig.lastIndexOf('\n') - 1 + 4;
        const body = m.body as Expr;
        const one = flat(body);
        if (fits(col, one, 1) && !hasBlock(body)) return `${annot}${sig} => ${one};\n`;
        // A call or a list too long for the next line splits inside its brackets after the
        // arrow, and a conditional splits at its operators there; anything else moves down.
        if (
          body.kind === 'cond' ||
          ((body.kind === 'call' || body.kind === 'list') &&
            !(fits(indent + 4, one, 1) && !hasBlock(body)))
        )
          return `${annot}${sig} => ${layout(body, indent, col, 1)};\n`;
        return `${annot}${sig} =>\n${pad(indent + 4)}${layout(body, indent, indent + 4, 1)};\n`;
      }
      const stmts = printStmts(m.body as Stmt[], indent + 2);
      return `${annot}${sig} {${stmts && `\n${stmts}${p}`}}\n`;
    }
  }
}

function printClass(c: Class): string {
  const own = `${c.mods ? `${c.mods} ` : ''}class ${c.name}`;
  const clauses = [
    ...(c.extends ? [`extends ${printType(c.extends)}`] : []),
    ...(c.implements?.length ? [`implements ${c.implements.map(printType).join(', ')}`] : []),
  ];
  const line = [own, ...clauses].join(' ');
  // Only `implements` moves down when `extends` still fits after the name.
  const parent = [own, ...clauses.slice(0, -1)].join(' ');
  const head =
    line.length + 2 <= WIDTH
      ? line
      : clauses.length > 1 && parent.length <= WIDTH
        ? `${parent}\n    ${clauses.at(-1)}`
        : [own, ...clauses].join('\n    ');
  if (!c.members.length) return `${head} {}\n`;
  const body = c.members.map((m) => (m ? printMember(m, 2) : '\n')).join('');
  return `${head} {\n${body}}\n`;
}

function printDecl(d: Decl): string {
  if (d.kind === 'class') return printClass(d);
  if (d.kind === 'fn')
    return printMember(
      { kind: 'method', ret: d.ret, name: d.name, params: d.params, body: d.body },
      0
    );
  const decl = `const ${d.type ? `${printType(d.type)} ` : ''}${d.name}`;
  return `${decl} =${assigned(d.init, 0, decl.length + 3, 1)};\n`;
}

/** The library as `dart format` prints it. */
export function printLibrary(lib: Library): string {
  const group = (pkg: boolean) =>
    lib.imports
      .filter((i) => /^(dart|package):/.test(i.uri) === pkg)
      .map((i) => `import ${dartString(i.uri)}${i.as ? ` as ${i.as}` : ''};\n`)
      .join('');
  const imports = [group(true), group(false)].filter(Boolean).join('\n');
  const header = lib.header?.map((line) => `// ${line}\n`).join('') ?? '';
  return [header, imports, ...lib.decls.map(printDecl)].filter(Boolean).join('\n');
}
