import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea',
      style: tw('text-lg font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'nova',
      style: tw('text-base font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-sm font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-lg font-semibold uppercase tracking-wider'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('text-lg font-semibold'),
    });
    return (r) => r.slot();
  },
});

export default alertDialogTitle;
