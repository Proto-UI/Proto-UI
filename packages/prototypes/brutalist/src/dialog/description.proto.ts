import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogDescription } from '@proto.ui/prototypes-base/dialog/description/proto';

const dialogDescription = definePrototype({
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
  name: 'brutalist-dialog-description',
  setup(def) {
    // P-BRUTALIST-DIALOG-DESCRIPTION-BASE-INHERITANCE: inherit Base Dialog Description relations once.
    // P-BRUTALIST-DIALOG-DESCRIPTION-VISUAL-GRAMMAR: font-sans font-medium text-sm text-foreground description typography.
    asDialogDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium text-sm text-foreground'),
    });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-DIALOG-DESCRIPTION-ENTRY: `brutalist-dialog-description` is the only public Dialog description entry in this slice. */

export default dialogDescription;
