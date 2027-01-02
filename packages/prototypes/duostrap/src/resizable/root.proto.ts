import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableRoot } from '@proto.ui/prototypes-base/resizable/root/proto';

export default definePrototype({
  name: 'duostrap-resizable-root',
  setup(def) {
    asResizableRoot();
    def.rule({
      when: () => true,
      style: tw(
        'h-full w-full min-w-0 min-h-0 max-w-full font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
