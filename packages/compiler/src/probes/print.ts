import type { ResolvedSegment, SegmentStatement } from '../middle/segments.ts';
import type { Statement, StructuredBody } from '../middle/structure.ts';
import {
  lookupDataType,
  type Binding,
  type DataRef,
  type DataType,
  type LiteralValue,
  type SourceSpan,
  type Value,
  type ValueType,
} from '../targets/component-ir.ts';
import type { Names } from '../targets/typescript/ast.ts';
import { reject } from '../targets/validation/diagnostic.ts';

export interface Printed {
  readonly text: string;
  readonly level: number;
}

export const ATOM = 4;
export const UNARY = 3;
export const MULTIPLY = 2;
export const ADD = 1;
export const EQUALITY = 0;
export const atom = (text: string): Printed => ({ text, level: ATOM });
export const wrap = (printed: Printed, level: number): string =>
  printed.level < level ? `(${printed.text})` : printed.text;

/**
 * Values and statements as text for a host whose language has C-family syntax.
 * The lines carry no layout: the host's own formatter gives the file its shape,
 * and the host's analyzer checks it. A delivery target would build the host's
 * AST in a generator written in the host language, as the GPUI target does.
 */
export interface Dialect {
  /** Named in a refusal, as in "The Flutter probe does not print …". */
  readonly host: string;
  readonly types?: readonly DataType[];
  literal(value: LiteralValue): string;
  /** Equality of two values in the same IR domain. */
  equal(left: Printed, right: Printed, type: ValueType, source: SourceSpan): Printed;
  hasValue(value: string): string;
  /** An immutable local with its value. */
  local(name: string, value: string): string;
  /** A local that every path assigns before it is read. */
  join(name: string, binding: Binding): string;
  /** A local that starts as a published field and is assigned again. */
  workingCopy(name: string, value: string): string;
  record?(
    type: DataRef,
    fields: readonly { readonly name: string; readonly value: string }[],
    source: SourceSpan
  ): string;
  member?(object: string, field: string, type: DataRef, source: SourceSpan): string;
  tagged?(type: DataRef, tag: string, payload: string, source: SourceSpan): string;
  tag?(object: string, type: DataRef, source: SourceSpan): string;
  match?(
    subject: string,
    type: DataRef,
    arms: readonly {
      readonly tag: string;
      readonly payload?: string;
      readonly body: string[];
      /** The host must end this case explicitly when control continues after the match. */
      readonly fallsThrough: boolean;
    }[],
    source: SourceSpan
  ): string[];
}

/** A behavior called from a value prints as its own expression or as a call. */
export type Callee =
  | { readonly inline: Value; readonly params: readonly Binding[]; readonly type: ValueType }
  | { readonly call: (args: readonly string[]) => string; readonly type: ValueType };

export interface Environment {
  /** A prop, a field, a capture or a consumed Context, by binding ID. */
  read(id: string): string;
  typeOf(id: string): ValueType;
  behavior(fn: string): Callee;
}

export type PreparedPostCommitEffect =
  | { readonly kind: 'emit'; readonly signal: string; readonly value?: string }
  | { readonly kind: 'start'; readonly task: string; readonly args: readonly string[] }
  | { readonly kind: 'cancel'; readonly task: string };

/** What a host does where a resolved segment publishes, delivers and leaves. */
export interface Terms {
  /** Publish these fields in order. */
  publish(writes: readonly { readonly field: string; readonly value: string }[]): string[];
  emit(signal: string, value: string): string[];
  postCommit?(
    writes: readonly { readonly field: string; readonly value: string }[],
    effects: readonly PreparedPostCommitEffect[]
  ): string[];
  fail(reason: string): string[];
  /** Leave a value behavior with its result, or a segment as committed. */
  leave(value?: string): string[];
  /** Appended where a segment can run off its end, for a host that must say so. */
  finish?(): string[];
}

type AnyStatement = Statement | SegmentStatement;
export interface TypedLocal {
  readonly printed: Printed;
  readonly type: ValueType;
}
interface Evaluated {
  readonly printed: Printed;
  readonly type: ValueType;
}

function leaves(list: readonly AnyStatement[]): boolean {
  const last = list.at(-1);
  if (!last) return false;
  if (
    last.kind === 'return' ||
    last.kind === 'fail' ||
    last.kind === 'emit' ||
    last.kind === 'post-commit'
  ) {
    return true;
  }
  if (last.kind === 'if') return leaves(last.then) && leaves(last.else);
  if (last.kind === 'presence') return leaves(last.present) && leaves(last.omitted);
  return last.kind === 'match' && last.cases.every((arm) => leaves(arm.body));
}

