import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({ when: () => true, style: tw('tabular-nums text-muted-foreground') });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s === 'lyra' || s === 'mira';
      },
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s !== 'lyra' && s !== 'mira';
      },
      style: tw('text-sm'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('leading-relaxed'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
