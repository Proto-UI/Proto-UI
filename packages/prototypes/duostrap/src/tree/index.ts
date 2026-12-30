import type { Prototype } from '@proto.ui/core';
import type {
  TreeRootProps,
  TreeRootExposes,
  TreeItemProps,
  TreeItemExposes,
  TreeGroupProps,
  TreeGroupExposes,
  TreeToggleProps,
  TreeToggleExposes,
} from '@proto.ui/prototypes-base/tree';
import {
  treeRoot as treeRootProto,
  treeItem as treeItemProto,
  treeGroup as treeGroupProto,
  treeToggle as treeToggleProto,
} from './tree.proto';

export const treeRoot: Prototype<TreeRootProps, TreeRootExposes> =
  treeRootProto as unknown as Prototype<TreeRootProps, TreeRootExposes>;
export { treeRoot as duostrapTreeRoot };
export const treeItem: Prototype<TreeItemProps, TreeItemExposes> =
  treeItemProto as unknown as Prototype<TreeItemProps, TreeItemExposes>;
export { treeItem as duostrapTreeItem };
export const treeGroup: Prototype<TreeGroupProps, TreeGroupExposes> =
  treeGroupProto as unknown as Prototype<TreeGroupProps, TreeGroupExposes>;
export { treeGroup as duostrapTreeGroup };
export const treeToggle: Prototype<TreeToggleProps, TreeToggleExposes> =
  treeToggleProto as unknown as Prototype<TreeToggleProps, TreeToggleExposes>;
export { treeToggle as duostrapTreeToggle };
export type * from '@proto.ui/prototypes-base/tree';
