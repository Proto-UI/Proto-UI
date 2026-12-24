/** View-epoch attach bindings (focus, presses, anatomy, followers), part relations, and control-label lowering. */
import ts from 'typescript';
import { capabilityOf } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { lowerDomConnection, responseSnapshot } from '../typescript-input.ts';
import type { PublicControllerState } from './capabilities-controls.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import {
  arrow,
  capInputFn,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
  type ViewFollower,
} from './types.ts';

export function emitViewAttachBindings(
  ctx: LowerBodyContext,
  followers: readonly ViewFollower[],
  nativeControlVar: ts.Identifier | undefined,
  controllers: PublicControllerState
): void {
  const {
    ir,
    info,
    inputGroups,
    names,
    imports,
    publicOwner,
    focus,
    focusRovingCap,
    typeOf,
    actions,
    functions,
    fnNames,
    reservedProps,
    current,
    live,
    accepted,
    claims,
    viewGroups,
    triggerRoute,
    triggerLeaf,
    focusTarget,
    focusRovingProvider,
    focusRovingMember,
    nativeCap,
    root,
    signal,
    accessible,
    partRelationsName,
    rootDisabled,
  } = ctx;
  const { preferences, preferenceItems, preferenceObserver } = controllers;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const axisCap = capabilityOf(ir.capabilities, 'axis');
  const elements = (name: string) => id(imports.add('@proto.ui/compiler/support/elements', name));
  const presses: ts.PropertyAssignment[] = [];

  if (focus && focusTarget) {
    const publish = focus.meta!.publish!,
      scope = names.scope(),
      focused = scope.take('focused'),
      visible = scope.take('visible'),
      focusDisabled = [...rootDisabled, capInputFn(focus, 'disabled')].filter(
        (fn): fn is string => fn !== undefined
      ),
      enabled = focusDisabled.length
        ? functionArrow(
            [],
            block([
              ...(focusDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
                ? [variable(current, readOwner())]
                : []),
              f.createReturnStatement(
                f.createLogicalNot(
                  focusDisabled
                    .map((fn) => readBehavior(ctx, fn, snapshot))
                    .reduce((left, right) => f.createLogicalOr(left, right))
                )
              ),
            ])
          )
        : undefined;
    viewGroups.push(
      exprStmt(
        call(member(focusTarget, 'attach'), [
          id(root),
          id(signal),
          functionArrow(
            [param(focused), param(visible)],
            call(actions('observeNativeAction'), [
              invokeBehavior(ctx, publish, [id(focused), id(visible)], snapshot),
            ])
          ),
          ...(enabled ? [enabled] : [id('undefined')]),
          ...(triggerRoute ? [triggerRoute] : []),
        ])
      )
    );
  }

  if (focusRovingMember && focus) {
    const status: ts.ObjectLiteralElementLike[] = [];
    for (const name of ['selected', 'active'] as const) {
      const fn = capInputFn(focus, name);
      if (fn) status.push(property(name, readBehavior(ctx, fn, live)));
    }
    viewGroups.push(
      exprStmt(
        call(member(focusRovingMember, 'attach'), [
          id(root),
          id(signal),
          arrow(f.createObjectLiteralExpression(status, true)),
        ])
      )
    );
  }

  const preferencePublish = preferences?.meta?.publish;
  if (preferencePublish && preferenceObserver && preferenceItems.length) {
    const values = names.take('$preferenceValues');
    viewGroups.push(
      exprStmt(
        call(member(preferenceObserver, 'attach'), [
          id(root),
          id(signal),
          functionArrow(
            [param(values)],
            block([
              exprStmt(
                call(actions('observeNativeAction'), [
                  invokeBehavior(
                    ctx,
                    preferencePublish,
                    preferenceItems.map((_, index) =>
                      f.createElementAccessExpression(id(values), f.createNumericLiteral(index))
                    ),
                    snapshot
                  ),
                ])
              ),
            ])
          ),
          ...(reservedProps.has('preferenceSource')
            ? [member(readOwner(), 'preferenceSource')]
            : []),
        ])
      )
    );
  }

  /** A contact the axis took as a movement ends without committing the press. */
  const press = (phase: string, handler: ts.Expression) =>
    property(
      phase,
      f.createArrayLiteralExpression([
        phase === 'commit' && axisCap?.policies?.activation === 'directional'
          ? call(id(imports.add('@proto.ui/compiler/support/axis-gesture', 'unlessDragged')), [
              handler,
            ])
          : handler,
      ])
    );

  if (inputGroups) {
    for (const group of inputGroups.values()) {
      const scope = names.scope();
      const binding = lowerDomConnection(
        group,
        scope,
        id(root),
        id(signal),
        elements,
        functions,
        (fn, args) =>
          call(actions('observeNativeAction'), [invokeBehavior(ctx, fn, args, snapshot)]),
        (predicates, args, before) => {
          const entry = responseSnapshot(
            scope,
            before,
            predicates,
            info,
            (dep) => snapshot.get(dep)!,
            () => variable(current, readOwner())
          );
          return predicates.map((pred) => invokeBehavior(ctx, pred.binding.id, args(pred), entry));
        },
        // The component's own events are dispatched on a root that is its element.
        info.hostRoot && !group[0]!.scope && !group[0]!.event.startsWith('press.')
          ? (event) => call(elements('isDomEvent'), [event])
          : undefined
      );
      if (binding.listen) viewGroups.push(binding.listen);
      else presses.push(press(binding.phase, binding.handler));
    }
  }

  if (
    accessible?.callback &&
    !ir.connections?.some((connection) => connection.event === 'press.commit')
  )
    presses.push(
      press(
        'commit',
        arrow(
          block([
            exprStmt(
              call(actions('observeNativeAction'), [
                invokeBehavior(ctx, accessible.callback, [], snapshot),
              ])
            ),
          ])
        )
      )
    );

  if (presses.length || (triggerRoute && publicOwner)) {
    const enabled = rootDisabled.length
      ? [
          arrow(
            block([
              ...(rootDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
                ? [variable(current, readOwner())]
                : []),
              f.createReturnStatement(
                f.createLogicalNot(
                  rootDisabled
                    .map((fn) => readBehavior(ctx, fn, snapshot))
                    .reduce((left, right) => f.createLogicalOr(left, right))
                )
              ),
            ])
          ),
        ]
      : [];
    viewGroups.push(
      exprStmt(
        triggerRoute
          ? call(member(triggerRoute, 'attach'), [
              id(root),
              id(signal),
              member(readOwner(), 'puiTriggerParent'),
              triggerLeaf ? f.createTrue() : f.createFalse(),
              f.createObjectLiteralExpression(presses),
              ...enabled,
            ])
          : call(elements('bindPress'), [
              id(root),
              id(signal),
              f.createObjectLiteralExpression(presses),
              ...enabled,
            ])
      )
    );
  }

  if (nativeCap && nativeControlVar) {
    const callback = nativeCap.callback;
    let onFact: ts.Expression | undefined;
    if (callback) {
      const factScope = names.scope();
      const factName = factScope.take('$facts');
      onFact = functionArrow(
        [param(factName)],
        block([
          exprStmt(
            call(actions('observeNativeAction'), [
              invokeBehavior(ctx, callback, [id(factName)], snapshot),
            ])
          ),
        ])
      );
    }
    viewGroups.push(
      exprStmt(
        call(member(nativeControlVar, 'attach'), [
          id(root),
          id(signal),
          ...(onFact ? [onFact] : []),
        ])
      )
    );
  }

  for (const follower of followers) viewGroups.push(...follower.attach(root, signal));

  if (focusRovingCap && focusRovingProvider) {
    viewGroups.push(
      exprStmt(
        call(member(focusRovingProvider, 'attach'), [
          id(root),
          id(signal),
          arrow(
            f.createObjectLiteralExpression(
              [
                ...focusRovingCap.inputs.map((input) =>
                  property(
                    input.name,
                    input.name === 'orientation'
                      ? f.createAsExpression(
                          readBehavior(ctx, input.fn, live),
                          f.createTypeReferenceNode(
                            id(
                              imports.add(
                                '@proto.ui/compiler/support/focus-roving',
                                'RovingOrientation',
                                'RovingOrientation',
                                true
                              )
                            ),
                            undefined
                          )
                        )
                      : readBehavior(ctx, input.fn, live)
                  )
                ),
                ...Object.entries(focusRovingCap.policies ?? {}).map(([key, value]) =>
                  property(key, f.createStringLiteral(String(value)))
                ),
              ],
              true
            )
          ),
        ])
      )
    );
  }

  for (const claim of claims) {
    const focusOptions =
      claim.roleSpec.focusSelf && focusTarget ? names.scope().take('$options') : undefined;
    const surfaceMembers: ts.ObjectLiteralElementLike[] = [
      ...(focusOptions && focusTarget
        ? [
            property(
              'focusSelf',
              functionArrow(
                [
                  f.createParameterDeclaration(
                    undefined,
                    undefined,
                    focusOptions,
                    f.createToken(ts.SyntaxKind.QuestionToken),
                    f.createTypeReferenceNode(
                      imports.add(
                        '@proto.ui/compiler/support/traits',
                        'FocusRequestOptions',
                        'FocusRequestOptions',
                        true
                      )
                    )
                  ),
                ],
                call(member(focusTarget, 'focusSelf'), [id(focusOptions)])
              )
            ),
          ]
        : []),
      ...claim.roleSpec.states.map((state) => {
        const projFn = ir.projections.find((item) => item.name === state.name)!.fn;
        const value = readBehavior(ctx, projFn, accepted);
        return property(
          state.name,
          info.behaviors.get(projFn)!.readsInputs
            ? arrow(block([variable(current, readOwner()), f.createReturnStatement(value)]))
            : arrow(value)
        );
      }),
      ...claim.roleSpec.actions.map((action) => {
        const actionFn = ir.actions.find((item) => item.name === action.name)!.fn;
        const scope = names.scope();
        const argNames = action.params.map((_, index) => scope.take(`a${index}`));
        return property(
          action.name,
          functionArrow(
            action.params.map((type, index) => param(argNames[index]!, typeOf(type))),
            call(actions('observeNativeAction'), [
              call(
                id(fnNames.get(actionFn)!),
                argNames.map((arg) => id(arg))
              ),
            ])
          )
        );
      }),
    ];
    const attachArgs: ts.Expression[] = [
      id(root),
      id(signal),
      f.createObjectLiteralExpression(surfaceMembers),
    ];
    if (claim.subs.length || partRelationsName) {
      const subScope = names.scope();
      const domainParam = subScope.take('$d');
      attachArgs.push(
        functionArrow(
          [param(domainParam)],
          f.createArrayLiteralExpression([
            ...(partRelationsName
              ? [
                  call(member(id(partRelationsName), 'join'), [
                    f.createStringLiteral(claim.family.family.id),
                    id(domainParam),
                  ]),
                ]
              : []),
            ...claim.subs.map((sub) => {
              const hasParam = functions.get(sub.fn)!.params.length > 0;
              const partsParam = hasParam ? subScope.scope().take('$p') : undefined;
              return call(member(id(domainParam), 'subscribe'), [
                f.createStringLiteral(sub.role),
                functionArrow(
                  partsParam ? [param(partsParam)] : [],
                  call(actions('observeNativeAction'), [
                    call(id(fnNames.get(sub.fn)!), partsParam ? [id(partsParam)] : []),
                  ])
                ),
              ]);
            }),
          ])
        )
      );
    } else if (triggerRoute) {
      attachArgs.push(id('undefined'));
    }
    if (triggerRoute) attachArgs.push(arrow(member(triggerRoute, 'surface')));
    viewGroups.push(exprStmt(call(member(id(claim.partName), 'attach'), attachArgs)));
  }

  const accessiblePartsMeta = accessible?.meta?.parts ?? [];
  const accessibleRelationsMeta = accessible?.meta?.relations ?? [];
  if (partRelationsName && (accessiblePartsMeta.length || accessibleRelationsMeta.length)) {
    const ownPartEntry = accessiblePartsMeta[0];
    const ownClaim = ownPartEntry
      ? claims.find((claim) => claim.family.family.id === ownPartEntry.family)
      : undefined;
    viewGroups.push(
      exprStmt(
        call(member(id(partRelationsName), 'attach'), [
          ownClaim
            ? f.createObjectLiteralExpression([
                property('family', f.createStringLiteral(ownClaim.family.family.id)),
                property('role', f.createStringLiteral(ownClaim.role)),
              ])
            : id('undefined'),
          id(root),
          id(signal),
        ])
      )
    );
  }
}

