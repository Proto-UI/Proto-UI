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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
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
