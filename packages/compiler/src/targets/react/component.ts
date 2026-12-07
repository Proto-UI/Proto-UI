import {
  binding,
  viewValues,
  publishView,
  renderRevision,
  commitView,
  rendererFor,
  presentedChildren,
} from '../typescript/presentation.ts';
import { updateNativeControl } from '../typescript/traits.ts';
import { nativeTag } from '../component-ir.ts';
import ts from 'typescript';
import { claims } from '../typescript/anatomy.ts';
import type { ElementView, Geometry } from '../component-ir.ts';
import { geometryAttributes, geometryChoice } from '../typescript/geometry.ts';
import {
  arrow,
  atSource,
  atViewSource,
  block,
  call,
  constDecl,
  declaration,
  f,
  id,
  key,
  member,
  object,
  param,
  property,
  semanticExport,
  signature,
  str,
  typeRef,
} from '../typescript/ast.ts';
import { hasEffects, invoke, type Environment } from '../typescript/behavior.ts';
import { fieldsAndProps } from '../typescript/block-behavior.ts';
import { needsSnapshot } from '../typescript/data.ts';
import {
  focusMethod,
  localTrait,
  needsInputView,
  passesTrigger,
  rootAttributes,
  styleTokens,
  traitLocals,
  TRIGGER_PARENT,
} from '../typescript/traits.ts';
import { inputView } from '../typescript/events.ts';
import {
  inputPublication,
  observePublication,
  observationsReadInputs,
} from '../typescript/observers.ts';
import type { FieldWrite } from '../typescript/segments.ts';
import { origin, type FunctionPlan, type TsProgram } from '../typescript/program.ts';
import {
  appearanceInput,
  hasInputs,
  initializerInputs,
  publicParameters,
  readProp,
} from './surface.ts';

function snapshot(): ts.CallExpression {
  return call(member(id('$store'), 'snapshot'));
}
function publishedInputs(): ts.CallExpression {
  return call(member(id('$lease'), 'read'));
}
function fieldArgument(program: TsProgram): ts.Identifier {
  return id(program.written.size ? '$store' : '$fields');
}
function argumentNames(params: ts.ParameterDeclaration[]): ts.Identifier[] {
  return params.map((p) => p.name as ts.Identifier);
}

function prepareSegment(
  program: TsProgram,
  plan: FunctionPlan,
  effects: boolean,
  statements: ts.Statement[]
): ts.Expression {
  let fields: ts.Expression = id('$fields');
  if (plan.fields && program.written.size) {
    if (plan.writes) {
      statements.push(
        constDecl(
          '$draft',
          f.createNewExpression(program.use('FieldDraft'), undefined, [snapshot()])
        )
      );
      fields = member(id('$draft'), 'current');
    } else {
      fields = snapshot();
    }
  }
  if (effects) {
    const queue = f.createNewExpression(
      program.use('SignalQueue'),
      [typeRef(program.inputsType)],
      []
    );
    statements.push(constDecl('$signals', queue));
  }
  return fields;
}

function dispatchNeedsTasks(program: TsProgram, plan: FunctionPlan): boolean {
  return (
    program.taskKeys.size > 0 &&
    (plan.tasks || (plan.writes && program.observation.observers.length > 0))
  );
}

function finishSegment(
  program: TsProgram,
  plan: FunctionPlan,
  effects: boolean,
  lease: ts.Expression
): ts.Statement[] {
  const args = [lease];
  if (effects || plan.writes) args.push(id(effects ? '$signals' : 'undefined'));
  const draft = member(id('$draft'), 'current');
  if (plan.writes) args.push(id('$store'), draft, id(program.sameFields));
  // The general path closes the transaction with the write set; compare the committed draft and run observers after the outer dispatch finishes.
  return [
    ...observePublication(
      program,
      [...plan.writtenFields],
      fieldsAndProps(program, id('$inputs'), snapshot()),
      fieldsAndProps(program, id('$inputs'), draft),
      [],
      (fn) => dispatchCall(program, fn, [], lease),
      program.names.scope()
    ),
    f.createReturnStatement(call(program.use('finishAction'), ...args)),
  ];
}

function dispatchCall(
  program: TsProgram,
  fn: string,
  args: ts.Expression[],
  inputLease: ts.Expression,
  scheduler?: ts.Expression
): ts.CallExpression {
  args.push(inputLease);
  const plan = program.functions.get(fn)!;
  if (plan.fields) args.push(fieldArgument(program));
  if (dispatchNeedsTasks(program, plan)) args.push(id('$tasks'));
  if (scheduler) args.push(scheduler);
  return call(id(program.dispatchers.get(fn)!), ...args);
}

