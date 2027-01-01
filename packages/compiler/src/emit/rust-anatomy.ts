/** Anatomy families as nominal Rust part types, and ordered lookups over them. */
import {
  componentBodies,
  type AnatomyFamilyIR,
  type AnatomyRole,
  type ComponentBody,
  type Expr,
  type ValueType,
} from '../ir.ts';
import type { LoweredUnit, PartCommands } from '../middle.ts';
import type { SharedModules } from '../shared-declarations.ts';
import type { Expr as R, Item, Stmt } from './rust-ast.ts';
import { path } from './rust-ast.ts';
import {
  rBin,
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rType,
  type RustTypes,
} from './rust-data.ts';
import type { RustEnv, RustExprs, Val } from './rust-expr.ts';
import { pascalCase, publicIdent } from './rust-names.ts';

/** Lookups with a native binding. */
export const ANATOMY_LOOKUPS = new Set([
  'partsOf',
  'descendantsOf',
  'length',
  'at',
  'step',
  'get',
  'values',
  'record',
  'where',
  'whereIn',
  'indexOfState',
  'indexOfSelf',
  'idOfSelf',
  'partId',
  'indexOfId',
  'matchPrefix',
]);

/** One role whose parts register, with the states a registered part publishes. */
export interface RustPartRole {
  readonly family: string;
  readonly role: string;
  /** Storage slot of the role on the part that is the family's root. */
  readonly slot: string;
  /** Path of the part type; a shared family's module declares it. */
  readonly part: string;
  readonly shared: boolean;
  readonly states: readonly { name: string; field: string; type: ValueType }[];
  /** What other parts ask of a part of this role; undefined: nothing. */
  readonly commands?: RustPartCommands;
}

/** The commands of one role, as the variants of one enum. */
export interface RustPartCommands {
  /** Path of the enum; the module that declares the part type declares it too. */
  readonly type: string;
  readonly actions: readonly {
    name: string;
    variant: string;
    params: readonly ValueType[];
    /** The value that answers a request. */
    result?: ValueType;
  }[];
  readonly focusSelf: boolean;
}

/** The variant that focuses a part, and the field of a part that takes its commands. */
export const FOCUS_SELF = 'FocusSelf';
export const PART_TARGET = '__pui_target';

const partCommands = (
  type: string,
  role: AnatomyRole,
  asked?: PartCommands
): RustPartCommands | undefined => {
  const actions = role.actions.filter(({ name }) => !asked || asked.actions.has(name));
  const focusSelf = asked ? asked.focusSelf : role.focusSelf;
  if (!actions.length && !focusSelf) return undefined;
  const taken = new Set([FOCUS_SELF, 'Self']);
  const variants = actions.map(({ name, params, result }, i) => {
    const stem = pascalCase(name);
    let variant = /^[A-Za-z]/.test(stem) ? stem : `Action${stem}`;
    if (taken.has(variant)) variant = `${variant}${i}`;
    taken.add(variant);
    return { name, variant, params, result };
  });
  return { type, actions: variants, focusSelf };
};

/** A Rust type name starts with a letter and has to be public, so `_` cannot lead it. */
const roleStem = (role: AnatomyRole): string => {
  const name = pascalCase(role.name);
  return /^[A-Za-z]/.test(name) ? name : `Role${name}`;
};

const partName = (family: AnatomyFamilyIR, role: AnatomyRole): string => {
  const name = roleStem(role);
  const taken = family.roles.some((r) => r !== role && roleStem(r) === name);
  return `${name}Part${taken ? family.roles.indexOf(role) : ''}`;
};

const states = (role: AnatomyRole, read = role.states) =>
  read.map(({ name, type, source }) => {
    return { name, field: publicIdent(name, role.name, source), type };
  });

