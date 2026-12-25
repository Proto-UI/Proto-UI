import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerHeader } from '@proto.ui/prototypes-base/drawer/header/proto';

// Semantic header row: upstream .modal-header carries 9px/15px padding and a 1px #eee
// bottom rule (twbs/bootstrap@b4c4072 less/modals.less). Drawer is a family extension
// reusing the same modal chrome vocabulary; the Base anatomy claim and slot stay Base's.
export default definePrototype({
  name: 'duostrap-drawer-header',
  setup(def) {
    asDrawerHeader();
    def.rule({
      when: () => true,
      style: tw('min-w-0 px-[15px] py-[9px] border-b border-border'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
