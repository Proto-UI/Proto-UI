import { definePrototype, tw } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from '@proto.ui/prototypes-base/dialog/authoring';

/** Passive Bootstrap modal-header wrapper; title content remains authored. */
const dialogHeader = definePrototype({
  name: 'duostrap-dialog-header',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'header' });
    def.rule({
      when: () => true,
      style: tw('block min-w-0 pr-[48px] border-b border-border pl-[15px] py-[9px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogHeader;
