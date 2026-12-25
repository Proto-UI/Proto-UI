import { definePrototype } from '@proto.ui/core';
import { asDrawerClose, type DrawerCloseExposes } from '@proto.ui/prototypes-base/drawer';
import { setupFlatCommand } from '../glass-command';
import type { DrawerCloseProps } from './types';

export default definePrototype<DrawerCloseProps, DrawerCloseExposes>({
  name: 'liquid-glass-drawer-close',
  setup(def) {
    const behavior = asDrawerClose();
    const state = behavior.getState!;
    setupFlatCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      'variant'
    );
    return behavior.render;
  },
});
