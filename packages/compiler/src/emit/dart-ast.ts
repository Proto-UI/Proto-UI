/**
 * Dart syntax tree and printer for generated host code. Lowering decides what the tree says; the
 * printer only lays it out: parentheses where Dart's grammar requires them and the line breaks
 * `dart format` (tall style, language 3.7+) chooses at width 80. Strings carry identifiers,
 * labels and literal text only, never Dart syntax.
 */

export type Type =
  | { name: string; args?: Type[]; nullable?: boolean }
  | { record: Type[]; nullable?: boolean };
// prettier-ignore
export type BinaryOp =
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
  | { kind: 'member'; on: Expr; name: string; nullAware?: boolean }
  | { kind: 'call'; fn: Expr; types?: Type[]; args: Arg[]; const?: boolean }
  | { kind: 'unary'; op: '-' | '!'; expr: Expr }
  | { kind: 'postfix'; op: '!'; expr: Expr }
  | { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { kind: 'cond'; test: Expr; then: Expr; else: Expr }
  | { kind: 'list'; type?: Type; items: Expr[]; const?: boolean }
  | { kind: 'record'; items: Expr[] }
  | { kind: 'closure'; params?: Param[]; body: Stmt[] | Expr }
  | { kind: 'throw'; expr: Expr }
  /** A type test or a cast. */
  | { kind: 'is' | 'as'; expr: Expr; type: Type }
  /** Inserted by the printer where precedence requires it; lowering never builds one. */
  | { kind: 'paren'; expr: Expr };

export type CasePattern =
  | { kind: 'emptyRecord' }
  | { kind: 'typedVar'; type: Type; name: string };

export type Stmt =
  | { kind: 'expr'; expr: Expr }
  | { kind: 'final'; name: string; type?: Type; init: Expr }
  | { kind: 'var'; name: string; type?: Type; init?: Expr }
  | { kind: 'fn'; ret: Type; name: string; params: Param[]; body: Stmt[] }
  | { kind: 'return'; value?: Expr }
  /** `if (cond)`, `if (subject case final name?)` via `bind`, or a typed `case` pattern. */
  | { kind: 'if'; cond: Expr; bind?: string; pattern?: CasePattern; then: Stmt[]; else?: Stmt[] }
  | { kind: 'try'; body: Stmt[]; error: string; stack?: string; catchBody: Stmt[] }
  | { kind: 'forIn'; name: string; iterable: Expr; body: Stmt[] }
  | { kind: 'block'; label?: string; body: Stmt[] }
  /** `switch (subject)` with one object pattern `Type()` per case. */
  | { kind: 'switch'; subject: Expr; cases: { type: Type; body: Stmt[] }[] }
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
      /** Absent for an abstract member. */
      body?: Stmt[] | Expr;
    };
export type Class = {
  kind: 'class';
  mods?: string;
  name: string;
  extends?: Type;
  /** Members; `undefined` prints a blank line between groups. */
  members: (Member | undefined)[];
};
export type Const = { kind: 'const'; name: string; type?: Type; init: Expr };
export type Decl = Class | Const;
export type Library = {
  /** Comment lines before the imports. */
  header?: string[];
  imports: { uri: string; as?: string }[];
  decls: Decl[];
};

// ---------------------------------------------------------------------------
// Literals and types
// ---------------------------------------------------------------------------

