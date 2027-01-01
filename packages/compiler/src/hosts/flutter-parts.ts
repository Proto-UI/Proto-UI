/**
 * Dart declarations that several libraries can share: a Context key, or an anatomy family with one
 * interface per role. Dart types are nominal, so a library either imports them from the module that
 * declares them or keeps a private copy, and names the data types they carry the same way.
 */
import type {
  AnatomyFamilyIR,
  AnatomyRole,
  ComponentIR,
  ContextKeyIR,
  SourceSpan,
  ValueType,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { sharedDeclaration, type SharedModules } from '../shared-declarations.ts';
import type { Decl, Expr, Library, Member, Param, Type } from '../emit/dart-ast.ts';
import type { DartData, DartTypeSource } from '../emit/dart-data.ts';
import { createDartData } from '../emit/dart-local.ts';
import {
  checkDartName,
  CLASS_RESERVED,
  dartMemberName,
  KEYWORDS,
  LOCAL_RESERVED,
  OBJECT_MEMBERS,
} from '../emit/dart-names.ts';
import { NameAllocator } from '../emit/names.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';

const name = (n: string): Expr => ({ kind: 'name', name: n });
const call = (fn: Expr, args: Expr[] = []): Expr => ({ kind: 'call', fn, args });

/** `base-switch` and `BASE_SWITCH` are `baseSwitch`; a word with its own capitals keeps them. */
export function camelCase(text: string): string {
  const words = text
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => (/[a-z]/.test(word) ? word : word.toLowerCase()))
    .map((word, i) => (i ? word[0]!.toUpperCase() + word.slice(1) : word));
  const joined = words.join('');
  // The allocator would put `_` before a digit, and Dart keeps such a name inside its library.
  if (/^\d/.test(joined)) return `n${joined}`;
  return joined ? joined[0]!.toLowerCase() + joined.slice(1) : 'shared';
}
const pascalCase = (text: string) => {
  const camel = camelCase(text);
  return camel[0]!.toUpperCase() + camel.slice(1);
};

export function contextKeyDecls(
  key: { marker: string; name: string; debugName: string; type: ValueType },
  data: DartData,
  support: (name: string) => string
): Decl[] {
  return [
    {
      kind: 'class',
      modifier: 'final',
      name: key.marker,
      members: [{ kind: 'ctor', const: true, selector: '_', params: [] }],
    },
    {
      kind: 'const',
      name: key.name,
      init: call(
        {
          kind: 'name',
          name: support('ProtoContextKey'),
          types: [{ name: key.marker }, data.type(key.type)],
        },
        [{ kind: 'string', value: key.debugName }, name(data.same(key.type))]
      ),
    },
  ];
}

/** The Dart names of one family: its class, and per role an interface and a member. */
export interface DartFamily {
  readonly ir: AnatomyFamilyIR;
  readonly type: string;
  readonly roles: ReadonlyMap<string, { readonly type: string; readonly member: string }>;
}

/** Reject a member that takes the name of a type its own class body spells. */
export function checkHiddenTypes(
  members: readonly (Member | undefined)[],
  authored: ReadonlyMap<string, { source: SourceSpan; bindings: string[] }>
): void {
  const spelled = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === 'object') {
      const { kind, name } = node as { kind?: string; name?: unknown };
      const isType = kind === undefined && !('type' in node) && !('value' in node);
      if (typeof name === 'string' && (isType || (kind === 'name' && /^[A-Z]/.test(name))))
        spelled.add(name.split('.')[0]!);
      Object.values(node).forEach(visit);
    }
  };
  visit(members);
  for (const [name, { source, bindings }] of authored)
    if (spelled.has(name))
      unsupportedHostName('Flutter', name, source, 'It hides a type of its class.', bindings);
}

