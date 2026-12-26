import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldValidity } from '@proto.ui/prototypes-base/field/validity/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
const fieldValidity = definePrototype({
  name: 'shadcn-field-validity',
  setup(def) {
    asFieldValidity();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('break-words block font-normal leading-normal text-muted-foreground'),
    });
    def.rule({ when: (read) => read.get(style) === 'mira', style: tw('text-xs leading-relaxed') });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs') });
    def.rule({
      when: (read) => read.get(style) !== 'mira' && read.get(style) !== 'lyra',
      style: tw('text-sm'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldValidity;
