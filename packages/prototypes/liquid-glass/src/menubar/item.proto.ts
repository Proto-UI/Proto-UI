import { definePrototype } from '@proto.ui/core';
import {
  asMenubarItem,
  type MenubarItemProps as BaseMenubarItemProps,
  type MenubarItemExposes,
} from '@proto.ui/prototypes-base/menubar';
import { setupMenuRow } from '../menu-row';

export type MenubarItemProps = BaseMenubarItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype<MenubarItemProps, MenubarItemExposes>({
  name: 'liquid-glass-menubar-item',
  modules: asMenubarItem.modules,
  setup(def) {
    const behavior = asMenubarItem();
    const state = (name: 'disabled' | 'focused' | 'focusVisible' | 'hovered' | 'pressed') =>
      behavior.getState!(name)!;
    setupMenuRow(
      def,
      {
        disabled: state('disabled'),
        focused: state('focused'),
        focusVisible: state('focusVisible'),
        hovered: state('hovered'),
        pressed: state('pressed'),
      },
      false
    );
    return behavior.render;
  },
});
