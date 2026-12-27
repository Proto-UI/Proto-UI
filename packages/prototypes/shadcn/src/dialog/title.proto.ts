import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-dialog-title',
  setup(def) {
    // P-SHADCN-DIALOG-TITLE-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-TITLE-CURRENT-VISUAL-SURFACE
    asDialogTitle();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) => read.get(style) === 'vega',
      style: tw('leading-none font-medium'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea',
      style: tw('text-base leading-none font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-sm font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-lg font-semibold leading-none uppercase tracking-wider'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('text-lg leading-none font-semibold'),
    });
    return (r) => r.slot();
  },
});

/** P-SHADCN-DIALOG-TITLE-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-TITLE-COMPATIBILITY-SUBSET. */

export default dialogTitle;
