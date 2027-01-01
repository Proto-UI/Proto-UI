/**
 * Dart spelling of portable data types: an immutable value class per record, a sealed class
 * with one final subclass per case for a tagged union, and a nullable type per presence. A
 * class is declared once a lowered piece names its type; names follow the old printer's
 * `<Root>Data<n>` and `<Root>Data<n>_<tag>` so the public surface keeps its spelling.
 */
import { lookupDataType, type ComponentIR, type DataType, type ValueType } from '../ir.ts';
import { NameAllocator } from './names.ts';
import type { Class, Decl, Expr, Fn, Member, Param, Type } from './dart-ast.ts';
import { checkDartName, CLASS_RESERVED, DATA_MEMBERS } from './dart-names.ts';

type Tagged = Extract<DataType, { kind: 'tagged' }>;
type Presence = Extract<DataType, { kind: 'presence' | 'nullable' }>;
/** A value that Dart spells as a nullable type. */
const isAbsentable = (dt: DataType | undefined): dt is Presence =>
  dt?.kind === 'presence' || dt?.kind === 'nullable';
type RecordType = Extract<DataType, { kind: 'record' }>;

const name = (n: string): Expr => ({ kind: 'name', name: n });
const member = (on: Expr, n: string): Expr => ({ kind: 'member', on, name: n });
const and = (left: Expr, right: Expr): Expr => ({ kind: 'binary', op: '&&', left, right });
const or = (left: Expr, right: Expr): Expr => ({ kind: 'binary', op: '||', left, right });
const eq = (left: Expr, right: Expr): Expr => ({ kind: 'binary', op: '==', left, right });
const call = (fn: Expr, args: Expr[]): Expr => ({ kind: 'call', fn, args });

/** Data classes another library declares, and the interfaces of anatomy parts. */
export interface DartTypeSource {
  type?(t: ValueType): Type | undefined;
  variant?(t: ValueType, tag: string): Type | undefined;
  part?(dt: Extract<DataType, { kind: 'part' | 'parts' }>): Type;
}

export class DartData {
  readonly #ir: Pick<ComponentIR, 'types'>;
  readonly #root: string;
  readonly #names = new Map<number, string>();
  readonly #variants = new Map<string, string>();
  readonly #used = new Set<number>();
  readonly #top: NameAllocator;
  readonly #same = new Map<ValueType | `${ValueType}?`, string>();
  readonly #sameDecls: Fn[] = [];
  readonly #scalar: (t: ValueType) => Type;
  readonly #support: (n: string) => string;
  readonly #foreign: DartTypeSource;

