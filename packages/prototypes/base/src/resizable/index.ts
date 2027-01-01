import type { Prototype } from '@proto.ui/core';
import resizableRootProto, { asResizableRoot } from './root.proto';
import resizablePanelProto, { asResizablePanel } from './panel.proto';
import resizableHandleProto, { asResizableHandle } from './handle.proto';
import type {
  ResizableHandleExposes,
  ResizableHandleProps,
  ResizablePanelExposes,
  ResizablePanelProps,
  ResizableRootExposes,
  ResizableRootProps,
} from './types';

export type * from './types';
export { RESIZABLE_CONTEXT, RESIZABLE_FAMILY, type ResizableContext } from './authoring';
export const resizableRoot: Prototype<ResizableRootProps, ResizableRootExposes> =
  resizableRootProto as Prototype<ResizableRootProps, ResizableRootExposes>;
export const resizablePanel: Prototype<ResizablePanelProps, ResizablePanelExposes> =
  resizablePanelProto as Prototype<ResizablePanelProps, ResizablePanelExposes>;
export const resizableHandle: Prototype<ResizableHandleProps, ResizableHandleExposes> =
  resizableHandleProto as Prototype<ResizableHandleProps, ResizableHandleExposes>;
export { asResizableRoot, asResizablePanel, asResizableHandle };
