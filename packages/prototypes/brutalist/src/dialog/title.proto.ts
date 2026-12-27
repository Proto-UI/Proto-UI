import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';

const dialogTitle = definePrototype({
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
  name: 'brutalist-dialog-title',
  setup(def) {
    // P-BRUTALIST-DIALOG-TITLE-BASE-INHERITANCE: inherit Base Dialog Title relations once.
    // P-BRUTALIST-DIALOG-TITLE-VISUAL-GRAMMAR: font-heading text-lg font-bold leading-none tracking-tight text-foreground heading typography.
    asDialogTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading text-lg font-bold leading-none tracking-tight text-foreground'),
    });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-DIALOG-TITLE-ENTRY: `brutalist-dialog-title` is the only public Dialog title entry in this slice. */

export default dialogTitle;
