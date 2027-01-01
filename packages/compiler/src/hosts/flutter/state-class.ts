/** Flutter State class assembly: fields, context reads, anatomy parts, lifecycle, and dispose. */

import type { Class, Expr, Member, Type } from '../../emit/dart-ast.ts';
import type { FlutterBodyContext } from './ast.ts';
import { buildBeginViewMethod } from './state-methods.ts';
import { buildFallbackPropSupport } from './widget-and-handle.ts';
import {
  appendStateDispose,
  appendStateFields,
  appendStateLifecycleMethods,
  buildContextMembers,
  buildPartInits,
  buildStateHooks,
  buildStateStorage,
} from './state-members.ts';

export function buildStateClass(
  ctx: FlutterBodyContext,
  build: Member,
  viewMeta: {
    readonly shownPart?: { readonly family: string; readonly key: Expr };
    readonly controlTargets?: Expr;
  },
  partTypes: readonly Type[],
  partCallbacks: ReadonlyMap<string, Expr>
): Class {
  const { fw } = ctx.lib;
  const { widget, stateCls, hasHandle, hasViewEpoch } = ctx;
  const stateMembers: (Member | undefined)[] = [];
  const { storage, fieldInits } = buildStateStorage(ctx);
  const hooks = buildStateHooks(ctx);
  const { contextFields, contextInits, contextDeps } = buildContextMembers(ctx);
  const partInits = buildPartInits(ctx, viewMeta, partCallbacks);
  appendStateFields(ctx, contextFields, storage, viewMeta.shownPart, stateMembers);
  const { fallbackInitStmts, fallbackUpdateStmts, fallbackMethods } = buildFallbackPropSupport(ctx);
  appendStateLifecycleMethods(
    ctx,
    {
      contextInits,
      fieldInits,
      nativeInitStmts: hooks.nativeInitStmts,
      partInits,
      contextDeps,
      depStmts: hooks.depStmts,
      updateStmts: hooks.updateStmts,
      oldWidgetName: hooks.oldWidgetName,
      fallbackInitStmts,
      fallbackUpdateStmts,
    },
    stateMembers
  );
  const hostMethods: Member[] = [];
  if (hasViewEpoch) {
    hostMethods.push(buildBeginViewMethod(ctx), hooks.endViewMethod!);
  }
  hostMethods.push(...fallbackMethods, ...hooks.globalInputMethods, ...hooks.focusSyncMethods);
  if (hooks.observerMethod) hostMethods.push(hooks.observerMethod);
  appendStateDispose(ctx, stateMembers);
  const drawn: Member =
    build.kind === 'method' && Array.isArray(build.body)
      ? { ...build, body: [...hooks.nativeBuildStmts, ...build.body] }
      : build;
  for (const m of [...hostMethods, ...hooks.methods, drawn]) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(m);
  }
  return {
    kind: 'class',
    name: stateCls,
    extends: { name: fw('State'), args: [{ name: widget }] },
    ...(!hasHandle && partTypes.length ? { implements: [...partTypes] } : {}),
    members: stateMembers,
  };
}
