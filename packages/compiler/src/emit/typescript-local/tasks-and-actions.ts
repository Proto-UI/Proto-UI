/** Owned tasks, segment publishing, projections, public actions, and imperative handle commands. */
import ts from 'typescript';
import { lookupDataType } from '../../ir.ts';
import { affectedObservers } from '../../middle.ts';
import { reject } from '../../targets/validate.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  plainNode,
  property,
  propertyName,
  readonlyField,
  withOrigin,
} from '../typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsTaskCall,
  tsVariable as variable,
  type TsCommit,
  type TsDelivery,
} from '../typescript-flow.ts';
import { SCALAR_READ } from '../typescript-input.ts';
import { invokeBehavior, lowerBodyStatements } from './expressions.ts';
import { announceProviderChanges, observeChanges } from './state-and-observers.ts';
import {
  arrow,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
} from './types.ts';

export type PublishSegmentFn = (values: Environment) => NonNullable<TsCommit['publish']>;

export function createPublishSegment(
  ctx: LowerBodyContext,
  syncNativeControl: (keys: readonly string[]) => readonly ts.Statement[],
  viewPublisher: ts.Identifier | undefined,
  publishRoot: () => ts.Statement[]
): PublishSegmentFn {
  const { ir, info, live, acceptedContexts, publish } = ctx;
  const owner = ctx.publicOwner!.expression;

  // Capture live values, never the segment draft. Reserve every changed observer
  // after the entire field group is visible and before effect delivery can reenter.
  return (values: Environment): NonNullable<TsCommit['publish']> =>
    (keys, scope) => {
      const synced = syncNativeControl(keys);
      const provided = announceProviderChanges(ctx, keys, scope);
      const observed = affectedObservers(info.observers, keys);
      const commit = [
        ...publish(keys, values),
        ...synced,
        ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
        ...publishRoot(),
        ...provided.notify(keys),
      ];
      if (!observed.length) return [...provided.capture, ...commit];
      const reads = observed.some(({ watched }) =>
        watched.some((key) => info.behaviors.get(key)!.readsInputs)
      );
      if (!reads)
        return [...provided.capture, ...observeChanges(ctx, observed, live, live, commit, scope)];
      // A watched value that mixes a committed field with inputs reads the
      // owner's accepted record, never a render capture.
      const inputs = id(scope.take('$accepted'));
      const environment = new Map(live);
      for (const input of ir.props) environment.set(input.id, member(inputs, input.name));
      for (const [key, value] of acceptedContexts) environment.set(key, value(inputs));
      return [
        ...provided.capture,
        variable(inputs.text, call(member(owner, 'read'))),
        ...observeChanges(ctx, observed, environment, environment, commit, scope),
      ];
    };
}

