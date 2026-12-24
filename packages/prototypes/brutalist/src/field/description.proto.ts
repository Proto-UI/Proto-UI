import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';

const fieldDescription = definePrototype({
  name: 'brutalist-field-description',
  setup(def) {
    asFieldDescription();
    def.rule({
      when: () => true,
      style: tw(
        'block font-sans text-sm font-medium leading-relaxed text-muted-foreground break-words'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldDescription;
