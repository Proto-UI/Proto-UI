import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsContent } from '@proto.ui/prototypes-base/tabs';

export default definePrototype({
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
  name: 'liquid-glass-tabs-content',
  setup(def) {
    const { hidden } = asTabsContent();
    def.rule({
      when: () => true,
      style: tw('flex-1 min-w-0 text-sm text-foreground'),
    });
    def.rule({
      when: (read) => read.get(hidden),
      style: tw('hidden'),
    });
    return (r) => r.slot();
  },
});
