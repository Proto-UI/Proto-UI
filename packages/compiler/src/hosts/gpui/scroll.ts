/** What a scrolling root asks of GPUI. */
import type { CapabilityMetaByKind, CapabilityUse } from '../../ir.ts';
import { capInput } from '../gpui-bindings.ts';

type ScrollUse = Extract<CapabilityUse, { kind: 'scroll' }>;

export interface GpuiScroll {
  readonly axis: 'vertical' | 'horizontal' | 'both';
  /** The action that receives the facts of a surface with two axes. */
  readonly publish: string | undefined;
  /** The family that draws the scrollbars. */
  readonly chrome: CapabilityMetaByKind['scroll']['chrome'];
  /** Whether the family's scrollbars show. GPUI draws none of its own to prefer to them. */
  readonly composed: boolean;
  readonly preserveAnchor: string | undefined;
  readonly position: string | undefined;
  readonly callback: string | undefined;
}

export function gpuiScroll(use: ScrollUse): GpuiScroll {
  const { mode, meta, callback } = use;
  const projection = use.policies?.projection;
  return {
    axis: mode === 'horizontal' || mode === 'both' ? mode : 'vertical',
    publish: meta?.publish,
    chrome: meta?.chrome,
    composed: projection === 'composed' || (projection !== 'system' && Boolean(meta?.chrome)),
    preserveAnchor: capInput(use, 'preserveAnchor'),
    position: capInput(use, 'position'),
    callback,
  };
}
