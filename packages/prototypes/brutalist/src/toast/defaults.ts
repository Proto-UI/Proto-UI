import { defineHook } from '@proto.ui/core';
import type { ToastRootProps, ToastViewportProps } from '@proto.ui/prototypes-base/toast';

// Base 通过 setDefaults 叠加默认值，重复声明 prop 无法覆盖该层。
export const useToastRootDefaults = defineHook<ToastRootProps>({
  name: 'brutalist-toast-root-defaults',
  setup(def) {
    def.props.setDefaults({ hideOverflow: false });
  },
});

export const useToastViewportDefaults = defineHook<ToastViewportProps>({
  name: 'brutalist-toast-viewport-defaults',
  setup(def) {
    def.props.setDefaults({ gap: 12 });
  },
});
