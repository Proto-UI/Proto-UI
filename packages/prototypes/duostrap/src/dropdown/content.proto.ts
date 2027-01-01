import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDropdownContent } from '@proto.ui/prototypes-base/dropdown/content/proto';

export default definePrototype({
  name: 'duostrap-dropdown-content',
  setup(def) {
    setupDropdownContent(
      def,
      { enterDuration: 0, leaveDuration: 0 },
      { align: 'start', sideOffset: 2 }
    );
    def.rule({
      when: () => true,
      style: tw(
        'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