const partStruct = (
  name: string,
  fields: RustPartRole['states'],
  types: RustTypes,
  commands?: RustPartCommands
): Item => ({
  kind: 'struct',
  vis: 'pub',
  attrs: [
    {
      meta: {
        path: path('derive'),
        args: ['Clone', 'Debug', 'PartialEq'].map((n) => ({ path: path(n) })),
      },
    },
  ],
  name,
  fields: {
    kind: 'named',
    fields: [
      ...fields.map(({ field, type }) => ({
        vis: 'pub' as const,
        name: field,
        type: types.type(type),
      })),
      ...(commands
        ? [
            {
              vis: 'pub' as const,
              name: PART_TARGET,
              type: rType('an::Target', [rType(commands.type)]),
            },
          ]
        : []),
    ],
  },
});

const partItems = (
  name: string,
  fields: RustPartRole['states'],
  types: RustTypes,
  commands?: RustPartCommands
): Item[] => [
  partStruct(name, fields, types, commands),
  ...(commands
    ? [
        {
          kind: 'enum' as const,
          vis: 'pub' as const,
          name: commands.type,
          variants: [
            ...commands.actions.map(({ variant, params, result }) => {
              const taken = params.map((type) => types.type(type));
              if (result) taken.push(rType('p::ValueReply', [types.type(result)]));
              return {
                name: variant,
                fields: taken.length
                  ? { kind: 'tuple' as const, fields: taken.map((type) => ({ type })) }
                  : { kind: 'unit' as const },
              };
            }),
            ...(commands.focusSelf
              ? [{ name: FOCUS_SELF, fields: { kind: 'unit' as const } }]
              : []),
          ],
        },
      ]
    : []),
];

/** The module of one family: a part type for every role, whether or not a part joins yet. */
export function sharedPartItems(family: AnatomyFamilyIR, types: RustTypes): Item[] {
  return family.roles.flatMap((role) => {
    const name = partName(family, role);
    return partItems(name, states(role), types, partCommands(`${name}Call`, role));
  });
}

/** The roles whose parts register. Any role of a shared family can be looked up elsewhere; a
 * private family registers what its own module looks up, with the states it reads. */
export function rustPartRoles(unit: LoweredUnit, shared?: SharedModules): RustPartRole[] {
  const read = new Set(
    componentBodies(unit.ir).flatMap((body) => [
      ...[...unit.bodies.get(body.id)!.behaviors.values()].flatMap((facts) =>
        facts.capOpSites.flatMap(({ cap, op, args: [, state, other] }) =>
          cap === 'anatomy' &&
          (op === 'get' ||
            op === 'values' ||
            op === 'record' ||
            op === 'where' ||
            op === 'whereIn' ||
            op === 'indexOfState' ||
            op === 'matchPrefix') &&
          state?.kind === 'lit' &&
          state.value.kind === 'text'
            ? [
                state.value.value,
                ...(op === 'record' && other?.kind === 'lit' && other.value.kind === 'text'
                  ? [other.value.value]
                  : []),
              ]
            : []
        )
      ),
      // Scrollbars tell the surface their orientation.
      ...body.capabilities.flatMap((cap) =>
        cap.kind === 'scroll' ? [cap.meta?.chrome?.orientationExpose] : []
      ),
    ])
  );
  return (unit.ir.families ?? []).flatMap((family, f) => {
    const module = shared?.get(family.id);
    return family.roles.flatMap((role, r): RustPartRole[] => {
      if (!module && !unit.readRoles.get(family.id)?.has(role.name)) return [];
      return [
        {
          family: family.id,
          role: role.name,
          slot: `parts_${f}_${r}`,
          part: module ? `${module}::${partName(family, role)}` : `__PuiPart${f}_${r}`,
          commands: module
            ? partCommands(`${module}::${partName(family, role)}Call`, role)
            : partCommands(
                `__PuiPartCall${f}_${r}`,
                role,
                unit.partCommands.get(family.id)?.get(role.name) ?? {
                  actions: new Set(),
                  focusSelf: false,
                }
              ),
          shared: module !== undefined,
          states: states(
            role,
            module ? undefined : role.states.filter((state) => read.has(state.name))
          ),
        },
      ];
    });
  });
}

