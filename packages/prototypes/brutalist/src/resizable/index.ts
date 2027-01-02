import type { Prototype } from '@proto.ui/core';
import {
  resizableRoot as root,
  resizablePanel as panel,
  resizableHandle as handle,
} from './resizable.proto';
import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
export type * from '@proto.ui/prototypes-base/resizable';

export type BrutalistResizableRootProps = ResizableRootProps & {
  /** Top-level default carries the outer 5px frame and hard 4px shadow; nested groups stay borderless. */
  variant?: 'default' | 'nested';
};
export type BrutalistResizablePanelProps = ResizablePanelProps;
export type BrutalistResizableHandleProps = ResizableHandleProps & {
  /** Optional Neobrutalist grip badge inside the single handle owner. */
  withHandle?: boolean;
};

export const resizableRoot = root as Prototype<BrutalistResizableRootProps, ResizableRootExposes>;
export const resizablePanel = panel as Prototype<
  BrutalistResizablePanelProps,
  ResizablePanelExposes
>;
export const resizableHandle = handle as Prototype<
  BrutalistResizableHandleProps,
  ResizableHandleExposes
>;
export {
  resizableRoot as brutalistResizableRoot,
  resizablePanel as brutalistResizablePanel,
  resizableHandle as brutalistResizableHandle,
};
