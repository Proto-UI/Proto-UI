import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';
import { MENU_INSET, MENU_INSET_ICON, MENU_LABEL } from '../overlay-surface';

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
      style: tw(MENU_LABEL),
    });
    def.rule({
      when: (read) => !read.get(props.inset),
      style: tw(MENU_INSET),
    });
    def.rule({
      when: (read) => read.get(props.inset),
      style: tw(MENU_INSET_ICON),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownLabel;
