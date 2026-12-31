/**
 * Type lowering, IR type interning, and module-level declaration lowering (context keys, externs, anatomy families).
 */
import ts from 'typescript';
import type { DynamicShape } from '@proto.ui/core/authoring';
import { normalizeDynamicShape } from '@proto.ui/core/dynamic-values';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { isAuthHandle } from '../frontend.ts';
import { PROTO_TARGETS } from '../ir.ts';
import type * as IR from '../ir.ts';
import { TF, fail, pick, rejectAnatomy, type ProducerHost } from './context.ts';

function handleKindOf(host: ProducerHost, type: ts.Type): string | undefined {
  const prop = host.checker
    .getPropertiesOfType(type)
    .find((item) => String(item.escapedName).startsWith('__@kind@'));
  const propType =
    prop && host.checker.getTypeOfSymbolAtLocation(prop, prop.valueDeclaration ?? host.entryFile);
  return propType?.isStringLiteral() ? propType.value : undefined;
}

function internType(host: ProducerHost, key: string, create: () => IR.DataType): IR.DataRef {
  const existing = host.typeKeys.get(key);
  if (existing) return existing;
  const ref: IR.DataRef = `data:${host.types.length}`;
  host.types.push(create());
  host.typeKeys.set(key, ref);
  return ref;
}

// Field names, discriminants and tag values may contain any separator. Prefix each
// component with its UTF-16 length so tuple boundaries are unambiguous.
const keyPart = (value: string) => `${value.length}:${value}`;

export function internRecord(
  host: ProducerHost,
  fields: readonly IR.DataField[],
  source: IR.SourceSpan
): IR.DataRef {
  let key = 'rec:';
  for (const field of fields)
    key += keyPart(field.name) + keyPart(field.type) + (field.optional ? '?' : '!');
  return internType(host, key, () => ({ kind: 'record', fields, source }));
}

export function internTagged(
  host: ProducerHost,
  discriminant: string,
  cases: readonly IR.TaggedCase[],
  source: IR.SourceSpan
): IR.DataRef {
  let key = `tag:${keyPart(discriminant)}`;
  for (const arm of cases) key += keyPart(arm.tag) + keyPart(arm.payload);
  return internType(host, key, () => ({ kind: 'tagged', discriminant, cases, source }));
}

export function internPart(
  host: ProducerHost,
  kind: 'part' | 'parts',
  family: string,
  role: string,
  at: ts.Node
): IR.DataRef {
  return internType(host, `${kind}:${keyPart(family)}${keyPart(role)}`, () => ({
    kind,
    family,
    role,
    source: host.spanOf(at),
  }));
}

export function internPresence(
  host: ProducerHost,
  value: IR.ValueType,
  source: IR.SourceSpan
): IR.DataRef {
  return internType(host, `pres:${value}`, () => ({ kind: 'presence', value, source }));
}

export function internAdmission(
  host: ProducerHost,
  shape: string,
  source: IR.SourceSpan
): IR.DataRef {
  return internType(host, `admission:${shape}`, () => ({ kind: 'admission', shape, source }));
}

export function internTextList(host: ProducerHost, source: IR.SourceSpan): IR.DataRef {
  return internType(host, 'text-list', () => ({ kind: 'text-list', source }));
}

export function internNumberList(host: ProducerHost, source: IR.SourceSpan): IR.DataRef {
  return internType(host, 'number-list', () => ({ kind: 'number-list', source }));
}

function lowerObjectFields(
  host: ProducerHost,
  type: ts.Type,
  node: ts.Node,
  skipName?: string,
  active?: Set<ts.Type>
): IR.DataField[] {
  return host.checker
    .getPropertiesOfType(type)
    .filter((prop) => prop.name !== skipName)
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((prop): IR.DataField => {
      const field = host.checker.getTypeOfSymbolAtLocation(prop, node);
      const optional =
        (prop.flags & ts.SymbolFlags.Optional) !== 0 ||
        (field.isUnion() && field.types.some((t) => t.flags & TF.Undefined));
      const base = optional ? host.checker.getNonNullableType(field) : field;
      let value = lowerType(host, base, node, false, active);
      const source = host.spanOf(node);
      if (optional && field.isUnion() && field.types.some((t) => t.flags & TF.Null))
        value = internNullable(host, value, source);
      return { name: prop.name, type: value, source, ...(optional ? { optional: true } : {}) };
    });
}