export function emitPartRelationsAndControlLabel(ctx: LowerBodyContext): void {
  const {
    ir,
    unit,
    info,
    host,
    names,
    imports,
    publicOwner,
    focus,
    captureInRender,
    actions,
    admitsInputs,
    inputReads,
    current,
    live,
    rendered,
    accepted,
    body,
    viewGroups,
    triggerRoute,
    focusTarget,
    root,
    signal,
    accessible,
    label,
    partRelationsName,
    rootDisabled,
  } = ctx;

  if (accessible && partRelationsName) {
    const module = '@proto.ui/compiler/support/anatomy',
      controller = id(partRelationsName),
      ownParts = accessible.meta?.parts ?? [],
      relations = accessible.meta?.relations ?? [];
    const partRelSyncEnv =
      captureInRender || (host.reactiveInputSync && publicOwner) ? new Map(rendered) : rendered;
    if (captureInRender || (host.reactiveInputSync && publicOwner)) {
      for (const input of ir.props) {
        const value =
          admitsInputs && publicOwner
            ? member(call(member(publicOwner.expression, 'read')), input.name)
            : inputReads.get(input.id);
        if (value) partRelSyncEnv.set(input.id, value);
      }
    }
    const keyFns: string[] = [];
    const keyValue = (key: string | { fn: string }): ts.Expression => {
      if (typeof key === 'string') return f.createStringLiteral(key);
      keyFns.push(key.fn);
      return readBehavior(ctx, key.fn, partRelSyncEnv);
    };
    const ownKeyExpr = ownParts.length ? keyValue(ownParts[0]!.key) : f.createVoidZero();
    const factExprs = relations.map((rel) => {
      const mode = f.createStringLiteral(rel.mode ?? 'append');
      const attribute =
        rel.key === 'activeDescendant'
          ? 'aria-activedescendant'
          : rel.key === 'labelledBy'
            ? 'aria-labelledby'
            : rel.key.startsWith('aria-')
              ? rel.key
              : `aria-${rel.key.toLowerCase()}`;
      const target = rel.target;
      if (
        typeof target === 'object' &&
        target !== null &&
        'kind' in target &&
        target.kind === 'part'
      ) {
        return f.createObjectLiteralExpression([
          property('kind', f.createStringLiteral('part')),
          property('family', f.createStringLiteral(target.family)),
          property('attribute', f.createStringLiteral(attribute)),
          property('role', f.createStringLiteral(String(target.role))),
          property('targetKey', keyValue(target.key as string | { fn: string })),
          property('mode', mode),
        ]);
      }
      return f.createObjectLiteralExpression([
        property('kind', f.createStringLiteral('id')),
        property('attribute', f.createStringLiteral(attribute)),
        property('targetId', keyValue(target as string | { fn: string })),
        property('mode', mode),
      ]);
    });
    const deps = [
      ...(ownParts.length ? [ownKeyExpr] : []),
      ...relations.map((rel) => {
        const target = rel.target;
        if (
          typeof target === 'object' &&
          target !== null &&
          'kind' in target &&
          target.kind === 'part'
        )
          return keyValue(target.key as string | { fn: string });
        return keyValue(target as string | { fn: string });
      }),
    ];
    const onRender = keyFns.some((fn) =>
      [...(info.behaviors.get(fn)?.reads ?? [])].some((dep) => info.writtenFields.has(dep))
    );
    body.push(
      host.stable(
        partRelationsName,
        call(id(imports.add(module, 'createAccessiblePartRelations')), [])
      ),
      ...host.sync(
        deps,
        arrow(
          call(member(controller, 'sync'), [ownKeyExpr, f.createArrayLiteralExpression(factExprs)])
        ),
        onRender
      )
    );
  }

  if (label) {
    if (!host.sync)
      reject(
        'host-lowering',
        label.source,
        `${unit.description.name} host binding has no sync realization for control-label.`,
        [ir.id]
      );
    const participant = id(names.take('$labelParticipant')),
      module = '@proto.ui/compiler/support/control-label',
      associations = host.input({
        name: 'instanceAssociations',
        type: f.createTypeReferenceNode(
          imports.add(module, 'InstanceAssociations', 'InstanceAssociations', true)
        ),
        optional: true,
      }),
      { naming, activation: activates } = info.controlLabel!,
      hasDynamicLabelOptions = typeof naming === 'object' || typeof activates === 'object';
    const labelOption = (option: typeof naming, env: Environment) =>
      typeof option === 'object'
        ? readBehavior(ctx, option.fn, env)
        : option
          ? f.createTrue()
          : f.createFalse();
    const labelNaming = (env: Environment) => labelOption(naming, env);
    const labelActivation = (env: Environment) => labelOption(activates, env);
    body.push(
      host.stable(participant.text, call(id(imports.add(module, 'createLabelParticipant')))),
      ...host.sync(
        [
          associations,
          f.createPropertyAccessChain(
            associations,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            'controlLabel'
          ),
        ],
        arrow(call(member(participant, 'update'), [associations]))
      )
    );
    if (hasDynamicLabelOptions) {
      const labelSyncEnv =
        captureInRender || (host.reactiveInputSync && publicOwner) ? new Map(rendered) : rendered;
      if (captureInRender || (host.reactiveInputSync && publicOwner)) {
        for (const input of ir.props) {
          const value =
            admitsInputs && publicOwner
              ? member(call(member(publicOwner.expression, 'read')), input.name)
              : inputReads.get(input.id);
          if (value) labelSyncEnv.set(input.id, value);
        }
      }
      const labelSyncOnRender = label.inputs.some((input) =>
        [...info.behaviors.get(input.fn)!.reads].some((dep) => info.writtenFields.has(dep))
      );
      body.push(
        ...host.sync(
          [labelNaming(labelSyncEnv), labelActivation(labelSyncEnv)],
          arrow(
            call(member(participant, 'sync'), [
              f.createObjectLiteralExpression([
                property('naming', labelNaming(labelSyncEnv)),
                property('activation', labelActivation(labelSyncEnv)),
              ]),
            ])
          ),
          labelSyncOnRender
        )
      );
    }
    const activation = label.callback
      ? (() => {
          const curScope = names.scope();
          const curName = curScope.take('cur'),
            sourceName = curScope.take('src'),
            withFocus = Boolean(focus && focusTarget);
          const guard = (): ts.Statement =>
            f.createIfStatement(
              publicOwner
                ? f.createLogicalOr(
                    f.createPrefixUnaryExpression(
                      ts.SyntaxKind.ExclamationToken,
                      call(id(curName))
                    ),
                    f.createPrefixUnaryExpression(
                      ts.SyntaxKind.ExclamationToken,
                      call(member(publicOwner.expression, 'active'))
                    )
                  )
                : f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, call(id(curName))),
              f.createReturnStatement()
            );
          const disabledGuard = (): ts.Statement | undefined =>
            rootDisabled.length
              ? f.createIfStatement(
                  rootDisabled
                    .map((fn) => readBehavior(ctx, fn, accepted))
                    .reduce((left, right) => f.createLogicalOr(left, right)),
                  f.createReturnStatement()
                )
              : undefined;
          const needsCurrent = Boolean(
            publicOwner && rootDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
          );
          const guards: ts.Statement[] = [guard()];
          if (needsCurrent)
            guards.push(
              variable(current, call(member(publicOwner!.expression, 'read')), undefined, withFocus)
            );
          const initialDisabled = disabledGuard();
          if (initialDisabled) guards.push(initialDisabled);
          if (withFocus) {
            guards.push(
              exprStmt(
                call(member(focusTarget!, 'focusSelf'), [
                  f.createObjectLiteralExpression(
                    [
                      property(
                        'reason',
                        f.createConditionalExpression(
                          f.createBinaryExpression(
                            id(sourceName),
                            ts.SyntaxKind.EqualsEqualsEqualsToken,
                            f.createStringLiteral('pointer')
                          ),
                          undefined,
                          f.createStringLiteral('pointer'),
                          undefined,
                          f.createStringLiteral('programmatic')
                        )
                      ),
                    ],
                    true
                  ),
                ])
              )
            );
            guards.push(guard());
            if (needsCurrent)
              guards.push(
                exprStmt(
                  f.createAssignment(id(current), call(member(publicOwner!.expression, 'read')))
                )
              );
            const recheckedDisabled = disabledGuard();
            if (recheckedDisabled) guards.push(recheckedDisabled);
          }
          guards.push(
            exprStmt(
              call(actions('observeNativeAction'), [
                invokeBehavior(ctx, label.callback!, [], accepted),
              ])
            )
          );
          return functionArrow(
            withFocus ? [param(curName), param(sourceName)] : [param(curName)],
            block(guards)
          );
        })()
      : undefined;
    const labelAttachEnv = hasDynamicLabelOptions && captureInRender ? new Map(live) : live;
    if (hasDynamicLabelOptions && captureInRender) {
      for (const input of ir.props) {
        const value = inputReads.get(input.id);
        if (value) labelAttachEnv.set(input.id, value);
      }
    }
    const attachArgs: ts.Expression[] = [
      id(root),
      id(signal),
      f.createObjectLiteralExpression([
        property('naming', labelNaming(labelAttachEnv)),
        property('activation', labelActivation(labelAttachEnv)),
      ]),
    ];
    if (activation) attachArgs.push(activation);
    else if (triggerRoute) attachArgs.push(id('undefined'));
    if (triggerRoute) attachArgs.push(triggerRoute);
    viewGroups.push(exprStmt(call(member(participant, 'attach'), attachArgs)));
  }
}
