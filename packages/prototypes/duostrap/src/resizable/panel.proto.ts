import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizablePanel } from '@proto.ui/prototypes-base/resizable/panel/proto';

export default definePrototype({
  name: 'duostrap-resizable-panel',
  setup(def) {
    asResizablePanel();
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 overflow-hidden text-inherit'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
