import { tw } from '@proto.ui/core/authoring';

export const FIELD_LAYOUT = tw('flex w-full min-w-0 font-sans font-medium text-foreground');
export const FIELD_VERTICAL = tw('flex-col gap-2');
export const FIELD_HORIZONTAL = tw('flex-row items-center justify-between gap-3');
export const FORM_FIELD_LAYOUT = tw('flex w-full min-w-0 flex-col gap-2 font-sans font-medium');
export const FIELD_CONTROL_STYLE = tw(
  'h-10 w-full min-w-0 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
);