export function emitOwnedTasks(
  ctx: LowerBodyContext,
  publishSegment: PublishSegmentFn
): TsDelivery {
  const {
    ir,
    info,
    host,
    names,
    imports,
    externs,
    typeOf,
    actions,
    functions,
    fnNames,
    fields,
    signals,
    current,
    readsListener,
    contexts,
    live,
    accepted,
    declarations,
    body,
    viewGroups,
    retire,
    signal,
    focusTarget,
    focusRovingProvider,
  } = ctx;
  const owner = ctx.publicOwner!.expression;
  const snapshot = accepted;

  const taskSupport = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/owned-tasks', name, name, typeOnly));
  const groups = new Map(
    ir.tasks.map(({ fn }) => [fn, id(names.take(`$${functions.get(fn)!.binding.name}Tasks`))])
  );
  const delivery: TsDelivery = {
    owner,
    support: actions,
    ...(readsListener && { input: param(current) }),
    signal: (target, value) => signals.get(target)!(value),
    task: (kind, target, args, scope) =>
      tsTaskCall(
        groups.get(target)!,
        scope,
        kind === 'start'
          ? { run: id(fnNames.get(target)!), args, observe: taskSupport('observeNativeTask') }
          : undefined
      ),
    ...(focusRovingProvider || focusTarget
      ? {
          capability: (cap: string, op: string | undefined, args: readonly ts.Expression[]) => {
            if (cap === 'focusRoving' && op && focusRovingProvider) {
              return call(member(focusRovingProvider, op), args);
            }
            if (cap === 'focus' && op === 'focusSelf' && focusTarget) {
              return call(member(focusTarget, 'focusSelf'), args);
            }
            reject('host-lowering', ir.source, `Cannot deliver ${cap}.${op ?? ''}.`);
          },
        }
      : {}),
  };

  for (const task of ir.tasks) {
    const fn = functions.get(task.fn)!,
      facts = info.behaviors.get(task.fn)!,
      plan = facts.task!,
      group = groups.get(task.fn)!,
      typeName = names.take(`${fn.binding.name}View`),
      viewType = f.createTypeReferenceNode(typeName),
      types = [viewType, typeOf(fn.binding.type)],
      controlType = f.createTypeReferenceNode(taskSupport('TaskControl', true), types),
      exitType = f.createTypeReferenceNode(taskSupport('TaskExit', true), types),
      enter = names.take('$enter'),
      run = names.take('$body'),
      view = names.take('$view'),
      control = names.take('$task'),
      scope = names.scope(),
      locals = new Map<string, string>(),
      environment: Environment = new Map(),
      members: ts.TypeElement[] = [],
      initial: ts.PropertyAssignment[] = [];
    // Each entry receives a fresh draft. Lexical parameters and captured operands
    // survive suspension; state and input reads use the accepted segment snapshot.
    const slot = (key: string, type: ts.TypeNode, value: ts.Expression) => {
      members.push(f.createPropertySignature(undefined, propertyName(key), undefined, type));
      initial.push(property(key, value));
      return member(id(view), key);
    };
    for (const [key, { field }] of fields)
      if (facts.reads.has(key) || facts.writes.has(key))
        environment.set(key, slot(key, typeOf(field.binding.type), live.get(key)!));
    if (facts.readsInputs)
      for (const input of [...ir.props, ...contexts])
        if (facts.reads.has(input.id))
          environment.set(input.id, slot(input.id, typeOf(input.type), snapshot.get(input.id)!));
    let output: ts.Expression | undefined;
    if (facts.execution.effects) {
      let key = '$outcome';
      while (environment.has(key)) key += '_';
      output = slot(
        key,
        f.createTypeReferenceNode(actions('ActionResult', true)),
        actions('committed')
      );
    }
    declarations.push(
      f.createTypeAliasDeclaration(undefined, typeName, undefined, f.createTypeLiteralNode(members))
    );
    const params = [param(view, viewType), param(control, controlType)];
    const args = fn.params.map((binding) => {
      const name = scope.take(binding.name);
      locals.set(binding.id, name);
      return param(name, typeOf(binding.type));
    });
    const taskBody = lowerBodyStatements(
      ctx,
      fn.body,
      environment,
      locals,
      scope,
      new Map(),
      (failure) => [
        f.createThrowStatement(
          f.createNewExpression(actions('ActionFailure'), undefined, [
            f.createStringLiteral(failure.reason),
            plainNode(failure.source),
          ])
        ),
      ],
      {
        set(target, value) {
          return [exprStmt(f.createAssignment(environment.get(target)!, value))];
        },
        commit: {
          delivery,
          result: { outcome: output },
          publish: publishSegment(environment),
        },
        task: {
          plan,
          view,
          control,
          joinSignature: () => ({ parameters: params, type: exitType }),
          command: externs.command(),
        },
      }
    );
    body.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(task.fn)!,
          undefined,
          [...params, ...args],
          exitType,
          block(taskBody)
        ),
        fn.binding.source,
        fn.binding.name
      )
    );
    const commitSegment = functionArrow(
      [param(run)],
      block([
        variable(view, f.createObjectLiteralExpression(initial, true), viewType),
        exprStmt(call(id(run), [id(view)])),
        f.createReturnStatement(output ?? call(actions('finishAction'), [owner])),
      ])
    );
    const dispatch = functionArrow(
      [param(enter)],
      call(actions('dispatchAction'), [
        owner,
        functionArrow(facts.readsInputs ? [param(current)] : [], call(id(enter), [commitSegment])),
      ])
    );
    const viewOwned = task.lifetime === 'view';
    body.push(
      host.stable(
        group.text,
        f.createNewExpression(taskSupport('OwnedTaskGroup'), types, [
          f.createStringLiteral(task.policy),
          dispatch,
          ...(viewOwned ? [f.createTrue()] : []),
        ])
      )
    );
    if (viewOwned) viewGroups.push(exprStmt(call(member(group, 'bindView'), [id(signal)])));
    retire.push(exprStmt(call(member(group, 'dispose'))));
  }

  return delivery;
}

