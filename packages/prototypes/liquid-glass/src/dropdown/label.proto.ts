import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';

export interface DropdownLabelProps {
  inset?: boolean;
}

const dropdownLabel = definePrototype({
  name: 'liquid-glass-dropdown-label',
  setup(def) {
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    asDropdownLabel();
    def.rule({
      when: () => true,
      style: tw('pr-3 py-1 text-xs font-medium text-muted-foreground'),
    });
    def.rule({
      when: (read) => !read.get(props.inset),
      style: tw('pl-3'),
    });
    def.rule({
      when: (read) => read.get(props.inset),
      style: tw('pl-9'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownLabel;
