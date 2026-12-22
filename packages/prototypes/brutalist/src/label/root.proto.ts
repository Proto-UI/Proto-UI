import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLabelRoot } from '@proto.ui/prototypes-base/label/proto';

export default definePrototype({
  name: 'brutalist-label-root',
  setup(def) {
    asLabelRoot();
    // Passive label typography per Brutalist design contract (DM Sans 500, no shadow/motion).
    def.rule({
      when: () => true,
      style: tw(
        'flex w-fit max-w-full items-center gap-2 font-sans text-sm font-medium leading-none text-start break-words text-foreground'
      ),
    });
    return (r) => r.el('span', {}, [r.slot()]);
  },
});