export function dispatchers(program: TsProgram): ts.Statement[] {
  return Array.from(program.dispatchers, ([fn, name]) => {
    const plan = program.functions.get(fn)!;
    const params = publicParameters(program, plan.fn.params);
    const args = argumentNames(params);
    // A reentrant caller can mutate its host argument as soon as this dispatch returns.
    // Retain the checked snapshot before placing the action on the queue.
    const checks = args.map((arg, i) => {
      const binding = plan.fn.params[i];
      const checked = program.guard(binding, arg);
      return f.createExpressionStatement(
        needsSnapshot(binding.type) ? f.createAssignment(arg, checked) : checked
      );
    });
    params.push(param('$lease', program.useType('InputLease', typeRef(program.inputsType))));
    const body: ts.Statement[] = [];
    const tasks = plan.tasks && program.taskKeys.size ? id('$tasks') : undefined;
    const effects = hasEffects(plan, tasks !== undefined);
    if (plan.fields) {
      if (program.written.size) {
        params.push(param('$store', program.useType('FieldStore', typeRef(program.fieldsType))));
      } else {
        params.push(param('$fields', typeRef(program.fieldsType)));
      }
    }
    if (dispatchNeedsTasks(program, plan)) params.push(param('$tasks', typeRef(program.tasksType)));
    const fields = prepareSegment(program, plan, effects, body);
    const env = {
      ...fieldsAndProps(program, id('$inputs'), fields),
      draft: id('$draft'),
      signals: id('$signals'),
      ...(tasks && { tasks }),
    };
    body.push(f.createExpressionStatement(invoke(plan, args, env)));
    if (plan.writes || effects) body.push(...finishSegment(program, plan, effects, id('$lease')));
    const action = arrow(
      plan.inputs || observationsReadInputs(program, plan.writtenFields) ? [param('$inputs')] : [],
      block(body)
    );
    const entry: ts.Statement[] = [];
    if (checks.length)
      entry.push(f.createIfStatement(call(member(id('$lease'), 'active')), block(checks)));
    const dispatch = program.use('dispatchAction');
    const scheduler = program.ir.unmounted?.includes(fn)
      ? id(program.names.scope().take('dispatch'))
      : dispatch;
    if (scheduler !== dispatch)
      params.push(
        f.createParameterDeclaration(
          undefined,
          undefined,
          scheduler,
          undefined,
          undefined,
          dispatch
        )
      );
    entry.push(f.createReturnStatement(call(scheduler, id('$lease'), action)));
    return atSource(
      declaration(name, params, program.useType('ActionDispatch'), entry),
      plan.fn.binding.source
    );
  });
}

export function taskViews(program: TsProgram): ts.Statement[] {
  if (!program.taskKeys.size) return [];
  const statements: ts.Statement[] = [];
  const groups: ts.TypeElement[] = [];
  for (const [fn, name] of program.taskKeys) {
    const plan = program.functions.get(fn)!;
    const members: ts.TypeElement[] = [];
    if (plan.inputs) members.push(signature('inputs', typeRef(program.inputsType)));
    if (plan.writes)
      members.push(signature('draft', program.useType('FieldDraft', typeRef(program.fieldsType))));
    else if (plan.fields) members.push(signature('fields', typeRef(program.fieldsType)));
    if (hasEffects(plan, true))
      members.push(
        signature('signals', program.useType('SignalQueue', typeRef(program.inputsType)))
      );
    if (plan.tasks) members.push(signature('tasks', typeRef(program.tasksType)));
    statements.push(
      f.createInterfaceDeclaration(undefined, plan.taskView!, undefined, undefined, members)
    );
    groups.push(
      signature(
        name,
        program.useType(
          'OwnedTaskGroup',
          typeRef(plan.taskView!),
          program.data.type(plan.fn.binding.type)
        )
      )
    );
  }
  statements.push(
    f.createInterfaceDeclaration(undefined, program.tasksType, undefined, undefined, groups)
  );
  return statements;
}

