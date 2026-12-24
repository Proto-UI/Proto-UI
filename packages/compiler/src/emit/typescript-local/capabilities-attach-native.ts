import type { PublicControllerState } from './capabilities-controls.ts';
import { call, factory as f, identifier as id, member } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param } from '../typescript-flow.ts';
import { invokeBehavior } from './expressions.ts';
import { exprStmt, functionArrow } from './types.ts';
import ts from 'typescript';
import type { LowerBodyContext } from './types.ts';

export function emitPreferenceObserverAttach(
  ctx: LowerBodyContext,
  controllers: PublicControllerState
): void {
  const { preferences, preferenceItems, preferenceObserver } = controllers;
  const { names, publicOwner, actions, reservedProps, accepted, viewGroups, root, signal } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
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
}

export function emitNativeControlAttach(
  ctx: LowerBodyContext,
  nativeControlVar: ts.Identifier | undefined
): void {
  const { names, actions, accepted, viewGroups, nativeCap, root, signal } = ctx;
  const snapshot = accepted;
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
}