export function internOptional(
  host: ProducerHost,
  value: IR.ValueType,
  source: IR.SourceSpan
): IR.DataRef {
  return internType(host, `optional:${value}`, () => ({ kind: 'optional', value, source }));
}

function internNullable(
  host: ProducerHost,
  value: IR.ValueType,
  source: IR.SourceSpan
): IR.DataRef {
  return internType(host, `nullable:${value}`, () => ({ kind: 'nullable', value, source }));
}

function internDynamic(host: ProducerHost, raw: unknown, node: ts.Node): IR.DataRef {
  let shape: DynamicShape;
  try {
    shape = normalizeDynamicShape(raw, 'dynamic');
  } catch (error) {
    return fail('producer/value-type', node, String(error));
  }
  return internType(host, `dynamic:${JSON.stringify(shape)}`, () => ({
    kind: 'dynamic',
    shape,
    source: host.spanOf(node),
  }));
}

// Union branches describe whole lists. A list of mixed elements would be a wider domain.
function dynamicDomain(host: ProducerHost, type: ts.Type): DynamicShape | undefined {
  const branch = (item: ts.Type, active: Set<ts.Type>): DynamicShape | undefined => {
    if (item.flags & TF.Null) return 'null';
    if (item.flags & TF.Boolean) return 'boolean';
    if (item.flags & TF.String) return 'string';
    if (item.flags & TF.Number) return 'number';
    if (!host.checker.isArrayType(item) || active.has(item)) return undefined;
    const [element] = host.checker.getTypeArguments(item as ts.TypeReference);
    const inner = element && branch(element, active.add(item));
    return inner && { list: inner };
  };
  if (!type.isUnion() || type.flags & TF.Boolean) return branch(type, new Set());
  const choices: DynamicShape[] = [];
  const booleans = type.types.filter((arm) => arm.flags & TF.BooleanLiteral);
  if (booleans.length === 1) return undefined;
  if (booleans.length === 2) choices.push('boolean');
  for (const arm of type.types) {
    if (arm.flags & TF.BooleanLiteral) continue;
    const value = branch(arm, new Set());
    if (!value) return undefined;
    choices.push(value);
  }
  return { oneOf: choices };
}

export function internOpenRecord(host: ProducerHost, member: ts.Type, node: ts.Node): IR.DataRef {
  const shape = dynamicDomain(host, member);
  if (!shape) fail('producer/value-type', node, 'Open records require a portable dynamic value.');
  const value = internDynamic(host, shape, node);
  return internType(host, `open-record:${value}`, () => ({
    kind: 'open-record',
    value,
    source: host.spanOf(node),
  }));
}

