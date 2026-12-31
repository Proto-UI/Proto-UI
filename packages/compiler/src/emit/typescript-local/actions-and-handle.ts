/** Action functions, native-control reset commands, focus commands, and handle members. */
import ts from 'typescript';
import { lookupDataType, type Behavior, type NamedBehavior } from '../../ir.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  plainNode,
  property,
  propertyName,
  withOrigin,
  literalNode,
} from '../typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsReadParams as readParams,
  tsVariable as variable,
  type TsDelivery,
} from '../typescript-flow.ts';
import { SCALAR_READ } from '../typescript-input.ts';
import { lowerBodyStatements } from './expressions.ts';
import { announceProviderChanges } from './state-and-observers.ts';
import { arrow, exprStmt, type Environment, type LowerBodyContext } from './types.ts';
import type { PublishSegmentFn } from './tasks-and-actions.ts';

export interface ProjectionsActionsOptions {
  delivery: TsDelivery;
  publishSegment: PublishSegmentFn;
  syncNativeControl: (keys: readonly string[]) => readonly ts.Statement[];
  updateNativeControl: ts.Identifier | undefined;
  nativeControlVar: ts.Identifier | undefined;
  viewPublisher: ts.Identifier | undefined;
  publishRoot: () => ts.Statement[];
}

export function emitActions(
  ctx: LowerBodyContext,
  options: ProjectionsActionsOptions,
  handleMembers: ts.TypeElement[],
  properties: ts.ObjectLiteralElementLike[]
): void {
  const replies = new Set<string>();
  for (const facts of ctx.info.behaviors.values()) facts.replies.forEach((id) => replies.add(id));
  for (const fn of ctx.functions.values()) {
    if (fn.phase !== 'action' || ctx.inlinePublisher === fn.binding.id) continue;
    emitActionFunction(ctx, options, fn, handleMembers, properties, replies.has(fn.binding.id));
    for (const method of ctx.ir.actions)
      if (method.fn === fn.binding.id && method.convention === 'synchronous')
        emitActionFunction(ctx, options, fn, handleMembers, properties, false, method);
  }
}

type BehaviorFacts =
  LowerBodyContext['info']['behaviors'] extends ReadonlyMap<string, infer F> ? F : never;

type ActionScope = ReturnType<LowerBodyContext['names']['scope']>;

interface ActionBodyLoweringInput {
  fn: Behavior;
  facts: BehaviorFacts;
  environment: Environment;
  locals: Map<string, string>;
  scope: ActionScope;
  actionBody: ts.Statement[];
  stageWrites: boolean;
  implicitUnit: boolean;
}

function bindActionParameters(
  ctx: LowerBodyContext,
  fn: Behavior,
  scope: ActionScope,
  locals: Map<string, string>,
  prefix: ts.Statement[]
): ts.ParameterDeclaration[] {
  const { ir, publicName, typeOf, readValue } = ctx;
  return fn.params.map((item) => {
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
    return item.default || paramData?.kind === 'optional'
      ? f.createParameterDeclaration(
          undefined,
          undefined,
          name,
          undefined,
          typeOf(item.type),
          item.default ? literalNode(item.default) : f.createVoidZero()
        )
      : param(name, typeOf(item.type));
  });
}

function emitActionBodyStatements(
  ctx: LowerBodyContext,
  options: ProjectionsActionsOptions,
  input: ActionBodyLoweringInput
): void {
  const { fields, cells, publish, live, typeOf } = ctx;
  const {
    delivery,
    publishSegment,
    syncNativeControl,
    updateNativeControl,
    viewPublisher,
    publishRoot,
  } = options;
  const { fn, facts, environment, locals, scope, actionBody, stageWrites, implicitUnit } = input;
  if (stageWrites)
    for (const field of facts.writes) {
      const binding = fields.get(field)!.field.binding,
        name = scope.take(binding.name);
      actionBody.push(variable(name, live.get(field)!, typeOf(binding.type), true));
      environment.set(field, id(name));
    }
  // Direct writes are live at once; their providers notify at the commit.
  const provided = stageWrites ? undefined : announceProviderChanges(ctx, [...facts.writes], scope);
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
}

