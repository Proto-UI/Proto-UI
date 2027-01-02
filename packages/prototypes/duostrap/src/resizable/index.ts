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
export type DuostrapResizableHandleProps = ResizableHandleProps & {
  /** Draw the optional grip inside the single interactive separator. */
  withHandle?: boolean;
};

export const resizableRoot = root as Prototype<ResizableRootProps, ResizableRootExposes>;
export const resizablePanel = panel as Prototype<ResizablePanelProps, ResizablePanelExposes>;
export const resizableHandle = handle as Prototype<
  DuostrapResizableHandleProps,
  ResizableHandleExposes
>;
export {
  resizableRoot as duostrapResizableRoot,
  resizablePanel as duostrapResizablePanel,
  resizableHandle as duostrapResizableHandle,
};
