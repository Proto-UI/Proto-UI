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
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asTreeRoot, asTreeItem, asTreeGroup, asTreeToggle } from '@proto.ui/prototypes-base/tree';
import { useTreeItemPaint, useTreeGroupPaint, useTreeTogglePaint } from './paint';
export type * from '@proto.ui/prototypes-base/tree';

// Tree is a Proto extension. Its ordinary content uses less/navs.less .nav-list
// inside a classic .well frame and its expansion command uses .btn-mini, not an
// upstream Tree API. Base remains the only hierarchy, selection, expansion and
// navigation owner.
export const treeRoot = definePrototype({
  name: 'duostrap-tree-root',
  setup(def) {
    asTreeRoot();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 max-w-full m-0 px-[12px] py-[8px] list-none rounded-[4px] border border-[#e5e5e5] bg-[#f5f5f5] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] font-sans text-[14px] leading-[20px] text-[#333]'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<TreeRootProps, TreeRootExposes>;
export { treeRoot as duostrapTreeRoot };

export const treeItem = definePrototype({
  name: 'duostrap-tree-item',
  setup() {
    const behavior = asTreeItem();
    const state = behavior.stateHandles!;
    useTreeItemPaint(state);
    return (r) => r.slot();
  },
}) as unknown as Prototype<TreeItemProps, TreeItemExposes>;
export { treeItem as duostrapTreeItem };

export const treeGroup = definePrototype({
  name: 'duostrap-tree-group',
  setup() {
    const behavior = asTreeGroup();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[duostrap-tree] Group state unavailable.');
    useTreeGroupPaint(state);
    return (r) => r.slot();
  },
}) as unknown as Prototype<TreeGroupProps, TreeGroupExposes>;
export { treeGroup as duostrapTreeGroup };

const treeTogglePaint = definePrototype({
  name: 'duostrap-tree-toggle',
  setup() {
    return (r) => r.slot();
  },
}) as unknown as Prototype<TreeToggleProps, TreeToggleExposes>;

// Base Tree Toggle 通过嵌套 Button 的借用句柄写入禁用状态，需在外层安装一次。
export const treeToggle: Prototype<TreeToggleProps, TreeToggleExposes> = {
  ...treeTogglePaint,
  modules: asTreeToggle.modules,
  setup() {
    const toggle = asTreeToggle();
    const button = toggle.getAsHookHandle!('as-button')!;
    const state = button.stateHandles;
    if (!state) throw new Error('[duostrap-tree] Required inherited Button states unavailable.');
    useTreeTogglePaint(state);
    return (r) => r.slot();
  },
};
export { treeToggle as duostrapTreeToggle };
