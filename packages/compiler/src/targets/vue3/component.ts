import ts from 'typescript';
import type { ElementView } from '../component-ir.ts';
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
  valueType,
} from '../react/ast.ts';
import { fieldsAndProps, hasEffects, invoke, type Environment } from './behavior.ts';
import { needsSnapshot } from './data.ts';
import { origin, type Vue3FunctionPlan, type Vue3Program } from './program.ts';
import { initializerInputs, publicParameters } from './surface.ts';

function snapshot(): ts.CallExpression {
  return call(member(id('$store'), 'snapshot'));
}
function publishedInputs(): ts.CallExpression {
  return call(member(id('$lease'), 'read'));
}
function fieldArgument(program: Vue3Program): ts.Identifier {
  return id(program.written.size ? '$store' : '$fields');
}
function argumentNames(params: ts.ParameterDeclaration[]): ts.Identifier[] {
  return params.map((p) => p.name as ts.Identifier);
}

function prepareSegment(
  program: Vue3Program,
  plan: Vue3FunctionPlan,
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

function finishSegment(
  program: Vue3Program,
  plan: Vue3FunctionPlan,
  effects: boolean,
  lease: ts.Expression
): ts.ReturnStatement {
  const args = [lease];
  if (effects || plan.writes) args.push(id(effects ? '$signals' : 'undefined'));
  if (plan.writes) args.push(id('$store'), member(id('$draft'), 'current'), id(program.sameFields));
  return f.createReturnStatement(call(program.use('finishAction'), ...args));
}

function dispatchCall(
  program: Vue3Program,
  fn: string,
  args: ts.Expression[],
  inputLease: ts.Expression
): ts.CallExpression {
  args.push(inputLease);
  const plan = program.functions.get(fn)!;
  if (plan.fields) args.push(fieldArgument(program));
  if (plan.tasks && program.taskKeys.size) args.push(id('$tasks'));
  return call(id(program.dispatchers.get(fn)!), ...args);
}

export function dispatchers(program: Vue3Program): ts.Statement[] {
  return Array.from(program.dispatchers, ([fn, name]) => {
    const plan = program.functions.get(fn)!;
    const params = publicParameters(program, plan.fn.params);
    const args = argumentNames(params);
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
    if (tasks) params.push(param('$tasks', typeRef(program.tasksType)));
    const fields = prepareSegment(program, plan, effects, body);
    const env = {
      ...fieldsAndProps(program, id('$inputs'), fields),
      draft: id('$draft'),
      signals: id('$signals'),
      ...(tasks && { tasks }),
    };
    body.push(f.createExpressionStatement(invoke(plan, args, env)));
    if (plan.writes || effects) body.push(finishSegment(program, plan, effects, id('$lease')));
    const action = arrow(plan.inputs ? [param('$inputs')] : [], block(body));
    const entry: ts.Statement[] = [];
    if (checks.length) {
      entry.push(f.createIfStatement(call(member(id('$lease'), 'active')), block(checks)));
    }
    entry.push(f.createReturnStatement(call(program.use('dispatchAction'), id('$lease'), action)));
    return atSource(
      declaration(name, params, program.useType('ActionDispatch'), entry),
      plan.fn.binding.source
    );
  });
}

export function taskViews(program: Vue3Program): ts.Statement[] {
  if (!program.taskKeys.size) return [];
  const statements: ts.Statement[] = [];
  const groups: ts.TypeElement[] = [];
  for (const [fn, name] of program.taskKeys) {
    const plan = program.functions.get(fn)!;
    const members: ts.TypeElement[] = [];
    if (plan.inputs) members.push(signature('inputs', typeRef(program.inputsType)));
    if (plan.writes) {
      members.push(signature('draft', program.useType('FieldDraft', typeRef(program.fieldsType))));
    } else if (plan.fields) {
      members.push(signature('fields', typeRef(program.fieldsType)));
    }
    if (hasEffects(plan, true)) {
      members.push(
        signature('signals', program.useType('SignalQueue', typeRef(program.inputsType)))
      );
    }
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

function nativeClick(program: Vue3Program, { activate, disabled }: ElementView): ts.ArrowFunction {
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

function output(program: Vue3Program, view: ElementView, env: Environment): ts.Expression {
  const attributes: ts.PropertyAssignment[] = [];
  if (view.tag === 'button') attributes.push(property('type', str('button')));
  if (view.style !== undefined) {
    const tokens = invoke(program.functions.get(view.style)!, [], env);
    attributes.push(property('class', call(member(tokens, 'join'), str(' '))));
  }
  if (view.disabled !== undefined) {
    attributes.push(property('disabled', invoke(program.functions.get(view.disabled)!, [], env)));
  }
  if (view.activate !== undefined) attributes.push(property('onClick', nativeClick(program, view)));
  if (view === program.ir.view && program.ir.projections.length) {
    const callback = member(program.hostInputs(id('$inputs')), 'appearance');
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
  const children = view.children.map((child) => {
    if (child.kind === 'element') return output(program, child, env);
    if (child.kind === 'text') {
      return atViewSource(invoke(program.functions.get(child.value)!, [], env), child.source);
    }
    const childAttrs = [property('key', invoke(program.functions.get(child.key)!, [], env))];
    for (const prop of child.props) {
      childAttrs.push(
        atSource(property(prop.name, invoke(program.functions.get(prop.fn)!, [], env)), prop.source)
      );
    }
    const linked = id(program.unit.bodies.get(child.component)!.component);
    return atViewSource(call(program.use('h'), linked, object(childAttrs)), child.source);
  });
  const attrsExpr = attributes.length ? object(attributes) : f.createNull();
  const hArgs: ts.Expression[] = [str(view.tag), attrsExpr];
  if (children.length) hArgs.push(f.createArrayLiteralExpression(children));
  return atViewSource(call(program.use('h'), ...hArgs), view.source);
}

function propOption(program: Vue3Program, typeNode: ts.TypeNode): ts.ObjectLiteralExpression {
  return object([
    property(
      'type',
      f.createAsExpression(
        f.createAsExpression(f.createNull(), f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
        program.useType('PropType', typeNode)
      )
    ),
    property('default', program.use('OMITTED_PROP')),
  ]);
}

export function component(program: Vue3Program): ts.Statement[] {
  const { ir } = program;

  // Vue 3 runtime props options (using OMITTED_PROP sentinel to avoid Boolean coercion)
  const propOptions: ts.PropertyAssignment[] = [];
  for (const p of ir.props) {
    const payload = program.data.presence(p.type);
    propOptions.push(property(p.name, propOption(program, program.data.type(payload ?? p.type))));
  }
  for (const signal of ir.signals) {
    const callback = f.createFunctionTypeNode(
      undefined,
      [param('value', program.data.type(signal.type))],
      valueType('unit')
    );
    propOptions.push(property(program.callbacks.get(signal.id)!, propOption(program, callback)));
  }
  if (ir.projections.length) {
    const appearance = f.createFunctionTypeNode(
      undefined,
      [param('projection', typeRef(program.projectionType))],
      program.useType('CSSProperties')
    );
    propOptions.push(property('appearance', propOption(program, appearance)));
  }

  // setup($rawProps, { expose })
  const setupBody: ts.Statement[] = [];
  const rawRecord = f.createAsExpression(
    f.createAsExpression(id('$rawProps'), f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
    typeRef(program.propsType)
  );

  // 1. Inject required contexts
  for (const { binding, key: channelName, sourceName } of program.contexts.values()) {
    const injected = f.createCallExpression(
      program.use('inject'),
      [
        f.createUnionTypeNode([
          program.useType('ContextValue', program.data.type(binding.type)),
          f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
        ]),
      ],
      [member(id(channelName), 'identity'), id('undefined')]
    );
    setupBody.push(
      atSource(
        constDecl(
          sourceName,
          call(program.use('requireInjectedContext'), injected, id(channelName), origin(binding))
        ),
        binding.source
      )
    );
  }

  // 2. Read initial inputs & establish PublishedInputs lease
  if (program.hasHostInputs) {
    const initChecked = call(id(program.readInputs), rawRecord);
    if (program.fixed.length) {
      setupBody.push(
        f.createVariableStatement(
          undefined,
          f.createVariableDeclarationList(
            [
              f.createVariableDeclaration(
                '$checked',
                undefined,
                typeRef(program.hostInputsType),
                initChecked
              ),
            ],
            ts.NodeFlags.Let
          )
        )
      );
    } else {
      setupBody.push(constDecl('$checked', initChecked));
    }
  }
  const buildInputsExpr = (hostExpr: ts.Expression): ts.Expression => {
    if (program.contexts.size) {
      const members: ts.PropertyAssignment[] = program.hasHostInputs
        ? [property('host', hostExpr)]
        : [];
      for (const { sourceName } of program.contexts.values()) {
        members.push(property(sourceName, id(sourceName)));
      }
      return object(members);
    }
    return program.hasHostInputs ? hostExpr : id('undefined');
  };
  setupBody.push(constDecl('$inputs', buildInputsExpr(id('$checked'))));
  setupBody.push(
    constDecl(
      '$owner',
      f.createNewExpression(program.use('PublishedInputs'), [typeRef(program.inputsType)], [])
    )
  );
  setupBody.push(f.createExpressionStatement(call(member(id('$owner'), 'publish'), id('$inputs'))));

  const setupEnv = fieldsAndProps(program, id('$inputs'), id('$fields'));
  const unsubsNeeded = program.written.size > 0 || program.contexts.size > 0;
  if (unsubsNeeded) {
    setupBody.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [
            f.createVariableDeclaration(
              '$unsubs',
              undefined,
              f.createArrayTypeNode(f.createFunctionTypeNode(undefined, [], valueType('unit'))),
              f.createArrayLiteralExpression([])
            ),
          ],
          ts.NodeFlags.Const
        )
      )
    );
  }

  // 3. Initialize fields + FieldStore
  if (ir.fields.length) {
    const initArgs = initializerInputs(program).map((binding) => setupEnv.read(binding.id));
    const initCall = call(id(program.initFields), ...initArgs);
    if (program.written.size) {
      setupBody.push(constDecl('$fields', initCall));
      setupBody.push(
        constDecl(
          '$store',
          f.createNewExpression(program.use('FieldStore'), undefined, [id('$fields')])
        )
      );
      setupBody.push(
        constDecl('$version', call(program.use('shallowRef'), f.createNumericLiteral(0)))
      );
    } else {
      setupBody.push(constDecl('$fields', initCall));
    }
  }

  // 4. Initialize OwnedTaskGroups
  if (program.taskKeys.size) {
    const groups: ts.PropertyAssignment[] = [];
    for (const task of ir.tasks) {
      const name = program.taskKeys.get(task.fn);
      if (name === undefined) continue;
      const plan = program.functions.get(task.fn)!;
      const body: ts.Statement[] = [];
      const effects = hasEffects(plan, true);
      const fieldsExpr = prepareSegment(program, plan, effects, body);
      const view: ts.PropertyAssignment[] = [];
      if (plan.inputs) view.push(property('inputs', id('$inputs')));
      if (plan.writes) view.push(property('draft', id('$draft')));
      else if (plan.fields) view.push(property('fields', fieldsExpr));
      if (effects) view.push(property('signals', id('$signals')));
      if (plan.tasks) view.push(property('tasks', id('$tasks')));
      body.push(f.createExpressionStatement(call(id('$body'), object(view))));
      body.push(finishSegment(program, plan, effects, id('$owner')));
      const enter = call(id('$enter'), arrow([param('$body')], block(body)));
      const dispatch = call(
        program.use('dispatchAction'),
        id('$owner'),
        arrow(plan.inputs ? [param('$inputs')] : [], enter)
      );
      const group = f.createNewExpression(
        program.use('OwnedTaskGroup'),
        [typeRef(plan.taskView!), program.data.type(plan.fn.binding.type)],
        [str(task.policy), arrow([param('$enter')], dispatch)]
      );
      groups.push(atSource(property(name, group), task.source));
    }
    setupBody.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [
            f.createVariableDeclaration(
              '$tasks',
              undefined,
              typeRef(program.tasksType),
              object(groups)
            ),
          ],
          ts.NodeFlags.Const
        )
      )
    );
  }

  // 5. Provide nominal Contexts
  for (const [index, provider] of ir.provides.entries()) {
    const channel = program.unit.keys.get(provider.key)!;
    const plan = program.functions.get(provider.fn)!;
    const initialVal = invoke(plan, [], setupEnv);
    const provideName = `$provide_${index}`;
    setupBody.push(
      atSource(
        constDecl(
          provideName,
          f.createNewExpression(program.use('ContextSource'), undefined, [
            initialVal,
            member(id(channel.name), 'same'),
          ])
        ),
        provider.source
      )
    );
    setupBody.push(
      f.createExpressionStatement(
        call(program.use('provide'), member(id(channel.name), 'identity'), id(provideName))
      )
    );
  }

  // Helper to update provided contexts when state/inputs/consumed contexts change
  if (ir.provides.length) {
    const updateBody: ts.Statement[] = [
      f.createIfStatement(
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          call(member(id('$owner'), 'active'))
        ),
        f.createReturnStatement()
      ),
    ];
    const providerPlans = ir.provides.map((p) => program.functions.get(p.fn)!);
    if (providerPlans.some((p) => p.inputs)) {
      updateBody.push(constDecl('$inputs', call(member(id('$owner'), 'read'))));
    }
    if (providerPlans.some((p) => p.fields) && program.written.size) {
      updateBody.push(constDecl('$fields', snapshot()));
    }
    const env = fieldsAndProps(program, id('$inputs'), id('$fields'));
    for (const [index, provider] of ir.provides.entries()) {
      const plan = program.functions.get(provider.fn)!;
      updateBody.push(
        f.createExpressionStatement(
          call(member(id(`$provide_${index}`), 'publish'), invoke(plan, [], env))
        )
      );
    }
    setupBody.push(declaration('$updateProviders', [], valueType('unit'), updateBody));
  }

  // Subscribe FieldStore & consumed Contexts
  if (program.written.size) {
    const onStoreChange: ts.Statement[] = [];
    if (ir.provides.length) {
      onStoreChange.push(f.createExpressionStatement(call(id('$updateProviders'))));
    }
    onStoreChange.push(
      f.createExpressionStatement(
        f.createPostfixUnaryExpression(member(id('$version'), 'value'), ts.SyntaxKind.PlusPlusToken)
      )
    );
    setupBody.push(
      f.createExpressionStatement(
        call(
          member(id('$unsubs'), 'push'),
          call(member(id('$store'), 'subscribe'), arrow([], block(onStoreChange)))
        )
      )
    );
  }
  if (program.contexts.size) {
    setupBody.push(
      constDecl('$ctxVersion', call(program.use('shallowRef'), f.createNumericLiteral(0)))
    );
    for (const { sourceName } of program.contexts.values()) {
      const onCtxChange: ts.Statement[] = [];
      if (ir.provides.length) {
        onCtxChange.push(f.createExpressionStatement(call(id('$updateProviders'))));
      }
      onCtxChange.push(
        f.createExpressionStatement(
          f.createPostfixUnaryExpression(
            member(id('$ctxVersion'), 'value'),
            ts.SyntaxKind.PlusPlusToken
          )
        )
      );
      setupBody.push(
        f.createExpressionStatement(
          call(
            member(id('$unsubs'), 'push'),
            call(member(id(sourceName), 'subscribe'), arrow([], block(onCtxChange)))
          )
        )
      );
    }
  }

  // 6. Expose handle (projections + actions)
  if (program.hasHandle) {
    const handleMembers: ts.ObjectLiteralElementLike[] = [];
    for (const { name, fn } of ir.projections) {
      const plan = program.functions.get(fn)!;
      const body: ts.Statement[] = [
        plan.inputs
          ? constDecl('$inputs', call(member(id('$owner'), 'read')))
          : f.createExpressionStatement(call(member(id('$owner'), 'read'))),
      ];
      if (plan.fields && program.written.size) body.push(constDecl('$fields', snapshot()));
      body.push(
        f.createReturnStatement(
          invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')))
        )
      );
      handleMembers.push(
        f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body))
      );
    }
    for (const { name, fn } of ir.actions) {
      const plan = program.functions.get(fn)!;
      const params = publicParameters(program, plan.fn.params);
      const dispatch = dispatchCall(program, fn, argumentNames(params), id('$owner'));
      handleMembers.push(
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
    setupBody.push(
      constDecl(
        '$handle',
        f.createAsExpression(
          call(member(id('Object'), 'freeze'), object(handleMembers)),
          typeRef(program.handleType)
        )
      )
    );
    setupBody.push(f.createExpressionStatement(call(id('expose'), id('$handle'))));
  }

  // 7. onMounted -> created actions
  if (ir.created.length) {
    const createdStmts = ir.created.map((fn) =>
      f.createExpressionStatement(
        call(program.use('observeNativeAction'), dispatchCall(program, fn, [], id('$owner')))
      )
    );
    setupBody.push(
      f.createExpressionStatement(call(program.use('onMounted'), arrow([], block(createdStmts))))
    );
  }

  // 8. onBeforeUnmount -> release lease, dispose tasks, unsub, dispose providers
  const unmountStmts: ts.Statement[] = [
    f.createExpressionStatement(call(member(id('$owner'), 'release'))),
  ];
  if (program.taskKeys.size) {
    for (const name of program.taskKeys.values()) {
      unmountStmts.push(
        f.createExpressionStatement(call(member(member(id('$tasks'), name), 'dispose')))
      );
    }
  }
  if (unsubsNeeded) {
    unmountStmts.push(
      f.createForOfStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration('$unsub')],
          ts.NodeFlags.Const
        ),
        id('$unsubs'),
        f.createExpressionStatement(call(id('$unsub')))
      )
    );
  }
  for (const index of ir.provides.keys()) {
    unmountStmts.push(
      f.createExpressionStatement(call(member(id(`$provide_${index}`), 'dispose')))
    );
  }
  setupBody.push(
    f.createExpressionStatement(
      call(program.use('onBeforeUnmount'), arrow([], block(unmountStmts)))
    )
  );

  // 9. Render function
  const renderBody: ts.Statement[] = [];
  if (program.written.size) {
    renderBody.push(
      f.createExpressionStatement(f.createVoidExpression(member(id('$version'), 'value')))
    );
  }
  if (program.contexts.size) {
    renderBody.push(
      f.createExpressionStatement(f.createVoidExpression(member(id('$ctxVersion'), 'value')))
    );
  }
  if (program.hasHostInputs) {
    renderBody.push(constDecl('$nextHost', call(id(program.readInputs), rawRecord)));
    if (program.fixed.length) {
      renderBody.push(
        f.createExpressionStatement(call(id(program.checkFixed), id('$checked'), id('$nextHost')))
      );
      renderBody.push(
        f.createExpressionStatement(f.createAssignment(id('$checked'), id('$nextHost')))
      );
    }
    renderBody.push(constDecl('$inputs', buildInputsExpr(id('$nextHost'))));
    renderBody.push(
      f.createExpressionStatement(call(member(id('$owner'), 'publish'), id('$inputs')))
    );
  } else {
    renderBody.push(constDecl('$inputs', call(member(id('$owner'), 'read'))));
  }
  if (ir.provides.length) {
    renderBody.push(f.createExpressionStatement(call(id('$updateProviders'))));
  }
  if (program.written.size) {
    renderBody.push(constDecl('$fields', snapshot()));
  }
  const renderEnv = fieldsAndProps(program, id('$inputs'), id('$fields'));
  renderBody.push(f.createReturnStatement(output(program, ir.view, renderEnv)));
  setupBody.push(f.createReturnStatement(arrow([], block(renderBody))));

  const setupParams: ts.ParameterDeclaration[] = [param('$rawProps')];
  if (program.hasHandle) {
    setupParams.push(
      f.createParameterDeclaration(
        undefined,
        undefined,
        f.createObjectBindingPattern([f.createBindingElement(undefined, undefined, 'expose')])
      )
    );
  }

  const componentDef = call(
    program.use('defineComponent'),
    object([
      property('name', str(ir.name)),
      property('props', object(propOptions)),
      f.createMethodDeclaration(
        undefined,
        undefined,
        'setup',
        undefined,
        undefined,
        setupParams,
        undefined,
        block(setupBody)
      ),
    ])
  );

  const exports = [
    semanticExport(program.component, ir.name),
    semanticExport(program.propsType, `${ir.name}Props`, true),
  ];
  if (ir.projections.length) {
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  }
  if (program.hasHandle) {
    exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  }
  return [
    atSource(constDecl(program.component, componentDef), ir.source),
    f.createExportDeclaration(undefined, false, f.createNamedExports(exports)),
  ];
}
