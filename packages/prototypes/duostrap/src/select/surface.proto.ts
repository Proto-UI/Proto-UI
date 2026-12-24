import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSurface } from '@proto.ui/prototypes-base/select/surface/proto';

// Semantic-only structural part: Duostrap `.dropdown-menu` chrome and
// bounds stay on Content. Surface carries the item-aligned structure without
// adding a second popup or scroll owner.
const selectSurface = definePrototype({
  name: 'duostrap-select-surface',
  setup(def) {
    asSelectSurface();
    def.rule({
      when: () => true,
      style: tw('flex min-h-0 min-w-0 flex-col'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectSurface;