export function lowerType(
  host: ProducerHost,
  type: ts.Type,
  node: ts.Node,
  widen = false,
  active?: Set<ts.Type>
): IR.ValueType {
  const ch = host.checker,
    sp = () => host.spanOf(node);
  const guardCycle = <T>(fn: () => T): T => {
    active ??= new Set<ts.Type>();
    if (active.has(type))
      fail('producer/recursive-data', node, `Recursive data type ${ch.typeToString(type)}.`);
    active.add(type);
    try {
      return fn();
    } finally {
      active.delete(type);
    }
  };
  const bad = (what: string): never =>
    fail('producer/value-type', node, `${what} ${ch.typeToString(type)}.`);
  if (type.isUnion()) {
    const domain = dynamicDomain(host, type);
    if (
      domain &&
      typeof domain === 'object' &&
      'oneOf' in domain &&
      domain.oneOf.filter((arm) => arm !== 'null').length > 1
    )
      return internDynamic(host, domain, node);
  }
  const member = type.getStringIndexType();
  if (
    member &&
    !type.isClass() &&
    type.getProperties().length === 0 &&
    type.getCallSignatures().length === 0 &&
    type.getConstructSignatures().length === 0 &&
    !type.getNumberIndexType() &&
    !isAuthHandle(type, ch)
  )
    return internOpenRecord(host, member, node);
  if (type.isUnion() && type.types.some((t) => t.flags & TF.Null)) {
    const base = lowerType(host, ch.getNonNullableType(type), node, widen, active);
    return internNullable(host, base, sp());
  }
  if (type.flags & (TF.Void | TF.Undefined)) return 'unit';
  if (
    type.flags & TF.Boolean ||
    (type.isUnion() &&
      type.types.length === 2 &&
      type.types.every((p) => p.flags & TF.BooleanLiteral))
  )
    return 'bool';
  if (type.flags & TF.BooleanLiteral) return widen ? 'bool' : bad('Restricted boolean');
  if (type.flags & TF.Number) return 'number';
  if (type.flags & TF.NumberLiteral) return widen ? 'number' : bad('Restricted number');
  if (type.flags & TF.String) return 'text';
  if (type.flags & TF.StringLiteral) {
    const v = (type as ts.StringLiteralType).value;
    return widen
      ? 'text'
      : internType(host, `lit:${v}`, () => ({ kind: 'text-literal', value: v, source: sp() }));
  }
  if (handleKindOf(host, type) === 'style-tokens') return 'tokens';
  if (ch.isArrayType(type) || ch.isTupleType(type)) {
    const args = ch.getTypeArguments(type as ts.TypeReference);
    const elem = ch.isArrayType(type) ? args[0] : undefined;
    const tupleNumbers =
      ch.isTupleType(type) && args.length > 0 && args.every((item) => item.flags & TF.Number);
    if (
      (elem &&
        (elem.flags & TF.StringLike ||
          (elem.isUnion() && elem.types.every((t) => t.flags & TF.StringLike)))) ||
      (ch.isTupleType(type) && args.length > 0 && args.every((item) => item.flags & TF.StringLike))
    )
      return internTextList(host, sp());
    if ((elem && elem.flags & TF.Number) || tupleNumbers) return internNumberList(host, sp());
    return bad('Unsupported array');
  }
  if (type.isUnion()) {
    if (type.types.every((p) => p.flags & TF.NumberLiteral))
      return widen ? 'number' : bad('Restricted numeric union');
    if (type.types.every((p) => p.flags & TF.StringLike)) return 'text';
    if (type.types.length === 2 && type.types.every((p) => p.flags & TF.Object)) {
      const omitted = type.types.find((p) => {
        const k = p.getProperty('kind'),
          kt = k && ch.getTypeOfSymbolAtLocation(k, node);
        return p.getProperties().length === 1 && kt?.isStringLiteral() && kt.value === 'omitted';
      });
      const present = type.types.find((p) => p !== omitted),
        pk = present?.getProperty('kind'),
        pv = present?.getProperty('value');
      if (
        omitted &&
        present &&
        pk &&
        pv &&
        present.getProperties().length === 2 &&
        (ch.getTypeOfSymbolAtLocation(pk, node) as ts.StringLiteralType).value === 'present'
      ) {
        return guardCycle(() => {
          const inner = lowerType(
            host,
            ch.getTypeOfSymbolAtLocation(pv, node),
            node,
            false,
            active
          );
          return internPresence(host, inner, sp());
        });
      }
    }
    if (type.types.every((p) => p.flags & (TF.Object | TF.Intersection) && !isAuthHandle(p, ch))) {
      const tags = new Set<string>();
      const disc = ch.getPropertiesOfType(type.types[0]!).find(({ name }) => {
        tags.clear();
        return type.types.every((arm) => {
          const p = arm.getProperty(name),
            pt = p && ch.getTypeOfSymbolAtLocation(p, node);
          if (!pt?.isStringLiteral() || tags.has(pt.value)) return false;
          tags.add(pt.value);
          return true;
        });
      })?.name;
      if (disc) {
        return guardCycle(() => {
          // A successful candidate inserted one distinct tag per arm, in checked union order.
          const cases = Array.from(tags, (tag, i) => ({
            tag,
            payload: internRecord(
              host,
              lowerObjectFields(host, type.types[i]!, node, disc, active),
              sp()
            ),
            source: sp(),
          })).sort((a, b) => (a.tag < b.tag ? -1 : 1));
          return internTagged(host, disc, cases, sp());
        });
      }
    }
    return bad('Unsupported union');
  }
  if (
    type.flags & (TF.Object | TF.Intersection) &&
    !isAuthHandle(type, ch) &&
    type.getCallSignatures().length === 0
  ) {
    return guardCycle(() =>
      internRecord(host, lowerObjectFields(host, type, node, undefined, active), sp())
    );
  }
  if (type.flags & TF.NonPrimitive) return internRecord(host, [], sp());
  return bad('Unsupported type');
}

export function lowerTypeArg(
  host: ProducerHost,
  call: ts.CallExpression,
  index: number,
  fallback: () => IR.ValueType
): IR.ValueType {
  const arg = call.typeArguments?.[index];
  return arg ? lowerType(host, host.checker.getTypeFromTypeNode(arg), call) : fallback();
}

