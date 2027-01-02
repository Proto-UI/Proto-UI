/** View-epoch attach bindings (focus, presses, anatomy, followers), part relations, and control-label lowering. */
import ts from 'typescript';
import { reject } from '../../targets/validate.ts';
import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import type { PublishSegmentFn } from './tasks-and-actions.ts';
import type { PublicControllerState } from './capabilities-controls.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import {
  arrow,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
  type ViewFollower,
} from './types.ts';
import {
  emitFocusTargetAttach,
  emitFocusRovingMemberAttach,
  emitFocusRovingProviderAttach,
} from './capabilities-attach-focus.ts';
import { emitPressAttachBindings } from './capabilities-attach-press.ts';
import {
  emitPreferenceObserverAttach,
  emitNativeControlAttach,
} from './capabilities-attach-native.ts';
import {
  emitPartClaimAttachBindings,
  emitPartRelationsAttach,
} from './capabilities-attach-parts.ts';

export function emitViewAttachBindings(
  ctx: LowerBodyContext,
  followers: readonly ViewFollower[],
  nativeControlVar: ts.Identifier | undefined,
  controllers: PublicControllerState,
  publishSegment: PublishSegmentFn
): void {
  emitFocusTargetAttach(ctx);
  emitFocusRovingMemberAttach(ctx);
  emitPreferenceObserverAttach(ctx, controllers, publishSegment);
  emitPressAttachBindings(ctx);
  emitNativeControlAttach(ctx, nativeControlVar);
  const { root, signal, viewGroups } = ctx;
  for (const follower of followers) viewGroups.push(...follower.attach(root, signal));
  emitFocusRovingProviderAttach(ctx);
  emitPartClaimAttachBindings(ctx);
  emitPartRelationsAttach(ctx);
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
      relations = accessible.meta?.relations ?? [],
      relationGroups = accessible.meta?.relationGroups ?? [];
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
    for (const group of relationGroups) {
      factExprs.push(
        f.createObjectLiteralExpression([
          property('kind', f.createStringLiteral('partGroup')),
          property('family', f.createStringLiteral(group.family)),
          property('attribute', f.createStringLiteral(`aria-${group.key.toLowerCase()}`)),
          property('role', f.createStringLiteral(group.role)),
          property('targetKeys', keyValue(group.keys)),
          ...(group.includeSelf ? [property('includeSelf', f.createTrue())] : []),
          property('mode', f.createStringLiteral('append')),
        ])
      );
    }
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
      ...relationGroups.map((group) => keyValue(group.keys)),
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
    const pair = label.meta?.pair,
      participant = id(ctx.anatomyLabelName ?? names.take('$labelParticipant')),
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
      host.stable(
        participant.text,
        pair
          ? call(id(imports.add(module, 'createAnatomyLabelParticipant')), [
              f.createStringLiteral(pair.labelRole),
              f.createStringLiteral(pair.targetRole),
            ])
          : call(id(imports.add(module, 'createLabelParticipant')))
      ),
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
