import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsContent } from '@proto.ui/prototypes-base/tabs';

export default definePrototype({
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
  name: 'duostrap-tabs-content',
  setup(def) {
    const { hidden } = asTabsContent();
    def.rule({
      when: () => true,
      style: tw('flex-1 min-w-0 text-[14px] leading-[20px] text-foreground'),
    });
    def.rule({
      when: (read) => read.get(hidden),
      style: tw('hidden'),
    });
    return (r) => r.slot();
  },
});
