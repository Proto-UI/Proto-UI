import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizablePanel } from '@proto.ui/prototypes-base/resizable/panel/proto';

export default definePrototype({
  name: 'liquid-glass-resizable-panel',
  setup(def) {
    asResizablePanel();
    // Keep the sizing surface free of padding so zero means physically collapsed.
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 max-w-full overflow-hidden font-sans text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