/** The part types a module declares for its private families. */
export const privatePartItems = (roles: readonly RustPartRole[], types: RustTypes): Item[] =>
  roles
    .filter((role) => !role.shared)
    .flatMap((role) => partItems(role.part, role.states, types, role.commands));

export const partsType = (part: string) => rType('g::Entity', [rType('an::Parts', [rType(part)])]);

/** How one body takes part in the unit's families. */
export interface RustBodyParts {
  /** Roles this body is the root of: it owns their parts. */
  readonly owns: readonly RustPartRole[];
  /** Roles this body joins, with the projections that supply its states. */
  readonly joins: readonly {
    role: RustPartRole;
    states: readonly { field: string; type: ValueType; fn: string }[];
    /** The action behind each variant of the role's commands. */
    actions: readonly {
      variant: string;
      params: readonly ValueType[];
      result?: ValueType;
      fn: string;
      synchronous: boolean;
    }[];
  }[];
  readonly watches: readonly { role: RustPartRole; fn: string }[];
}

export function rustBodyParts(body: ComponentBody, roles: readonly RustPartRole[]): RustBodyParts {
  const claims = body.capabilities.flatMap((cap) =>
    cap.kind === 'anatomy' && cap.meta ? [cap.meta] : []
  );
  const find = (family: string, role?: string) =>
    roles.filter((entry) => entry.family === family && entry.role === role);
  return {
    owns: roles.filter((entry) =>
      claims.some((claim) => claim.role === 'root' && claim.family === entry.family)
    ),
    joins: claims.flatMap((claim) =>
      find(claim.family, claim.role).map((role) => ({
        role,
        states: role.states.map(({ name, field, type }) => ({
          field,
          type,
          fn: body.projections.find((projection) => projection.name === name)!.fn,
        })),
        actions: (role.commands?.actions ?? []).map(({ name, variant, params, result }) => {
          const action = body.actions.find((entry) => entry.name === name)!;
          return {
            variant,
            params,
            result,
            fn: action.fn,
            synchronous: action.convention === 'synchronous',
          };
        }),
      }))
    ),
    watches: claims.flatMap((claim) =>
      (claim.subscriptions ?? []).flatMap(({ role, fn }) =>
        find(claim.family, role).map((entry) => ({ role: entry, fn }))
      )
    ),
  };
}

const text = (expr?: Expr) =>
  expr?.kind === 'lit' && expr.value.kind === 'text' ? expr.value.value : undefined;

/** One command of a commit: where it goes, and its value from arguments that are already owned. */
export function rustPartCommand(
  types: RustTypes,
  roles: readonly RustPartRole[],
  part: Val,
  op: string,
  action?: string
): { target: R; params: readonly ValueType[]; value(args: R[]): R } {
  const data = types.data(part.t) as { family: string; role: string };
  const { commands } = roles.find(
    ({ family, role }) => family === data.family && role === data.role
  )!;
  const called = commands!.actions.find(({ name }) => name === action);
  const variant = `${commands!.type}::${op === 'focusSelf' ? FOCUS_SELF : called!.variant}`;
  const { e } = part;
  const place = e.kind === 'unary' && e.op === '&' ? e.expr : e;
  return {
    target: rBorrow(rField(rField(place, 'state'), PART_TARGET)),
    params: op === 'focusSelf' ? [] : called!.params,
    value: (args) => (args.length ? rCall(variant, args) : rPath(variant)),
  };
}

