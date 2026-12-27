/** Flutter view tree rendering, capability wrappers, overlay portal, and build() method assembly. */

import type { Class, Expr, Member } from '../../emit/dart-ast.ts';
import { semanticsWidget, type FlutterBodyContext } from './ast.ts';
import { wrapLocalEvents } from './events.ts';
import { createFlutterViewRenderer } from './view-render.ts';
import {
  applyFlutterCapabilityWrappers,
  buildFlutterBuildMethod,
  finishFlutterViewTree,
  type FlutterWrapState,
} from './view-wrappers.ts';

export interface FlutterViewResult {
  readonly build: Member;
  readonly painters: Class[];
  readonly shownPart?: { readonly family: string; readonly key: Expr };
  readonly controlTargets?: Expr;
}

export function buildViewAndMethod(ctx: FlutterBodyContext): FlutterViewResult {
  const painters: Class[] = [];
  const render = createFlutterViewRenderer(ctx, painters);
  const renderRoot = ctx.info.nativeRootView;
  if (!renderRoot) throw new TypeError('Flutter requires a planned explicit Root Surface carrier.');
  const root = renderRoot;
  const local = wrapLocalEvents(ctx, render(renderRoot, true), root);
  const state: FlutterWrapState = {
    tree: local.tree,
    shownPart: undefined,
    controlTargets: undefined,
  };
  if (
    ctx.info.nativeRootView?.tag === 'button' &&
    !ctx.capOf('accessible') &&
    !local.pressGroups.length
  )
    state.tree = semanticsWidget(ctx.lib.fw, ctx.lowered, true, undefined, state.tree);
  applyFlutterCapabilityWrappers(ctx, state);
  const buildTree = finishFlutterViewTree(ctx, state.tree, root, local);
  const build = buildFlutterBuildMethod(ctx, buildTree);
  return { build, painters, shownPart: state.shownPart, controlTargets: state.controlTargets };
}
