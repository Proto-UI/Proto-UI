import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverDescription } from '@proto.ui/prototypes-base/popover/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const popoverDescription = definePrototype({
  name: 'shadcn-popover-description',
  setup(def) {
    asPopoverDescription();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'mira' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('text-muted-foreground text-xs leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-muted-foreground text-sm leading-relaxed mt-0.5'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverDescription;