function emitActionFunction(
  ctx: LowerBodyContext,
  options: ProjectionsActionsOptions,
  fn: Behavior,
  handleMembers: ts.TypeElement[],
  properties: ts.ObjectLiteralElementLike[],
  reply: boolean,
  method?: NamedBehavior
): void {
  const synchronousName = method && ctx.synchronousNames.get(method.name);
  const fallback = method?.disposed;
  const { ir, info, names, typeOf, actions, fnNames, current, accepted, body } = ctx;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const key = fn.binding.id,
    facts = info.behaviors.get(key)!,
    { stageWrites, reenter } = facts.execution,
    scope = names.scope(),
    locals = new Map<string, string>(),
    environment = new Map(snapshot),
    result = typeOf(fn.binding.type),
    implicitUnit = reenter && fn.binding.type === 'unit',
    returnsRecord =
      synchronousName && lookupDataType(ir.types, fn.binding.type)?.kind === 'open-record',
    publicResult = returnsRecord
      ? f.createTypeReferenceNode(ctx.data.dynamicSupport('PublicRecord', true), [result])
      : result,
    dispatchType = synchronousName
      ? fallback !== undefined
        ? publicResult
        : f.createUnionTypeNode([
            publicResult,
            f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
          ])
      : f.createTypeReferenceNode(actions('ActionDispatch', true), [result]),
    prefix: ts.Statement[] = [],
    actionBody: ts.Statement[] = [];
  if (synchronousName || !reenter || fn.params.length)
    prefix.push(
      f.createIfStatement(
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          call(member(owner, 'active'))
        ),
        f.createReturnStatement(synchronousName ? plainNode(fallback) : actions('disposed'))
      )
    );
  const params = bindActionParameters(ctx, fn, scope, locals, prefix);
  const receiver = ctx.claims.some((claim) =>
    claim.roleSpec.actions.some(
      (action) => action.result && ir.actions.some((a) => a.fn === key && a.name === action.name)
    )
  );
  const view = !synchronousName && (reply || receiver) ? scope.take('$requestView') : undefined;
  if (view) {
    if (!reply) prefix.push(variable(view, options.delivery.partView()));
    actionBody.push(
      f.createIfStatement(
        f.createStrictInequality(id(view), options.delivery.partView()),
        f.createReturnStatement(actions('disposed'))
      )
    );
  }
  const cleanup =
    !synchronousName && ir.unmounted?.includes(key) ? scope.take('$dispatch') : undefined;
  for (const action of ir.actions)
    if (
      action.fn === key &&
      (action.convention === 'synchronous' ? action.name === method?.name : !method)
    ) {
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(action.name),
          undefined,
          undefined,
          // A declaration without a body names what the caller may omit.
          params.map((item) =>
            item.initializer
              ? f.createParameterDeclaration(
                  undefined,
                  undefined,
                  item.name,
                  f.createToken(ts.SyntaxKind.QuestionToken),
                  item.type
                )
              : item
          ),
          dispatchType
        )
      );
      const method = id(synchronousName ?? fnNames.get(key)!);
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
    : reply
      ? [
          ...params,
          f.createParameterDeclaration(
            undefined,
            undefined,
            view!,
            undefined,
            undefined,
            options.delivery.partView()
          ),
        ]
      : params;
  const guardEvents = synchronousName && facts.emits.size > 0;
  if (guardEvents || facts.capOpSites.some((op) => op.cap === 'view' && op.op === 'isCurrent')) {
    const generation = scope.take('$generation');
    const epoch = () =>
      ctx.host.anatomy?.connectionEpoch
        ? options.delivery.partView()
        : call(actions('inputGeneration'), [owner]);
    prefix.push(variable(generation, epoch()));
    ctx.currentView = f.createLogicalAnd(
      call(member(owner, 'active')),
      f.createStrictEquality(id(generation), epoch())
    );
  }
  const delivery =
    guardEvents && ctx.currentView
      ? { ...options.delivery, methodView: ctx.currentView }
      : options.delivery;
  emitActionBodyStatements(
    ctx,
    { ...options, delivery },
    {
      fn,
      facts,
      environment,
      locals,
      scope,
      actionBody,
      stageWrites,
      implicitUnit,
    }
  );
  delete ctx.currentView;
  const runBody = block(actionBody);
  const runParams = readParams(
    [
      param(
        current,
        reenter
          ? undefined
          : f.createTypeReferenceNode('ReturnType', [
              f.createTypeQueryNode(f.createQualifiedName(owner, 'read')),
            ])
      ),
    ],
    runBody
  );
  const run = f.createArrowFunction(
    undefined,
    undefined,
    runParams,
    implicitUnit ? undefined : f.createTypeReferenceNode(actions('ActionResult', true), [result]),
    undefined,
    runBody
  );
  if (synchronousName) {
    const outcome = call(actions('runSynchronous'), [
      owner,
      run,
      ...(fallback === undefined
        ? []
        : [
            arrow(f.createParenthesizedExpression(plainNode(fallback))),
            ...(ctx.host.methodConnected ? [arrow(ctx.host.methodConnected())] : []),
          ]),
    ]);
    prefix.push(
      f.createReturnStatement(
        returnsRecord ? call(id(ctx.data.dynamicSupport('publicRecord')), [outcome]) : outcome
      )
    );
  } else if (reenter)
    prefix.push(
      f.createReturnStatement(call(cleanup ? id(cleanup) : actions('dispatchAction'), [owner, run]))
    );
  else {
    const execute = scope.take('$run'),
      defer = actions('deferAction');
    prefix.push(
      variable(execute, run),
      f.createIfStatement(defer, f.createReturnStatement(call(defer, [owner, id(execute)]))),
      f.createReturnStatement(call(id(execute), runParams.length ? [readOwner()] : []))
    );
  }
  body.push(
    withOrigin(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        synchronousName ?? fnNames.get(key)!,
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

export function emitNativeControlResetCommands(
  ctx: LowerBodyContext,
  options: ProjectionsActionsOptions,
  handleMembers: ts.TypeElement[],
  properties: ts.ObjectLiteralElementLike[]
): void {
  const { resetCmd, textResetCmd, textSelectCmd } = ctx;
  const { nativeControlVar } = options;
  const owner = ctx.publicOwner!.expression;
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

  /** A public method that asks the native text control and answers whether it did. */
  const textCommand = (
    command: string,
    method: 'resetValue' | 'setSelection',
    params: readonly ts.ParameterDeclaration[],
    args: readonly ts.Expression[]
  ) => {
    const result = f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword);
    handleMembers.push(
      f.createMethodSignature(
        undefined,
        propertyName(command),
        undefined,
        undefined,
        params,
        result
      )
    );
    properties.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(command),
        undefined,
        undefined,
        params,
        result,
        block([
          f.createIfStatement(
            f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(owner, 'active'))
            ),
            f.createReturnStatement(f.createFalse())
          ),
          f.createReturnStatement(call(member(nativeControlVar!, method), args)),
        ])
      )
    );
  };
  const commandParam = (name: string, type: ts.KeywordTypeSyntaxKind, optional = false) =>
    f.createParameterDeclaration(
      undefined,
      undefined,
      name,
      optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
      f.createKeywordTypeNode(type)
    );
  if (textResetCmd && nativeControlVar)
    textCommand(
      textResetCmd,
      'resetValue',
      [commandParam('value', ts.SyntaxKind.StringKeyword, true)],
      [id('value')]
    );
  if (textSelectCmd && nativeControlVar)
    textCommand(
      textSelectCmd,
      'setSelection',
      ['anchor', 'focus'].map((name) => commandParam(name, ts.SyntaxKind.NumberKeyword)),
      [id('anchor'), id('focus')]
    );
}

export function emitFocusCommands(
  ctx: LowerBodyContext,
  handleMembers: ts.TypeElement[],
  properties: ts.ObjectLiteralElementLike[]
): void {
  const { focus, focusTarget, imports } = ctx;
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
}
