import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLabelRoot } from '@proto.ui/prototypes-base/label/proto';

export default definePrototype({
  name: 'duostrap-label-root',
  setup(def) {
    asLabelRoot();
    // Classic Duostrap typography (14px/20px Helvetica Neue, normal weight)
    // without unconditional bottom margin so inline choice rows stay vertically aligned.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex w-fit max-w-full items-center gap-2 font-sans text-[14px] font-normal leading-[20px] text-start break-words text-foreground'
      ),
    });
    return (r) => r.el('span', {}, [r.slot()]);
  },
});