function nameFamily(ir: AnatomyFamilyIR, take: (hint: string) => string): DartFamily {
  const title = pascalCase(ir.debugName);
  for (const role of ir.roles) {
    const seen = new Set(role.focusSelf ? ['focusSelf'] : []);
    for (const member of [...role.states, ...role.actions]) {
      const spelled = dartMemberName(member.name);
      const at = [ir.id, role.name, member.name];
      checkDartName(spelled, OBJECT_MEMBERS, 'Reserved Object member.', member.source, at);
      if (seen.has(spelled))
        unsupportedHostName('Flutter', spelled, member.source, 'Duplicate role member.', at);
      seen.add(spelled);
    }
  }
  const members = new NameAllocator([...KEYWORDS, ...OBJECT_MEMBERS]);
  return {
    ir,
    type: take(`${title}Parts`),
    roles: new Map(
      ir.roles.map((role) => [
        role.name,
        {
          type: take(`${title}${pascalCase(role.name)}Part`),
          member: members.take(camelCase(role.name)),
        },
      ])
    ),
  };
}

function familyDecls(
  family: DartFamily,
  type: (t: ValueType) => Type,
  support: (name: string) => string
): Decl[] {
  const role = (spec: AnatomyRole): Decl => {
    const members: Member[] = spec.states.map((state) => ({
      kind: 'method',
      getter: true,
      ret: type(state.type),
      name: dartMemberName(state.name),
    }));
    for (const action of spec.actions)
      members.push({
        kind: 'method',
        ret: action.result
          ? { name: support('ProtoActionDispatch'), args: [type(action.result)] }
          : { name: 'void' },
        name: dartMemberName(action.name),
        params: action.params.map((t, i): Param => ({ name: `a${i}`, type: type(t) })),
      });
    if (spec.focusSelf)
      members.push({
        kind: 'method',
        ret: { name: 'void' },
        name: 'focusSelf',
        namedParams: [{ name: 'preventScroll', type: { name: 'bool' } }],
      });
    checkHiddenTypes(
      members,
      new Map(
        [...spec.states, ...spec.actions].map(({ name, source }) => [
          dartMemberName(name),
          { source, bindings: [family.ir.id, spec.name, name] },
        ])
      )
    );
    return {
      kind: 'class',
      modifier: 'abstractInterface',
      name: family.roles.get(spec.name)!.type,
      members,
    };
  };
  return [
    ...family.ir.roles.map(role),
    {
      kind: 'class',
      modifier: 'final',
      name: family.type,
      members: family.ir.roles.map((spec) => {
        const { type: part, member } = family.roles.get(spec.name)!;
        return {
          kind: 'field',
          final: true,
          name: member,
          init: call({ kind: 'name', name: support('ProtoParts'), types: [{ name: part }] }),
        };
      }),
    },
  ];
}

const nameKey = (key: ContextKeyIR, take: (hint: string) => string) => ({
  marker: take(`${pascalCase(key.binding.name)}Key`),
  name: take(camelCase(key.binding.name)),
});

/** What the module of a shared declaration declares. Every user derives the same names. */
function declare(ir: ComponentIR, id: string, support: (name: string) => string) {
  const shared = sharedDeclaration(ir, id);
  const names = new NameAllocator([...CLASS_RESERVED, ...LOCAL_RESERVED]);
  const take = (hint: string) => names.take(hint);
  const key = shared.key ? { ir: shared.key, ...nameKey(shared.key, take) } : undefined;
  const family = shared.family ? nameFamily(shared.family, take) : undefined;
  const root = pascalCase(shared.key ? shared.key.binding.name : shared.family.debugName);
  const taken = key
    ? [key.marker, key.name]
    : [family!.type, ...[...family!.roles.values()].map((role) => role.type)];
  const data = createDartData({ types: shared.types, name: root }, taken, support);
  // Every user of the family stops at a name that its library cannot print.
  if (family) familyDecls(family, (t) => data.type(t), support);
  return { shared, key, family, data };
}

/** The library that declares one Context key or anatomy family for its users. */
export function lowerFlutterDeclaration(
  ir: ComponentIR,
  id: string,
  support = 'proto_support.dart'
): Library {
  const use = (symbol: string) => symbol;
  const { key, family, data } = declare(ir, id, use);
  const decls = key
    ? contextKeyDecls({ ...key, debugName: key.ir.debugName, type: key.ir.binding.type }, data, use)
    : familyDecls(family!, (t) => data.type(t), use);
  return { imports: [{ uri: support }], decls: [...data.decls(), ...decls] };
}

