import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';

const alertDialogDescription = definePrototype({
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
  name: 'duostrap-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    // Existing Description carries .modal-body copy and its 15px inset.
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 relative overflow-y-auto max-h-[400px] p-[15px] text-[14px] leading-[20px] text-foreground'
      ),
    });
    return (r) => r.slot();
  },
});

export default alertDialogDescription;
