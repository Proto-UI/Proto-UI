import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { BRUTALIST_PANEL_TOKENS } from '../style';

const datePickerContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-date-picker-content',
  setup(def) {
    asPopoverContent();
    // Floating popup panel: 5px rounded-base, 2px black border, 3px foreground hard shadow.
    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_PANEL_TOKENS,
        'z-50 grid w-auto min-w-0 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto gap-3 p-3 shadow-[3px_3px_0_0_var(--pui-foreground)] outline-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default datePickerContent;
