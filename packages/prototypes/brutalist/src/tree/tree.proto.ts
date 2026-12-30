import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PANEL_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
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
import { defineAsHook, definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseState } from '../transition/base-state';
import { asTreeRoot, asTreeItem, asTreeGroup, asTreeToggle } from '@proto.ui/prototypes-base/tree';
export type * from '@proto.ui/prototypes-base/tree';
export type BrutalistTreeToggleSize = 'default' | 'icon';
export interface BrutalistTreeToggleProps extends TreeToggleProps {
  size?: BrutalistTreeToggleSize;
}

export const treeRoot = definePrototype({
  name: 'brutalist-tree-root',
  setup(def) {
    asTreeRoot();
    def.rule({
      when: () => true,
      style: tw(
        `${BRUTALIST_PANEL_TOKENS} shadow-[4px_4px_0_0_#000] min-w-0 max-w-full flex flex-col gap-1.5 p-3`
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<TreeRootProps, TreeRootExposes>;
export { treeRoot as brutalistTreeRoot };

export const treeItem = definePrototype({
  name: 'brutalist-tree-item',
  setup(def) {
    const behavior = asTreeItem();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[brutalist-tree] Item state unavailable.');
    const selected = baseState(def, 'selected', state.selected);
    const disabled = baseState(def, 'disabled', state.disabled);
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    const hovered = def.state.define('brutalistTreeItemPointerPaint', { initialize: () => false });
    const enter = def.action('enterItem', (run) => run.set(hovered, !run.get(disabled)));
    const clear = def.action('clearHover', (run) => run.set(hovered, false));
    def.event.on('pointer.enter', enter);
    def.event.on('pointer.leave', clear);
    def.event.on('pointer.cancel', clear);
    def.lifecycle.onUnmounted(clear);
    def.observe(
      disabled,
      def.action('clearDisabledHover', (run) => {
        if (run.get(disabled)) run.set(hovered, false);
      })
    );
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full flex items-center gap-2 rounded-base border-2 border-transparent px-3 py-2 text-sm font-medium text-foreground cursor-pointer select-none'
      ),
    });
    def.rule({
      when: (w) => !w.get(selected),
      style: tw('font-sans'),
    });
    def.rule({
      when: (w) => w.get(hovered) && !w.get(disabled) && !w.get(selected),
      style: tw('bg-secondary-background border-black'),
    });
    def.rule({
      when: (w) => w.get(selected),
      style: tw('bg-main text-main-foreground border-black font-heading font-bold'),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('opacity-50 cursor-default'),
    });
    return (r) => r.slot();
  },
}) as Prototype<TreeItemProps, TreeItemExposes>;
export { treeItem as brutalistTreeItem };

export const treeGroup = definePrototype({
  name: 'brutalist-tree-group',
  setup(def) {
    const behavior = asTreeGroup();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[brutalist-tree] Group state unavailable.');
    const direction = baseState(def, 'direction', state.direction);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground font-sans font-medium grid gap-1'),
    });
    def.rule({
      when: (w) => w.get(direction) === 'ltr',
      style: tw('ml-3 border-l border-black pl-3'),
    });
    def.rule({
      when: (w) => w.get(direction) === 'rtl',
      style: tw('mr-3 border-r border-black pr-3'),
    });
    return (r) => r.slot();
  },
}) as Prototype<TreeGroupProps, TreeGroupExposes>;
export { treeGroup as brutalistTreeGroup };

const asTreeTogglePaint = defineAsHook({
  name: 'as-brutalist-tree-toggle-paint',
  setup(def) {
    const { size } = def.props.define({
      size: {
        type: 'enum',
        options: ['default', 'icon'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const toggle = asTreeToggle();
    const { focusVisible, disabled, pressed } = toggle.getAsHookHandle!('as-button')!;
    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black shadow-[4px_4px_0_0_#000] bg-secondary-background text-foreground min-w-0 max-w-full inline-flex shrink-0 items-center justify-center font-heading font-bold text-sm select-none cursor-pointer'
      ),
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (w) => w.get(size) === 'default',
      style: tw('min-h-8 px-2.5 py-1'),
    });
    def.rule({
      when: (w) => w.get(size) === 'icon',
      style: tw('h-7 w-7 p-0'),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('opacity-50 cursor-default shadow-none'),
    });
    // Presentation consumes the existing owner; no second interaction hook.
    def.rule({
      when: (w) => w.get(pressed) && !w.get(disabled),
      style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
  },
});

// Base Tree Toggle 通过嵌套 Button 的借用句柄写入禁用状态，需在外层安装一次。
export const treeToggle: Prototype<BrutalistTreeToggleProps, TreeToggleExposes> = {
  name: 'brutalist-tree-toggle',
  modules: asTreeToggle.modules,
  setup() {
    asTreeTogglePaint();
    return (r) => r.slot();
  },
};
export { treeToggle as brutalistTreeToggle };