function taskState(program: TsProgram): ts.Statement[] {
  const groups: ts.PropertyAssignment[] = [];
  const retire: ts.Statement[] = [];
  for (const task of program.ir.tasks) {
    const name = program.taskKeys.get(task.fn);
    if (name === undefined) continue;
    const plan = program.functions.get(task.fn)!;
    const body: ts.Statement[] = [];
    const effects = hasEffects(plan, true);
    const fields = prepareSegment(program, plan, effects, body);
    const view: ts.PropertyAssignment[] = [];
    if (plan.inputs) view.push(property('inputs', id('$inputs')));
    if (plan.writes) view.push(property('draft', id('$draft')));
    else if (plan.fields) view.push(property('fields', fields));
    if (effects) view.push(property('signals', id('$signals')));
    if (plan.tasks) view.push(property('tasks', id('$tasks')));
    body.push(f.createExpressionStatement(call(id('$body'), object(view))));
    const lease = id('$owner');
    body.push(...finishSegment(program, plan, effects, lease));
    const enter = call(id('$enter'), arrow([param('$body')], block(body)));
    const dispatch = call(
      program.use('dispatchAction'),
      lease,
      arrow(
        plan.inputs || observationsReadInputs(program, plan.writtenFields)
          ? [param('$inputs')]
          : [],
        enter
      )
    );
    const group = f.createNewExpression(
      program.use('OwnedTaskGroup'),
      [typeRef(plan.taskView!), program.data.type(plan.fn.binding.type)],
      [
        str(task.policy),
        arrow([param('$enter')], dispatch),
        ...(task.lifetime ? [f.createTrue()] : []),
      ]
    );
    groups.push(atSource(property(name, group), task.source));
    retire.push(f.createExpressionStatement(call(member(member(id('$tasks'), name), 'dispose'))));
  }
  const lifetime = firstState('$retireTasks', program, arrow([], block(retire)));
  return [
    firstState('$tasks', program, object(groups), typeRef(program.tasksType)),
    lifetime,
    f.createExpressionStatement(call(program.use('useTaskLifetime'), id('$retireTasks'))),
  ];
}

function retainedView(program: TsProgram, view: ts.Expression): ts.Statement[] {
  const members: ts.ObjectLiteralElementLike[] = focusMethod(program);
  const dependencies = [id('$owner')];
  let readsFields = false;
  let readsTasks = false;
  for (const { name, fn } of program.ir.projections) {
    const plan = program.functions.get(fn)!;
    const body: ts.Statement[] = [
      plan.inputs
        ? constDecl('$inputs', publishedInputs())
        : f.createExpressionStatement(publishedInputs()),
    ];
    if (plan.fields && program.written.size) body.push(constDecl('$fields', snapshot()));
    readsFields ||= plan.fields;
    body.push(
      f.createReturnStatement(
        invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')))
      )
    );
    members.push(f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body)));
  }
  for (const { name, fn } of program.ir.actions) {
    const plan = program.functions.get(fn)!;
    readsFields ||= plan.fields;
    readsTasks ||= dispatchNeedsTasks(program, plan);
    const params = publicParameters(program, plan.fn.params);
    const dispatch = dispatchCall(program, fn, argumentNames(params), id('$lease'));
    members.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        key(name),
        undefined,
        undefined,
        params,
        undefined,
        block([f.createReturnStatement(dispatch)])
      )
    );
  }
  if (readsFields) dependencies.push(fieldArgument(program));
  if (readsTasks && program.taskKeys.size) dependencies.push(id('$tasks'));
  const handleType = f.createUnionTypeNode([
    typeRef(program.handleType),
    f.createLiteralTypeNode(f.createNull()),
  ]);
  const handle = f.createCallExpression(program.use('useRef'), [handleType], [f.createNull()]);
  const frozen = call(member(id('Object'), 'freeze'), object(members));
  const once = f.createBinaryExpression(
    member(id('$handle'), 'current'),
    ts.SyntaxKind.QuestionQuestionEqualsToken,
    frozen
  );
  const make = arrow([], block([constDecl('$lease', id('$owner')), f.createReturnStatement(once)]));
  const args = [
    id('$owner'),
    id('$ref'),
    make,
    f.createArrayLiteralExpression(dependencies),
    view,
  ] as ts.Expression[];
  if (program.taskKeys.size) args.push(f.createTrue());
  const retained = call(program.use('useRetainedHandle'), ...args);
  return [constDecl('$handle', handle), f.createReturnStatement(retained)];
}

