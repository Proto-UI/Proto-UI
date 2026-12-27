import { definePrototype, tw } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from '@proto.ui/prototypes-base/dialog/authoring';

/** Passive Bootstrap modal-footer wrapper; actions retain their own command owners. */
const dialogFooter = definePrototype({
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
  name: 'duostrap-dialog-footer',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'footer' });
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-secondary text-secondary-foreground px-[15px] pt-[14px] pb-[15px] rounded-b-[6px] shadow-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default dialogFooter;
