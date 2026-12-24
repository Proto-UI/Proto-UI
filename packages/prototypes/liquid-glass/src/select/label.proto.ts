import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';
import { MENU_INSET_MARK, MENU_LABEL } from '../overlay-surface';

// Group-local accessible name only; family typography mirrors the Dropdown Label.
const selectLabel = definePrototype({
  name: 'liquid-glass-select-label',
  setup(def) {
    asSelectLabel();
    def.rule({
      when: () => true,
      style: tw(MENU_LABEL, MENU_INSET_MARK),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectLabel;
