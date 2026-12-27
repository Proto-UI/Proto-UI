import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogDescription } from '@proto.ui/prototypes-base/dialog/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-dialog-description',
  setup(def) {
    // P-SHADCN-DIALOG-DESCRIPTION-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-DESCRIPTION-CURRENT-VISUAL-SURFACE
    asDialogDescription();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('text-sm text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-sm text-muted-foreground leading-relaxed mt-0.5'),
    });
    return (r) => r.slot();
  },
});

/** P-SHADCN-DIALOG-DESCRIPTION-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-DESCRIPTION-COMPATIBILITY-SUBSET. */

export default dialogDescription;
