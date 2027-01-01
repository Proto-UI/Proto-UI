import type { Prototype } from '@proto.ui/core';
import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
} from '@proto.ui/prototypes-base/resizable';
import root from './root.proto';
import panel from './panel.proto';

export type * from '@proto.ui/prototypes-base/resizable';
export type LiquidGlassResizableRootProps = ResizableRootProps & {
  /** Top-level default applies concentric rounded-2xl framing; nested groups stay unframed to avoid chrome stacking. */
  variant?: 'default' | 'nested';
  /** Auto enables translucent layering when user preferences allow; opaque forces solid fallback fills. */
  material?: 'auto' | 'opaque';
};
export type LiquidGlassResizablePanelProps = ResizablePanelProps;
export const resizableRoot = root as Prototype<LiquidGlassResizableRootProps, ResizableRootExposes>;
export const resizablePanel = panel as Prototype<
  LiquidGlassResizablePanelProps,
  ResizablePanelExposes
>;
export { resizableRoot as liquidGlassResizableRoot, resizablePanel as liquidGlassResizablePanel };
export {
  resizableHandle,
  liquidGlassResizableHandle,
  type LiquidGlassResizableHandleProps,
} from './resizable.proto';