function valueReadsLocal(value: Value, id: string): boolean {
  switch (value.kind) {
    case 'local':
      return value.id === id;
    case 'not':
    case 'has-value':
    case 'member':
    case 'text-fold':
    case 'widen-text':
    case 'tag':
      return valueReadsLocal(value.value, id);
    case 'tagged':
      return valueReadsLocal(value.payload, id);
    case 'record':
      return value.fields.some((field) => valueReadsLocal(field.value, id));
    case 'text-contains':
    case 'binary':
      return valueReadsLocal(value.left, id) || valueReadsLocal(value.right, id);
    case 'call':
      return value.args.some((arg) => valueReadsLocal(arg, id));
    default:
      return false;
  }
}

function statementsReadLocal(list: readonly AnyStatement[], id: string): boolean {
  for (const item of list) {
    switch (item.kind) {
      case 'let':
      case 'assign':
      case 'write':
      case 'emit':
      case 'publish':
      case 'stage':
        if (valueReadsLocal(item.value, id)) return true;
        break;
      case 'invoke':
      case 'start':
        if (item.args.some((arg) => valueReadsLocal(arg, id))) return true;
        break;
      case 'post-commit':
        for (const effect of item.effects) {
          if (effect.kind === 'emit' && valueReadsLocal(effect.value, id)) return true;
          if (effect.kind === 'start' && effect.args.some((arg) => valueReadsLocal(arg, id)))
            return true;
        }
        break;
      case 'if':
        if (
          valueReadsLocal(item.condition, id) ||
          statementsReadLocal(item.then, id) ||
          statementsReadLocal(item.else, id)
        ) {
          return true;
        }
        break;
      case 'presence':
        if (
          valueReadsLocal(item.value, id) ||
          statementsReadLocal(item.present, id) ||
          statementsReadLocal(item.omitted, id)
        ) {
          return true;
        }
        break;
      case 'match':
        if (
          valueReadsLocal(item.value, id) ||
          item.cases.some((arm) => statementsReadLocal(arm.body, id))
        ) {
          return true;
        }
        break;
      case 'return':
        if ('value' in item && item.value !== undefined && valueReadsLocal(item.value, id)) {
          return true;
        }
        break;
    }
  }
  return false;
}

export class Printer {
  readonly dialect: Dialect;
  readonly #environment: Environment;

  constructor(dialect: Dialect, environment: Environment) {
    this.dialect = dialect;
    this.#environment = environment;
  }

  refuse(what: string, source: SourceSpan): never {
    return reject(
      'host-lowering',
      source,
      `The ${this.dialect.host} probe does not print ${what}.`
    );
  }