/** The shared declarations one library uses, spelled through the module each is imported from. */
export interface FlutterDeclarations {
  /** Imports of the modules something was named from; read after lowering. */
  imports(): Library['imports'];
  /** The key constant of a shared Context key. */
  key(id: string): string | undefined;
  /** A family some part of this library registers in or looks up. */
  family(id: string): DartFamily | undefined;
  /** Whether a part has to register its role: this library or another one looks it up. */
  registers(family: string, role: string): boolean;
  readonly types: DartTypeSource;
  /** Every top-level name taken here. */
  readonly names: readonly string[];
  /** The families only this library uses. */
  decls(type: (t: ValueType) => Type): Decl[];
}

export function flutterDeclarations(
  unit: LoweredUnit,
  shared: SharedModules,
  topNames: NameAllocator,
  support: (name: string) => string
): FlutterDeclarations {
  const { ir } = unit;
  const imports = new Map<string, { uri: string; as: string; used: boolean }>();
  const keys = new Map<string, string>();
  const families = new Map<string, DartFamily>();
  const own: DartFamily[] = [];
  const foreign = new Map<ValueType, { id: string; type: ValueType; data: DartData }>();
  const spell = (id: string, local: string) => {
    const from = imports.get(id)!;
    from.used = true;
    return `${from.as}.${local}`;
  };
  // Any authored name can become a member, which hides the prefix inside its class. So the prefix
  // is one that the component does not spell at all.
  const spelled = new Set<string>();
  const collect = (node: unknown): void => {
    if (typeof node === 'string') spelled.add(dartMemberName(node));
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && typeof node === 'object')
      for (const [key, value] of Object.entries(node)) if (key !== 'source') collect(value);
  };
  if (shared.size) collect(ir);
  const prefix = () => {
    let as = topNames.take('shared');
    while (spelled.has(as)) as = topNames.take('shared');
    return as;
  };
  for (const [id, uri] of shared) {
    const module = declare(ir, id, (symbol) => symbol);
    imports.set(id, { uri, as: prefix(), used: false });
    for (const [type, moved] of module.shared.moved) {
      if (!/^(record|tagged)$/.test(module.data.data(moved)!.kind)) continue;
      if (foreign.has(type)) {
        const source = ir.types[Number(type.slice(5))]!.source;
        reject(
          'host-lowering',
          source,
          'Two shared declarations carry this data type, and each Dart module declares its own class for it.',
          [foreign.get(type)!.id, id]
        );
      }
      foreign.set(type, { id, type: moved, data: module.data });
    }
    if (module.key) keys.set(id, module.key.name);
    else families.set(id, module.family!);
  }
  for (const family of ir.families ?? []) {
    if (families.has(family.id) || !unit.readRoles.get(family.id)?.size) continue;
    const named = nameFamily(family, (hint) => `_${topNames.take(hint)}`);
    families.set(family.id, named);
    own.push(named);
  }
  const imported = (id: string, local: string) => (shared.has(id) ? spell(id, local) : local);
  const typeName = (t: ValueType, tag?: string): Type | undefined => {
    const from = foreign.get(t);
    if (!from) return undefined;
    const type = tag === undefined ? from.data.type(from.type) : from.data.variant(from.type, tag);
    return { name: spell(from.id, type.name) };
  };
  return {
    names: [
      ...[...imports.values()].map(({ as }) => as),
      ...own.flatMap(({ type, roles }) => [type, ...[...roles.values()].map((role) => role.type)]),
    ],
    imports: () =>
      [...imports.values()].filter(({ used }) => used).map(({ uri, as }) => ({ uri, as })),
    key: (id) => {
      const local = keys.get(id);
      return local && spell(id, local);
    },
    family: (id) => {
      const family = families.get(id);
      return (
        family && {
          ...family,
          type: imported(id, family.type),
          roles: new Map(
            [...family.roles].map(([role, names]) => [
              role,
              { ...names, type: imported(id, names.type) },
            ])
          ),
        }
      );
    },
    registers: (family, role) =>
      shared.has(family) || Boolean(unit.readRoles.get(family)?.has(role)),
    types: {
      type: (t) => typeName(t),
      variant: (t, tag) => typeName(t, tag),
      part: ({ family, role }) => ({
        name: imported(family, families.get(family)!.roles.get(role)!.type),
      }),
    },
    decls: (type) => own.flatMap((family) => familyDecls(family, type, support)),
  };
}
