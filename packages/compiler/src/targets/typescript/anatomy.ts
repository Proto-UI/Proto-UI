import ts from 'typescript';
import type { DataType, PartEdge } from '../component-ir.ts';
import {
  arrow,
  atSource,
  block,
  call,
  constDecl,
  f,
  id,
  member,
  object,
  param,
  property,
  signature,
  str,
  typeRef,
  valueType,
} from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';
import type { TsUnit } from './unit.ts';
import { localTrait, type TraitAccess } from './traits.ts';

export function claims(program: TsProgram) {
  return (program.ir.anatomy?.claims ?? []).map((claim) => {
    const entry = program.unit.families.get(claim.family)!;
    return { ...claim, ...entry, roleSpec: entry.family.roles.find((r) => r.name === claim.role)! };
  });
}
export function familyDeclarations(unit: TsUnit): ts.Statement[] {
  const result: ts.Statement[] = [];
  for (const { family, table, channel } of unit.families.values()) {
    const roles = family.roles.map((role) => {
      const fields = role.states.map((state) =>
        signature(state.name, f.createFunctionTypeNode(undefined, [], unit.data.type(state.type)))
      );
      for (const action of role.actions)
        fields.push(
          signature(
            action.name,
            f.createFunctionTypeNode(
              undefined,
              action.params.map((t, i) => param(`arg${i}`, unit.data.type(t))),
              valueType('unit')
            )
          )
        );
      if (role.focusSelf)
        fields.push(
          signature(
            'focusSelf',
            f.createFunctionTypeNode(
              undefined,
              [
                f.createParameterDeclaration(
                  undefined,
                  undefined,
                  'options',
                  f.createToken(ts.SyntaxKind.QuestionToken),
                  unit.useType('FocusRequestOptions')
                ),
              ],
              valueType('unit')
            )
          )
        );
      return signature(role.name, f.createTypeLiteralNode(fields));
    });
    result.push(
      atSource(
        f.createInterfaceDeclaration(undefined, table, undefined, undefined, roles),
        family.source
      )
    );
    const domain = unit.useType('PartDomain', typeRef(table));
    const type = f.createUnionTypeNode([
      domain,
      f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
    ]);
    const host = unit.host.target;
    const token =
      host === 'react'
        ? f.createCallExpression(unit.use('createContext'), [type], [id('undefined')])
        : host === 'web-components'
          ? f.createCallExpression(
              unit.use('createElementContext'),
              [type],
              [str(family.debugName)]
            )
          : call(id('Symbol'), str(family.debugName));
    result.push(atSource(constDecl(channel, token), family.source));
  }
  return result;
}
export function partType(unit: TsUnit, type: Extract<DataType, { kind: 'part' | 'parts' }>) {
  const role = f.createIndexedAccessTypeNode(
    typeRef(unit.families.get(type.family)!.table),
    f.createLiteralTypeNode(str(type.role))
  );
  const lease = f.createFunctionTypeNode(undefined, [], role);
  return type.kind === 'part' ? lease : typeRef('ReadonlyArray', lease);
}
export const participantType = (program: TsProgram, table: string, role: string) =>
  program.useType('PartParticipant', typeRef(table), f.createLiteralTypeNode(str(role)));
export function anatomyInputs(program: TsProgram, access: TraitAccess = localTrait) {
  return claims(program).map((c) => property(c.slot, access(c.slot)));
}
export function anatomyInputTypes(program: TsProgram) {
  return claims(program).map((c) => signature(c.slot, participantType(program, c.table, c.role)));
}
export function edgeOf(program: TsProgram, id: string) {
  return program.ir.anatomy!.edges.find((edge) => edge.id === id)!;
}
export function partRead(
  program: TsProgram,
  edge: PartEdge,
  args: ts.Expression[],
  env: Environment
) {
  const [part, arg] = args;
  switch (edge.op) {
    case 'partsOf':
    case 'indexOfSelf': {
      const slot = program.unit.families.get(edge.family)!.slot;
      return call(
        member(member(program.hostInputs(env.inputs!), slot), edge.op),
        ...(edge.op === 'partsOf' ? [str(edge.role)] : [])
      );
    }
    case 'at':
      return f.createNonNullExpression(f.createElementAccessExpression(part!, arg!));
    case 'length':
      return member(part!, 'length');
    case 'get':
      return call(member(call(part!), edge.member!));
    case 'where':
    case 'indexOfState': {
      const test = f.createStrictEquality(call(member(call(id('$part')), edge.member!)), arg!);
      return call(
        member(part!, edge.op === 'where' ? 'filter' : 'findIndex'),
        arrow([param('$part')], test)
      );
    }
    default:
      throw new Error('Expected a read edge.');
  }
}
export function partEffect(edge: PartEdge, args: ts.Expression[]) {
  const [target, ...operands] = args;
  const payload =
    edge.op === 'focusSelf' && operands.length
      ? [
          object([
            property('preventScroll', operands[0]!),
            property(
              'reason',
              f.createAsExpression(
                operands[1]!,
                f.createIndexedAccessTypeNode(
                  typeRef('FocusRequestOptions'),
                  f.createLiteralTypeNode(str('reason'))
                )
              )
            ),
          ]),
        ]
      : operands;
  return call(member(call(target!), edge.member ?? 'focusSelf'), ...payload);
}
export function attachParts(
  program: TsProgram,
  root: ts.Expression,
  signal: ts.Expression,
  env: Environment,
  inputs: ts.Expression,
  dispatch: (fn: string, args: ts.Expression[]) => ts.Expression,
  access: TraitAccess
) {
  return claims(program).map((c) => {
    const members: ts.ObjectLiteralElementLike[] = [];
    for (const state of c.roleSpec.states) {
      const fn = program.functions.get(
        program.ir.projections.find((p) => p.name === state.name)!.fn
      )!;
      members.push(
        property(
          state.name,
          arrow(
            [],
            block([
              ...(fn.inputs ? [constDecl('$inputs', inputs)] : []),
              f.createReturnStatement(invoke(fn, [], env)),
            ])
          )
        )
      );
    }
    for (const action of c.roleSpec.actions) {
      const fn = program.ir.actions.find((a) => a.name === action.name)!.fn;
      const args = action.params.map((type, i) => param(`arg${i}`, program.data.type(type)));
      members.push(
        property(
          action.name,
          arrow(
            args,
            call(
              program.use('observeNativeAction'),
              dispatch(
                fn,
                args.map((a) => a.name as ts.Identifier)
              )
            )
          )
        )
      );
    }
    if (c.roleSpec.focusSelf)
      members.push(
        property(
          'focusSelf',
          arrow([param('options')], call(member(access('focusTarget'), 'focusSelf'), id('options')))
        )
      );
    const subscriptions = program.ir
      .anatomy!.subscriptions.filter((s) => s.family === c.family.id)
      .map((s) => {
        const args = program.functions.get(s.fn)!.fn.params.length ? [id('$parts')] : [];
        const listener = arrow(
          args.map(() => param('$parts')),
          call(program.use('observeNativeAction'), dispatch(s.fn, args))
        );
        return call(member(id('$domain'), 'subscribe'), str(s.role), listener);
      });
    const install: ts.Expression[] = subscriptions.length
      ? [arrow([param('$domain')], f.createArrayLiteralExpression(subscriptions))]
      : [];
    if (program.ir.traits?.trigger) {
      if (!install.length) install.push(id('undefined'));
      install.push(arrow([], member(access('triggerRoute'), 'surface')));
    }
    return f.createExpressionStatement(
      call(member(access(c.slot), 'attach'), root, signal, object(members), ...install)
    );
  });
}
