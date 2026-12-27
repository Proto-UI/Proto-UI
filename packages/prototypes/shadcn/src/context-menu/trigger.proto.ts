import { definePrototype, tw } from '@proto.ui/core';
import { asContextMenuTrigger } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuTriggerProps, ContextMenuTriggerExposes } from './types';
import { setupMenuStyle } from '../dropdown/visual';

export default definePrototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-context-menu-trigger',
  modules: asContextMenuTrigger.modules,
  setup(def) {
    const behavior = asContextMenuTrigger();
    const style = setupMenuStyle(def);
    // Source trigger is headless; the old dashed demo-sized box was not part
    // of either source. Do not install Button semantics to decorate it.
    def.rule({
      when: (w) => w.not(w.state(style).eq('new-york-v4')),
      intent: (i) => i.feedback.style.use(tw('select-none')),
    });
    return behavior.render;
  },
});