export function dartString(value: string): string {
  const escaped = JSON.stringify(value)
    .slice(1, -1)
    .replace(/'/g, "\\'")
    .replace(/\\"/g, '"')
    .replace(/\$/g, '\\$');
  return `'${escaped}'`;
}

/** The exact double as Dart source; non-finite values are `double` constants. */
export function dartDouble(value: number): string {
  if (Number.isNaN(value)) return 'double.nan';
  if (!Number.isFinite(value)) return value > 0 ? 'double.infinity' : 'double.negativeInfinity';
  if (Object.is(value, -0)) return '-0.0';
  const text = `${value}`;
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

export function printType(t: Type): string {
  if ('record' in t) {
    const items = t.record.map(printType);
    const body = items.length === 1 ? `${items[0]},` : items.join(', ');
    return `(${body})${t.nullable ? '?' : ''}`;
  }
  const args = t.args ? `<${t.args.map(printType).join(', ')}>` : '';
  return `${t.name}${args}${t.nullable ? '?' : ''}`;
}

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
    case 'record':
      return e.items.length === 1 ? `(${flat(e.items[0]!)},)` : `(${e.items.map(flat).join(', ')})`;
    case 'closure': {
      const ps = closureParams(e.params);
      return Array.isArray(e.body)
        ? e.body.length
          ? `${ps} {...}`
          : `${ps} {}`
        : `${ps} => ${flat(e.body)}`;
    }
    case 'throw':
      return `throw ${flat(e.expr)}`;
    case 'is':
    case 'as':
      return `${flat(e.expr)} ${e.kind} ${printType(e.type)}`;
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
    case 'call': {
      const head = `${e.const ? 'const ' : ''}${callHead(e)}(`;
      const only = e.args.length === 1 ? e.args[0]! : undefined;
      if (
        only &&
        only.kind !== 'named' &&
        (only.kind === 'list' || (only.kind === 'closure' && Array.isArray(only.body)))
      )
        return `${head}${layout(only, indent, col + head.length, tail + 1)})`;
      if (!e.args.length) return text;
      return `${head}\n${e.args.map((a) => `${pad(indent + 2)}${layoutArg(a, indent + 2)},\n`).join('')}${pad(indent)})`;
    }
    case 'list': {
      const head = listHead(e);
      if (!e.items.length) return `${head}]`;
      return `${head}\n${e.items.map((x) => `${pad(indent + 2)}${layout(x, indent + 2, indent + 2, 1)},\n`).join('')}${pad(indent)}]`;
    }
    case 'record': {
      if (!e.items.length) return '()';
      return `(\n${e.items.map((x) => `${pad(indent + 2)}${layout(x, indent + 2, indent + 2, 1)},\n`).join('')}${pad(indent)})`;
    }
    case 'closure': {
      const ps = closureParams(e.params);
      return Array.isArray(e.body)
        ? `${ps} {\n${printStmts(e.body, indent + 2)}${pad(indent)}}`
        : `${ps} =>${assigned(e.body, indent, col + ps.length + 4, tail)}`;
    }
    case 'cond': {
      // An else-if chain prints every test and arm at one indentation.
      const inner = indent + 4;
      const lines = [layout(e.test, inner, col, 0)];
      let rest: Expr = e;
      for (; rest.kind === 'cond'; rest = rest.else) {
        const c = children(rest) as Extract<Expr, { kind: 'cond' }>;
        if (rest !== e) lines.push(`${pad(inner)}: ${layout(c.test, inner, inner + 2, 0)}`);
        lines.push(`${pad(inner)}? ${layout(c.then, inner, inner + 2, 0)}`);
      }
      lines.push(`${pad(inner)}: ${layout(rest, inner, inner + 2, tail)}`);
      return lines.join('\n');
    }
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
        const body = layout(ops[i]!, i === 0 ? indent : inner, start, last ? tail : op.length);
        lines.push(`${i === 0 ? '' : pad(inner)}${body}${op}`);
      }
      return lines.join('\n');
    }
    case 'throw':
      return `throw ${layout(e.expr, indent, col + 6, tail)}`;
    default:
      return text;
  }
}

/** Closures with statements always print as blocks, and an else-if chain always splits. */
function hasBlock(e: Expr): boolean {
  switch (e.kind) {
    case 'closure':
      return Array.isArray(e.body) ? e.body.length > 0 : hasBlock(e.body);
    case 'call':
      return e.args.some((a) => hasBlock(argValue(a)));
    case 'cond':
      return e.else.kind === 'cond' || [e.test, e.then, e.else].some(hasBlock);
    case 'binary':
      return hasBlock(e.left) || hasBlock(e.right);
    case 'list':
      return e.items.some(hasBlock);
    case 'record':
      return e.items.some(hasBlock);
    case 'paren':
    case 'unary':
    case 'postfix':
    case 'throw':
    case 'is':
    case 'as':
      return hasBlock(e.expr);
    case 'member':
      return hasBlock(e.on);
    default:
      return false;
  }
}

function layoutArg(a: Arg, indent: number): string {
  if (a.kind !== 'named') return layout(a, indent, indent, 1);
  const head = `${a.name}: `;
  return `${head}${layout(a.value, indent, indent + head.length, 1)}`;
}

/** An expression after `prefix` at `indent`, ending with `suffix`. */
function exprLine(prefix: string, e: Expr, suffix: string, indent: number): string {
  return `${pad(indent)}${prefix}${layout(e, indent, indent + prefix.length, suffix.length)}${suffix}\n`;
}

/** The value of `name = value` from column `col`: an operator chain or a leaf that does not
 * fit moves to its own lines; a call with arguments or a conditional stays after the `=`. */
function assigned(e: Expr, indent: number, col: number, tail: number): string {
  const text = flat(e);
  if ((fits(col, text, tail) && !hasBlock(e)) || /^(call|cond|list|closure|record)$/.test(e.kind))
    return ` ${layout(e, indent, col, tail)}`;
  const next = e.kind === 'call' ? indent + 4 : indent;
  return `\n${pad(indent + 4)}${layout(e, next, indent + 4, tail)}`;
}

