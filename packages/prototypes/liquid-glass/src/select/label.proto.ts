import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';
import {
  MENU_INK_FAINT_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_LABEL,
  MENU_LABEL_FINE,
  MENU_LABEL_INK,
} from '../overlay-surface';

// Group-local accessible name only; family typography mirrors the Dropdown Label.
const selectLabel = definePrototype({
  name: 'liquid-glass-select-label',
  setup(def) {
    asSelectLabel();
    def.rule({
      when: () => true,
      style: tw(MENU_LABEL, MENU_INSET_TICK),
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    def.rule({
      when: (read) => read.get(contrast) === 'no-preference',
      style: tw(MENU_LABEL_INK),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_LABEL_FINE, MENU_INSET_TICK_FINE),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && read.get(contrast) === 'no-preference',
      style: tw(MENU_INK_FAINT_FINE),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectLabel;