function nativeClick(program: TsProgram, { activate, disabled }: ElementView): ts.ArrowFunction {
  const body: ts.Statement[] = [constDecl('$lease', id('$owner'))];
  if (disabled !== undefined) {
    const plan = program.functions.get(disabled)!;
    if (plan.inputs) body.push(constDecl('$inputs', publishedInputs()));
    if (plan.fields && program.written.size) body.push(constDecl('$fields', snapshot()));
    const locked = invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')));
    body.push(f.createIfStatement(locked, f.createReturnStatement()));
  }
  body.push(
    f.createExpressionStatement(
      call(program.use('observeNativeAction'), dispatchCall(program, activate!, [], id('$lease')))
    )
  );
  return arrow([], block(body));
}

/** Print the view. The root ref owns native input registrations. */
export function output(
  program: TsProgram,
  view: ElementView,
  env: Environment,
  click = (element: ElementView) => nativeClick(program, element)
): ts.Expression {
  if (program.transparentSlot && view === program.ir.view) {
    return call(
      program.use('createElement'),
      program.use('Fragment'),
      f.createNull(),
      member(id('$props'), 'children')
    );
  }
  const attributes: ts.PropertyAssignment[] = [];
  if (view.kind === 'svg') attributes.push(...geometryAttributes(program, view, env));
  if (view.tag === 'button') attributes.push(property('type', str('button')));
  if (view.tag === 'native-control' && program.ir.nativeControl?.kind === 'file-picker')
    attributes.push(property('type', str('file')));
  for (const [name, value] of rootAttributes(program, view, env))
    attributes.push(property(name === 'tabindex' ? 'tabIndex' : name, value));
  const tokens = styleTokens(program, view, env);
  if (tokens) {
    attributes.push(property('className', call(member(tokens, 'join'), str(' '))));
  }
  if (view.disabled !== undefined)
    attributes.push(property('disabled', invoke(program.functions.get(view.disabled)!, [], env)));
  if (view.activate !== undefined && (view !== program.ir.view || !program.ir.traits?.trigger))
    attributes.push(property('onClick', click(view)));
  if (view === program.ir.view && needsInputView(program.ir))
    attributes.push(property('ref', id('$bindInputs')));
  if (view === program.ir.view && program.ir.projections.length) {
    const callback = program.fixed.length
      ? member(program.hostInputs(id('$inputs')), 'appearance')
      : appearanceInput(program);
    const projection = object(
      program.ir.projections.map(({ name, fn }) =>
        property(name, invoke(program.functions.get(fn)!, [], env))
      )
    );
    const appearance = f.createCallChain(
      callback,
      f.createToken(ts.SyntaxKind.QuestionDotToken),
      undefined,
      [call(member(id('Object'), 'freeze'), projection)]
    );
    attributes.push(property('style', appearance));
  }
  const renderGeometry = (child: Geometry): ts.Expression =>
    child.kind === 'svg'
      ? output(program, child, env, click)
      : geometryChoice(
          child,
          invoke(program.functions.get(child.selector)!, [], env),
          renderGeometry
        );
  const children = view.children.map((child) => {
    if (child.kind === 'slot') return member(id('$props'), 'children');
    if (child.kind === 'geometry-choice') return f.createSpreadElement(renderGeometry(child));
    if (child.kind === 'element' || child.kind === 'svg') return output(program, child, env, click);
    if (child.kind === 'text')
      return atViewSource(invoke(program.functions.get(child.value)!, [], env), child.source);
    const attributes = [property('key', invoke(program.functions.get(child.key)!, [], env))];
    const targetBody = [program.unit.ir, ...program.unit.ir.components].find(
      (body) => body.id === child.component
    )!;
    for (const prop of child.props) {
      const targetInput = targetBody.props.find((input) => input.name === prop.name);
      const value = invoke(program.functions.get(prop.fn)!, [], env);
      attributes.push(
        atSource(
          property(
            prop.name,
            targetInput?.options
              ? f.createAsExpression(
                  value,
                  f.createUnionTypeNode(
                    targetInput.options.map((option) => f.createLiteralTypeNode(str(option)))
                  )
                )
              : value
          ),
          prop.source
        )
      );
    }
    if (program.unit.windowRenderers.has(child.component))
      attributes.push(property('renderItem', rendererFor('react')));
    if (passesTrigger(program, child.component))
      attributes.push(property(TRIGGER_PARENT, localTrait('triggerRoute')));
    const linked = id(program.unit.bodies.get(child.component)!.component);
    return atViewSource(
      call(program.use('createElement'), linked, object(attributes)),
      child.source
    );
  });
  const element = f.createCallExpression(program.use('createElement'), undefined, [
    str(view.tag === 'native-control' ? nativeTag(program.ir.nativeControl!) : view.tag),
    attributes.length ? object(attributes) : f.createNull(),
    ...(view === program.ir.view &&
    (binding(program, 'presence') || binding(program, 'window') || binding(program, 'overlay'))
      ? [f.createSpreadElement(presentedChildren(program, env, children))]
      : children),
  ]);
  if (view === program.ir.view && binding(program, 'overlay')) {
    const target = f.createConditionalExpression(
      id('$portalOwner'),
      undefined,
      call(
        program.use('createPortal'),
        element,
        call(member(localTrait('overlay'), 'target'), id('$portalOwner'))
      ),
      undefined,
      f.createNull()
    );
    return atViewSource(
      call(
        program.use('createElement'),
        program.use('Fragment'),
        f.createNull(),
        call(
          program.use('createElement'),
          str('span'),
          object([
            property('ref', id('$setPortalOwner')),
            property('style', object([property('display', str('contents'))])),
          ])
        ),
        target
      ),
      view.source
    );
  }
  return atViewSource(element, view.source);
}

