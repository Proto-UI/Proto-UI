import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ALERT_DIALOG_FAMILY } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

/** Passive AlertDialog header group; responsive breakpoint parity remains separate. */
const alertDialogHeader = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-alert-dialog-header',
  setup(def) {
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'header' });
    const props = def.props.define({
      align: {
        type: 'enum',
        options: ['start', 'center'] as const,
        default: 'start',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('grid min-w-0'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'lyra' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea',
      style: tw('grid-rows-[auto_1fr] gap-1.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('grid-rows-[auto_1fr] gap-1'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('grid-rows-[auto_1fr] gap-2'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('gap-1.5 text-left wrap-anywhere'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.align) === 'start',
      style: tw('text-start'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.align) === 'center',
      style: tw('place-items-center text-center'),
    });
    return (r) => r.slot();
  },
});

export default alertDialogHeader;
