import type { Prototype } from '@proto.ui/core';
import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import {
  resizableRoot as resizableRootProto,
  resizablePanel as resizablePanelProto,
  resizableHandle as resizableHandleProto,
  type DuostrapResizableHandleProps,
} from './resizable.proto';

export const resizableRoot: Prototype<ResizableRootProps, ResizableRootExposes> =
  resizableRootProto as unknown as Prototype<ResizableRootProps, ResizableRootExposes>;
export { resizableRoot as duostrapResizableRoot };
export const resizablePanel: Prototype<ResizablePanelProps, ResizablePanelExposes> =
  resizablePanelProto as unknown as Prototype<ResizablePanelProps, ResizablePanelExposes>;
export { resizablePanel as duostrapResizablePanel };
export const resizableHandle: Prototype<DuostrapResizableHandleProps, ResizableHandleExposes> =
  resizableHandleProto as unknown as Prototype<
    DuostrapResizableHandleProps,
    ResizableHandleExposes
  >;
export { resizableHandle as duostrapResizableHandle };
export type * from '@proto.ui/prototypes-base/resizable';
export type { DuostrapResizableHandleProps } from './resizable.proto';
