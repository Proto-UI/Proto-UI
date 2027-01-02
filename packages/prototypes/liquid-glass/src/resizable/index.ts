import type { Prototype } from '@proto.ui/core';
import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import root from './root.proto';
import panel from './panel.proto';
import handle from './handle.proto';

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
export type LiquidGlassResizableHandleProps = ResizableHandleProps & {
  /** Show a floating rounded-full capsule grabber inside the single handle owner. */
  withHandle?: boolean;
  /** Visual hierarchy for the grabber capsule. */
  prominence?: 'regular' | 'prominent';
  /** Auto enables translucent layering when user preferences allow; opaque forces solid fallback fills. */
  material?: 'auto' | 'opaque';
};

export const resizableHandle = handle as Prototype<
  LiquidGlassResizableHandleProps,
  ResizableHandleExposes
>;
export { resizableHandle as liquidGlassResizableHandle };
