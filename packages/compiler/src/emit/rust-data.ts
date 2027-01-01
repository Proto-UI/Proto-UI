/**
 * Rust spelling of portable values: scalar and data types, their declarations and the change
 * test a host uses before it repaints. Names follow the unit's root body.
 */
import { lookupDataType, type ComponentIR, type DataType, type ValueType } from '../ir.ts';
import { path, type Expr, type GenericArg, type Item, type Type } from './rust-ast.ts';
import {
  boundaryAliases,
  memberName,
  rawStem,
  RESERVED_TAGGED_METHODS,
  rustName,
} from './rust-names.ts';

type Record = Extract<DataType, { kind: 'record' }>;

export const rPath = (text: string): Expr => ({ kind: 'path', path: path(text) });
export const rType = (text: string, args?: GenericArg[]): Type => ({
  kind: 'path',
  path: path(text, args),
});
const rRef = (to: Type, lifetime?: string): Type => ({ kind: 'ref', to, lifetime });
export const rCall = (fn: string | Expr, args: Expr[] = []): Expr => ({
  kind: 'call',
  fn: typeof fn === 'string' ? rPath(fn) : fn,
  args,
});
export const rMethod = (on: Expr, name: string, args: Expr[] = []): Expr => ({
  kind: 'method',
  on,
  name,
  args,
});
export const rField = (on: Expr, name: string): Expr => ({ kind: 'field', on, name });
export const rBorrow = (expr: Expr): Expr => ({ kind: 'unary', op: '&', expr });
export const rDeref = (expr: Expr): Expr => ({ kind: 'unary', op: '*', expr });
export const rStr = (value: string): Expr => ({ kind: 'str', value });
export const rBool = (value: boolean): Expr => ({ kind: 'bool', value });
export const rBin = (
  op: Extract<Expr, { kind: 'binary' }>['op'],
  left: Expr,
  right: Expr
): Expr => ({ kind: 'binary', op, left, right });
export const rIdent = (name: string, mut = false) => ({ kind: 'ident' as const, name, mut });
const derive = (...names: string[]) => [
  { meta: { path: path('derive'), args: names.map((name) => ({ path: path(name) })) } },
];

/** Where a shared module declares a data type: `SharedData<index>` below `module`. */
export interface SharedData {
  readonly module: string;
  readonly index: number;
}
export const SHARED_ROOT = 'Shared';

/** rustfmt sorts lowercase names before types, and types before constants. */
const importRank = (name: string) => (/^[^A-Z]/.test(name) ? 0 : /[a-z]/.test(name) ? 1 : 2);
function importOrder(a: readonly string[], b: readonly string[]): number {
  const at = a.findIndex((name, i) => name !== b[i]);
  const [x, y] = [a[at] ?? '', b[at] ?? ''];
  return importRank(x) - importRank(y) || (x < y ? -1 : x > y ? 1 : 0);
}

