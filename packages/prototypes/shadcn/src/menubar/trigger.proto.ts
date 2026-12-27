import { definePrototype } from '@proto.ui/core';
import { asMenubarTrigger } from '@proto.ui/prototypes-base/menubar';
import type { MenubarTriggerProps, MenubarTriggerExposes } from './types';
import { setupMenubarTriggerPaint } from './visual';
export default definePrototype<MenubarTriggerProps, MenubarTriggerExposes>({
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
  name: 'shadcn-menubar-trigger',
  modules: asMenubarTrigger.modules,
  setup(def) {
    const behavior = asMenubarTrigger();
    setupMenubarTriggerPaint(def, {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
      expanded: behavior.getState!('expanded')!,
    });
    return behavior.render;
  },
});
