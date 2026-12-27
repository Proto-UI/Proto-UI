import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { asPopoverContent, type PopoverContent } from '../popover/content.proto';

export const asDatePickerContent: AsHook<PopoverContent> = defineAsHook<PopoverContent>({
  name: 'as-date-picker-content',
  setup: () => asPopoverContent(),
});

const datePickerContent = definePrototype({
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
  name: 'base-date-picker-content',
  setup() {
    asDatePickerContent();
    return (r) => r.slot();
  },
});

export default datePickerContent;