export function firstState(
  name: string,
  program: TsProgram,
  initializer: ts.Expression,
  type?: ts.TypeNode
): ts.VariableStatement {
  const first = f.createArrayBindingPattern([f.createBindingElement(undefined, undefined, name)]);
  return constDecl(
    first,
    f.createCallExpression(program.use('useState'), type ? [type] : undefined, [
      arrow([], initializer),
    ])
  );
}

/** Insertion cleanups run in registration order; end the view before releasing the owner lease. */
export function endViewBeforeRelease(program: TsProgram): ts.Statement {
  const end = arrow([], call(id('$bindInputs'), f.createNull()));
  return f.createExpressionStatement(
    call(
      program.use('useInsertionEffect'),
      arrow([], end),
      f.createArrayLiteralExpression([id('$bindInputs')])
    )
  );
}

export function observeReactInputs(
  program: TsProgram,
  inputs: ts.Expression,
  checked: ts.Expression,
  changed: ts.Expression
): ts.Statement[] {
  const deps = program.observation.inputDependencies.flatMap((dep) => {
    const context = program.contexts.get(dep);
    if (context) return [id(context.valueName)];
    const prop = program.props.get(dep)!;
    const value = member(checked, prop.name);
    const payload = program.data.presence(prop.type);
    if (!payload) return [value];
    const kind = member(value, 'kind');
    return payload === 'unit'
      ? [kind]
      : [
          kind,
          f.createConditionalExpression(
            f.createStrictEquality(kind, f.createStringLiteral('present')),
            undefined,
            member(value, 'value'),
            undefined,
            id('undefined')
          ),
        ];
  });
  return [
    f.createExpressionStatement(
      call(
        program.use('useInputPublication'),
        inputs,
        changed,
        f.createArrayLiteralExpression(deps)
      )
    ),
  ];
}

