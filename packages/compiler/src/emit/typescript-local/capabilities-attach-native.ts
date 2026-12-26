import type { PublishSegmentFn } from './tasks-and-actions.ts';
import type { PublicControllerState } from './capabilities-controls.ts';
import { call, factory as f, identifier as id, member } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param } from '../typescript-flow.ts';
import { invokeBehavior } from './expressions.ts';
import { exprStmt, functionArrow } from './types.ts';
import ts from 'typescript';
import type { LowerBodyContext } from './types.ts';

function directPreferenceField(ctx: LowerBodyContext, key: string) {
  const fn = ctx.functions.get(key)!;
  const [write, commit, end] = fn.body;
  if (
    !ctx.info.behaviors.get(key)!.execution.reenter ||
    fn.params.length !== 1 ||
    fn.body.length !== 3 ||
    write?.kind !== 'set' ||
    write.value.kind !== 'ref' ||
    write.value.id !== fn.params[0]!.id ||
    commit?.kind !== 'commit' ||
    commit.effects.length ||
    commit.fields.length !== 1 ||
    commit.fields[0] !== write.target ||
    end?.kind !== 'return' ||
    end.value ||
    ctx.ir.capabilities.some((c) => c.kind !== 'preferences' && c.kind !== 'style-rule')
  )
    return;
  return write.target;
}

export function emitPreferenceObserverAttach(
  ctx: LowerBodyContext,
  controllers: PublicControllerState,
  publishSegment: PublishSegmentFn
): void {
  const { preferences, preferenceItems, preferenceObserver } = controllers;
  const { names, publicOwner, actions, reservedProps, accepted, viewGroups, root, signal } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const preferencePublish = preferences?.meta?.publish;
  if (preferencePublish && preferenceObserver && preferenceItems.length) {
    const values = names.take('$preferenceValues');
    const input = (index: number) =>
      f.createElementAccessExpression(id(values), f.createNumericLiteral(index));
    const target = directPreferenceField(ctx, preferencePublish);
    const dispatch = target
      ? call(actions('dispatchAction'), [
          owner,
          functionArrow(
            [],
            block(
              publishSegment(new Map([[target, f.createNonNullExpression(input(0))]]))(
                [target],
                names.scope()
              )
            )
          ),
        ])
      : invokeBehavior(
          ctx,
          preferencePublish,
          preferenceItems.map((_, index) => input(index)),
          accepted
        );
    if (target) ctx.inlinePublisher = preferencePublish;
    viewGroups.push(
      exprStmt(
        call(member(preferenceObserver, 'attach'), [
          id(root),
          id(signal),
          functionArrow(
            [param(values)],
            block([exprStmt(call(actions('observeNativeAction'), [dispatch]))])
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
