import { definePrototype } from '@proto.ui/core';
import { asPopoverTrigger, type PopoverTriggerExposes } from '@proto.ui/prototypes-base/popover';
import { setupGlassCommand } from '../glass-command';
import type { PopoverTriggerProps } from './types';

export default definePrototype<PopoverTriggerProps, PopoverTriggerExposes>({
  name: 'liquid-glass-popover-trigger',
  modules: asPopoverTrigger.modules,
  setup(def) {
    const behavior = asPopoverTrigger();
    const state = behavior.getState!;
    setupGlassCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      'prominence'
    );
    return behavior.render;
  },
});