  #eval(value: Value, locals: ReadonlyMap<string, TypedLocal>, source: SourceSpan): Evaluated {
    const step = (inner: Value) => this.#eval(inner, locals, source);
    switch (value.kind) {
      case 'bool':
      case 'number':
      case 'text':
      case 'tokens':
        return { printed: atom(this.dialect.literal(value)), type: value.kind };
      case 'text-fold':
      case 'text-contains':
        return this.refuse(value.kind, value.source);
      case 'literal-text': {
        const data = this.dialect.types && lookupDataType(this.dialect.types, value.type);
        if (!data || data.kind !== 'text-literal')
          return this.refuse('a literal-text value', source);
        return {
          printed: atom(this.dialect.literal({ kind: 'text', value: data.value })),
          type: value.type,
        };
      }
      case 'prop':
      case 'state':
      case 'capture':
      case 'context':
        return {
          printed: atom(this.#environment.read(value.id)),
          type: this.#environment.typeOf(value.id),
        };
      case 'local':
        return locals.get(value.id)!;
      case 'widen-text':
        return { printed: step(value.value).printed, type: 'text' };
      case 'record': {
        if (!this.dialect.record) return this.refuse('a record value', source);
        const fields = value.fields.map((field) => ({
          name: field.name,
          value: step(field.value).printed.text,
        }));
        return {
          printed: atom(this.dialect.record(value.type, fields, source)),
          type: value.type,
        };
      }
      case 'member': {
        if (!this.dialect.member || !this.dialect.types)
          return this.refuse('a member value', source);
        const object = step(value.value);
        const record = lookupDataType(this.dialect.types, object.type);
        if (!record || record.kind !== 'record') return this.refuse('a member value', source);
        const field = record.fields.find((entry) => entry.name === value.field)!;
        return {
          printed: atom(
            this.dialect.member(
              wrap(object.printed, ATOM),
              value.field,
              object.type as DataRef,
              source
            )
          ),
          type: field.type,
        };
      }
      case 'tagged': {
        if (!this.dialect.tagged) return this.refuse('a tagged value', source);
        const payload = step(value.payload).printed.text;
        return {
          printed: atom(this.dialect.tagged(value.type, value.tag, payload, source)),
          type: value.type,
        };
      }
      case 'tag': {
        if (!this.dialect.tag) return this.refuse('a tag value', source);
        const object = step(value.value);
        return {
          printed: atom(
            this.dialect.tag(wrap(object.printed, ATOM), object.type as DataRef, source)
          ),
          type: 'text',
        };
      }
      case 'not':
        return {
          printed: { text: `!${wrap(step(value.value).printed, UNARY)}`, level: UNARY },
          type: 'bool',
        };
      case 'has-value':
        return {
          printed: {
            text: this.dialect.hasValue(wrap(step(value.value).printed, EQUALITY + 1)),
            level: EQUALITY,
          },
          type: 'bool',
        };
      case 'binary': {
        const left = step(value.left);
        const right = step(value.right);
        if (value.op === 'equal') {
          return {
            printed: this.dialect.equal(left.printed, right.printed, left.type, source),
            type: 'bool',
          };
        }
        const [symbol, level] = value.op === 'multiply' ? ['*', MULTIPLY] : ['+', ADD];
        return {
          printed: {
            text: `${wrap(left.printed, level)} ${symbol} ${wrap(right.printed, level + 1)}`,
            level,
          },
          type: value.op === 'concat' ? 'text' : 'number',
        };
      }
      case 'call': {
        const callee = this.#environment.behavior(value.fn);
        const args = value.args.map(step);
        if ('call' in callee) {
          return {
            printed: atom(callee.call(args.map((arg) => arg.printed.text))),
            type: callee.type,
          };
        }
        // A parameter is used at most once, so its argument prints in its place.
        const bound = new Map(callee.params.map((param, index) => [param.id, args[index]!]));
        return this.#eval(callee.inline, bound, source);
      }
      default:
        return this.refuse(`a ${(value as { readonly kind: string }).kind} value`, source);
    }
  }

  eval(value: Value, locals: ReadonlyMap<string, TypedLocal>, source: SourceSpan): Evaluated {
    return this.#eval(value, locals, source);
  }

  value(value: Value, locals: ReadonlyMap<string, TypedLocal>, source: SourceSpan): string {
    return this.#eval(value, locals, source).printed.text;
  }

