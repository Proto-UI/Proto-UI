import { definePrototype } from '@proto.ui/core';
import { asPopoverClose, type PopoverCloseExposes } from '@proto.ui/prototypes-base/popover';
import { setupFlatCommand } from '../glass-command';
import type { PopoverCloseProps } from './types';

export default definePrototype<PopoverCloseProps, PopoverCloseExposes>({
  name: 'liquid-glass-popover-close',
  modules: asPopoverClose.modules,
  setup(def) {
    const behavior = asPopoverClose();
    const state = behavior.getState!;
    setupFlatCommand(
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