export function exprType(
  host: ProducerHost,
  expr: ts.Expression,
  expected?: IR.ValueType
): IR.ValueType {
  const type = host.typeOf(expr);
  return expected && type.flags & (TF.NumberLiteral | TF.BooleanLiteral | TF.StringLiteral)
    ? expected
    : lowerType(host, type, expr, true);
}

export function ctxKeyOf(host: ProducerHost, v: unknown, at: ts.Node): IR.ContextKeyIR {
  const m = host.madeOf(v, ['key'], at, 'producer/context-key', 'Expected createContextKey.');
  return host.once(m, host.keys, () => {
    const call = m.site,
      vt = lowerTypeArg(host, call, 0, () => 'text'),
      debugName = typeof m.name === 'string' ? m.name : `ctx_${++host.globalSeq}`,
      exportName = host.exportNameOf(call);
    return {
      binding: {
        id: host.declare(`ctxk:${host.keys.length}`, call),
        name: host.ownerName(call)?.text ?? debugName,
        type: vt,
        source: host.spanOf(call),
      },
      debugName,
      ...(exportName ? { exportName } : {}),
    };
  });
}

export function externOf(host: ProducerHost, v: unknown, at: ts.Node): IR.ExternIR {
  const m = host.madeOf(
    v,
    ['extern', 'delay'],
    at,
    'producer/extern',
    'Expected declareExtern or delay.'
  );
  return host.once(m, host.externs, (): IR.ExternIR => {
    if (m.kind === 'delay') {
      const source = host.spanOf(at);
      const okPayload = internRecord(host, [{ name: 'value', type: 'number', source }], source);
      const errLit = internType(host, 'lit:invalid-duration', () => ({
        kind: 'text-literal',
        value: 'invalid-duration',
        source,
      }));
      const errPayload = internRecord(host, [{ name: 'error', type: errLit, source }], source);
      const resType = internTagged(
        host,
        'kind',
        [
          { tag: 'err', payload: errPayload, source },
          { tag: 'ok', payload: okPayload, source },
        ],
        source
      );
      return {
        intrinsic: 'delay',
        binding: { id: `ext:${host.externs.length}`, name: 'delay', type: resType, source },
        name: 'delay',
        params: [{ id: 'ms', name: 'milliseconds', type: 'number', source }],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: [...PROTO_TARGETS],
      };
    }
    const call = m.site,
      name = pick(m.decl, 'name'),
      targets = pick(m.decl, 'targets');
    if (
      !Array.isArray(targets) ||
      !targets.length ||
      !targets.every((t): t is IR.ProtoTarget => PROTO_TARGETS.includes(t))
    )
      fail('producer/extern', call, 'Every extern target must name a supported compiler target.');
    if (
      pick(m.decl, 'effect') !== 'after-state-commit' ||
      pick(m.decl, 'lifetime') !== 'task' ||
      pick(m.decl, 'async') !== true
    )
      fail(
        'producer/extern',
        call,
        'An awaited extern must be asynchronous and owned by a task after state commit.'
      );
    const [args, result] = call.typeArguments ?? [];
    if (!args || !ts.isTupleTypeNode(args) || !result)
      fail('producer/extern', call, 'An extern needs explicit tuple and result types.');
    if (typeof name !== 'string') fail('producer/extern', call, 'declareExtern requires name.');
    const params: IR.Binding[] = args.elements.map((el, i) => ({
      id: `p${i}`,
      name: ts.isNamedTupleMember(el) ? el.name.text : `arg${i}`,
      type: lowerType(
        host,
        host.checker.getTypeFromTypeNode(ts.isNamedTupleMember(el) ? el.type : el),
        el
      ),
      source: host.spanOf(el),
    }));
    const id0 = ts.isIdentifier(at) ? at.text : `ext_${host.externs.length}`,
      id = host.externs.some((e) => e.binding.id === id0) ? `${id0}_${host.externs.length}` : id0;
    return {
      binding: {
        id,
        name: id,
        type: lowerType(host, host.checker.getTypeFromTypeNode(result), call),
        source: host.spanOf(call),
      },
      name,
      params,
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets,
    };
  });
}

