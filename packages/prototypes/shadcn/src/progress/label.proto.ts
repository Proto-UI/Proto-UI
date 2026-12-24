import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressLabel } from '@proto.ui/prototypes-base/progress/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const progressLabel = definePrototype({
  name: 'shadcn-progress-label',
  setup(def) {
    asProgressLabel();
    const style = setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-xs font-semibold tracking-wide uppercase'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'lyra' && read.get(style) !== 'mira' && read.get(style) !== 'sera',
      style: tw('text-sm font-medium'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default progressLabel;
