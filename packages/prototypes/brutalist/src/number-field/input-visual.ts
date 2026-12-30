import { tw } from '@proto.ui/core/authoring';

const INPUT_TOKENS =
  'block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground';

export const NUMBER_CONTROL_STYLE = tw(INPUT_TOKENS, 'outline-none');
export const NUMBER_INPUT_STYLE = tw(
  INPUT_TOKENS,
  'selection:bg-main selection:text-main-foreground outline-none'
);
