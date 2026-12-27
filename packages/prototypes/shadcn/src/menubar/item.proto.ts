import { definePrototype } from '@proto.ui/core';
import { asMenubarItem } from '@proto.ui/prototypes-base/menubar';
import type { MenubarItemProps, MenubarItemExposes } from './types';
import { setupMenuItemPaint } from '../dropdown/visual';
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
  name: 'shadcn-menubar-item',
  modules: asMenubarItem.modules,
  setup(def) {
    const behavior = asMenubarItem();
    setupMenuItemPaint(
      def,
      {
        disabled: behavior.getState!('disabled')!,
        focused: behavior.getState!('focused')!,
        focusVisible: behavior.getState!('focusVisible')!,
      },
      'menubar'
    );
    return behavior.render;
  },
});
