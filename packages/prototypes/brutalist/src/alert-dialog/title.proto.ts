import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';

const alertDialogTitle = definePrototype({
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
  name: 'brutalist-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    // AlertDialog's upstream heading is 18px/28px; ordinary Dialog uses another recipe.
    def.rule({
      when: () => true,
      style: tw('font-heading font-bold text-lg text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default alertDialogTitle;