  statements(
    list: readonly AnyStatement[],
    names: Names,
    locals: Map<string, TypedLocal>,
    terms: Terms,
    staged: ReadonlyMap<string, string>
  ): string[] {
    const out: string[] = [];
    for (let index = 0; index < list.length; index++) {
      const item = list[index]!;
      const text = (value: Value) => this.value(value, locals, item.source);
      const nested = (inner: readonly AnyStatement[], branchLocals = new Map(locals)) =>
        this.statements(inner, names.scope(), branchLocals, terms, staged);
      switch (item.kind) {
        case 'let': {
          const name = names.take(item.binding.name);
          out.push(this.dialect.local(name, text(item.value)));
          locals.set(item.binding.id, { printed: atom(name), type: item.binding.type });
          break;
        }
        case 'assign':
          out.push(`${locals.get(item.target.id)!.printed.text} = ${text(item.value)};`);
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
          out.push(
            ...terms.publish(item.fields.map((field) => ({ field, value: staged.get(field)! })))
          );
          break;
        case 'emit':
          out.push(...terms.emit(item.target, text(item.value)));
          break;
        case 'post-commit': {
          if (!terms.postCommit) return this.refuse('a post-commit statement', item.source);
          const effects: PreparedPostCommitEffect[] = [];
          for (const effect of item.effects) {
            if (effect.kind === 'emit') {
              const evaluated = this.#eval(effect.value, locals, effect.source);
              if (evaluated.type === 'unit') {
                out.push(`${evaluated.printed.text};`);
                effects.push({ kind: 'emit', signal: effect.target });
              } else {
                const payload = names.take('payload');
                out.push(this.dialect.local(payload, evaluated.printed.text));
                effects.push({ kind: 'emit', signal: effect.target, value: payload });
              }
            } else if (effect.kind === 'start') {
              const args = effect.args.map((arg) => {
                const argName = names.take('arg');
                out.push(this.dialect.local(argName, this.value(arg, locals, effect.source)));
                return argName;
              });
              effects.push({ kind: 'start', task: effect.task, args });
            } else if (effect.kind === 'cancel') {
              effects.push({ kind: 'cancel', task: effect.task });
            } else {
              return this.refuse('a public part command', effect.source);
            }
          }
          out.push(
            ...terms.postCommit(
              item.fields.map((field) => ({ field, value: staged.get(field)! })),
              effects
            )
          );
          break;
        }
        case 'if': {
          out.push(`if (${text(item.condition)}) {`, ...nested(item.then));
          let rest = item.else;
          // A lone `if` in an else arm reads as `else if`.
          for (let only = rest[0]; rest.length === 1 && only?.kind === 'if'; only = rest[0]) {
            out.push(
              `} else if (${this.value(only.condition, locals, only.source)}) {`,
              ...nested(only.then)
            );
            rest = only.else;
          }
          if (rest.length) out.push('} else {', ...nested(rest));
          out.push('}');
          break;
        }
        case 'presence': {
          const name = names.take(item.payload.name);
          out.push(this.dialect.local(name, text(item.value)));
          const presentLocals = new Map(locals);
          presentLocals.set(item.payload.id, { printed: atom(name), type: item.payload.type });
          out.push(`if (${this.dialect.hasValue(name)}) {`, ...nested(item.present, presentLocals));
          if (item.omitted.length) out.push('} else {', ...nested(item.omitted));
          out.push('}');
          break;
        }
        case 'match': {
          if (!this.dialect.match) return this.refuse('a match statement', item.source);
          const subject = this.#eval(item.value, locals, item.source);
          const arms = item.cases.map((arm) => {
            const scope = names.scope();
            const armLocals = new Map(locals);
            let payload: string | undefined;
            if (statementsReadLocal(arm.body, arm.payload.id)) {
              payload = scope.take(arm.payload.name);
              armLocals.set(arm.payload.id, { printed: atom(payload), type: arm.payload.type });
            }
            const body = this.statements(arm.body, scope, armLocals, terms, staged);
            return { tag: arm.tag, payload, body, fallsThrough: !leaves(arm.body) };
          });
          out.push(
            ...this.dialect.match(subject.printed.text, subject.type as DataRef, arms, item.source)
          );
          break;
        }
        case 'return':
          out.push(
            ...terms.leave(
              'value' in item && item.value !== undefined ? text(item.value) : undefined
            )
          );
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
  body(
    body: StructuredBody,
    params: readonly { readonly binding: Binding; readonly name: string }[],
    names: Names,
    terms: Terms
  ): string[] {
    const locals = new Map<string, TypedLocal>(
      params.map(({ binding, name }) => [binding.id, { printed: atom(name), type: binding.type }])
    );
    const out: string[] = [];
    for (const join of body.joins) {
      const name = names.take(join.name);
      locals.set(join.id, { printed: atom(name), type: join.type });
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
  typeOf(id: string): ValueType;
  behavior(fn: string): Callee;
  /** A prop, a capture, or a consumed Context, which no segment writes. */
  input(id: string): string | undefined;
  readonly terms: Terms;
}

export interface PrintedSegment {
  readonly params: readonly { readonly binding: Binding; readonly name: string }[];
  readonly body: string[];
}

/** One resolved action segment. Reads of a staged field use its working copy. */
export function printSegment(
  dialect: Dialect,
  segment: ResolvedSegment,
  host: SegmentHost,
  names: Names
): PrintedSegment {
  const staged = new Map<string, string>();
  const printer = new Printer(dialect, {
    read: (id) => host.input(id) ?? staged.get(id) ?? host.field(id),
    typeOf: host.typeOf,
    behavior: host.behavior,
  });
  const locals = new Map<string, TypedLocal>();
  const params = segment.params.map((binding) => {
    const name = names.take(binding.name);
    locals.set(binding.id, { printed: atom(name), type: binding.type });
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
    locals.set(join.id, { printed: atom(name), type: join.type });
    body.push(dialect.join(name, join));
  }
  body.push(...printer.statements(segment.statements, names, locals, host.terms, staged));
  if (host.terms.finish && !leaves(segment.statements)) body.push(...host.terms.finish());
  return { params, body };
}
