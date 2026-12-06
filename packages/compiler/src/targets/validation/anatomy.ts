import {
  lookupDataType,
  type AnatomyRole,
  type Behavior,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type PartEdge,
  type SourceSpan,
  type ValueType,
} from '../component-ir.ts';
import { reject } from './diagnostic.ts';
import { id, list, location, name, resolve, shape, text, unique } from './structure.ts';

type Families = Map<string, Map<string, AnatomyRole>>;
function roleOf(families: Families, family: string, role: string, at: SourceSpan) {
  const roles = resolve(families, family, 'Anatomy family', at);
  return resolve(roles, role, 'Anatomy role', at, family);
}
function scalar(type: ValueType, at: SourceSpan) {
  if (type !== 'bool' && type !== 'number' && type !== 'text')
    reject('ir-shape', at, 'A public part member requires a declared scalar type.');
}
export function indexFamilies(ir: ComponentIR): Families {
  const families: Families = new Map();
  if (Object.hasOwn(ir, 'families')) list(ir.families, 'anatomy families', ir.source);
  for (const family of ir.families ?? []) {
    const at = location(family, 'anatomy family', ir.source);
    shape(family, 'anatomy family', at, ['id', 'debugName', 'roles', 'source']);
    id(family.id, 'family identity', at);
    name(family.debugName, 'family label', at);
    if (families.has(family.id))
      reject('duplicate-binding', at, 'Duplicate anatomy family identity.', [family.id]);
    const roles = new Map<string, AnatomyRole>();
    families.set(family.id, roles);
    list(family.roles, 'anatomy roles', at);
    for (const role of family.roles) {
      const site = location(role, 'anatomy role', at);
      shape(role, 'anatomy role', site, ['name', 'states', 'actions', 'focusSelf', 'source']);
      name(role.name, 'anatomy role', site);
      if (roles.has(role.name))
        reject('duplicate-name', site, 'Duplicate anatomy role.', [family.id, role.name]);
      roles.set(role.name, role);
      if (typeof role.focusSelf !== 'boolean')
        reject('ir-shape', site, 'focusSelf must be boolean.');
      const names = new Set<string>(role.focusSelf ? ['focusSelf'] : []);
      for (const key of ['states', 'actions'] as const) {
        list(role[key], key, site);
        for (const field of role[key]) {
          const member = location(field, 'part member', site);
          shape(field, 'part member', member, [
            'name',
            key === 'states' ? 'type' : 'params',
            'source',
          ]);
          name(field.name, 'part member', member);
          unique(names, field.name, 'Part member', member);
          if ('type' in field) scalar(field.type, member);
          else {
            list(field.params, 'part action parameters', member);
            field.params.forEach((type) => scalar(type, member));
          }
        }
      }
    }
    if (!roles.has('root'))
      reject('anatomy-contract', at, 'An anatomy family requires a root role.', [family.id]);
  }
  for (const type of ir.types)
    if (type.kind === 'part' || type.kind === 'parts')
      roleOf(families, type.family, type.role, type.source);
  return families;
}
export function indexPartEdges(
  body: ComponentBody,
  families: Families,
  types: readonly DataType[],
  functions: ReadonlyMap<string, Behavior>
) {
  const edges = new Map<string, PartEdge>();
  if (!Object.hasOwn(body, 'anatomy')) return edges;
  const anatomy = body.anatomy!;
  shape(anatomy, 'component anatomy', body.source, ['claims', 'subscriptions', 'edges']);
  for (const key of ['claims', 'subscriptions', 'edges'] as const)
    list(anatomy[key], `anatomy ${key}`, body.source);
  if (!anatomy.claims.length && !anatomy.subscriptions.length && !anatomy.edges.length)
    reject('ir-shape', body.source, 'Omit empty component anatomy.');
  const claimed = new Map<string, string>();
  const fail = (at: SourceSpan, message: string, family: string): never =>
    reject('anatomy-contract', at, message, [body.id, family]);
  for (const claim of anatomy.claims) {
    const at = location(claim, 'role claim', body.source);
    shape(claim, 'role claim', at, ['role', 'family', 'source']);
    const role = roleOf(families, claim.family, claim.role, at);
    if (claimed.has(claim.family))
      fail(at, 'A component can claim each family only once.', claim.family);
    claimed.set(claim.family, claim.role);
    for (const field of role.states) {
      const entry = body.projections.find((p) => p.name === field.name);
      if (!entry || functions.get(entry.fn)?.binding.type !== field.type)
        fail(
          at,
          `Expose the declared ${field.type} state ${field.name} for role ${role.name}.`,
          claim.family
        );
    }
    for (const action of role.actions) {
      const entry = body.actions.find((a) => a.name === action.name);
      const fn = entry && functions.get(entry.fn);
      if (
        !fn ||
        fn.binding.type !== 'unit' ||
        fn.params.length !== action.params.length ||
        fn.params.some((p, i) => p.type !== action.params[i])
      )
        fail(
          at,
          `Expose action ${action.name} with its declared signature for role ${role.name}.`,
          claim.family
        );
    }
    if (role.focusSelf && body.traits?.focus?.command !== 'focusSelf')
      fail(at, `Expose focusSelf for role ${role.name}.`, claim.family);
  }
  for (const sub of anatomy.subscriptions) {
    const at = location(sub, 'parts subscription', body.source);
    shape(sub, 'parts subscription', at, ['family', 'role', 'fn', 'source']);
    roleOf(families, sub.family, sub.role, at);
    const fn = resolve(functions, sub.fn, 'Parts subscriber', at, body.id);
    const payload = lookupDataType(types, fn.params[0]?.type ?? 'unit');
    const takesProjection =
      fn.params.length === 1 &&
      payload?.kind === 'parts' &&
      payload.family === sub.family &&
      payload.role === sub.role;
    if (
      !claimed.has(sub.family) ||
      fn.phase !== 'action' ||
      fn.binding.type !== 'unit' ||
      (fn.params.length && !takesProjection)
    )
      fail(
        at,
        'A parts subscriber requires a claim and an action accepting its ordered projection.',
        sub.family
      );
  }
  for (const edge of anatomy.edges) {
    const at = location(edge, 'part edge', body.source);
    shape(
      edge,
      'part edge',
      at,
      ['family', 'role', 'op', 'id', 'source', 'params', 'result'],
      ['member']
    );
    id(edge.id, 'part edge', at);
    if (edges.has(edge.id))
      reject('duplicate-binding', at, 'Duplicate part edge.', [body.id, edge.id]);
    const role = roleOf(families, edge.family, edge.role, at);
    if (!claimed.has(edge.family)) fail(at, 'Part edges require a same-family claim.', edge.family);
    const invalid = (): never =>
      fail(at, `Invalid ${edge.op} signature or role member for ${edge.role}.`, edge.family);
    const same = (type: ValueType, expected: string) => {
      if (expected !== 'part' && expected !== 'parts') return type === expected;
      const data = lookupDataType(types, type);
      return data?.kind === expected && data.role === edge.role && data.family === edge.family;
    };
    let params: readonly string[];
    let result: string;
    list(edge.params, 'part edge parameters', at);
    const named = ['where', 'indexOfState', 'get', 'call'].includes(edge.op);
    if (named !== Object.hasOwn(edge, 'member')) invalid();
    const state = role.states.find((s) => s.name === edge.member);
    switch (edge.op) {
      case 'partsOf':
        params = [];
        result = 'parts';
        break;
      case 'indexOfSelf':
        if (claimed.get(edge.family) !== role.name) invalid();
        params = [];
        result = 'number';
        break;
      case 'at':
        params = ['parts', 'number'];
        result = 'part';
        break;
      case 'length':
        params = ['parts'];
        result = 'number';
        break;
      case 'where':
      case 'indexOfState':
        params = ['parts', state?.type ?? invalid()];
        result = edge.op === 'where' ? 'parts' : 'number';
        break;
      case 'get':
        params = ['part'];
        result = state?.type ?? invalid();
        break;
      case 'call':
        params = [
          'part',
          ...(role.actions.find((a) => a.name === edge.member)?.params ?? invalid()),
        ];
        result = 'unit';
        break;
      case 'focusSelf':
        if (!role.focusSelf) invalid();
        params = edge.params.length === 1 ? ['part'] : ['part', 'bool', 'text'];
        result = 'unit';
        break;
      default:
        return invalid();
    }
    if (
      params.length !== edge.params.length ||
      !same(edge.result, result) ||
      !params.every((p, i) => same(edge.params[i]!, p))
    )
      invalid();
    edges.set(edge.id, edge);
  }
  return edges;
}
