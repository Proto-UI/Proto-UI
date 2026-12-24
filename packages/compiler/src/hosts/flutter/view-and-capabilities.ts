/** Flutter view tree rendering, capability wrappers, overlay portal, and build() method assembly. */

import type { Class, Expr, Member } from '../../emit/dart-ast.ts';
import type { FlutterBodyContext } from './ast.ts';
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
  const { body } = ctx;
  const painters: Class[] = [];
  const render = createFlutterViewRenderer(ctx, painters);
  const root = body.view.kind === 'element' ? body.view : undefined;
  const local = wrapLocalEvents(ctx, render(body.view, true), root);
  const state: FlutterWrapState = {
    tree: local.tree,
    shownPart: undefined,
    controlTargets: undefined,
  };
  applyFlutterCapabilityWrappers(ctx, state);
  const buildTree = finishFlutterViewTree(ctx, state.tree, root, local);
  const build = buildFlutterBuildMethod(ctx, buildTree);
  return { build, painters, shownPart: state.shownPart, controlTargets: state.controlTargets };
}
