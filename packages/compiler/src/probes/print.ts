import type { ResolvedSegment, SegmentStatement } from '../middle/segments.ts';
import type { Statement, StructuredBody } from '../middle/structure.ts';
import type { Binding, LiteralValue, SourceSpan, Value } from '../targets/component-ir.ts';
import type { Names } from '../targets/typescript/ast.ts';
import { reject } from '../targets/validation/diagnostic.ts';

/**
 * Values and statements as text for a host whose language has C-family syntax.
 * The lines carry no layout: the host's own formatter gives the file its shape,
 * and the host's analyzer checks it. A delivery target would build the host's
 * AST in a generator written in the host language, as the GPUI target does.
 */
export interface Dialect {
  /** Named in a refusal, as in "The Flutter probe does not print …". */
  readonly host: string;
  literal(value: LiteralValue): string;
  /** Equality of two scalars. */
  equal(left: string, right: string): string;
  hasValue(value: string): string;
  /** An immutable local with its value. */
  local(name: string, value: string): string;
  /** A local that every path assigns before it is read. */
  join(name: string, binding: Binding): string;
  /** A local that starts as a published field and is assigned again. */
  workingCopy(name: string, value: string): string;
}

/** A behavior called from a value prints as its own expression or as a call. */
export type Callee =
  | { readonly inline: Value; readonly params: readonly Binding[] }
  | { readonly call: (args: readonly string[]) => string };

export interface Environment {
  /** A prop, a field or a capture, by binding ID. */
  read(id: string): string;
  behavior(fn: string): Callee;
}

/** What a host does where a resolved segment publishes, delivers and leaves. */
export interface Terms {
  /** Publish these fields in order. */
  publish(writes: readonly { readonly field: string; readonly value: string }[]): string[];
  emit(signal: string, value: string): string[];
  fail(reason: string): string[];
  /** Leave a value behavior with its result, or a segment as committed. */
  leave(value?: string): string[];
  /** Appended where a segment can run off its end, for a host that must say so. */
  finish?(): string[];
}

type AnyStatement = Statement | SegmentStatement;
interface Printed { readonly text: string; readonly level: number }
const ATOM = 4;
const UNARY = 3;
const MULTIPLY = 2;
const ADD = 1;
const EQUALITY = 0;
const atom = (text: string): Printed => ({ text, level: ATOM });
const wrap = (printed: Printed, level: number): string => (printed.level < level ? `(${printed.text})` : printed.text);

function leaves(list: readonly AnyStatement[]): boolean {
  const last = list.at(-1);
  if (!last) return false;
  if (last.kind === 'return' || last.kind === 'fail' || last.kind === 'emit') return true;
  if (last.kind === 'if') return leaves(last.then) && leaves(last.else);
  if (last.kind === 'presence') return leaves(last.present) && leaves(last.omitted);
  return last.kind === 'match' && last.cases.every(arm => leaves(arm.body));
}

export class Printer {
  readonly dialect: Dialect;
  readonly #environment: Environment;

  constructor(dialect: Dialect, environment: Environment) {
    this.dialect = dialect;
    this.#environment = environment;
  }

  refuse(what: string, source: SourceSpan): never {
    return reject('host-lowering', source, `The ${this.dialect.host} probe does not print ${what}.`);
  }

  #value(value: Value, locals: ReadonlyMap<string, Printed>, source: SourceSpan): Printed {
    const print = (inner: Value) => this.#value(inner, locals, source);
    switch (value.kind) {
      case 'bool':
      case 'number':
      case 'text':
      case 'tokens':
        return atom(this.dialect.literal(value));
      case 'prop':
      case 'state':
      case 'capture':
        return atom(this.#environment.read(value.id));
      case 'local':
        return locals.get(value.id)!;
      case 'widen-text':
        return print(value.value);
      case 'not':
        return { text: `!${wrap(print(value.value), UNARY)}`, level: UNARY };
      case 'has-value':
        return { text: this.dialect.hasValue(wrap(print(value.value), EQUALITY + 1)), level: EQUALITY };
      case 'binary': {
        const left = print(value.left);
        const right = print(value.right);
        if (value.op === 'equal') {
          return { text: this.dialect.equal(wrap(left, EQUALITY + 1), wrap(right, EQUALITY + 1)), level: EQUALITY };
        }
        const [symbol, level] = value.op === 'multiply' ? ['*', MULTIPLY] : ['+', ADD];
        return { text: `${wrap(left, level)} ${symbol} ${wrap(right, level + 1)}`, level };
      }
      case 'call': {
        const callee = this.#environment.behavior(value.fn);
        const args = value.args.map(print);
        if ('call' in callee) return atom(callee.call(args.map(arg => arg.text)));
        // A parameter is used at most once, so its argument prints in its place.
        const bound = new Map(callee.params.map((param, index) => [param.id, args[index]!]));
        return this.#value(callee.inline, bound, source);
      }
      default:
        return this.refuse(`a ${value.kind} value`, source);
    }
  }

