import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { asPopoverContent, type PopoverContent } from '../popover/content.proto';

export const asDatePickerContent: AsHook<PopoverContent> = defineAsHook<PopoverContent>({
  name: 'as-date-picker-content',
  setup: () => asPopoverContent(),
});

const datePickerContent = definePrototype({
  name: 'base-date-picker-content',
  setup() {
    asDatePickerContent();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default datePickerContent;
