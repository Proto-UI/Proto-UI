import { definePrototype, tw } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const dialogHeader = definePrototype({
  name: 'shadcn-dialog-header',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'header' });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 flex-col'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'sera',
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('gap-1 text-start'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('gap-1'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma' || read.get(style) === 'rhea',
      style: tw('gap-1.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('gap-2 text-start'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogHeader;