export function emitProjectionsActionsAndHandle(
  ctx: LowerBodyContext,
  options: {
    delivery: TsDelivery;
    publishSegment: PublishSegmentFn;
    syncNativeControl: (keys: readonly string[]) => readonly ts.Statement[];
    updateNativeControl: ts.Identifier | undefined;
    nativeControlVar: ts.Identifier | undefined;
    viewPublisher: ts.Identifier | undefined;
    publishRoot: () => ts.Statement[];
  }
): void {
  const {
    ir,
    info,
    publicName,
    handleTypeName,
    projectionName,
    hasHandle,
    names,
    imports,
    focus,
    typeOf,
    readValue,
    actions,
    functions,
    fnNames,
    fixed,
    published,
    fields,
    renderInputs,
    current,
    styleProjection,
    live,
    accepted,
    cells,
    publish,
    declarations,
    body,
    focusTarget,
    resetCmd,
    textResetCmd,
  } = ctx;
  const {
    delivery,
    publishSegment,
    syncNativeControl,
    updateNativeControl,
    nativeControlVar,
    viewPublisher,
    publishRoot,
  } = options;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)];
  const handleMembers: ts.TypeElement[] = [];
  const properties: ts.ObjectLiteralElementLike[] = [];

  const projectionFields = ir.projections.map(({ name, fn }) => {
    const projBinding = functions.get(fn)!.binding;
    const type = typeOf(projBinding.type);
    properties.push(
      withOrigin(
        f.createGetAccessorDeclaration(
          undefined,
          propertyName(name),
          [],
          type,
          block([
            info.behaviors.get(fn)!.readsInputs
              ? variable(current, readOwner())
              : exprStmt(readOwner()),
            withOrigin(
              f.createReturnStatement(invokeBehavior(ctx, fn, [], snapshot)),
              projBinding.source,
              name
            ),
          ])
        ),
        projBinding.source,
        name
      )
    );
    return readonlyField(name, type);
  });
  if (hasHandle)
    declarations.push(
      f.createInterfaceDeclaration(exported, projectionName, undefined, undefined, projectionFields)
    );
  if (ir.projections.length)
    ctx.publicAppearance = fixed.length
      ? member(published ?? id(renderInputs), 'styleProjection')
      : styleProjection();

  for (const fn of functions.values()) {
    if (fn.phase !== 'action') continue;
    const key = fn.binding.id,
      facts = info.behaviors.get(key)!,
      { stageWrites, reenter } = facts.execution,
      scope = names.scope(),
      locals = new Map<string, string>(),
      environment = new Map(snapshot),
      result = typeOf(fn.binding.type),
      implicitUnit = reenter && fn.binding.type === 'unit',
      dispatchType = f.createTypeReferenceNode(actions('ActionDispatch', true), [result]),
      prefix: ts.Statement[] = [],
      actionBody: ts.Statement[] = [];
    if (!reenter || fn.params.length)
      prefix.push(
        f.createIfStatement(
          f.createPrefixUnaryExpression(
            ts.SyntaxKind.ExclamationToken,
            call(member(owner, 'active'))
          ),
          f.createReturnStatement(actions('disposed'))
        )
      );
    const params = fn.params.map((item) => {
      const name = scope.take(item.name);
      locals.set(item.id, name);
      const paramData = lookupDataType(ir.types, item.type);
      if (paramData?.kind !== 'part' && paramData?.kind !== 'parts') {
        const input = readValue(
          item.type,
          id(name),
          f.createStringLiteral(`${publicName}.${fn.binding.name}.${item.name}`)
        );
        prefix.push(
          exprStmt(
            item.type === 'tokens' || !SCALAR_READ[item.type]
              ? f.createAssignment(id(name), input)
              : input
          )
        );
      }
      return param(name, typeOf(item.type));
    });
    const cleanup = ir.unmounted?.includes(key) ? scope.take('$dispatch') : undefined;
    for (const action of ir.actions)
      if (action.fn === key) {
        handleMembers.push(
          f.createMethodSignature(
            undefined,
            propertyName(action.name),
            undefined,
            undefined,
            params,
            dispatchType
          )
        );
        const method = id(fnNames.get(key)!);
        properties.push(property(action.name, cleanup ? arrow(call(method)) : method));
      }
    // Cleanup actions are nullary. Their dispatcher is private to the implementation.
    const implementationParams = cleanup
      ? [
          f.createParameterDeclaration(
            undefined,
            undefined,
            cleanup,
            undefined,
            undefined,
            actions('dispatchAction')
          ),
        ]
      : params;
    if (stageWrites)
      for (const field of facts.writes) {
        const binding = fields.get(field)!.field.binding,
          name = scope.take(binding.name);
        actionBody.push(variable(name, live.get(field)!, typeOf(binding.type), true));
        environment.set(field, id(name));
      }
    // Direct writes are live at once; their providers notify at the commit.
    const provided = stageWrites
      ? undefined
      : announceProviderChanges(ctx, [...facts.writes], scope);
    if (provided) actionBody.push(...provided.capture);
    actionBody.push(
      ...lowerBodyStatements(
        ctx,
        fn.body,
        environment,
        locals,
        scope,
        new Map(),
        (failure) => [
          f.createReturnStatement(
            plainNode({ status: 'failed', reason: failure.reason, source: failure.source })
          ),
        ],
        {
          set(target, value) {
            return stageWrites
              ? [exprStmt(f.createAssignment(environment.get(target)!, value))]
              : cells.has(target)
                ? publish([target], new Map([[target, value]]))
                : fields.get(target)!.storage.write(value);
          },
          commit: {
            delivery,
            result: implicitUnit ? 'void' : fn.binding.type === 'unit' ? 'unit' : 'value',
            ...(stageWrites
              ? { publish: publishSegment(environment) }
              : updateNativeControl
                ? {
                    publish: (keys: readonly string[]) => [
                      ...syncNativeControl(keys),
                      ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
                      ...publishRoot(),
                      ...(provided?.notify(keys) ?? []),
                    ],
                  }
                : viewPublisher || publishRoot().length || provided?.capture.length
                  ? {
                      publish: (keys: readonly string[]) => [
                        ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
                        ...publishRoot(),
                        ...(provided?.notify(keys) ?? []),
                      ],
                    }
                  : {}),
          },
        }
      )
    );
    const runParams = facts.readsInputs
      ? [
          param(
            current,
            reenter
              ? undefined
              : f.createTypeReferenceNode('ReturnType', [
                  f.createTypeQueryNode(f.createQualifiedName(owner, 'read')),
                ])
          ),
        ]
      : [];
    const run = f.createArrowFunction(
      undefined,
      undefined,
      runParams,
      implicitUnit ? undefined : f.createTypeReferenceNode(actions('ActionResult', true), [result]),
      undefined,
      block(actionBody)
    );
    if (reenter)
      prefix.push(
        f.createReturnStatement(
          call(cleanup ? id(cleanup) : actions('dispatchAction'), [owner, run])
        )
      );
    else {
      const execute = scope.take('$run'),
        defer = actions('deferAction');
      prefix.push(
        variable(execute, run),
        f.createIfStatement(defer, f.createReturnStatement(call(defer, [owner, id(execute)]))),
        f.createReturnStatement(call(id(execute), facts.readsInputs ? [readOwner()] : []))
      );
    }
    body.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(key)!,
          undefined,
          implementationParams,
          dispatchType,
          block(prefix)
        ),
        fn.binding.source,
        fn.binding.name
      )
    );
  }

  if (resetCmd && nativeControlVar) {
    handleMembers.push(
      f.createMethodSignature(
        undefined,
        propertyName(resetCmd),
        undefined,
        undefined,
        [],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      )
    );
    properties.push(
      property(
        resetCmd,
        arrow(
          block([
            f.createIfStatement(
              f.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                call(member(owner, 'active'))
              ),
              f.createReturnStatement()
            ),
            exprStmt(call(member(nativeControlVar, 'reset'))),
          ])
        )
      )
    );
  }

  if (textResetCmd && nativeControlVar) {
    const valueParam = f.createParameterDeclaration(
      undefined,
      undefined,
      'value',
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)
    );
    handleMembers.push(
      f.createMethodSignature(
        undefined,
        propertyName(textResetCmd),
        undefined,
        undefined,
        [valueParam],
        f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)
      )
    );
    properties.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(textResetCmd),
        undefined,
        undefined,
        [valueParam],
        f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
        block([
          f.createIfStatement(
            f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(owner, 'active'))
            ),
            f.createReturnStatement(f.createFalse())
          ),
          f.createReturnStatement(call(member(nativeControlVar, 'resetValue'), [id('value')])),
        ])
      )
    );
  }

  if (focus?.meta?.command && focusTarget) {
    const command = focus.meta.command,
      focusOptionsType = f.createTypeReferenceNode(
        imports.add(
          '@proto.ui/compiler/support/traits',
          'FocusRequestOptions',
          'FocusRequestOptions',
          true
        )
      );
    handleMembers.push(
      f.createMethodSignature(
        undefined,
        propertyName(command),
        undefined,
        undefined,
        [
          f.createParameterDeclaration(
            undefined,
            undefined,
            'options',
            f.createToken(ts.SyntaxKind.QuestionToken),
            focusOptionsType
          ),
        ],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      )
    );
    properties.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(command),
        undefined,
        undefined,
        [
          f.createParameterDeclaration(
            undefined,
            undefined,
            'options',
            f.createToken(ts.SyntaxKind.QuestionToken),
            focusOptionsType
          ),
        ],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
        block([exprStmt(call(member(focusTarget, 'focusSelf'), [id('options')]))])
      )
    );
  }

  if (focus?.meta?.blurCommand && focusTarget) {
    const command = focus.meta.blurCommand;
    handleMembers.push(
      f.createMethodSignature(
        undefined,
        propertyName(command),
        undefined,
        undefined,
        [],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      )
    );
    properties.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(command),
        undefined,
        undefined,
        [],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
        block([exprStmt(call(member(focusTarget, 'blurSelf')))])
      )
    );
  }

  if (hasHandle) {
    declarations.push(
      f.createInterfaceDeclaration(
        exported,
        handleTypeName,
        undefined,
        [
          f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
            f.createExpressionWithTypeArguments(id(projectionName), undefined),
          ]),
        ],
        handleMembers
      )
    );
    ctx.publicHandle = { owner, typeName: handleTypeName, properties };
  }
}
