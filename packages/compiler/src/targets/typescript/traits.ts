import ts from 'typescript';
import type { ComponentBody, ElementView } from '../component-ir.ts';
import { atSource, call, f, id, key, member, signature, str, typeRef, valueType } from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';
import { claims } from './anatomy.ts';
import { childSites } from '../view.ts';

export const TRAIT_MODULES = {
  '@proto.ui/compiler/support/anatomy': ['PartDomain', 'PartParticipant'],
  '@proto.ui/compiler/support/traits': [
    'TriggerRoute',
    'createFocusTarget',
    'FocusRequestOptions',
    'mergeTwTokensV0',
  ],
  '@proto.ui/compiler/support/control-label': ['InstanceAssociations', 'createLabelParticipant'],
};
export const TRIGGER_PARENT = 'puiTriggerParent';
export type TraitLocal = `part_${string}` | 'focusTarget' | 'triggerRoute' | 'labelParticipant';
export type TraitAccess = (local: TraitLocal) => ts.Expression;
export const localTrait: TraitAccess = (local) => id(`$${local}`);

export function needsInputView(body: ComponentBody): boolean {
  return !!(
    body.anatomy ||
    body.connections?.length ||
    body.unmounted?.length ||
    body.traits?.focus ||
    body.traits?.trigger ||
    body.traits?.controlLabel ||
    body.traits?.accessible?.activate
  );
}
export function traitLocals(program: TsProgram): [TraitLocal, ts.Expression][] {
  const traits = program.ir.traits;
  const locals: [TraitLocal, ts.Expression][] = [];
  for (const c of claims(program))
    locals.push([
      c.slot,
      f.createNewExpression(
        program.use('PartParticipant'),
        [typeRef(c.table), f.createLiteralTypeNode(str(c.role))],
        [str(c.role), c.role === 'root' ? f.createTrue() : f.createFalse()]
      ),
    ]);
  if (traits?.focus) locals.push(['focusTarget', call(program.use('createFocusTarget'))]);
  if (traits?.trigger)
    locals.push([
      'triggerRoute',
      f.createNewExpression(program.use('TriggerRoute'), undefined, []),
    ]);
  if (traits?.controlLabel)
    locals.push(['labelParticipant', call(program.use('createLabelParticipant'))]);
  return locals;
}
export function traitProps(program: TsProgram): [string, ts.TypeNode][] {
  const props: [string, ts.TypeNode][] = [];
  if (program.ir.traits?.controlLabel)
    props.push(['instanceAssociations', program.useType('InstanceAssociations')]);
  if (program.ir.traits?.trigger) props.push([TRIGGER_PARENT, program.useType('TriggerRoute')]);
  return props;
}
export function passesTrigger(program: TsProgram, component: string): boolean {
  return !!(program.ir.traits?.trigger && program.unit.bodies.get(component)?.trigger);
}
export function hasTriggerChild(program: TsProgram): boolean {
  return (
    !!program.ir.traits?.trigger &&
    childSites(program.ir.view).some((site) => passesTrigger(program, site.component))
  );
}
export function focusSignature(program: TsProgram): ts.PropertySignature[] {
  const focus = program.ir.traits?.focus;
  return focus?.command
    ? [
        atSource(
          signature(
            focus.command,
            f.createFunctionTypeNode(undefined, [focusParameter(program)], valueType('unit'))
          ),
          focus.source
        ),
      ]
    : [];
}
function focusParameter(program: TsProgram) {
  return f.createParameterDeclaration(
    undefined,
    undefined,
    'options',
    f.createToken(ts.SyntaxKind.QuestionToken),
    program.useType('FocusRequestOptions')
  );
}
export function focusMethod(
  program: TsProgram,
  access: TraitAccess = localTrait
): ts.MethodDeclaration[] {
  const name = program.ir.traits?.focus?.command;
  return name
    ? [
        f.createMethodDeclaration(
          undefined,
          undefined,
          key(name),
          undefined,
          undefined,
          [focusParameter(program)],
          valueType('unit'),
          f.createBlock(
            [
              f.createExpressionStatement(
                call(member(access('focusTarget'), 'focusSelf'), id('options'))
              ),
            ],
            true
          )
        ),
      ]
    : [];
}

/** 每条规则直接生成条件表达式。只在根元素上合并本轮活跃的 token。 */
export function styleTokens(
  program: TsProgram,
  element: ElementView,
  env: Environment
): ts.Expression | undefined {
  const read = (fn: string) => invoke(program.functions.get(fn)!, [], env);
  const base = element.style === undefined ? undefined : read(element.style);
  const rules = element === program.ir.view ? program.ir.rules : undefined;
  if (!rules) return base;
  const tokens = base ? [f.createSpreadElement(base)] : [];
  for (const rule of rules)
    tokens.push(
      f.createSpreadElement(
        f.createConditionalExpression(
          read(rule.when),
          undefined,
          read(rule.style),
          undefined,
          f.createArrayLiteralExpression()
        )
      )
    );
  return member(
    call(program.use('mergeTwTokensV0'), f.createArrayLiteralExpression(tokens)),
    'tokens'
  );
}
export function rootAttributes(
  program: TsProgram,
  element: ElementView,
  env: Environment
): [string, ts.Expression][] {
  const explicit: [string, ts.Expression][] = element.tabIndex
    ? [['tabindex', call(id('String'), invoke(program.functions.get(element.tabIndex)!, [], env))]]
    : [];
  if (element !== program.ir.view || hasTriggerChild(program)) return explicit;
  const { accessible, focus } = program.ir.traits ?? {};
  const attrs = explicit;
  const read = (fn: string) => invoke(program.functions.get(fn)!, [], env);
  if (!element.tabIndex && focus && (element.tag !== 'button' || focus.disabled))
    attrs.push([
      'tabindex',
      focus.disabled
        ? f.createConditionalExpression(
            read(focus.disabled),
            undefined,
            str('-1'),
            undefined,
            str('0')
          )
        : str('0'),
    ]);
  if (accessible?.role) attrs.push(['role', str(accessible.role)]);
  if (accessible?.name) attrs.push(['aria-label', read(accessible.name)]);
  for (const state of ['pressed', 'disabled'] as const) {
    const fn = accessible?.[state];
    if (fn)
      attrs.push([
        `aria-${state}`,
        f.createConditionalExpression(read(fn), undefined, str('true'), undefined, str('false')),
      ]);
  }
  if (accessible?.activate) attrs.push(['data-pui-a11y-actions', str('activate')]);
  return attrs;
}
