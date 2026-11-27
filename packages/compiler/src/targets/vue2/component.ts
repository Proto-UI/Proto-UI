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
import { origin, type Vue2FunctionPlan, type Vue2Program } from './program.ts';
import { initializerInputs, publicParameters } from './surface.ts';

function snapshot(storeExpr: ts.Expression): ts.CallExpression {
  return call(member(storeExpr, 'snapshot'));
}
function publishedInputs(leaseExpr: ts.Expression): ts.CallExpression {
  return call(member(leaseExpr, 'read'));
}
function argumentNames(params: ts.ParameterDeclaration[]): ts.Identifier[] {
  return params.map((p) => p.name as ts.Identifier);
}

function prepareSegment(
  program: Vue2Program,
  plan: Vue2FunctionPlan,
  effects: boolean,
  statements: ts.Statement[],
  storeExpr: ts.Expression = id('$store'),
  fieldsExpr: ts.Expression = id('$fields')
): ts.Expression {
  let fields: ts.Expression = fieldsExpr;
  if (plan.fields && program.written.size) {
    if (plan.writes) {
      statements.push(
        constDecl(
          '$draft',
          f.createNewExpression(program.use('FieldDraft'), undefined, [snapshot(storeExpr)])
        )
      );
      fields = member(id('$draft'), 'current');
    } else {
      fields = snapshot(storeExpr);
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
  program: Vue2Program,
  plan: Vue2FunctionPlan,
  effects: boolean,
  lease: ts.Expression,
  storeExpr: ts.Expression = id('$store')
): ts.ReturnStatement {
  const args = [lease];
  if (effects || plan.writes) args.push(id(effects ? '$signals' : 'undefined'));
  if (plan.writes) args.push(storeExpr, member(id('$draft'), 'current'), id(program.sameFields));
  return f.createReturnStatement(call(program.use('finishAction'), ...args));
}

function dispatchCall(
  program: Vue2Program,
  fn: string,
  args: ts.Expression[],
  inputLease: ts.Expression,
  storeOrFields: ts.Expression,
  tasksExpr: ts.Expression
): ts.CallExpression {
  args.push(inputLease);
  const plan = program.functions.get(fn)!;
  if (plan.fields) args.push(storeOrFields);
  if (plan.tasks && program.taskKeys.size) args.push(tasksExpr);
  return call(id(program.dispatchers.get(fn)!), ...args);
}

export function dispatchers(program: Vue2Program): ts.Statement[] {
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

export function taskViews(program: Vue2Program): ts.Statement[] {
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

function nativeClick(program: Vue2Program, { activate, disabled }: ElementView): ts.ArrowFunction {
  const stateRef = id('$state');
  const leaseExpr = member(stateRef, 'owner');
  const fieldExpr = member(stateRef, program.written.size ? 'store' : 'fields');
  const tasksExpr = member(stateRef, 'tasks');
  const body: ts.Statement[] = [];
  if (disabled !== undefined) {
    const plan = program.functions.get(disabled)!;
    if (plan.inputs) body.push(constDecl('$inputs', publishedInputs(leaseExpr)));
    if (plan.fields) {
      body.push(constDecl('$fields', program.written.size ? snapshot(fieldExpr) : fieldExpr));
    }
    const locked = invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')));
    body.push(f.createIfStatement(locked, f.createReturnStatement()));
  }
  body.push(
    f.createExpressionStatement(
      call(
        program.use('observeNativeAction'),
        dispatchCall(program, activate!, [], leaseExpr, fieldExpr, tasksExpr)
      )
    )
  );
  return arrow([], block(body));
}

function output(program: Vue2Program, view: ElementView, env: Environment): ts.Expression {
  const dataProps: ts.PropertyAssignment[] = [];
  const attrs: ts.PropertyAssignment[] = [];
  if (view.tag === 'button') attrs.push(property('type', str('button')));
  if (view.disabled !== undefined) {
    attrs.push(property('disabled', invoke(program.functions.get(view.disabled)!, [], env)));
  }
  if (attrs.length) dataProps.push(property('attrs', object(attrs)));
  if (view.style !== undefined) {
    const tokens = invoke(program.functions.get(view.style)!, [], env);
    dataProps.push(property('class', call(member(tokens, 'join'), str(' '))));
  }
  if (view.activate !== undefined) {
    dataProps.push(property('on', object([property('click', nativeClick(program, view))])));
  }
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
    dataProps.push(property('style', appearance));
  }
  const children = view.children.map((child) => {
    if (child.kind === 'element') return output(program, child, env);
    if (child.kind === 'text') {
      return atViewSource(invoke(program.functions.get(child.value)!, [], env), child.source);
    }
    const childProps = child.props.map((p) =>
      atSource(property(p.name, invoke(program.functions.get(p.fn)!, [], env)), p.source)
    );
    const childData = object([
      property('key', invoke(program.functions.get(child.key)!, [], env)),
      property('props', object(childProps)),
    ]);
    const linked = id(program.unit.bodies.get(child.component)!.component);
    return atViewSource(call(id('$h'), linked, childData), child.source);
  });
  const dataExpr = object(dataProps);
  const hArgs: ts.Expression[] = [str(view.tag), dataExpr];
  if (children.length) hArgs.push(f.createArrayLiteralExpression(children));
  return atViewSource(call(id('$h'), ...hArgs), view.source);
}

export function component(program: Vue2Program): ts.Statement[] {
  const { ir } = program;
  const statements: ts.Statement[] = [];
  const unsubsNeeded = program.written.size > 0 || program.contexts.size > 0;

  // Internal non-reactive instance state interface + WeakMap
  const stateMembers: ts.TypeElement[] = [
    signature('owner', program.useType('PublishedInputs', typeRef(program.inputsType))),
  ];
  if (program.fixed.length) {
    stateMembers.push(
      f.createPropertySignature(undefined, 'checked', undefined, typeRef(program.hostInputsType))
    );
  }
  if (ir.fields.length) {
    if (program.written.size) {
      stateMembers.push(
        signature('store', program.useType('FieldStore', typeRef(program.fieldsType)))
      );
    } else {
      stateMembers.push(signature('fields', typeRef(program.fieldsType)));
    }
  }
  if (program.taskKeys.size) {
    stateMembers.push(signature('tasks', typeRef(program.tasksType)));
  }
  for (const [index, provider] of ir.provides.entries()) {
    const channel = program.unit.keys.get(provider.key)!;
    stateMembers.push(
      signature(
        `provide_${index}`,
        program.useType('ProvidedContext', program.data.type(channel.key.binding.type))
      )
    );
  }
  if (unsubsNeeded) {
    stateMembers.push(
      signature(
        'unsubs',
        f.createArrayTypeNode(f.createFunctionTypeNode(undefined, [], valueType('unit')))
      )
    );
  }
  if (ir.provides.length) {
    stateMembers.push(
      signature('updateProviders', f.createFunctionTypeNode(undefined, [], valueType('unit')))
    );
  }
  statements.push(
    f.createInterfaceDeclaration(
      undefined,
      program.stateTypeName,
      undefined,
      undefined,
      stateMembers
    )
  );
  statements.push(
    constDecl(
      program.stateMapName,
      f.createNewExpression(id('WeakMap'), [typeRef('object'), typeRef(program.stateTypeName)], [])
    )
  );

  // Vue 2 runtime props options
  const propOptions: ts.PropertyAssignment[] = [];
  const defaultOmitted = object([property('default', arrow([], program.use('OMITTED_PROP')))]);
  for (const p of ir.props) propOptions.push(property(p.name, defaultOmitted));
  for (const cb of program.callbacks.values()) propOptions.push(property(cb, defaultOmitted));
  if (ir.projections.length) propOptions.push(property('appearance', defaultOmitted));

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

  // created()
  const createdBody: ts.Statement[] = [
    constDecl(
      '$vm',
      f.createAsExpression(
        f.createAsExpression(f.createThis(), f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
        f.createTypeLiteralNode([
          f.createPropertySignature(undefined, 'puiVersion', undefined, valueType('number')),
          signature('$props', typeRef(program.propsType)),
          signature(
            '$parent',
            f.createUnionTypeNode([
              typeRef('object'),
              f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
            ])
          ),
        ])
      )
    ),
  ];
  for (const { binding, key: channelName, sourceName } of program.contexts.values()) {
    createdBody.push(
      atSource(
        constDecl(
          sourceName,
          call(program.use('resolveRequiredContext'), id('$vm'), id(channelName), origin(binding))
        ),
        binding.source
      )
    );
  }
  if (program.hasHostInputs) {
    createdBody.push(
      constDecl('$checked', call(id(program.readInputs), member(id('$vm'), '$props')))
    );
  }
  createdBody.push(constDecl('$inputs', buildInputsExpr(id('$checked'))));
  createdBody.push(
    constDecl(
      '$owner',
      f.createNewExpression(program.use('PublishedInputs'), [typeRef(program.inputsType)], [])
    )
  );
  createdBody.push(
    f.createExpressionStatement(call(member(id('$owner'), 'publish'), id('$inputs')))
  );

  const createdEnv = fieldsAndProps(program, id('$inputs'), id('$fields'));
  if (unsubsNeeded) {
    createdBody.push(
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
  if (ir.fields.length) {
    const initArgs = initializerInputs(program).map((binding) => createdEnv.read(binding.id));
    const initCall = call(id(program.initFields), ...initArgs);
    createdBody.push(constDecl('$fields', initCall));
    if (program.written.size) {
      createdBody.push(
        constDecl(
          '$store',
          f.createNewExpression(program.use('FieldStore'), undefined, [id('$fields')])
        )
      );
    }
  }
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
    createdBody.push(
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

  for (const [index, provider] of ir.provides.entries()) {
    const channel = program.unit.keys.get(provider.key)!;
    const plan = program.functions.get(provider.fn)!;
    createdBody.push(
      atSource(
        constDecl(
          `$provide_${index}`,
          call(
            program.use('registerProvidedContext'),
            id('$vm'),
            member(id(channel.name), 'identity'),
            invoke(plan, [], createdEnv),
            member(id(channel.name), 'same')
          )
        ),
        provider.source
      )
    );
  }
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
      updateBody.push(constDecl('$inputs', publishedInputs(id('$owner'))));
    }
    if (providerPlans.some((p) => p.fields) && program.written.size) {
      updateBody.push(constDecl('$fields', snapshot(id('$store'))));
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
    createdBody.push(declaration('$updateProviders', [], valueType('unit'), updateBody));
  }

  if (program.written.size) {
    const onStoreChange: ts.Statement[] = [];
    if (ir.provides.length) {
      onStoreChange.push(f.createExpressionStatement(call(id('$updateProviders'))));
    }
    onStoreChange.push(
      f.createExpressionStatement(
        f.createPostfixUnaryExpression(member(id('$vm'), 'puiVersion'), ts.SyntaxKind.PlusPlusToken)
      )
    );
    createdBody.push(
      f.createExpressionStatement(
        call(
          member(id('$unsubs'), 'push'),
          call(member(id('$store'), 'subscribe'), arrow([], block(onStoreChange)))
        )
      )
    );
  }
  for (const { sourceName } of program.contexts.values()) {
    const onCtxChange: ts.Statement[] = [];
    if (ir.provides.length) {
      onCtxChange.push(f.createExpressionStatement(call(id('$updateProviders'))));
    }
    onCtxChange.push(
      f.createExpressionStatement(
        f.createPostfixUnaryExpression(member(id('$vm'), 'puiVersion'), ts.SyntaxKind.PlusPlusToken)
      )
    );
    createdBody.push(
      f.createExpressionStatement(
        call(
          member(id('$unsubs'), 'push'),
          call(member(id(sourceName), 'subscribe'), arrow([], block(onCtxChange)))
        )
      )
    );
  }

  const stateInit: ts.PropertyAssignment[] = [property('owner', id('$owner'))];
  if (program.fixed.length) stateInit.push(property('checked', id('$checked')));
  if (ir.fields.length) {
    stateInit.push(
      property(
        program.written.size ? 'store' : 'fields',
        id(program.written.size ? '$store' : '$fields')
      )
    );
  }
  if (program.taskKeys.size) stateInit.push(property('tasks', id('$tasks')));
  for (const index of ir.provides.keys())
    stateInit.push(property(`provide_${index}`, id(`$provide_${index}`)));
  if (unsubsNeeded) stateInit.push(property('unsubs', id('$unsubs')));
  if (ir.provides.length) stateInit.push(property('updateProviders', id('$updateProviders')));
  createdBody.push(
    f.createExpressionStatement(
      call(member(id(program.stateMapName), 'set'), id('$vm'), object(stateInit))
    )
  );

  // Attach live projection getters on the Vue 2 instance
  for (const { name, fn } of ir.projections) {
    const plan = program.functions.get(fn)!;
    const getterBody: ts.Statement[] = [
      plan.inputs
        ? constDecl('$inputs', publishedInputs(id('$owner')))
        : f.createExpressionStatement(publishedInputs(id('$owner'))),
    ];
    if (plan.fields && program.written.size)
      getterBody.push(constDecl('$fields', snapshot(id('$store'))));
    getterBody.push(
      f.createReturnStatement(
        invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')))
      )
    );
    createdBody.push(
      f.createExpressionStatement(
        call(
          member(id('Object'), 'defineProperty'),
          id('$vm'),
          str(name),
          object([
            property('enumerable', f.createTrue()),
            property('configurable', f.createTrue()),
            f.createMethodDeclaration(
              undefined,
              undefined,
              'get',
              undefined,
              undefined,
              [],
              undefined,
              block(getterBody)
            ),
          ])
        )
      )
    );
  }

  // mounted()
  const mountedBody: ts.Statement[] = [];
  if (ir.created.length) {
    mountedBody.push(
      constDecl(
        '$state',
        f.createNonNullExpression(call(member(id(program.stateMapName), 'get'), f.createThis()))
      )
    );
    for (const fn of ir.created) {
      mountedBody.push(
        f.createExpressionStatement(
          call(
            program.use('observeNativeAction'),
            dispatchCall(
              program,
              fn,
              [],
              member(id('$state'), 'owner'),
              member(id('$state'), program.written.size ? 'store' : 'fields'),
              member(id('$state'), 'tasks')
            )
          )
        )
      );
    }
  }

  // beforeDestroy()
  const destroyBody: ts.Statement[] = [
    constDecl('$state', call(member(id(program.stateMapName), 'get'), f.createThis())),
    f.createIfStatement(
      f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, id('$state')),
      f.createReturnStatement()
    ),
    f.createExpressionStatement(call(member(member(id('$state'), 'owner'), 'release'))),
  ];
  if (program.taskKeys.size) {
    for (const name of program.taskKeys.values()) {
      destroyBody.push(
        f.createExpressionStatement(
          call(member(member(member(id('$state'), 'tasks'), name), 'dispose'))
        )
      );
    }
  }
  if (unsubsNeeded) {
    destroyBody.push(
      f.createForOfStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration('$unsub')],
          ts.NodeFlags.Const
        ),
        member(id('$state'), 'unsubs'),
        f.createExpressionStatement(call(id('$unsub')))
      )
    );
  }
  for (const index of ir.provides.keys()) {
    destroyBody.push(
      f.createExpressionStatement(call(member(member(id('$state'), `provide_${index}`), 'dispose')))
    );
  }

  // methods: action handlers
  const methodMembers: ts.ObjectLiteralElementLike[] = [];
  for (const { name, fn } of ir.actions) {
    const plan = program.functions.get(fn)!;
    const params = publicParameters(program, plan.fn.params);
    const body: ts.Statement[] = [
      constDecl(
        '$state',
        f.createNonNullExpression(call(member(id(program.stateMapName), 'get'), f.createThis()))
      ),
      f.createReturnStatement(
        dispatchCall(
          program,
          fn,
          argumentNames(params),
          member(id('$state'), 'owner'),
          member(id('$state'), program.written.size ? 'store' : 'fields'),
          member(id('$state'), 'tasks')
        )
      ),
    ];
    methodMembers.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        key(name),
        undefined,
        undefined,
        params,
        program.useType('ActionDispatch'),
        block(body)
      )
    );
  }

  // render($h: CreateElement): VNode
  const renderBody: ts.Statement[] = [
    constDecl(
      '$vm',
      f.createAsExpression(
        f.createAsExpression(f.createThis(), f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
        f.createTypeLiteralNode([
          signature('puiVersion', valueType('number')),
          signature('$props', typeRef(program.propsType)),
        ])
      )
    ),
    f.createExpressionStatement(f.createVoidExpression(member(id('$vm'), 'puiVersion'))),
    constDecl(
      '$state',
      f.createNonNullExpression(call(member(id(program.stateMapName), 'get'), f.createThis()))
    ),
  ];
  if (program.hasHostInputs) {
    renderBody.push(
      constDecl('$nextHost', call(id(program.readInputs), member(id('$vm'), '$props')))
    );
    if (program.fixed.length) {
      renderBody.push(
        f.createExpressionStatement(
          call(id(program.checkFixed), member(id('$state'), 'checked'), id('$nextHost'))
        )
      );
      renderBody.push(
        f.createExpressionStatement(
          f.createAssignment(member(id('$state'), 'checked'), id('$nextHost'))
        )
      );
    }
    if (program.contexts.size) {
      renderBody.push(constDecl('$before', publishedInputs(member(id('$state'), 'owner'))));
      const members: ts.PropertyAssignment[] = [property('host', id('$nextHost'))];
      for (const { sourceName } of program.contexts.values()) {
        members.push(property(sourceName, member(id('$before'), sourceName)));
      }
      renderBody.push(constDecl('$inputs', object(members)));
    } else {
      renderBody.push(constDecl('$inputs', id('$nextHost')));
    }
    renderBody.push(
      f.createExpressionStatement(
        call(member(member(id('$state'), 'owner'), 'publish'), id('$inputs'))
      )
    );
  } else {
    renderBody.push(constDecl('$inputs', publishedInputs(member(id('$state'), 'owner'))));
  }
  if (ir.provides.length) {
    renderBody.push(f.createExpressionStatement(call(member(id('$state'), 'updateProviders'))));
  }
  if (ir.fields.length) {
    renderBody.push(
      constDecl(
        '$fields',
        program.written.size
          ? snapshot(member(id('$state'), 'store'))
          : member(id('$state'), 'fields')
      )
    );
  }
  const renderEnv = fieldsAndProps(program, id('$inputs'), id('$fields'));
  renderBody.push(f.createReturnStatement(output(program, ir.view, renderEnv)));

  const optionsProps: ts.ObjectLiteralElementLike[] = [
    property('name', str(ir.name)),
    property('props', object(propOptions)),
    f.createMethodDeclaration(
      undefined,
      undefined,
      'data',
      undefined,
      undefined,
      [],
      undefined,
      block([f.createReturnStatement(object([property('puiVersion', f.createNumericLiteral(0))]))])
    ),
    f.createMethodDeclaration(
      undefined,
      undefined,
      'created',
      undefined,
      undefined,
      [],
      valueType('unit'),
      block(createdBody)
    ),
  ];
  if (ir.created.length) {
    optionsProps.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        'mounted',
        undefined,
        undefined,
        [],
        valueType('unit'),
        block(mountedBody)
      )
    );
  }
  optionsProps.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'beforeDestroy',
      undefined,
      undefined,
      [],
      valueType('unit'),
      block(destroyBody)
    )
  );
  if (methodMembers.length) optionsProps.push(property('methods', object(methodMembers)));
  optionsProps.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'render',
      undefined,
      undefined,
      [param('$h', typeRef('CreateElement'))],
      typeRef('VNode'),
      block(renderBody)
    )
  );

  const componentDef = call(member(id('Vue'), 'extend'), object(optionsProps));
  statements.push(atSource(constDecl(program.component, componentDef), ir.source));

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
  statements.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return statements;
}
