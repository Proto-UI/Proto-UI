import ts from 'typescript';
import type {
  AnatomyFamilyIR,
  AnatomyRole,
  PartClaim,
  PartEdge,
  PartOperation,
  PartSubscription,
  ValueType,
} from '../targets/component-ir.ts';
import {
  argumentsIn,
  memberValue,
  objectMembers,
  sourceLiteral,
  sourceName,
} from './component-syntax.ts';
import type { Allocation } from './modules.ts';
import type { SourceContext } from './source.ts';

export function familyDeclaration(context: SourceContext, allocation: Allocation): AnatomyFamilyIR {
  const { call, scope } = allocation;
  const source: SourceContext = {
    ...context,
    captured: (node) => context.modules.captured(node, scope),
  };
  const kind = 'anatomy-family';
  const invalid = (at: ts.Node, message: string): never =>
    source.invalid(at, 'PUI_ANATOMY_FAMILY', message);
  const members = (value: ts.Expression, allowed?: readonly string[]) => {
    const literal = source.modules.dataLiteral(source.captured?.(value) ?? value);
    if (!literal || !ts.isObjectLiteralExpression(literal))
      return invalid(value, 'An anatomy specification requires a finite role record.');
    return objectMembers(source, literal, kind, allowed);
  };
  function scalar(value: ts.Expression): ValueType {
    const name = sourceName(source, value, kind);
    if (name === 'boolean') return 'bool';
    if (name === 'number') return 'number';
    if (name === 'string') return 'text';
    return invalid(value, 'An exposed member requires a declared scalar type.');
  }
  argumentsIn(source, call, 2, 2, kind);
  const debugName = sourceName(source, call.arguments[0]!, kind);
  const spec = call.arguments[1]!;
  const rolesMember = members(spec, ['roles']).get('roles');
  if (!rolesMember) return invalid(spec, 'An anatomy family requires a roles record.');
  const roles: AnatomyRole[] = [];
  for (const [name, role] of members(memberValue(source, rolesMember, kind))) {
    const fields = members(memberValue(source, role, kind), ['states', 'actions', 'focusSelf']);
    const states = fields.get('states');
    const actions = fields.get('actions');
    const focus = fields.get('focusSelf');
    const enabled = focus && sourceLiteral(source, memberValue(source, focus, kind));
    if (focus && !(enabled?.kind === 'bool' && enabled.value))
      return invalid(focus, 'focusSelf must be a literal capability.');
    roles.push({
      name,
      source: source.span(role),
      focusSelf: !!focus,
      states: states
        ? Array.from(members(memberValue(source, states, kind)), ([name, field]) => ({
            name,
            type: scalar(memberValue(source, field, kind)),
            source: source.span(field),
          }))
        : [],
      actions: actions
        ? Array.from(members(memberValue(source, actions, kind)), ([name, field]) => {
            const value = memberValue(source, field, kind);
            const args = source.modules.dataLiteral(source.captured?.(value) ?? value);
            if (!args || !ts.isArrayLiteralExpression(args))
              return invalid(field, 'An exposed action requires a finite argument tuple.');
            return { name, params: args.elements.map(scalar), source: source.span(field) };
          })
        : [],
    });
  }
  if (!roles.some((role) => role.name === 'root'))
    return invalid(spec, 'An anatomy family requires a root role.');
  return {
    id: source.binding(
      call,
      scope.path.length ? JSON.stringify([kind, scope.path.map(source.span)]) : kind,
      debugName,
      'unit'
    ).id,
    debugName,
    roles,
    source: source.span(call),
  };
}

/** One body's claims, subscriptions and statically resolved operations. */
export class SourceAnatomy {
  readonly families = new Map<string, AnatomyFamilyIR>();
  readonly claims: PartClaim[] = [];
  readonly subscriptions: PartSubscription[] = [];
  readonly edges: PartEdge[] = [];
  private readonly source: SourceContext;
  private readonly resolve: (node: ts.Expression) => AnatomyFamilyIR;
  constructor(source: SourceContext, resolve: (node: ts.Expression) => AnatomyFamilyIR) {
    this.source = source;
    this.resolve = resolve;
  }

  role(node: ts.Expression, name?: ts.Expression) {
    const family = this.resolve(node);
    this.families.set(family.id, family);
    const key = name
      ? sourceName(this.source, name, 'anatomy-role')
      : this.claims.find((c) => c.family === family.id)?.role;
    const role = family.roles.find((r) => r.name === key);
    if (!role)
      return this.source.invalid(
        name ?? node,
        'PUI_ANATOMY_ROLE',
        `Unknown or unclaimed role in ${family.debugName}.`
      );
    return { family: family.id, role: role.name };
  }
  edge(
    node: ts.Node,
    op: PartOperation,
    family: string,
    role: string,
    params: ValueType[],
    result: ValueType,
    member?: string
  ) {
    if (!this.claims.some((c) => c.family === family))
      return this.source.invalid(
        node,
        'PUI_ANATOMY_SCOPE',
        'Query a family claimed by this component.'
      );
    const binding = this.source.binding(node, `part-${op}`, op, result);
    if (!this.edges.some((edge) => edge.id === binding.id))
      this.edges.push({
        id: binding.id,
        op,
        family,
        role,
        params,
        result,
        source: binding.source,
        ...(member === undefined ? {} : { member }),
      });
    return binding.id;
  }
  declaration() {
    return { claims: this.claims, subscriptions: this.subscriptions, edges: this.edges };
  }
}