  value(value: Value, locals: ReadonlyMap<string, Printed>, source: SourceSpan): string {
    return this.#value(value, locals, source).text;
  }

  statements(list: readonly AnyStatement[], names: Names, locals: Map<string, Printed>, terms: Terms, staged: ReadonlyMap<string, string>): string[] {
    const out: string[] = [];
    for (let index = 0; index < list.length; index++) {
      const item = list[index]!;
      const text = (value: Value) => this.value(value, locals, item.source);
      const nested = (inner: readonly AnyStatement[]) => this.statements(inner, names.scope(), locals, terms, staged);
      switch (item.kind) {
        case 'let': {
          const name = names.take(item.binding.name);
          out.push(this.dialect.local(name, text(item.value)));
          locals.set(item.binding.id, atom(name));
          break;
        }
        case 'assign':
          out.push(`${locals.get(item.target.id)!.text} = ${text(item.value)};`);
          break;
        case 'publish': {
          // Adjacent publications are one host update, as an author would write them.
          const writes = [{ field: item.target, value: text(item.value) }];
          for (let next = list[index + 1]; next?.kind === 'publish'; next = list[index + 1]) {
            writes.push({ field: next.target, value: this.value(next.value, locals, next.source) });
            index++;
          }
          out.push(...terms.publish(writes));
          break;
        }
        case 'stage':
          out.push(`${staged.get(item.target)!} = ${text(item.value)};`);
          break;
        case 'commit':
          out.push(...terms.publish(item.fields.map(field => ({ field, value: staged.get(field)! }))));
          break;
        case 'emit':
          out.push(...terms.emit(item.target, text(item.value)));
          break;
        case 'if': {
          out.push(`if (${text(item.condition)}) {`, ...nested(item.then));
          let rest = item.else;
          // A lone `if` in an else arm reads as `else if`.
          for (let only = rest[0]; rest.length === 1 && only?.kind === 'if'; only = rest[0]) {
            out.push(`} else if (${this.value(only.condition, locals, only.source)}) {`, ...nested(only.then));
            rest = only.else;
          }
          if (rest.length) out.push('} else {', ...nested(rest));
          out.push('}');
          break;
        }
        case 'presence': {
          const name = names.take(item.payload.name);
          out.push(this.dialect.local(name, text(item.value)));
          locals.set(item.payload.id, atom(name));
          out.push(`if (${this.dialect.hasValue(name)}) {`, ...nested(item.present));
          if (item.omitted.length) out.push('} else {', ...nested(item.omitted));
          out.push('}');
          break;
        }
        case 'return':
          out.push(...terms.leave('value' in item && item.value !== undefined ? text(item.value) : undefined));
          break;
        case 'fail':
          out.push(...terms.fail(item.reason));
          break;
        default:
          this.refuse(`a ${item.kind} statement`, item.source);
      }
    }
    return out;
  }

  /** The body of a value behavior. */
  body(body: StructuredBody, params: ReadonlyMap<string, string>, names: Names, terms: Terms): string[] {
    const locals = new Map(Array.from(params, ([id, name]) => [id, atom(name)]));
    const out: string[] = [];
    for (const join of body.joins) {
      const name = names.take(join.name);
      locals.set(join.id, atom(name));
      out.push(this.dialect.join(name, join));
    }
    return [...out, ...this.statements(body.statements, names, locals, terms, new Map())];
  }
}

export interface SegmentHost {
  /** The published value of a field. */
  field(id: string): string;
  /** A name hint for a field's working copy. */
  fieldName(id: string): string;
  behavior(fn: string): Callee;
  /** A prop, or a capture, which no segment writes. */
  input(id: string): string | undefined;
  readonly terms: Terms;
}

export interface PrintedSegment {
  readonly params: readonly { readonly binding: Binding; readonly name: string }[];
  readonly body: string[];
}

/** One resolved action segment. Reads of a staged field use its working copy. */
export function printSegment(dialect: Dialect, segment: ResolvedSegment, host: SegmentHost, names: Names): PrintedSegment {
  const staged = new Map<string, string>();
  const printer = new Printer(dialect, {
    read: id => host.input(id) ?? staged.get(id) ?? host.field(id),
    behavior: host.behavior,
  });
  const locals = new Map<string, Printed>();
  const params = segment.params.map(binding => {
    const name = names.take(binding.name);
    locals.set(binding.id, atom(name));
    return { binding, name };
  });
  const body: string[] = [];
  for (const field of segment.staged) {
    const name = names.take(host.fieldName(field));
    body.push(dialect.workingCopy(name, host.field(field)));
    staged.set(field, name);
  }
  for (const join of segment.joins) {
    const name = names.take(join.name);
    locals.set(join.id, atom(name));
    body.push(dialect.join(name, join));
  }
  body.push(...printer.statements(segment.statements, names, locals, host.terms, staged));
  if (host.terms.finish && !leaves(segment.statements)) body.push(...host.terms.finish());
  return { params, body };
}
