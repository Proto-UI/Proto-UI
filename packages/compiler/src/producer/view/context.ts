import ts from 'typescript';
import type * as IR from '../../ir.ts';
import type { CompBuilder, ProducerHost, StaticEnv } from '../context.ts';

export interface ViewLoweringContext {
  host: ProducerHost;
  comp: CompBuilder;
  renderFn: ts.FunctionLikeDeclaration;
  renderSym: ts.Symbol | undefined;
  topRenderEnv: StaticEnv;
  state: { slotCount: number };
  childExprs: Map<IR.ChildView, ts.Expression>;
}

export function createViewLoweringContext(
  host: ProducerHost,
  comp: CompBuilder,
  renderFn: ts.FunctionLikeDeclaration,
  renderSym: ts.Symbol | undefined
): ViewLoweringContext {
  return {
    host,
    comp,
    renderFn,
    renderSym,
    topRenderEnv: new Map(host.staticEnv),
    state: { slotCount: 0 },
    childExprs: new Map<IR.ChildView, ts.Expression>(),
  };
}
