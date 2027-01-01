import type { Prototype } from '@proto.ui/core';
import type {
  ResizableHandleExposes,
  ResizablePanelExposes,
  ResizableRootExposes,
} from '@proto.ui/prototypes-base/resizable';
import handleProto from './handle.proto';
import panelProto from './panel.proto';
import rootProto from './root.proto';
import type {
  ShadcnResizableHandleProps,
  ShadcnResizablePanelProps,
  ShadcnResizableRootProps,
} from './types';

export type * from '@proto.ui/prototypes-base/resizable';
export type * from './types';
export const resizableRoot = rootProto as unknown as Prototype<
  ShadcnResizableRootProps,
  ResizableRootExposes
>;
export { resizableRoot as shadcnResizableRoot };
export const resizablePanel = panelProto as unknown as Prototype<
  ShadcnResizablePanelProps,
  ResizablePanelExposes
>;
export { resizablePanel as shadcnResizablePanel };
export const resizableHandle = handleProto as unknown as Prototype<
  ShadcnResizableHandleProps,
  ResizableHandleExposes
>;
export { resizableHandle as shadcnResizableHandle };
