import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectViewport } from '@proto.ui/prototypes-base/select/viewport/proto';

// The `.dropdown-menu` option list scrolls inside the menu box; Viewport is
// the bounded scroll region in the item-aligned structure.
const selectViewport = definePrototype({
  name: 'duostrap-select-viewport',
  setup(def) {
    asSelectViewport();
    def.rule({
      when: () => true,
      style: tw('relative min-h-0 min-w-0 overflow-x-hidden overflow-y-auto'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectViewport;