/** Lookups as Rust expressions. A lookup that fails returns the enclosing action's failure. */
export function rustLookups(
  types: RustTypes,
  roles: readonly RustPartRole[],
  body: ComponentBody,
  parts: RustBodyParts
) {
  const roleOf = (family?: string, role?: string) =>
    roles.find((entry) => entry.family === family && entry.role === role)!;
  const listType = (role: RustPartRole): ValueType =>
    `data:${types.ir.types.findIndex(
      (data) => data.kind === 'parts' && data.family === role.family && data.role === role.role
    )}`;
  return (
    e: Extract<Expr, { kind: 'capOp' }>,
    env: RustEnv,
    x: Pick<RustExprs, 'expr' | 'bor' | 'own'>
  ): Val => {
    const source = e.source ?? body.source;
    const fail = (reason: string): R => ({ kind: 'return', value: env.fail!(reason, source) });
    const orFail = (option: R, name: string, value: R, reason: string): R => ({
      kind: 'match',
      on: option,
      arms: [
        { pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent(name)] }, body: value },
        { pat: { kind: 'path', path: path('None') }, body: fail(reason) },
      ],
    });
    const query = (role: RustPartRole, method: string, args: R[] = []): R => {
      const read = (entity: R) => rMethod(rMethod(entity, 'read', [rPath('cx')]), method, args);
      return parts.owns.includes(role)
        ? read(rField(rPath('self'), role.slot))
        : orFail(
            {
              kind: 'method',
              on: rField(rField(rPath('self'), 'scope'), 'shared'),
              name: 'get',
              args: [],
              generics: [rType('an::Parts', [rType(role.part)])],
            },
            'parts',
            read(rPath('parts')),
            'missing-anatomy-root'
          );
    };
    if (e.op === 'partsOf') {
      const role = roleOf(text(e.args[0]), text(e.args[1]));
      return { e: query(role, 'all'), t: listType(role), owned: true };
    }
    if (e.op === 'descendantsOf') {
      const role = roleOf(text(e.args[0]), text(e.args[1]));
      const owner = rMethod(x.expr(e.args[2]!, env).e, 'owner');
      return { e: query(role, 'within', [owner]), t: listType(role), owned: true };
    }
    if (e.op === 'indexOfSelf' || e.op === 'idOfSelf') {
      const role = parts.joins.find((join) => join.role.family === text(e.args[0]))!.role;
      const identity = e.op === 'idOfSelf';
      return {
        e: query(role, identity ? 'id_of' : 'index_of', [rMethod(rPath('cx'), 'entity_id')]),
        t: identity ? 'text' : 'number',
        owned: true,
      };
    }
    const list = x.expr(e.args[0]!, env);
    if (e.op === 'partId') return { e: rMethod(list.e, 'id'), t: 'text', owned: true };
    if (e.op === 'indexOfId')
      return {
        e: rCall('an::index_of_id', [x.bor(list), x.bor(x.expr(e.args[1]!, env))]),
        t: 'number',
        owned: true,
      };
    const data = types.data(list.t) as { family: string; role: string };
    const role = roleOf(data.family, data.role);
    const projected = (field: string, part = rPath('part')) => rField(rField(part, 'state'), field);
    if (e.op === 'record') {
      const index = types.ir.types.findIndex((type) => type.kind === 'plain-record');
      const read = (at: number): R => ({
        kind: 'closure',
        params: [{ pat: rIdent('part') }],
        body: rMethod(
          projected(role.states.find((entry) => entry.name === text(e.args[at]))!.field),
          'clone'
        ),
      });
      return {
        e: rCall('an::record', [x.bor(list), read(1), read(2)]),
        t: `data:${index}`,
        owned: true,
      };
    }
    if (e.op === 'values') {
      const state = role.states.find((entry) => entry.name === text(e.args[1]))!;
      const listIdx = types.ir.types.findIndex((type) => type.kind === 'text-list');
      if (listIdx < 0) throw new Error('anatomy.values needs a text-list type');
      const field = projected(state.field);
      const getter: R = {
        kind: 'closure',
        params: [{ pat: rIdent('part') }],
        body: rMethod(field, 'clone'),
      };
      return { e: rCall('an::values', [x.bor(list), getter]), t: `data:${listIdx}`, owned: true };
    }
    if (e.op === 'length')
      return {
        e: { kind: 'cast', expr: rMethod(list.e, 'len'), to: rType('f64') },
        t: 'number',
        owned: true,
      };
    if (e.op === 'step')
      return {
        e: orFail(
          rCall('an::step', [
            rMethod(list.e, 'len'),
            ...e.args.slice(1).map((arg) => x.expr(arg, env).e),
          ]),
          'next',
          rPath('next'),
          'invalid-anatomy-step'
        ),
        t: 'number',
        owned: true,
      };
    if (e.op === 'at')
      return {
        e: orFail(
          rCall('an::at', [x.bor(list), x.expr(e.args[1]!, env).e]),
          'part',
          rMethod(rPath('part'), 'clone'),
          'missing-anatomy-part'
        ),
        t: `data:${types.ir.types.findIndex(
          (type) => type.kind === 'part' && type.family === role.family && type.role === role.role
        )}`,
        owned: true,
      };
    const state = role.states.find((entry) => entry.name === text(e.args[1]))!;
    if (e.op === 'get') {
      const place = projected(
        state.field,
        list.e.kind === 'unary' && list.e.op === '&' ? list.e.expr : list.e
      );
      return types.copy(state.type) || list.owned
        ? { e: place, t: state.type, owned: true }
        : {
            e: state.type === 'text' ? rMethod(place, 'as_str') : rBorrow(place),
            t: state.type,
            owned: false,
          };
    }
    if (e.op === 'matchPrefix') {
      const label = rMethod(projected(state.field), 'as_str');
      return {
        e: orFail(
          rCall('an::match_prefix', [
            x.bor(list),
            { kind: 'closure', params: [{ pat: rIdent('part') }], body: label },
            x.bor(x.expr(e.args[2]!, env)),
            x.expr(e.args[3]!, env).e,
          ]),
          'found',
          rPath('found'),
          'invalid-anatomy-step'
        ),
        t: 'number',
        owned: true,
      };
    }
    if (e.op === 'whereIn') {
      const wanted = x.expr(e.args[2]!, env);
      const sought = x.own(wanted, wanted.t);
      const field = projected(state.field);
      const same = rCall('p::list_contains', [rBorrow(rPath('wanted')), rBorrow(field)]);
      const matches: R = { kind: 'closure', params: [{ pat: rIdent('part') }], body: same };
      const result: R = rCall('an::matching', [x.bor(list), matches]);
      return {
        e: {
          kind: 'block',
          block: {
            stmts: [{ kind: 'let', pat: rIdent('wanted'), init: sought }],
            tail: result,
          },
        },
        t: list.t,
        owned: true,
      };
    }
    // The value is read once, before the parts are compared with it.
    const wanted = x.expr(e.args[2]!, env);
    const inline = e.args[2]!.kind === 'lit';
    const sought = state.type === 'text' ? wanted.e : x.own(wanted, state.type);
    const value = inline ? sought : rPath('wanted');
    const field = projected(state.field);
    const same: R =
      state.type === 'text' || state.type === 'bool'
        ? rBin('==', field, value)
        : { kind: 'unary', op: '!', expr: types.differs(state.type, field, value) };
    const matches: R = { kind: 'closure', params: [{ pat: rIdent('part') }], body: same };
    const result: R =
      e.op === 'where'
        ? rCall('an::matching', [x.bor(list), matches])
        : rMethod(rMethod(rMethod(list.e, 'iter'), 'position', [matches]), 'map_or', [
            { kind: 'unary', op: '-', expr: { kind: 'float', value: 1 } },
            {
              kind: 'closure',
              params: [{ pat: rIdent('index') }],
              body: { kind: 'cast', expr: rPath('index'), to: rType('f64') },
            },
          ]);
    const bound: Stmt = {
      kind: 'let',
      pat: rIdent('wanted'),
      init: sought,
    };
    return {
      e: inline ? result : { kind: 'block', block: { stmts: [bound], tail: result } },
      t: e.op === 'where' ? list.t : 'number',
      owned: true,
    };
  };
}
