import { definePrototype } from '@proto.ui/core';
import {
  asContextMenuItem,
  type ContextMenuItemProps as BaseContextMenuItemProps,
  type ContextMenuItemExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { setupMenuRow } from '../menu-row';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype<ContextMenuItemProps, ContextMenuItemExposes>({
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
  name: 'liquid-glass-context-menu-item',
  modules: asContextMenuItem.modules,
  setup(def) {
    const behavior = asContextMenuItem();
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