/** Data and scalar types of one unit, named after its root body. */
export class RustTypes {
  readonly names: readonly string[];
  readonly members: readonly (readonly string[])[];
  readonly getters: readonly (readonly string[])[];
  readonly ir: ComponentIR;
  readonly reachedExterns: readonly number[];
  /** Path of the part type an anatomy role has in this module. */
  readonly partType?: (family: string, role: string) => string;
  /** Data types that shared modules declare, by index. */
  readonly #imported: ReadonlyMap<number, SharedData>;
  /** Other modules import these declarations. */
  readonly #exported: boolean;
  constructor(
    ir: ComponentIR,
    root: string,
    reachedExterns: readonly number[] = [],
    partType?: (family: string, role: string) => string,
    { imported, exported }: { imported?: ReadonlyMap<number, SharedData>; exported?: boolean } = {}
  ) {
    this.partType = partType;
    this.#imported = imported ?? new Map();
    this.#exported = exported ?? false;
    this.ir = ir;
    this.reachedExterns = reachedExterns;
    const stem = rawStem(root);
    this.names = ir.types.map((_, i) => `${stem}Data${i}`);
    this.members = ir.types.map((dt) =>
      dt.kind === 'record' ? dt.fields.map((f) => rustName(f.name)) : []
    );
    this.getters = ir.types.map((dt) => {
      if (dt.kind !== 'tagged') return [];
      const used = new Set(RESERVED_TAGGED_METHODS);
      return dt.cases.map((c, j) => memberName(used, `as_${c.tag}`, `__pui_payload_${j}`));
    });
  }
  data(t: ValueType): DataType | undefined {
    return lookupDataType(this.ir.types, t);
  }
  index(t: ValueType): number {
    return Number(t.slice(5));
  }
  record(t: ValueType): Record {
    return this.data(t) as Record;
  }
  /** A type with one text as its only value, which Rust spells as a unit struct. */
  isLiteral(t: ValueType): boolean {
    return this.data(t)?.kind === 'text-literal';
  }
  copy(t: ValueType): boolean {
    return t === 'bool' || t === 'number' || t === 'unit' || this.isLiteral(t);
  }
  type(t: ValueType): Type {
    switch (t) {
      case 'bool':
        return rType('bool');
      case 'number':
        return rType('f64');
      case 'text':
        return rType('String');
      case 'unit':
        return { kind: 'tuple', items: [] };
      case 'tokens':
        return rType('g::ArcCow', [
          { kind: 'lifetime', name: 'static' },
          { kind: 'slice', of: rType('Str') },
        ]);
      default: {
        const data = this.data(t);
        if (data?.kind !== 'part' && data?.kind !== 'parts')
          return rType(this.names[this.index(t)]!);
        const part = rType('an::Snapshot', [rType(this.partType!(data.family, data.role))]);
        return data.kind === 'part' ? part : rType('::std::rc::Rc', [{ kind: 'slice', of: part }]);
      }
    }
  }
  /** What a type that also has no value holds otherwise. */
  nullable(t: ValueType): ValueType | undefined {
    const data = this.data(t);
    return data?.kind === 'nullable' ? data.value : undefined;
  }
  /** Whether two values of `t` differ for publication; `a` and `b` are places of type `t`. */
  differs(t: ValueType, a: Expr, b: Expr): Expr {
    if (t === 'number') return rCall('p::diff_f64', [a, b]);
    if (t.startsWith('data:'))
      return rCall(`__pui_changed_${this.index(t)}`, [rBorrow(a), rBorrow(b)]);
    return rBin('!=', a, b);
  }

