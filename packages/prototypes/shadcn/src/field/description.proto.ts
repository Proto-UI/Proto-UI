import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const fieldDescription = definePrototype({
  name: 'shadcn-field-description',
  setup(def) {
    asFieldDescription();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('block break-words font-normal leading-normal text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed'),
    });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs') });
    def.rule({
      when: (read) => read.get(style) !== 'mira' && read.get(style) !== 'lyra',
      style: tw('text-sm'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldDescription;
