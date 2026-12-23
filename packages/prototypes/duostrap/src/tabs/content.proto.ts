import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsContent } from '@proto.ui/prototypes-base/tabs';

export default definePrototype({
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