export function anatomyProvider(program: TsProgram, view: ts.Expression) {
  for (const c of claims(program))
    if (c.role === 'root')
      view = call(
        program.use('createElement'),
        member(id(c.channel), 'Provider'),
        object([property('value', member(localTrait(c.slot), 'domain'))]),
        view
      );
  return view;
}
export function reactTraitState(program: TsProgram): ts.Statement[] {
  const statements: ts.Statement[] = traitLocals(program).map(([name, value]) =>
    firstState(`$${name}`, program, value)
  );
  if (binding(program, 'overlay')) {
    const pair = f.createArrayBindingPattern(
      ['$portalOwner', '$setPortalOwner'].map((n) =>
        f.createBindingElement(undefined, undefined, n)
      )
    );
    statements.push(
      constDecl(
        pair,
        f.createCallExpression(
          program.use('useState'),
          [
            f.createUnionTypeNode([
              typeRef('HTMLElement'),
              f.createLiteralTypeNode(f.createNull()),
            ]),
          ],
          [f.createNull()]
        )
      )
    );
  }
  if (binding(program, 'window') || binding(program, 'presence')) {
    const pattern = f.createArrayBindingPattern([
      f.createOmittedExpression(),
      f.createBindingElement(undefined, undefined, '$refresh'),
    ]);
    statements.push(
      constDecl(
        pattern,
        call(
          program.use('useReducer'),
          arrow(
            [param('version', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
            f.createAdd(id('version'), f.createNumericLiteral(1))
          ),
          f.createNumericLiteral(0)
        )
      )
    );
  }
  for (const c of claims(program))
    if (c.role !== 'root') {
      statements.push(
        constDecl(c.injected, call(program.use('useContext'), id(c.channel))),
        f.createExpressionStatement(
          call(
            program.use('useLayoutEffect'),
            arrow([], call(member(localTrait(c.slot), 'bind'), id(c.injected))),
            f.createArrayLiteralExpression([id(c.injected)])
          )
        )
      );
    }
  if (program.ir.traits?.controlLabel) {
    const input = member(id('$props'), 'instanceAssociations');
    statements.push(
      f.createExpressionStatement(
        call(
          program.use('useLayoutEffect'),
          arrow([], call(member(localTrait('labelParticipant'), 'update'), input)),
          f.createArrayLiteralExpression([
            input,
            f.createPropertyAccessChain(
              input,
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              'controlLabel'
            ),
          ])
        )
      )
    );
  }
  if (program.ir.traits?.preferences) {
    const input = member(id('$props'), 'preferenceSource');
    statements.push(
      f.createExpressionStatement(
        call(
          program.use('useLayoutEffect'),
          arrow([], call(member(localTrait('preferences'), 'update'), input)),
          f.createArrayLiteralExpression([input])
        )
      )
    );
  }
  if (binding(program, 'material')) {
    const pref = member(id('$props'), 'preferenceSource');
    const provider = member(id('$props'), 'materialProvider');
    statements.push(
      f.createExpressionStatement(
        call(
          program.use('useLayoutEffect'),
          arrow([], call(member(localTrait('material'), 'update'), pref, provider)),
          f.createArrayLiteralExpression([pref, provider])
        )
      )
    );
  }
  return statements;
}

export function reactPresentation(program: TsProgram, env: Environment): ts.Statement[] {
  if (!program.ir.presentation) return [];
  const values = viewValues(program, env);
  const statements = [constDecl('$revision', renderRevision(program, env))];
  if (binding(program, 'window'))
    statements.push(constDecl('$windowRequest', member(localTrait('window'), 'request')));
  return [
    ...statements,
    f.createExpressionStatement(
      call(
        program.use('useInsertionEffect'),
        arrow([], block([f.createExpressionStatement(publishView(program, values))]))
      )
    ),
    f.createExpressionStatement(
      call(
        program.use('useLayoutEffect'),
        arrow(
          [],
          block(commitView(program, id('$revision'), id('$windowRequest'), rendererFor('react')))
        )
      )
    ),
  ];
}

export function component(program: TsProgram): ts.Statement[] {
  const { ir } = program;
  const statements = reactTraitState(program);
  const renderRoots = [
    ...program.viewBindings.filter((b) => b.role !== 'activate').map((b) => b.fn),
    ...ir.projections.map((p) => p.fn),
    ...ir.provides.map((p) => p.fn),
  ];
  if (program.contexts.size) {
    const read = new Set<string>();
    for (const fn of [...renderRoots, ...ir.fields.map((f) => f.init)]) {
      for (const dep of program.functions.get(fn)!.captures) read.add(dep);
    }
    for (const { binding, key, sourceName, valueName, snapshotKey } of program.contexts.values()) {
      const source = call(
        program.use('useRequiredContext'),
        id(key),
        origin(program.ir.name, binding)
      );
      statements.push(atSource(constDecl(sourceName, source), binding.source));
      const snapshot = call(program.use('useContextSnapshot'), id(sourceName));
      statements.push(
        snapshotKey || read.has(binding.id)
          ? constDecl(valueName, snapshot)
          : f.createExpressionStatement(snapshot)
      );
    }
  }
  let environment: Environment;
  const inputs = hasInputs(program) || program.contexts.size ? id('$inputs') : id('undefined');
  if (program.groupsInputs) {
    if (hasInputs(program)) {
      const candidate = program.fixed.length
        ? call(
            program.use('useFixedInputs'),
            id('$props'),
            ...(claims(program).length
              ? [
                  arrow(
                    [param('props', typeRef(program.propsType))],
                    call(
                      id(program.readInputs),
                      id('props'),
                      ...claims(program).map((c) => localTrait(c.slot))
                    )
                  ),
                ]
              : [id(program.readInputs)]),
            id(program.checkFixed)
          )
        : call(
            id(program.readInputs),
            id('$props'),
            ...claims(program).map((c) => localTrait(c.slot))
          );
      statements.push(constDecl(program.contexts.size ? '$checked' : '$inputs', candidate));
    }
    if (program.contexts.size) {
      const members = hasInputs(program) ? [property('host', id('$checked'))] : [];
      for (const { sourceName, valueName, snapshotKey } of program.contexts.values()) {
        members.push(property(sourceName, id(sourceName)));
        if (snapshotKey) members.push(property(snapshotKey, id(valueName)));
      }
      statements.push(constDecl('$inputs', object(members)));
    }
    if (needsInputView(ir)) {
      const live = fieldsAndProps(
        program,
        id('$inputs'),
        program.written.size ? snapshot() : id('$fields')
      );
      statements.push(
        firstState(
          '$bindInputs',
          program,
          inputView(
            program,
            live,
            (fn, args) => dispatchCall(program, fn, args, id('$owner')),
            call(member(id('$owner'), 'read')),
            (fn, scheduler) => dispatchCall(program, fn, [], id('$owner'), scheduler)
          )
        )
      );
    }
    if (ir.unmounted?.length || ir.traits?.focus || ir.traits?.preferences || ir.presentation)
      statements.push(endViewBeforeRelease(program));
    if (program.hasOwner)
      statements.push(
        constDecl(
          '$owner',
          call(
            program.use(
              program.hasHandle || program.taskKeys.size
                ? 'useRetainedInputs'
                : 'usePublishedInputs'
            ),
            inputs
          )
        )
      );
    environment = fieldsAndProps(program, inputs, id('$fields'), true);
  } else {
    const names = program.names.scope();
    const locals = new Map<string, string>();
    const reads = new Set<string>();
    for (const plan of program.functions.values())
      for (const capture of plan.captures) reads.add(capture);
    for (const binding of ir.props) {
      const checked = readProp(program, binding, id('$props'));
      if (reads.has(binding.id)) {
        const name = names.take(binding.name);
        locals.set(binding.id, name);
        statements.push(constDecl(name, checked));
      } else {
        statements.push(f.createExpressionStatement(checked));
      }
    }
    environment = {
      read(dep) {
        if (program.props.has(dep)) return id(locals.get(dep)!);
        const context = program.contexts.get(dep);
        return context ? id(context.valueName) : member(id('$fields'), program.fieldKeys.get(dep)!);
      },
    };
  }
  if (ir.fields.length) {
    const init = call(
      id(program.initFields),
      ...initializerInputs(program).map((binding) => environment.read(binding.id))
    );
    const readsFields = (fn: string) => program.functions.get(fn)!.fields;
    const renderReadsFields = renderRoots.some(readsFields);
    if (program.written.size) {
      statements.push(
        firstState(
          '$store',
          program,
          f.createNewExpression(program.use('FieldStore'), undefined, [init])
        )
      );
      if (renderReadsFields) {
        const storeSnapshot = member(id('$store'), 'snapshot');
        const fromStore = call(
          program.use('useSyncExternalStore'),
          member(id('$store'), 'subscribe'),
          storeSnapshot,
          storeSnapshot
        );
        statements.push(constDecl('$fields', fromStore));
      }
    } else if (
      renderReadsFields ||
      [...program.functions.values()].some((plan) => plan.fn.phase !== 'init' && plan.fields)
    ) {
      statements.push(firstState('$fields', program, init));
    } else {
      statements.push(f.createExpressionStatement(call(program.use('useState'), arrow([], init))));
    }
  }
  if (ir.presentation && program.written.size) {
    const live = fieldsAndProps(program, id('$inputs'), snapshot());
    const publish = arrow(
      [],
      block([
        ...(hasInputs(program) || program.contexts.size
          ? [constDecl('$inputs', call(member(id('$owner'), 'read')))]
          : []),
        f.createExpressionStatement(publishView(program, viewValues(program, live))),
      ])
    );
    statements.push(
      f.createExpressionStatement(
        call(
          program.use('useInsertionEffect'),
          arrow([], call(member(id('$store'), 'subscribe'), publish)),
          f.createArrayLiteralExpression([id('$store'), id('$owner')])
        )
      )
    );
  }
  statements.push(...reactPresentation(program, environment));
  if (program.taskKeys.size) statements.push(...taskState(program));
  if (program.observation.inputDependencies.length) {
    const lease = id('$owner');
    const fields = program.written.size ? snapshot() : id('$fields');
    const publish = (writes: readonly FieldWrite[]) => {
      if (!writes.length) return [];
      const next = object([
        f.createSpreadAssignment(snapshot()),
        ...writes.map(({ field, value }) => property(program.fieldKeys.get(field)!, value)),
      ]);
      return [
        f.createExpressionStatement(
          call(
            program.use('observeCallback'),
            call(
              program.use('finishAction'),
              lease,
              id('undefined'),
              id('$store'),
              next,
              id(program.sameFields)
            )
          )
        ),
      ];
    };
    const publisher = inputPublication(
      program,
      {
        dispatch: (fn) => dispatchCall(program, fn, [], lease),
        field: (binding) => member(fields, program.fieldKeys.get(binding)!),
        input: (binding, inputs) =>
          program.contexts.has(binding)
            ? fieldsAndProps(program, inputs!, fields).read(binding)
            : undefined,
        publish,
        write: (field, value) => publish([{ field, value }]),
      },
      lease
    );
    statements.push(...observeReactInputs(program, inputs, program.hostInputs(inputs), publisher));
  }
  if (ir.created.length) {
    const created = ir.created.map((fn) =>
      f.createExpressionStatement(
        call(program.use('observeNativeAction'), dispatchCall(program, fn, [], id('$owner')))
      )
    );
    statements.push(
      f.createExpressionStatement(
        call(program.use('useCreatedActions'), id('$owner'), arrow([], block(created)))
      )
    );
  }
  let view = output(program, ir.view, environment);
  if (ir.provides.length) {
    const live = fieldsAndProps(program, inputs, id('$fields'));
    const providers = ir.provides.map((provider) => {
      const channel = program.unit.keys.get(provider.key)!;
      const source = program.names.take(`provide_${channel.name}`);
      const projection = program.functions.get(provider.fn)!;
      const current = invoke(projection, [], live);
      const read =
        projection.fields && program.written.size
          ? arrow([], block([constDecl('$fields', snapshot()), f.createReturnStatement(current)]))
          : arrow([], current);
      const frame = call(
        program.use('useProvidedContext'),
        id(channel.name),
        invoke(projection, [], environment),
        read
      );
      statements.push(atSource(constDecl(source, frame), provider.source));
      return { key: id(channel.name), source: id(source) };
    });
    for (const provider of providers.reverse()) {
      view = call(
        program.use('createElement'),
        member(provider.key, 'Provider'),
        object([property('value', provider.source)]),
        view
      );
    }
  }
  if (ir.nativeControl)
    statements.push(
      f.createExpressionStatement(
        call(program.use('useLayoutEffect'), arrow([], updateNativeControl(program, environment)))
      )
    );
  view = anatomyProvider(program, view);
  if (program.hasHandle) statements.push(...retainedView(program, view));
  else if (program.taskKeys.size)
    statements.push(
      f.createReturnStatement(call(program.use('useRetainedView'), id('$owner'), view))
    );
  else statements.push(f.createReturnStatement(view));
  return declareComponent(program, statements);
}

/** Wrap a render body as the exported component with its public types. */
export function declareComponent(program: TsProgram, statements: ts.Statement[]): ts.Statement[] {
  const { ir } = program;
  let component: ts.Statement;
  if (program.hasHandle) {
    const render = f.createFunctionExpression(
      undefined,
      undefined,
      program.component,
      undefined,
      [param('$props'), param('$ref')],
      undefined,
      block(statements)
    );
    const forwarded = f.createCallExpression(
      program.use('forwardRef'),
      [typeRef(program.handleType), typeRef(program.propsType)],
      [render]
    );
    component = constDecl(program.component, forwarded);
  } else {
    component = declaration(
      program.component,
      [param('$props', typeRef(program.propsType))],
      undefined,
      statements
    );
  }
  const exports = [
    semanticExport(program.component, ir.name),
    semanticExport(program.propsType, `${ir.name}Props`, true),
  ];
  if (ir.projections.length)
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  if (program.hasHandle) exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  const declarations: ts.Statement[] = [atSource(component, ir.source)];
  if (program.component !== ir.name) {
    const displayName = f.createAssignment(
      member(id(program.component), 'displayName'),
      str(ir.name)
    );
    declarations.push(f.createExpressionStatement(displayName));
  }
  declarations.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return declarations;
}
