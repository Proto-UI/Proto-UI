/** Owned tasks, segment publishing, projections, public actions, and imperative handle commands. */
import ts from 'typescript';
import { alignmentFields, alignmentConstraints, alignmentSize } from '../../ir.ts';
import { affectedObservers } from '../../middle/body-facts.ts';
import { reject } from '../../targets/validate.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  plainNode,
  property,
  propertyName,
  withOrigin,
} from '../typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsReadParams as readParams,
  tsTaskCall,
  tsVariable as variable,
  type TsCommit,
  type TsDelivery,
} from '../typescript-flow.ts';
import { lowerBodyStatements } from './expressions.ts';
import { announceProviderChanges, observeChanges } from './state-and-observers.ts';
import {
  arrow,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
} from './types.ts';
import { emitProjections } from './projections.ts';
import {
  emitActions,
  emitFocusCommands,
  emitNativeControlResetCommands,
  type ProjectionsActionsOptions,
} from './actions-and-handle.ts';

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
    presenceProvider,
  } = ctx;
  const hasViewHandle = Boolean(
    ctx.overlay || ctx.ir.capabilities.some((cap) => cap.kind === 'focusScope')
  );
  const owner = ctx.publicOwner!.expression;
  const snapshot = accepted;

  const taskSupport = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/owned-tasks', name, name, typeOnly));
  const groups = new Map(
    ir.tasks.map(({ fn }) => [fn, id(names.take(`$${functions.get(fn)!.binding.name}Tasks`))])
  );
  let connection: string | undefined;
  const delivery: TsDelivery = {
    owner,
    support: actions,
    focusOptions: (value) =>
      call(id(imports.add('@proto.ui/compiler/support/traits', 'focusRequestOptions')), [value]),
    partView() {
      // A connection can end before the host releases its view bindings.
      if (host.anatomy?.connectionEpoch) {
        if (!connection) {
          connection = names.take('readConnection');
          body.push(variable(connection, functionArrow([], host.anatomy.connectionEpoch)));
        }
        return call(id(connection));
      }
      // All claims on the owner share one view lifetime.
      const claim = ctx.claims[0];
      if (!claim) reject('ir-shape', ir.source, 'Missing anatomy owner view.');
      return member(id(claim.partName), 'viewGeneration');
    },
    request(sourceView, lease, name, args, callback) {
      const scope = names.scope();
      const target = scope.take('$target');
      const result = scope.take('$result');
      return call(ctx.anatomySupport('requestPart'), [
        arrow(f.createStrictEquality(sourceView, delivery.partView())),
        lease,
        functionArrow([param(target)], call(member(id(target), name), args)),
        functionArrow([param(result)], call(id(fnNames.get(callback)!), [id(result), sourceView])),
      ]);
    },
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
    ...(focusRovingProvider ||
    focusTarget ||
    presenceProvider ||
    ctx.targetAlignment ||
    ctx.scrollSurface ||
    hasViewHandle
      ? {
          capability: (cap: string, op: string | undefined, args: readonly ts.Expression[]) => {
            if (cap === 'positioning' && op === 'targetAlignment' && ctx.targetAlignment) {
              let offset = 0;
              const fields = (names: readonly string[]) =>
                names.map((name) => property(name, args[offset++]!));
              const request = args.length
                ? f.createObjectLiteralExpression(
                    [
                      ...fields(alignmentFields),
                      property(
                        'constraints',
                        f.createObjectLiteralExpression(fields(alignmentConstraints))
                      ),
                      ...(args.length - offset >= 2
                        ? [
                            property(
                              'sizeMatch',
                              f.createObjectLiteralExpression(fields(alignmentSize))
                            ),
                          ]
                        : []),
                      ...(offset < args.length ? [property('inlineStart', args[offset]!)] : []),
                    ],
                    true
                  )
                : f.createNull();
              return call(member(ctx.targetAlignment, 'submit'), [request]);
            }
            if (cap === 'focusRoving' && op && focusRovingProvider) {
              return call(member(focusRovingProvider, op), args);
            }
            if (cap === 'scroll' && op && ctx.scrollSurface) {
              if (op === 'reveal') {
                const family = args[0];
                const claim =
                  family &&
                  ts.isStringLiteral(family) &&
                  ctx.claims.find((claim) => claim.family.family.id === family.text);
                if (!claim)
                  reject('ir-shape', ir.source, 'Scroll reveal has no current family owner.');
                return call(member(ctx.scrollSurface, 'reveal'), [id(claim.partName), args[1]!]);
              }
              return call(member(ctx.scrollSurface, op), args);
            }
            if (cap === 'presence' && op && presenceProvider) {
              return call(member(presenceProvider, op), args);
            }
            if (cap === 'focus' && op === 'focusSelf' && focusTarget) {
              return call(member(focusTarget, 'focusSelf'), args);
            }
            if (cap === 'overlay' && op && ctx.overlaySurface) {
              const method =
                op === 'openOverlay'
                  ? 'openOverlay'
                  : op === 'close'
                    ? 'closeOverlay'
                    : op === 'toggle'
                      ? 'toggleOverlay'
                      : undefined;
              if (method) {
                const result = call(member(ctx.overlaySurface, method), args);
                if (
                  ctx.overlayRefresh &&
                  (method === 'openOverlay' ||
                    method === 'closeOverlay' ||
                    method === 'toggleOverlay')
                )
                  return f.createBinaryExpression(
                    result,
                    ts.SyntaxKind.CommaToken,
                    call(ctx.overlayRefresh, [])
                  );
                return result;
              }
            }
            if (cap === 'focusScope' && op && ctx.overlaySurface) {
              const method =
                op === 'activate'
                  ? 'activateScope'
                  : op === 'deactivate'
                    ? 'deactivateScope'
                    : op === 'configure'
                      ? 'configureScope'
                      : op === 'focusFirst'
                        ? 'focusScopeFirst'
                        : op === 'focusLast'
                          ? 'focusScopeLast'
                          : op === 'focusNext'
                            ? 'focusScopeNext'
                            : op === 'focusPrev'
                              ? 'focusScopePrev'
                              : op === 'focusSelected'
                                ? 'focusScopeSelected'
                                : undefined;
              if (method) return call(member(ctx.overlaySurface, method), args);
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
    const taskBlock = block(taskBody);
    body.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(task.fn)!,
          undefined,
          [...readParams(params, taskBlock, false), ...args],
          exitType,
          taskBlock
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
    const segment = call(id(enter), [commitSegment]);
    const dispatch = functionArrow(
      [param(enter)],
      call(actions('dispatchAction'), [
        owner,
        functionArrow(readParams([param(current)], segment), segment),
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
  options: ProjectionsActionsOptions
): void {
  const { handleTypeName, projectionName, hasHandle, declarations } = ctx;
  const owner = ctx.publicOwner!.expression;
  const exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)];
  const handleMembers: ts.TypeElement[] = [];
  const properties: ts.ObjectLiteralElementLike[] = [];

  emitProjections(ctx, properties);
  emitActions(ctx, options, handleMembers, properties);
  emitNativeControlResetCommands(ctx, options, handleMembers, properties);
  emitFocusCommands(ctx, handleMembers, properties);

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
