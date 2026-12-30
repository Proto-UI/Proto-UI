import type { Prototype } from '@proto.ui/core';
import type {
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListContentProps,
  VirtualListContentExposes,
} from '@proto.ui/prototypes-base/virtual-list';
import {
  virtualListRoot as virtualListRootProto,
  virtualListViewport as virtualListViewportProto,
  virtualListContent as virtualListContentProto,
} from './virtual-list.proto';

export const virtualListRoot: Prototype<VirtualListRootProps, VirtualListRootExposes> =
  virtualListRootProto as unknown as Prototype<VirtualListRootProps, VirtualListRootExposes>;
export { virtualListRoot as duostrapVirtualListRoot };
export const virtualListViewport: Prototype<VirtualListViewportProps, VirtualListViewportExposes> =
  virtualListViewportProto as unknown as Prototype<
    VirtualListViewportProps,
    VirtualListViewportExposes
  >;
export { virtualListViewport as duostrapVirtualListViewport };
export const virtualListContent: Prototype<VirtualListContentProps, VirtualListContentExposes> =
  virtualListContentProto as unknown as Prototype<
    VirtualListContentProps,
    VirtualListContentExposes
  >;
export { virtualListContent as duostrapVirtualListContent };
export type * from '@proto.ui/prototypes-base/virtual-list';
