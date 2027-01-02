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
      cases: SwitchArm[];
      fallback?: Expr;
    }
  /** Inserted by the printer where precedence requires it; lowering never builds one. */
  | { kind: 'paren'; expr: Expr };

/** An arm for a class, whose field it can bind, or for a constant. */
export type SwitchArm = ({ type: Type; field?: string; bind?: string } | { on: Expr }) & {
  value: Expr;
};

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
  | {
      kind: 'field';
      static?: boolean;
      late?: boolean;
      final?: boolean;
      type?: Type;
      name: string;
      init?: Expr;
    }
  | {
      kind: 'ctor';
      const?: boolean;
      selector?: string;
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
    }
  | {
      kind: 'operator';
      op: '==';
      override?: boolean;
      ret: Type;
      params: [Param];
      body: Stmt[] | Expr;
    };
export type Class = {
  kind: 'class';
  modifier?: 'final' | 'sealed' | 'abstractInterface';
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
  // Ordinary strings need no Dart or JSON escaping. Keep the original path for
  // control characters, delimiter/escape characters, bidi controls and surrogates.
  if (!/['"\\$\u0000-\u001f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/.test(value))
    return `'${value}'`;
  const escaped = JSON.stringify(value)
    .slice(1, -1)
    .replace(/'/g, "\\'")
    .replace(/\\"/g, '"')
    .replace(/\$/g, '\\$')
    // Direction controls can reorder visible source even inside import URIs and patterns.
    .replace(
      /[\u202a-\u202e\u2066-\u2069]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase()}`
    );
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

function typeArguments(args?: Type[]): string {
  return args?.length ? `<${args.map(printType).join(', ')}>` : '';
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
    case 'arrow':
    case 'closure':
    case 'throw':
    case 'cascade':
      return 0;
    case 'binary':
      return PREC[e.op]!;
    case 'cond':
      return 2;
    case 'is':
    case 'as':
      return 7;
    case 'unary':
      return 14;
    case 'int':
      return e.value < 0 ? 14 : 16;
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
    case 'unary':
      // Adjacent minus signs would lex as a decrement, including before a negative literal.
      return { ...e, expr: operand(e.expr, e.op === '-' ? 15 : 14) };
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
      return dartString(e.value);
    case 'name':
      return e.types ? printType({ name: e.name, args: e.types }) : e.name;
    case 'member':
      return `${flat(e.on)}${e.nullAware ? '?.' : '.'}${e.name}`;
    case 'call':
      return `${e.const ? 'const ' : ''}${flatCall(e)}`;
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
      const arms = e.cases.map((c) => `${armPattern(c)} => ${flat(c.value)}`);
      if (e.fallback) arms.push(`_ => ${flat(e.fallback)}`);
      return `switch (${flat(e.subject)}) { ${arms.join(', ')} }`;
    }
  }
}

type Call = Extract<Expr, { kind: 'call' }>;
const flatArg = (a: Arg) => (a.kind === 'named' ? `${a.name}: ${flat(a.value)}` : flat(a));
const callHead = (e: Call, fn = flat(e.fn)) => `${fn}${typeArguments(e.types)}`;
const flatCall = (e: Call, fn?: string) => `${callHead(e, fn)}(${e.args.map(flatArg).join(', ')})`;
const listHead = (e: Extract<Expr, { kind: 'list' }>) =>
  `${e.const ? 'const ' : ''}${e.type ? `<${printType(e.type)}>` : ''}[`;
const closureParams = (params?: Param[]) => `(${(params ?? []).map(printParam).join(', ')})`;

const pad = (n: number) => ' '.repeat(n);
const fits = (col: number, text: string, tail: number) =>
  !text.includes('\n') && col + text.length + tail <= WIDTH;
const endColumn = (col: number, text: string) => {
  const line = text.lastIndexOf('\n');
  return line < 0 ? col + text.length : text.length - line - 1;
};
const blockArg = (a: Arg) => hasBlock(argValue(a));

/** `target.first(…).last()` on one line per call: a last call without arguments cannot split. A
 * getter after a call takes a line too; those before the first call stay with the target. A target
 * that is a call itself splits its own arguments instead, and the rest follows its end. */
function chain(e: Expr, indent: number, tail: number) {
  const links: string[] = [];
  let rest = '';
  let getters: string[] = [];
  let on: Expr = e;
  let target: Expr = e;
  for (;;) {
    if (on.kind === 'member' && !on.nullAware) {
      getters.unshift(`\n${pad(indent + 4)}.${on.name}`);
      rest = `.${on.name}${rest}`;
      on = on.on;
    } else if (on.kind === 'call' && on.fn.kind === 'member' && !on.fn.nullAware && !on.const) {
      const call = `.${flatCall(on, on.fn.name)}`;
      const name: Expr = { kind: 'name', name: `.${on.fn.name}` };
      // Only the last line holds what follows the chain.
      const after = links.length || getters.length ? 0 : tail;
      const link = fits(indent + 4, call, after)
        ? call
        : layout({ ...on, fn: name }, indent + 4, indent + 4, after);
      links.unshift(`\n${pad(indent + 4)}${link}`, ...getters);
      rest = `${call}${rest}`;
      getters = [];
      target = on = operand(on.fn.on, 15);
    } else break;
  }
  on = operand(on, 15);
  if (rest && on.kind === 'list') return `${layout(on, indent, WIDTH, 0)}${rest}`;
  // The getters of a cast that is too long take a line each.
  if (!links.length && getters.length && on.kind === 'paren' && on.expr.kind === 'as')
    return `${flat(on)}${getters.join('')}`;
  if (rest && on.kind === 'call' && on.args.length && fits(indent + 1, rest, tail))
    return `${layout(on, indent, WIDTH, 0)}${rest}`;
  const short = (link: string, i: number) =>
    link.split('\n').every((line) => line.length + (i < links.length - 1 ? 0 : tail) <= WIDTH);
  return links.length > 1 && links.every(short) ? `${flat(target)}${links.join('')}` : undefined;
}

/**
 * Lay out `e` starting at column `col`, with `indent` as the block indentation of the
 * statement or argument that holds it and `tail` characters that must follow on its last line.
 */
function layout(e0: Expr, indent: number, col: number, tail: number, text = flat(e0)): string {
  if (fits(col, text, tail) && !hasBlock(e0)) return text;
  const e = children(e0);
  switch (e.kind) {
    case 'paren':
      return `(${layout(e.expr, indent, col + 1, tail + 1)})`;
    case 'member': {
      const suffix = `${e.nullAware ? '?.' : '.'}${e.name}`;
      if (e.on.kind === 'paren' && e.on.expr.kind === 'cond') {
        const inner = indent + 4;
        return `${layout(e.on, inner, col, 0)}\n${pad(inner)}${suffix}`;
      }
      if (!hasBlock(e.on)) return chain(e, indent, tail) ?? text;
      return `${layout(e.on, indent, col, tail + suffix.length)}${suffix}`;
    }
    case 'postfix':
      return `${layout(e.expr, indent, col, tail + 1)}${e.op}`;
    case 'is':
    case 'as': {
      const suffix = ` ${e.kind} ${printType(e.type)}`;
      return `${layout(e.expr, indent, col, tail + suffix.length)}${suffix}`;
    }
    case 'unary':
      return `${e.op}${layout(e.expr, indent, col + e.op.length, tail)}`;
    case 'call': {
      const blockArgs = e.args.some(blockArg);
      if (!blockArgs && !e.const && e.fn.kind === 'member' && e.fn.on.kind === 'list') {
        // The list splits before the arguments of a call on it.
        const rest = `${e.fn.nullAware ? '?' : ''}.${flatCall(e, e.fn.name)}`;
        return `${layout(e.fn.on, indent, col, rest.length + tail)}${rest}`;
      }
      // A callee can contain a statement closure. Its flat preview is only a width estimate.
      const keyword = e.const ? 'const ' : '';
      let fn = hasBlock(e.fn) ? layout(e.fn, indent, col + keyword.length, 1) : undefined;
      let head = `${keyword}${callHead(e, fn)}(`;
      // The bracket of a sole list stays on the line of the call.
      const opens = e.args.length === 1 && e.args[0]!.kind === 'list' ? listHead(e.args[0]) : '';
      if (blockArgs && !fn && !fits(col, head, opens.length)) {
        fn = splitCallee(e.fn, indent);
        head = `${keyword}${callHead(e, fn)}(`;
      }
      if (e.fn.kind === 'name' && e.fn.types?.length && !fits(col, head, 0)) {
        const types = e.fn.types.map((type) => pad(indent + 2) + printType(type));
        head = `${keyword}${e.fn.name}<\n${types.join(',\n')}\n${pad(indent)}>${typeArguments(e.types)}(`;
      }
      const at = endColumn(col, head);
      if (head.includes('\n') && !blockArgs) {
        const args = e.args.map(flatArg).join(', ');
        if (!args || fits(at, args, tail + 1)) return `${head}${args})`;
      }
      const only = e.args.length === 1 ? e.args[0]! : undefined;
      if (
        only &&
        only.kind !== 'named' &&
        (only.kind === 'list' || (only.kind === 'closure' && Array.isArray(only.body)))
      )
        return `${head}${layout(only, indent, at, tail + 1)})`;
      if (!e.args.length) return chain(e, indent, tail) ?? text;
      const last = e.args[e.args.length - 1]!;
      if (
        e.args.length >= 2 &&
        last.kind === 'closure' &&
        Array.isArray(last.body) &&
        e.args.every((a, i) => i === e.args.length - 1 || !blockArg(a))
      ) {
        let prefix = head;
        for (let i = 0; i < e.args.length - 1; i++) prefix += `${flatArg(e.args[i]!)}, `;
        // A nonempty parameter list can split immediately after its opening parenthesis.
        const open = last.params?.length ? '(' : '() {';
        const start = endColumn(col, prefix);
        if (start + open.length <= WIDTH)
          return `${prefix}${layout(last, indent, start, tail + 1)})`;
      }
      return `${head}\n${splitItems(e.args, indent + 2)}${pad(indent)})`;
    }
    case 'record':
      return `(\n${splitItems(e.items, indent + 2)}${pad(indent)})`;
    case 'list': {
      const head = listHead(e);
      if (!e.items.length) return `${head}]`;
      return `${head}\n${splitItems(e.items, indent + 2)}${pad(indent)}]`;
    }
    case 'closure': {
      let params = closureParams(e.params);
      if (!Array.isArray(e.body))
        return `${params} =>${assigned(e.body, indent, col + params.length + 4, tail, true)}`;
      if (e.params?.length && col + params.length + 2 > WIDTH)
        params = `(\n${e.params.map((p) => `${pad(indent + 2)}${printParam(p)},\n`).join('')}${pad(indent)})`;
      return `${params} {\n${printStmts(e.body, indent + 2)}${pad(indent)}}`;
    }
    case 'arrow':
      return `() =>${assigned(e.value, indent, col + 6, tail, true)}`;
    case 'cond':
      return splitCond(e, indent, col, tail);
    case 'binary': {
      if (e.op === '=') {
        const left = layout(e.left, indent, col, 2);
        return `${left} =${assigned(e.right, indent, endColumn(col, left) + 3, tail)}`;
      }
      // Split every operator of the chain at this precedence; the operator ends its line.
      const inner = indent + 4;
      const lines: string[] = [];
      const emit = (x: Expr, following?: BinaryOp) => {
        const c = children(x);
        if (c.kind === 'binary' && c.op !== '=' && PREC[c.op] === PREC[e.op]) {
          emit(c.left, c.op);
          x = c.right;
        }
        const first = lines.length === 0;
        const op = following ? ` ${following}` : '';
        const body = layout(x, inner, first ? col : inner, following ? op.length : tail);
        lines.push(`${first ? '' : pad(inner)}${body}${op}`);
      };
      emit(e);
      return lines.join('\n');
    }
    case 'throw':
      return `throw ${layout(e.expr, indent, col + 6, tail)}`;
    case 'cascade': {
      const lines = e.sections.map(
        (section, i) =>
          `\n${pad(indent + 2)}..${layout(section, indent + 2, indent + 4, i === e.sections.length - 1 ? tail : 0)}`
      );
      return `${layout(e.on, indent, col, 0)}${lines.join('')}`;
    }
    case 'spread':
      return `...${layout(e.expr, indent, col + 3, tail)}`;
    case 'ifItem': {
      // The condition shares its last line with the start of the item.
      const item = (from: number) => layout(e.item, indent, from + 2, tail);
      const test = flat(e.cond);
      const initial = col + 4 + test.length;
      const preview = item(initial);
      const end = preview.indexOf('\n');
      const width = end < 0 ? preview.length : end;
      const cond = layout(e.cond, indent, col + 4, width + 2, test);
      const from = endColumn(col + 4, cond);
      if (cond.includes('\n') && !preview.includes('\n'))
        return `if (${cond})\n${pad(indent + 2)}${layout(e.item, indent + 2, indent + 2, tail)}`;
      return `if (${cond}) ${from === initial ? preview : item(from)}`;
    }
    case 'switchExpr': {
      const arms = e.cases.map((c) => {
        const head = `${armPattern(c)} => `;
        return `${pad(indent + 2)}${head}${layout(c.value, indent + 2, indent + 2 + head.length, 1)},`;
      });
      if (e.fallback) {
        arms.push(`${pad(indent + 2)}_ => ${layout(e.fallback, indent + 2, indent + 7, 1)},`);
      }
      return `switch (${layout(e.subject, indent, col + 8, 3)}) {\n${arms.join('\n')}\n${pad(indent)}}`;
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

/** A callee such as `find(at)?.rest.call` that is too long: the first call in it splits. */
function splitCallee(e: Expr, indent: number): string | undefined {
  if (e.kind === 'member') {
    const on = splitCallee(e.on, indent);
    return on && `${on}${e.nullAware ? '?.' : '.'}${e.name}`;
  }
  return e.kind === 'call' && e.args.length
    ? `${callHead(e)}(\n${splitItems(e.args, indent + 2)}${pad(indent)})`
    : undefined;
}

/** Closures with statements always print as blocks, and nested conditionals always split. */
function hasBlock(e: Expr): boolean {
  switch (e.kind) {
    case 'closure':
      return Array.isArray(e.body) ? e.body.length > 0 : hasBlock(e.body);
    case 'call':
      return hasBlock(e.fn) || e.args.some(blockArg);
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
      return e.sections.length > 1 || hasBlock(e.on) || e.sections.some(hasBlock);
    case 'switchExpr':
      return true;
    default:
      return false;
  }
}

function armPattern(arm: SwitchArm): string {
  if ('on' in arm) return flat(arm.on);
  const bound = arm.field && arm.bind ? `${arm.field}: final ${arm.bind}` : '';
  return `${printType(arm.type)}(${bound})`;
}

function splitItems(items: readonly Arg[], indent: number): string {
  const padding = pad(indent);
  let lines = '';
  for (const item of items) lines += `${padding}${layoutArg(item, indent)},\n`;
  return lines;
}

function layoutArg(a: Arg, indent: number): string {
  if (a.kind !== 'named') return layout(a, indent, indent, 1);
  const head = `${a.name}:`;
  // An operator chain that splits starts on its own line, as after `=`.
  const { kind } = a.value.kind === 'unary' ? a.value.expr : a.value;
  if (/^(binary|cond|member)$/.test(kind))
    return `${head}${assigned(a.value, indent, indent + head.length + 1, 1)}`;
  return `${head} ${layout(a.value, indent, indent + head.length + 1, 1)}`;
}

/** An expression after `prefix` at `indent`, ending with `suffix`. */
function exprLine(prefix: string, e: Expr, suffix: string, indent: number): string {
  return `${pad(indent)}${prefix}${layout(e, indent, indent + prefix.length, suffix.length)}${suffix}\n`;
}

/** Whether `e` reads getters of a cast. */
function isCast(e: Expr): boolean {
  return e.kind === 'member' ? isCast(e.on) : e.kind === 'as';
}

/** The value of `name = value` from column `col`: an operator chain or a leaf that does not
 * fit moves to its own lines; a call with arguments or a conditional stays after the `=`. */
function assigned(e: Expr, indent: number, col: number, tail: number, afterArrow = false): string {
  const text = flat(e);
  if (fits(col, text, tail) && !hasBlock(e)) return ` ${text}`;
  // After `=>` a call or a choice that fits on the next line moves there whole.
  if (
    afterArrow &&
    (e.kind === 'call' || e.kind === 'cond') &&
    fits(indent + 4, text, tail) &&
    !hasBlock(e)
  )
    return `\n${pad(indent + 4)}${text}`;
  // A call with arguments keeps its head after `=`, splitting the arguments when needed,
  // provided the call head itself still fits within the line width.
  if (
    (e.kind === 'call' && hasBlock(e.fn)) ||
    (e.kind === 'member' && hasBlock(e.on)) ||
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
    return ` ${layout(e, indent, col, tail, text)}`;
  if (e.kind === 'member' && isCast(e) && fits(indent + 4, text, tail))
    return `\n${pad(indent + 4)}${text}`;
  // A call of what another module declares, or of an operation, breaks before its method.
  if (e.kind === 'call' && e.args.length && e.fn.kind === 'member' && !e.fn.nullAware) {
    const on = operand(e.fn.on, 15);
    const target = flat(on);
    const method = `.${flatCall(e, e.fn.name)}`;
    if (
      (on.kind === 'paren' ? on.expr.kind === 'binary' : /^\w+\.\w+$/.test(target)) &&
      fits(col, target, 0) &&
      fits(indent + 4, method, tail)
    )
      return ` ${target}\n${pad(indent + 4)}${method}`;
  }
  const split =
    e.kind === 'member' || (e.kind === 'call' && !e.args.length)
      ? chain(e, indent, tail)
      : undefined;
  if (split && col + split.indexOf('\n') <= WIDTH) return ` ${split}`;
  const next = e.kind === 'call' || e.kind === 'unary' ? indent + 4 : indent;
  return `\n${pad(indent + 4)}${layout(e, next, indent + 4, tail, text)}`;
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
      if (s.init) return `${decl} =${assigned(s.init, indent, decl.length + 3, 1)};\n`;
      return s.type && !fits(0, decl, 1)
        ? `${p}${printType(s.type)}\n${p}${s.name};\n`
        : `${decl};\n`;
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

/** Positional parameters followed by a named `{...}` or optional positional `[...]` group. */
function printParams(
  positional: Param[],
  group: Param[] | undefined,
  col: number,
  tail: number,
  optional = false
) {
  const list = positional.map(printParam);
  const opts = group?.map(printParam) ?? [];
  const extra = optional ? `[${opts.join(', ')}]` : `{${opts.join(', ')}}`;
  const text = `(${list.join(', ')}${opts.length ? `${list.length ? ', ' : ''}${extra}` : ''})`;
  return { text, split: col + text.length + tail > WIDTH, list, opts };
}

// Declaration keywords are ordered here, never supplied as a preformatted modifier string.
function declarationWords(...tokens: (string | false | undefined)[]): string {
  return tokens.filter(Boolean).join(' ');
}

type Constructor = Extract<Member, { kind: 'ctor' }>;

function printConstructor(owner: string, m: Constructor, indent: number): string {
  const p = pad(indent);
  const name = m.selector ? [owner, m.selector].join('.') : owner;
  const head = declarationWords(m.const && 'const', name);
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
      return `${lead}${i.field} =${assigned(i.value, col, at, 1)}${last ? ';' : ','}\n`;
    });
  if (!params.split)
    return `${p}${head}${params.text}\n${initLines(`${pad(indent + 2)}: `, indent + 4).join('')}`;
  const items = [...params.list, ...params.opts].map((x) => `${pad(indent + 2)}${x},\n`).join('');
  const open = params.opts.length ? '({' : '(';
  const close = params.opts.length ? '})' : ')';
  if (!inits.length) return `${p}${head}${open}\n${items}${p}${close};\n`;
  return `${p}${head}${open}\n${items}${initLines(`${p}${close} : `, indent + close.length + 3).join('')}`;
}

function printMember(m: Exclude<Member, Constructor>, indent: number): string {
  const p = pad(indent);
  switch (m.kind) {
    case 'field': {
      const prefix = declarationWords(
        m.static && 'static',
        m.late && 'late',
        m.final && 'final',
        m.type && printType(m.type)
      );
      const decl = p + declarationWords(prefix, m.name);
      if (!m.init && prefix && !fits(0, decl, 1)) return `${p}${prefix}\n${p}${m.name};\n`;
      return m.init ? `${decl} =${assigned(m.init, indent, decl.length + 3, 1)};\n` : `${decl};\n`;
    }
    case 'operator':
    case 'method': {
      const method = m.kind === 'method' ? m : undefined;
      const annot = m.override ? `${p}@override\n` : '';
      const head = declarationWords(
        m.ret && printType(m.ret),
        method?.getter && 'get',
        m.kind === 'operator' && 'operator',
        m.kind === 'operator' ? m.op : m.name
      );
      const arrow = m.body !== undefined && !Array.isArray(m.body);
      let sig: string;
      if (method?.getter) sig = `${p}${head}`;
      else {
        const optional = method?.optionalParams;
        const named = method?.namedParams;
        const params = printParams(
          m.params ?? [],
          optional ?? named,
          indent + head.length,
          arrow ? 3 : 2,
          !!optional
        );
        const lines = (items: string[]) => items.map((x) => `${pad(indent + 2)}${x},\n`).join('');
        const [open, close] = optional ? '[]' : '{}';
        // The bracket of an optional group stays behind the last parameter before it.
        const group = params.opts.length
          ? `${params.list.length ? `${lines(params.list).slice(0, -1)} ` : ''}${open}\n${lines(params.opts)}${p}${close})`
          : `${lines(params.list)}${p})`;
        sig = params.split
          ? `${p}${head}(${params.list.length ? '\n' : ''}${group}`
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
          return `${annot}${sig} => ${layout(body, indent, col, 1, one)};\n`;
        return `${annot}${sig} =>\n${pad(indent + 4)}${layout(body, indent, indent + 4, 1, one)};\n`;
      }
      const stmts = printStmts(m.body as Stmt[], indent + 2);
      return `${annot}${sig} {${stmts && `\n${stmts}${p}`}}\n`;
    }
  }
}

const CLASS_MODIFIER: Record<NonNullable<Class['modifier']>, string> = {
  final: 'final',
  sealed: 'sealed',
  abstractInterface: 'abstract interface',
};

function printClass(c: Class): string {
  const own = declarationWords(c.modifier && CLASS_MODIFIER[c.modifier], 'class', c.name);
  const clauses = [
    ...(c.extends ? [`extends ${printType(c.extends)}`] : []),
    ...(c.implements?.length ? [`implements ${c.implements.map(printType).join(', ')}`] : []),
  ];
  const line = [own, ...clauses].join(' ');
  // Roles that do not fit beside `implements` take a line each.
  const last = clauses.at(-1);
  if (c.implements?.length && last!.length + 6 > WIDTH)
    clauses[clauses.length - 1] =
      `implements\n        ${c.implements.map(printType).join(',\n        ')}`;
  // Only `implements` moves down when `extends` still fits after the name.
  const parent = [own, ...clauses.slice(0, -1)].join(' ');
  const head =
    line.length + 2 <= WIDTH
      ? line
      : clauses.length > 1 && parent.length <= WIDTH
        ? `${parent}\n    ${clauses.at(-1)}`
        : [own, ...clauses].join('\n    ');
  if (!c.members.length) return `${head} {}\n`;
  const body = c.members
    .map((m) =>
      !m ? '\n' : m.kind === 'ctor' ? printConstructor(c.name, m, 2) : printMember(m, 2)
    )
    .join('');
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