  /** The types of shared declarations and their change tests, in the order that rustfmt keeps. */
  #imports(): Item[] {
    const imports = [...this.#imported].flatMap(([i, { module, index }]) =>
      [
        [`__pui_changed_${index}`, `__pui_changed_${i}`],
        [`${SHARED_ROOT}Data${index}`, this.names[i]!],
      ].map(([item, name]) => ({ path: [...module.split('::'), item!], name: name! }))
    );
    return imports
      .sort((a, b) => importOrder(a.path, b.path))
      .map(({ path, name }) => ({
        kind: 'use',
        vis: 'pub',
        tree: { path, ...(path.at(-1) === name ? {} : { alias: name }) },
      }));
  }

  /** Declarations and the structural change test of every data type. */
  items(): Item[] {
    const out: Item[] = this.#imports();
    const l = rPath('l'),
      r = rPath('r');
    this.ir.types.forEach((dt, i) => {
      const name = this.names[i]!;
      if (this.#imported.has(i)) return;
      let changed: Expr = rBool(false);
      if (dt.kind === 'part' || dt.kind === 'parts') return;
      if (dt.kind === 'text-list') {
        out.push({ kind: 'type', vis: 'pub', name, type: rType('Vec', [rType('String')]) });
        changed = rBin('!=', l, r);
      } else if (dt.kind === 'number-list') {
        out.push({ kind: 'type', vis: 'pub', name, type: rType('Vec', [rType('f64')]) });
        changed = rBin(
          '||',
          rBin('!=', rMethod(l, 'len'), rMethod(r, 'len')),
          rMethod(rMethod(rMethod(l, 'iter'), 'zip', [rMethod(r, 'iter')]), 'any', [
            {
              kind: 'closure',
              params: [
                {
                  pat: {
                    kind: 'tuple',
                    items: [rIdent('a'), rIdent('b')],
                  },
                },
              ],
              body: rCall('p::diff_f64', [rDeref(rPath('a')), rDeref(rPath('b'))]),
            },
          ])
        );
      } else if (dt.kind === 'plain') {
        out.push({ kind: 'type', vis: 'pub', name, type: rType('p::Plain') });
        changed = rMethod(l, 'differs', [r]);
      } else if (dt.kind === 'plain-record') {
        out.push({ kind: 'type', vis: 'pub', name, type: rType('p::PlainRecord') });
        changed = rBin('!=', l, r);
      } else if (dt.kind === 'presence' || dt.kind === 'optional' || dt.kind === 'nullable') {
        out.push({ kind: 'type', vis: 'pub', name, type: rType('Option', [this.type(dt.value)]) });
        const a = rPath('a'),
          b = rPath('b');
        const inner =
          dt.value === 'number'
            ? rCall('p::diff_f64', [rDeref(a), rDeref(b)])
            : dt.value.startsWith('data:')
              ? rCall(`__pui_changed_${this.index(dt.value)}`, [a, b])
              : rBin('!=', a, b);
        const some = (n: string) => ({
          kind: 'tupleStruct' as const,
          path: path('Some'),
          items: [rIdent(n)],
        });
        const none = { kind: 'path' as const, path: path('None') };
        changed = {
          kind: 'match',
          on: { kind: 'tuple', items: [l, r] },
          arms: [
            { pat: { kind: 'tuple', items: [some('a'), some('b')] }, body: inner },
            { pat: { kind: 'tuple', items: [none, none] }, body: rBool(false) },
            { pat: { kind: 'wild' }, body: rBool(true) },
          ],
        };
      } else if (dt.kind === 'text-literal') {
        out.push({
          kind: 'struct',
          vis: 'pub',
          attrs: derive('Clone', 'Copy', 'Debug', 'Default', 'PartialEq', 'Eq'),
          name,
          fields: { kind: 'unit' },
        });
        out.push({
          kind: 'impl',
          self: rType(name),
          items: [
            {
              kind: 'fn',
              vis: 'pub',
              const: true,
              name: 'as_str',
              params: [{ kind: 'self', ref: true }],
              ret: rRef(rType('str'), 'static'),
              body: { stmts: [], tail: rStr(dt.value) },
            },
          ],
        });
      } else if (dt.kind === 'record') {
        const ms = this.members[i]!;
        out.push({
          kind: 'struct',
          vis: 'pub',
          attrs: derive('Clone', 'Debug', 'PartialEq'),
          name,
          fields: {
            kind: 'named',
            fields: dt.fields.map((f, j) => ({
              vis: 'pub',
              name: ms[j]!,
              type: f.optional ? rType('Option', [this.type(f.type)]) : this.type(f.type),
            })),
          },
        });
        const tests = dt.fields.map((f, j) =>
          f.optional
            ? rBin('!=', rField(l, ms[j]!), rField(r, ms[j]!))
            : this.differs(f.type, rField(l, ms[j]!), rField(r, ms[j]!))
        );
        if (tests.length) changed = tests.reduce((a, b) => rBin('||', a, b));
      } else if (dt.kind === 'tagged') {
        const cases = dt.cases.map((c) => this.index(c.payload));
        out.push({
          kind: 'enum',
          vis: 'pub',
          attrs: derive('Clone', 'Debug', 'PartialEq'),
          name,
          variants: cases.map((pi, j) => ({
            name: `Case${j}`,
            fields: { kind: 'tuple', fields: [{ type: rType(this.names[pi]!) }] },
          })),
        });
        const used = new Set([...RESERVED_TAGGED_METHODS, ...this.getters[i]!]);
        const variant = (j: number) => path(`Self::Case${j}`);
        const methods: Item[] = [
          {
            kind: 'fn',
            vis: 'pub',
            name: 'kind',
            params: [{ kind: 'self', ref: true }],
            ret: rRef(rType('str'), 'static'),
            body: {
              stmts: [],
              tail: {
                kind: 'match',
                on: rPath('self'),
                arms: dt.cases.map((c, j) => ({
                  pat: { kind: 'tupleStruct', path: variant(j), items: [{ kind: 'wild' }] },
                  body: rStr(c.tag),
                })),
              },
            },
          },
        ];
        dt.cases.forEach((c, j) => {
          const pi = cases[j]!;
          const payload = this.ir.types[pi] as Record;
          const ms = this.members[pi]!;
          methods.push(
            {
              kind: 'fn',
              vis: 'pub',
              name: memberName(used, c.tag, `__pui_case_${j}`),
              params: payload.fields.map((f, k) => ({
                kind: 'param',
                pat: rIdent(`a${k}`),
                type: this.type(f.type),
              })),
              ret: rType('Self'),
              body: {
                stmts: [],
                tail: rCall({ kind: 'path', path: variant(j) }, [
                  {
                    kind: 'struct',
                    path: path(this.names[pi]!),
                    fields: ms.map((m, k) => ({ name: m, value: rPath(`a${k}`) })),
                  },
                ]),
              },
            },
            {
              kind: 'fn',
              vis: 'pub',
              name: this.getters[i]![j]!,
              params: [{ kind: 'self', ref: true }],
              ret: rType('Option', [rRef(rType(this.names[pi]!))]),
              body: {
                stmts: [],
                tail: {
                  kind: 'match',
                  on: rPath('self'),
                  arms: [
                    {
                      pat: { kind: 'tupleStruct', path: variant(j), items: [rIdent('p')] },
                      body: rCall('Some', [rPath('p')]),
                    },
                    { pat: { kind: 'wild' }, body: rPath('None') },
                  ],
                },
              },
            }
          );
        });
        out.push({ kind: 'impl', self: rType(name), items: methods });
        const both = (j: number, n: string) => ({
          kind: 'tupleStruct' as const,
          path: path(`${name}::Case${j}`),
          items: [rIdent(n)],
        });
        changed = {
          kind: 'match',
          on: { kind: 'tuple', items: [l, r] },
          arms: [
            ...cases.map((pi, j) => ({
              pat: { kind: 'tuple' as const, items: [both(j, 'a'), both(j, 'b')] },
              body: rCall(`__pui_changed_${pi}`, [rPath('a'), rPath('b')]),
            })),
            { pat: { kind: 'wild' }, body: rBool(true) },
          ],
        };
      }
      out.push({
        kind: 'fn',
        ...(this.#exported ? { vis: 'pub' } : {}),
        name: `__pui_changed_${i}`,
        params: [
          { kind: 'param', pat: rIdent('l'), type: rRef(rType(name)) },
          { kind: 'param', pat: rIdent('r'), type: rRef(rType(name)) },
        ],
        ret: rType('bool'),
        body: { stmts: [], tail: changed },
      });
    });
    // Public boundary aliases of exported context keys and reached externs; admission rejected colliding names.
    const aliases = new Map<string, ValueType>();
    for (const { alias, type } of boundaryAliases(this.ir, this.reachedExterns))
      aliases.set(rustName(alias), type);
    for (const [name, type] of aliases)
      out.push({ kind: 'type', vis: 'pub', name, type: this.type(type) });
    return out;
  }
}
