import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const alertDialogDescription = definePrototype({
  name: 'shadcn-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea',
      style: tw('text-sm text-muted-foreground text-balance'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed text-muted-foreground text-balance'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-sm text-muted-foreground text-balance leading-relaxed mt-0.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('text-sm text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogDescription;
