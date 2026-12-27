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
  name: 'brutalist-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium text-sm text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default alertDialogDescription;