export function familyOf(host: ProducerHost, v: unknown, at: ts.Node): IR.AnatomyFamilyIR {
  const m = host.madeOf(v, ['family'], at, 'producer/anatomy', 'Expected createAnatomyFamily.');
  return host.once(m, host.families, () => {
    const call = m.site,
      debugName = typeof m.name === 'string' ? m.name : `fam_${host.families.length}`,
      scalar = new Map<unknown, IR.ValueType>([
        ['boolean', 'bool'],
        ['number', 'number'],
        ['string', 'text'],
      ]),
      rolesV = pick(m.spec, 'roles'),
      cardinalityV = pick(m.spec, 'cardinality'),
      relationsV = pick(m.spec, 'relations');
    host.dataOf(rolesV, 'The roles', call);
    const cardinalities = host.dataOf(cardinalityV, 'The anatomy cardinality', call);
    const relationData = host.dataOf(relationsV, 'The anatomy relations', call);
    const readCardinality = (
      role: string,
      roleAt: ts.Node
    ): IR.AnatomyCardinalityIR | undefined => {
      const raw = pick(cardinalities, role);
      if (raw === undefined) return undefined;
      const min = pick(raw, 'min');
      const max = pick(raw, 'max');
      if (typeof min !== 'number' || (typeof max !== 'number' && max !== '*')) {
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyCardinality,
          roleAt,
          `Anatomy role ${role} cardinality requires numeric min and numeric or '*' max.`
        );
      }
      if (
        !Number.isInteger(min) ||
        min < 0 ||
        (typeof max === 'number' && (!Number.isInteger(max) || max < min))
      ) {
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyCardinality,
          roleAt,
          `Anatomy role ${role} cardinality must satisfy integer 0 <= min <= max.`
        );
      }
      return { min, max, source: host.spanOf(roleAt) };
    };
    const relations: IR.AnatomyRelationIR[] = Array.isArray(relationData)
      ? relationData.map((relation) => {
          const relationAt = call;
          const kind = pick(relation, 'kind');
          const parent = pick(relation, 'parent');
          const child = pick(relation, 'child');
          if (kind !== 'contains' || typeof parent !== 'string' || typeof child !== 'string') {
            rejectAnatomy(
              DIAGNOSTIC_CODES.anatomyRelation,
              relationAt,
              'Anatomy relations require kind "contains" and string parent/child roles.'
            );
          }
          if (
            rolesV !== null &&
            typeof rolesV === 'object' &&
            !Array.isArray(rolesV) &&
            (!Object.hasOwn(rolesV, parent) || !Object.hasOwn(rolesV, child))
          )
            rejectAnatomy(
              DIAGNOSTIC_CODES.anatomyRelation,
              relationAt,
              'Anatomy relation endpoints must reference declared roles.'
            );
          return { kind, parent, child, source: host.spanOf(relationAt) };
        })
      : [];
    const roles: IR.AnatomyRole[] = Object.entries(rolesV ?? {}).map(([name, ro]) => {
      const roleAt = host.at(rolesV, name, call);
      const cardinality = readCardinality(name, roleAt);
      const part = <T>(k: string, f: (d: unknown, s: (x: unknown) => IR.ValueType) => T) =>
        Object.entries(pick(ro, k) ?? {}).map(([n, d]) => {
          const pAt = host.at(pick(ro, k), n, call);
          return {
            name: n,
            ...f(d, (x) => {
              if (
                k === 'states' &&
                x &&
                typeof x === 'object' &&
                Object.hasOwn(x, 'dynamic') &&
                Object.keys(x).length === 1
              )
                return internDynamic(
                  host,
                  host.dataOf(pick(x, 'dynamic'), 'Dynamic role state shape', pAt),
                  host.at(x, 'dynamic', pAt)
                );
              return (
                scalar.get(x) ?? fail('producer/anatomy', pAt, `Role ${name} needs part scalars.`)
              );
            }),
            source: host.spanOf(pAt),
          };
        });
      return {
        name,
        states: part('states', (d, s) => ({ type: s(d) })),
        actions: [
          ...part('actions', (d, s) => ({ params: [d].flat().map(s) })),
          ...part('requests', (d, s) => {
            const params = pick(d, 'params');
            if (!Array.isArray(params))
              fail('producer/anatomy', roleAt, 'Request parameters must be a scalar list.');
            return { params: params.map(s), result: s(pick(d, 'result')) };
          }),
        ],
        focusSelf: !!pick(ro, 'focusSelf'),
        ...(cardinality ? { cardinality } : {}),
        source: host.spanOf(roleAt),
      };
    });
    return {
      id: host.declare(`fam:${host.families.length}`, call),
      debugName,
      roles,
      ...(relationsV !== undefined ? { relations } : {}),
      source: host.spanOf(call),
    };
  });
}
