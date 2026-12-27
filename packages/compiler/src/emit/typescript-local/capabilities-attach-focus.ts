import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import { arrow, capInputFn, exprStmt, functionArrow } from './types.ts';
import ts from 'typescript';
import type { LowerBodyContext } from './types.ts';

export function emitFocusTargetAttach(ctx: LowerBodyContext) {
  const {
    info,
    names,
    publicOwner,
    focus,
    actions,
    current,
    accepted,
    viewGroups,
    triggerRoute,
    focusTarget,
    root,
    signal,
    rootDisabled,
  } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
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
}

export function emitFocusRovingMemberAttach(ctx: LowerBodyContext) {
  const { focus, live, viewGroups, focusRovingMember, root, signal } = ctx;
  if (focusRovingMember && focus) {
    const status: ts.ObjectLiteralElementLike[] = [];
    for (const name of ['selected', 'active'] as const) {
      const fn = capInputFn(focus, name);
      if (fn) status.push(property(name, readBehavior(ctx, fn, live)));
    }
    const navigation = capInputFn(focus, 'navParticipation');
    if (navigation) {
      const value = readBehavior(ctx, navigation, live);
      status.push(
        property(
          'navParticipation',
          ts.isStringLiteral(value)
            ? value
            : f.createConditionalExpression(
                f.createStrictEquality(value, f.createStringLiteral('none')),
                undefined,
                f.createStringLiteral('none'),
                undefined,
                f.createStringLiteral('auto')
              )
        )
      );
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
}

export function emitFocusRovingProviderAttach(ctx: LowerBodyContext) {
  const { imports, focusRovingCap, live, viewGroups, focusRovingProvider, root, signal } = ctx;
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
}
