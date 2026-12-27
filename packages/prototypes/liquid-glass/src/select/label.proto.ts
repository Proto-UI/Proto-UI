import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';
import { MENU_INSET_FINE, MENU_INSET_TICK, MENU_LABEL, MENU_LABEL_FINE } from '../overlay-surface';

// Group-local accessible name only; family typography mirrors the Dropdown Label.
const selectLabel = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-select-label',
  setup(def) {
    asSelectLabel();
    def.rule({
      when: () => true,
      style: tw(MENU_LABEL, MENU_INSET_TICK),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_LABEL_FINE, MENU_INSET_FINE),
    });
    return (r) => r.slot();
  },
});

export default selectLabel;
