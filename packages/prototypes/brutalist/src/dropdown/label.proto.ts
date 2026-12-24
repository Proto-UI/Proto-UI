import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';

const dropdownLabel = definePrototype({
  name: 'brutalist-dropdown-label',
  setup(def) {
    asDropdownLabel();
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('pr-2 py-1.5 text-sm font-heading font-bold'),
    });
    def.rule({
      when: (read) => !read.get(props.inset),
      style: tw('pl-2'),
    });
    def.rule({
      when: (read) => read.get(props.inset),
      style: tw('pl-8'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownLabel;