  /** `scalar` spells the non-data value types; `taken` holds the library's other top names;
   * `support` names a support library symbol; `foreign` spells types declared elsewhere. */
  constructor(
    ir: Pick<ComponentIR, 'types'>,
    root: string,
    taken: Iterable<string>,
    scalar: (t: ValueType) => Type,
    support: (n: string) => string,
    foreign: DartTypeSource = {}
  ) {
    this.#ir = ir;
    this.#foreign = foreign;
    this.#root = root;
    this.#scalar = scalar;
    this.#support = support;
    const top = new NameAllocator([...CLASS_RESERVED, ...taken]);
    this.#top = top;
    ir.types.forEach((dt, i) => {
      if (dt.kind !== 'record' && dt.kind !== 'tagged') return;
      const cls = top.take(`${root}Data${i}`);
      this.#names.set(i, cls);
      if (dt.kind === 'tagged')
        for (const arm of dt.cases)
          this.#variants.set(
            `${i}\0${arm.tag}`,
            top.take(`${cls}_${arm.tag.replace(/\W+/g, '_') || 'case'}`)
          );
    });
  }

  data(t: ValueType | undefined): DataType | undefined {
    return t ? lookupDataType(this.#ir.types, t) : undefined;
  }

  /** Whether `t` is a required or optional list (`tokens`, `text-list`, or `number-list`). */
  listKind(t: ValueType | undefined): 'req' | 'opt' | null {
    if (!t) return null;
    if (t === 'tokens') return 'req';
    const dt = this.data(t);
    if (dt?.kind === 'text-list' || dt?.kind === 'number-list') return 'req';
    if (isAbsentable(dt) && this.listKind(dt.value) === 'req') return 'opt';
    return null;
  }

  /** Whether a value of `t` is or can be a list, which the caller may change later. */
  holdsList(t: ValueType | undefined): boolean {
    return this.listKind(t) !== null || this.data(t)?.kind === 'plain';
  }

  /** Dart element type for a list type (`String` or `double`). */
  listElementType(t: ValueType | undefined): Type {
    const dt = this.data(t);
    const inner = isAbsentable(dt) ? this.data(dt.value) : dt;
    return { name: inner?.kind === 'number-list' ? 'double' : 'String' };
  }

  /**
   * Whether `t` is a value that may be left out and may also be null. Dart has one null, so a
   * record of one field holds what is there: `null` is left out, and `(null,)` is the value null.
   */
  boxes(t: ValueType | undefined): boolean {
    const dt = this.data(t);
    return dt?.kind === 'presence' && this.data(dt.value)?.kind === 'nullable';
  }

  /** The record that holds `value`, and the value that the record `box` holds. */
  boxed(value: Expr): Expr {
    return { kind: 'record', items: [value] };
  }
  unboxed(box: Expr): Expr {
    return member(box, '$1');
  }

  /** The Dart type of `t`; naming a record or tagged type declares its class. */
  type(t: ValueType): Type {
    const dt = this.data(t);
    if (!dt) return this.#scalar(t);
    if (dt.kind === 'part') return this.#foreign.part!(dt);
    if (dt.kind === 'parts') return { name: 'List', args: [this.#foreign.part!(dt)] };
    if (dt.kind === 'presence' && this.boxes(t))
      return { name: '', fields: [this.type(dt.value)], nullable: true };
    if (dt.kind === 'presence' || dt.kind === 'optional' || dt.kind === 'nullable')
      return { ...this.type(dt.value), nullable: true };
    if (dt.kind === 'text-list') return { name: 'List', args: [{ name: 'String' }] };
    if (dt.kind === 'number-list') return { name: 'List', args: [{ name: 'double' }] };
    if (dt.kind === 'plain') return { name: 'Object', nullable: true };
    if (dt.kind === 'plain-record')
      return { name: 'Map', args: [{ name: 'String' }, { name: 'Object', nullable: true }] };
    if (dt.kind !== 'record' && dt.kind !== 'tagged') return { name: 'String' };
    const foreign = this.#foreign.type?.(t);
    if (foreign) return foreign;
    this.#use(t);
    return { name: this.#names.get(index(t))! };
  }

  /** The subclass of a tagged type's case. */
  variant(t: ValueType, tag: string): Type {
    const foreign = this.#foreign.variant?.(t, tag);
    if (foreign) return foreign;
    this.#use(t);
    return { name: this.#variants.get(`${index(t)}\0${tag}`)! };
  }

  /** The member holding a case's payload: `payload`, unless the discriminant took that name. */
  payload(t: ValueType): string {
    return (this.data(t) as Tagged).discriminant === 'payload' ? 'data' : 'payload';
  }

  /** Semantic value-sameness comparator for `t`, declaring a recursive top-level helper when needed. */
  same(t: ValueType): string {
    if (t === 'number') return this.#support('sameNumber');
    if (t === 'tokens') return this.#support('sameTokens');
    const dt = this.data(t);
    if (!dt || dt.kind === 'text-literal') return this.#support('sameValue');
    if (dt.kind === 'text-list') return this.#support('sameTokens');
    if (dt.kind === 'number-list') return this.#sameNumberListHelper(t);
    if (dt.kind === 'plain') return this.#support('samePlain');
    if (isAbsentable(dt)) return this.#sameAbsentable(dt.value);
    if (dt.kind === 'record' || dt.kind === 'tagged') return this.#sameHelper(t, dt);
    return this.#support('sameValue');
  }

  /** `same` for a value of type `t` that may be absent. */
  #sameAbsentable(t: ValueType): string {
    if (t === 'number') return this.#support('sameOptNumber');
    const dt = this.data(t);
    if (t === 'tokens' || dt?.kind === 'text-list') return this.#support('sameTokens');
    if (!dt || dt.kind === 'text-literal') return this.#support('sameValue');
    const existing = this.#same.get(`${t}?`);
    if (existing) return existing;
    const helper = this.#top.take(`same${this.#root}Data${index(t)}OrNull`);
    this.#same.set(`${t}?`, helper);
    const left = name('left');
    const right = name('right');
    const none: Expr = { kind: 'null' };
    const some = (value: Expr): Expr => ({ kind: 'binary', op: '!=', left: value, right: none });
    const box = dt.kind === 'nullable';
    const type: Type = box
      ? { name: '', fields: [this.type(t)], nullable: true }
      : { ...this.type(t), nullable: true };
    const held = (value: Expr) => (box ? this.unboxed(value) : value);
    this.#sameDecls.push({
      kind: 'fn',
      ret: { name: 'bool' },
      name: helper,
      params: [
        { name: 'left', type },
        { name: 'right', type },
      ],
      body: or(
        and(eq(left, none), eq(right, none)),
        and(and(some(left), some(right)), call(name(this.same(t)), [held(left), held(right)]))
      ),
    });
    return helper;
  }

  #sameNumberListHelper(t: ValueType): string {
    const existing = this.#same.get(t);
    if (existing) return existing;
    const helper = this.#top.take(`same${this.#root}Data${index(t)}`);
    this.#same.set(t, helper);
    const left = name('left');
    const right = name('right');
    const body: Expr = and(
      eq(member(left, 'length'), member(right, 'length')),
      call(
        member(
          call(member({ kind: 'name', name: 'Iterable', types: [{ name: 'int' }] }, 'generate'), [
            member(left, 'length'),
          ]),
          'every'
        ),
        [
          {
            kind: 'closure',
            params: [{ name: 'i' }],
            body: [
              {
                kind: 'return',
                value: call(name(this.#support('sameNumber')), [
                  call(member(left, 'elementAt'), [name('i')]),
                  call(member(right, 'elementAt'), [name('i')]),
                ]),
              },
            ],
          },
        ]
      )
    );
    const params: Param[] = [
      { name: 'left', type: this.type(t) },
      { name: 'right', type: this.type(t) },
    ];
    this.#sameDecls.push({ kind: 'fn', ret: { name: 'bool' }, name: helper, params, body });
    return helper;
  }

  #sameHelper(t: ValueType, dt: RecordType | Tagged): string {
    const existing = this.#same.get(t);
    if (existing) return existing;
    const helper = this.#top.take(`same${this.#root}Data${index(t)}`);
    this.#same.set(t, helper);
    const left = name('left');
    const right = name('right');
    let body: Expr;
    if (dt.kind === 'record') {
      const terms = dt.fields.map((field) =>
        call(name(field.optional ? this.#sameAbsentable(field.type) : this.same(field.type)), [
          member(left, field.name),
          member(right, field.name),
        ])
      );
      body = terms.length
        ? terms.slice(1).reduce((acc, term) => and(acc, term), terms[0]!)
        : { kind: 'bool', value: true };
    } else {
      const payload = this.payload(t);
      const checks = dt.cases.map((arm): Expr => {
        const variant = this.variant(t, arm.tag).name;
        return and(
          and(
            { kind: 'is', expr: left, type: { name: variant } },
            { kind: 'is', expr: right, type: { name: variant } }
          ),
          call(name(this.same(arm.payload)), [member(left, payload), member(right, payload)])
        );
      });
      body = checks.length
        ? checks.slice(1).reduce((acc, term) => or(acc, term), checks[0]!)
        : { kind: 'bool', value: false };
    }
    const params: Param[] = [
      { name: 'left', type: this.type(t) },
      { name: 'right', type: this.type(t) },
    ];
    this.#sameDecls.push({ kind: 'fn', ret: { name: 'bool' }, name: helper, params, body });
    return helper;
  }

  #use(t: ValueType) {
    const i = index(t);
    if (this.#used.has(i)) return;
    this.#used.add(i);
    const dt = this.#ir.types[i]!;
    if (dt.kind === 'record')
      for (const f of dt.fields) {
        checkDartName(f.name, DATA_MEMBERS, 'Reserved data member.', f.source, [t, f.name]);
        this.type(f.type);
      }
    else if (dt.kind === 'tagged') {
      checkDartName(dt.discriminant, DATA_MEMBERS, 'Reserved sealed member.', dt.source, [
        t,
        dt.discriminant,
      ]);
      for (const arm of dt.cases) this.type(arm.payload);
    }
  }

  /** Every declared class, in type order. */
  decls(): Decl[] {
    const out: Decl[] = [];
    const self = (field: string) => (field === 'other' ? member(name('this'), field) : name(field));
    /** `listKind` of a field, which may be left out. */
    const listOf = (f: { type: ValueType; optional?: true }) =>
      this.listKind(f.type) && (f.optional ? 'opt' : this.listKind(f.type));
    // A list field compares and hashes its items.
    const isPlain = (t: ValueType) => this.data(t)?.kind === 'plain';
    const equal = (field: string, t: ValueType): Expr =>
      this.listKind(t) || isPlain(t)
        ? {
            kind: 'call',
            fn: name(this.#support(isPlain(t) ? 'protoEqualPlain' : 'sameTokens')),
            args: [self(field), member(name('other'), field)],
          }
        : eq(self(field), member(name('other'), field));
    // `-0.0 == 0.0`, so both must hash alike.
    const hashed = (field: string, t: ValueType, list: 'req' | 'opt' | null): Expr =>
      isPlain(t)
        ? { kind: 'call', fn: name(this.#support('protoPlainHash')), args: [name(field)] }
        : t === 'number'
          ? {
              kind: 'cond',
              test: eq(name(field), { kind: 'double', value: 0 }),
              then: { kind: 'double', value: 0 },
              else: name(field),
            }
          : list === 'req'
            ? { kind: 'call', fn: member(name('Object'), 'hashAll'), args: [name(field)] }
            : list === 'opt'
              ? {
                  kind: 'cond',
                  test: eq(name(field), { kind: 'null' }),
                  then: { kind: 'null' },
                  else: {
                    kind: 'call',
                    fn: member(name('Object'), 'hashAll'),
                    args: [{ kind: 'postfix', op: '!', expr: name(field) }],
                  },
                }
              : name(field);
    // `Object.hash` takes two to twenty values.
    const hash = (cls: string, parts: Expr[]): Expr =>
      parts.length && parts.length < 20
        ? { kind: 'call', fn: member(name('Object'), 'hash'), args: [name(cls), ...parts] }
        : {
            kind: 'call',
            fn: member(name('Object'), 'hashAll'),
            args: [{ kind: 'list', items: [name(cls), ...parts] }],
          };
    const value = (
      cls: string,
      fields: { name: string; type: ValueType; optional?: true }[],
      ctor: Member,
      extra: Member[] = []
    ): Class => ({
      kind: 'class',
      modifier: 'final',
      name: cls,
      members: [
        ctor,
        ...(fields.length ? [undefined] : []),
        ...fields.map(
          (f): Member => ({
            kind: 'field',
            final: true,
            type: { ...this.type(f.type), ...(f.optional ? { nullable: true } : {}) },
            name: f.name,
          })
        ),
        ...extra.flatMap((m) => [undefined, m]),
        undefined,
        {
          kind: 'operator',
          op: '==',
          override: true,
          ret: { name: 'bool' },
          params: [{ name: 'other', type: { name: 'Object' } }],
          body: fields.reduce((test, f) => and(test, equal(f.name, f.type)), {
            kind: 'is',
            expr: name('other'),
            type: { name: cls },
          } as Expr),
        },
        undefined,
        {
          kind: 'method',
          override: true,
          getter: true,
          ret: { name: 'int' },
          name: 'hashCode',
          body: hash(
            cls,
            fields.map((f) => hashed(f.name, f.type, listOf(f)))
          ),
        },
      ],
    });
    this.#ir.types.forEach((dt, i) => {
      if (!this.#used.has(i)) return;
      const t = `data:${i}` as ValueType;
      const cls = this.#names.get(i)!;
      if (dt.kind === 'record') {
        out.push(
          // A field with a list keeps an unmodifiable copy of the caller's list.
          value(cls, [...dt.fields], {
            kind: 'ctor',
            const: !dt.fields.some((f) => this.holdsList(f.type)),
            params: [],
            named: dt.fields.map((f) => ({
              name: f.name,
              ...(this.holdsList(f.type)
                ? { type: { ...this.type(f.type), ...(f.optional ? { nullable: true } : {}) } }
                : { formal: 'this' as const }),
              required: !f.optional && this.data(f.type)?.kind !== 'presence',
            })),
            inits: dt.fields
              .filter((f) => this.holdsList(f.type))
              .map((f) => {
                if (isPlain(f.type))
                  return {
                    field: f.name,
                    value: {
                      kind: 'call',
                      fn: name(this.#support('protoPlain')),
                      args: [name(f.name)],
                    },
                  };
                const copy: Expr = {
                  kind: 'call',
                  fn: member(
                    { kind: 'name', name: 'List', types: this.type(f.type).args },
                    'unmodifiable'
                  ),
                  args: [name(f.name)],
                };
                return {
                  field: f.name,
                  value:
                    listOf(f) === 'opt'
                      ? {
                          kind: 'cond',
                          test: eq(name(f.name), { kind: 'null' }),
                          then: { kind: 'null' },
                          else: copy,
                        }
                      : copy,
                };
              }),
          })
        );
      } else if (dt.kind === 'tagged') {
        out.push({
          kind: 'class',
          modifier: 'sealed',
          name: cls,
          members: [
            { kind: 'ctor', const: true, params: [] },
            undefined,
            { kind: 'method', ret: { name: 'String' }, getter: true, name: dt.discriminant },
          ],
        });
        const field = this.payload(t);
        for (const arm of dt.cases) {
          const variant = this.variant(t, arm.tag);
          if (!('name' in variant)) throw new Error('union variant has no Dart class name');
          const vc = variant.name;
          const decl = value(
            vc,
            [{ name: field, type: arm.payload }],
            { kind: 'ctor', const: true, params: [{ name: field, formal: 'this' }] },
            [
              {
                kind: 'method',
                override: true,
                ret: { name: 'String' },
                getter: true,
                name: dt.discriminant,
                body: { kind: 'string', value: arm.tag },
              },
            ]
          );
          out.push({ ...decl, extends: { name: cls } });
        }
      }
    });
    return [...out, ...this.#sameDecls];
  }
}

const index = (t: ValueType) => Number(t.slice(5));
