import { definePrototype } from '@proto.ui/core';
import { asDrawerTrigger, type DrawerTriggerExposes } from '@proto.ui/prototypes-base/drawer';
import { setupGlassCommand } from '../glass-command';
import type { DrawerTriggerProps } from './types';

export default definePrototype<DrawerTriggerProps, DrawerTriggerExposes>({
  name: 'liquid-glass-drawer-trigger',
  setup(def) {
    const behavior = asDrawerTrigger();
    const state = behavior.getState!;
    setupGlassCommand(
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