// ---------------------------------------------------------------------------
// Statements and declarations
// ---------------------------------------------------------------------------

function printStmts(stmts: readonly Stmt[], indent: number): string {
  return stmts.map((s) => printStmt(s, indent)).join('');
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
    case 'fn': {
      const head = `${printType(s.ret)} ${s.name}`;
      const params = printParams(s.params, undefined, indent + head.length, 2);
      const sig = params.split
        ? `${p}${head}(\n${params.list!.map((x) => `${pad(indent + 2)}${x},\n`).join('')}${p})`
        : `${p}${head}${params.text}`;
      return `${sig} {\n${printStmts(s.body, indent + 2)}${p}}\n`;
    }
    case 'return':
      return s.value ? exprLine('return ', s.value, ';', indent) : `${p}return;\n`;
    case 'break':
      return `${p}break${s.label ? ` ${s.label}` : ''};\n`;
    case 'block':
      return `${p}${s.label ? `${s.label}:\n${p}` : ''}{\n${printStmts(s.body, indent + 2)}${p}}\n`;
    case 'try': {
      const catchParams = s.stack ? `${s.error}, ${s.stack}` : s.error;
      return `${p}try {\n${printStmts(s.body, indent + 2)}${p}} catch (${catchParams}) {\n${printStmts(s.catchBody, indent + 2)}${p}}\n`;
    }
    case 'forIn':
      return `${p}for (final ${s.name} in ${layout(s.iterable, indent, indent + 15 + s.name.length, 3)}) {\n${printStmts(s.body, indent + 2)}${p}}\n`;
    case 'switch': {
      const arms = s.cases.map(
        (c) => `${pad(indent + 2)}case ${printType(c.type)}():\n${printStmts(c.body, indent + 4)}`
      );
      return `${p}switch (${layout(s.subject, indent, indent + 8, 3)}) {\n${arms.join('')}${p}}\n`;
    }
    case 'if': {
      const pattern = s.bind
        ? ` case final ${s.bind}?`
        : s.pattern
          ? s.pattern.kind === 'emptyRecord'
            ? ' case ()'
            : ` case final ${printType(s.pattern.type)} ${s.pattern.name}`
          : '';
      let out = `${p}if (${layout(s.cond, indent, indent + 4, pattern.length + 3)}${pattern}) {`;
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
    : `${param.covariant ? 'covariant ' : ''}${param.type ? `${printType(param.type)} ` : ''}${param.name}`;
  return `${param.required ? 'required ' : ''}${head}${param.default ? ` = ${flat(param.default)}` : ''}`;
}

/** `(a, b)`, `({a, b})`, or `([a, b])`, split one parameter per line when it does not fit. */
function printParams(
  positional: Param[],
  named: Param[] | undefined,
  col: number,
  tail: number,
  optional?: Param[]
) {
  const list = [...positional.map(printParam)];
  const opts = (named ?? optional)?.map(printParam) ?? [];
  const delim = optional?.length ? (['[', ']'] as const) : (['{', '}'] as const);
  const one = `(${list.join(', ')}${opts.length ? `${list.length ? ', ' : ''}${delim[0]}${opts.join(', ')}${delim[1]}` : ''})`;
  if (col + one.length + tail <= WIDTH) return { text: one, split: false, delim };
  return { text: one, split: true, list, opts, delim };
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
        const params = printParams(
          m.params ?? [],
          undefined,
          indent + head.length,
          arrow ? 3 : 2,
          m.optionalParams
        );
        if (!params.split) sig = `${p}${head}${params.text}`;
        else if (params.opts!.length) {
          const [openDelim, closeDelim] = params.delim;
          const pos = params.list!.map((x) => `${pad(indent + 2)}${x},\n`).join('');
          const opts = params.opts!.map((x) => `${pad(indent + 2)}${x},\n`).join('');
          sig = pos
            ? `${p}${head}(\n${pos.slice(0, -1)} ${openDelim}\n${opts}${p}${closeDelim})`
            : `${p}${head}(${openDelim}\n${opts}${p}${closeDelim})`;
        } else {
          sig = `${p}${head}(\n${params.list!.map((x) => `${pad(indent + 2)}${x},\n`).join('')}${p})`;
        }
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
      return `${annot}${sig} {\n${printStmts(m.body as Stmt[], indent + 2)}${p}}\n`;
    }
  }
}

function printClass(c: Class): string {
  const head = `${c.mods ? `${c.mods} ` : ''}class ${c.name}${c.extends ? ` extends ${printType(c.extends)}` : ''}`;
  const body = c.members.map((m) => (m ? printMember(m, 2) : '\n')).join('');
  return `${head} {\n${body}}\n`;
}

function printDecl(d: Decl): string {
  if (d.kind === 'class') return printClass(d);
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
