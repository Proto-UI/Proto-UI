import ts from 'typescript';
import type { ComponentBody, ElementView } from '../component-ir.ts';
import { atSource, call, f, id, key, member, signature, str, typeRef, valueType } from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';
import { claims } from './anatomy.ts';
import { childSites } from '../view.ts';

export const TRAIT_MODULES = {
  '@proto.ui/compiler/support/overlay': ['OverlaySurface', 'bridgePortal'],
  '@proto.ui/compiler/support/view-geometry': ['ViewGeometry'],
  '@proto.ui/compiler/support/axis-gesture': ['bindAxis'],
  '@proto.ui/compiler/support/viewport': [
    'bindScroll',
    'WindowCoordinator',
    'ElementWindowRows',
    'WindowRequest',
  ],
  '@proto.ui/compiler/support/structural-presence': ['StructuralPresence'],
  '@proto.ui/compiler/support/preferences': ['PreferenceObserver', 'WebPreferenceSource'],
  '@proto.ui/compiler/support/material': [
    'MaterialCandidate',
    'MaterialHostProvider',
    'MaterialSurface',
  ],
  '@proto.ui/compiler/support/native-controls': [
    'createTextControl',
    'createFilePicker',
    'createImageView',
  ],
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
export type TraitLocal =
  | `part_${string}`
  | 'overlay'
  | 'geometry'
  | 'window'
  | 'presence'
  | 'nativeControl'
  | 'focusTarget'
  | 'triggerRoute'
  | 'labelParticipant'
  | 'preferences'
  | 'material';
export type TraitAccess = (local: TraitLocal) => ts.Expression;
export const localTrait: TraitAccess = (local) => id(`$${local}`);

export function needsInputView(body: ComponentBody): boolean {
  return !!(
    body.presentation?.length ||
    body.nativeControl ||
    body.tasks.some((task) => task.lifetime === 'view') ||
    body.anatomy ||
    body.connections?.length ||
    body.unmounted?.length ||
    body.traits?.focus ||
    body.traits?.preferences ||
    body.traits?.trigger ||
    body.traits?.controlLabel ||
    body.traits?.accessible?.activate
  );
}
export function traitLocals(program: TsProgram): [TraitLocal, ts.Expression][] {
  const traits = program.ir.traits;
  const locals: [TraitLocal, ts.Expression][] = [];
  if (program.ir.presentation) {
    const op = program.ir.presentation.find((b) => b.kind === 'geometry');
    locals.push([
      'geometry',
      f.createNewExpression(program.use('ViewGeometry'), undefined, op ? [str(op.mode!)] : []),
    ]);
    for (const [kind, name] of [
      ['overlay', 'OverlaySurface'],
      ['window', 'WindowCoordinator'],
      ['presence', 'StructuralPresence'],
      ['material', 'MaterialSurface'],
    ] as const)
      if (program.ir.presentation.some((b) => b.kind === kind))
        locals.push([kind, f.createNewExpression(program.use(name), undefined, [])]);
  }
  if (traits?.preferences)
    locals.push([
      'preferences',
      f.createNewExpression(program.use('PreferenceObserver'), undefined, [
        f.createArrayLiteralExpression(traits.preferences.items.map((item) => str(item.key))),
      ]),
    ]);
  const native = program.ir.nativeControl;
  if (native)
    locals.push([
      'nativeControl',
      call(
        program.use(
          {
            'text-control': 'createTextControl',
            'image-view': 'createImageView',
            'file-picker': 'createFilePicker',
          }[native.kind]
        ),
        ...(native.kind !== 'image-view' && program.unit.host.target === 'web-components'
          ? [f.createTrue()]
          : [])
      ),
    ]);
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
export function nativeControlInputs(program: TsProgram, env: Environment): ts.Expression {
  const inputs = program.ir.nativeControl!.inputs.map((input) =>
    f.createPropertyAssignment(key(input.name), invoke(program.functions.get(input.fn)!, [], env))
  );
  return f.createObjectLiteralExpression(inputs);
}
export function updateNativeControl(
  program: TsProgram,
  env: Environment,
  access: TraitAccess = localTrait
): ts.Expression {
  return call(member(access('nativeControl'), 'update'), nativeControlInputs(program, env));
}
export function traitProps(program: TsProgram): [string, ts.TypeNode][] {
  const props: [string, ts.TypeNode][] = [];
  const hasMaterial = program.ir.presentation?.some((op) => op.kind === 'material');
  if (program.ir.traits?.controlLabel)
    props.push(['instanceAssociations', program.useType('InstanceAssociations')]);
  if (program.ir.traits?.trigger) props.push([TRIGGER_PARENT, program.useType('TriggerRoute')]);
  if (program.ir.traits?.preferences || hasMaterial)
    props.push(['preferenceSource', program.useType('WebPreferenceSource')]);
  if (hasMaterial) props.push(['materialProvider', program.useType('MaterialHostProvider')]);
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
  const reset = program.ir.nativeControl?.reset;
  const methods = reset
    ? [signature(reset, f.createFunctionTypeNode(undefined, [], valueType('unit')))]
    : [];
  return methods.concat(
    focus?.command
      ? [
          atSource(
            signature(
              focus.command,
              f.createFunctionTypeNode(undefined, [focusParameter(program)], valueType('unit'))
            ),
            focus.source
          ),
        ]
      : []
  );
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
  const reset = program.ir.nativeControl?.reset;
  const methods = reset
    ? [
        f.createMethodDeclaration(
          undefined,
          undefined,
          key(reset),
          undefined,
          undefined,
          [],
          valueType('unit'),
          f.createBlock([
            f.createExpressionStatement(call(member(access('nativeControl'), 'reset'))),
          ])
        ),
      ]
    : [];
  return methods.concat(
    name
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
      : []
  );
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
