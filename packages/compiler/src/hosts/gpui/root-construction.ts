/**
 * Rooted (non-scoped) mount construction and context/lifecycle methods for GPUI:
 * `mount`, capture setters, `child_scope`, `rebind`, release observers, context bindings,
 * provider refresh, and unmounted cleanup hooks.
 */
import type { Item } from '../../emit/rust-ast.ts';
import {
  captureInits,
  dispatchGpuiEntry,
  gpuiAxisInitStmts,
  gpuiClosure as closure,
  gpuiGeometryInitStmts,
  gpuiReportFailure as report,
  gpuiScrollInitStmts,
} from '../gpui-bindings.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { buildRootMountItems } from './root-construction-mount.ts';
import { buildContextBindingItems, buildKeyedRebindItems } from './root-construction-context.ts';
import {
  buildProviderRefreshItems,
  buildReleaseItems,
  buildUnmountedItems,
} from './root-construction-lifecycle.ts';

export function buildRootConstruction(ctx: GpuiComponentContext): Item[] {
  const { b, N } = ctx;
  const missing = b.contexts.filter(
    (k) => !b.optionalContexts.has(k) && !b.requirements.some((r) => r.index === k)
  );
  if (missing.length)
    throw new Error(`GPUI internal error: ${N} reads context keys it does not require.`);

  const out: Item[] = [
    ...buildRootMountItems(ctx, {
      closure,
      dispatchGpuiEntry,
      gpuiGeometryInitStmts,
      gpuiAxisInitStmts,
      gpuiScrollInitStmts,
      captureInits,
    }),
    ...buildReleaseItems(ctx),
  ];
  out.push(...buildKeyedRebindItems(ctx, { closure }));
  out.push(...buildContextBindingItems(ctx));
  out.push(...buildProviderRefreshItems(ctx, { closure }));
  out.push(...buildUnmountedItems(ctx, { closure, report }));
  return out;
}
