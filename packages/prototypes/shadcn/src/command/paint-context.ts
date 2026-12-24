import { createContextKey } from '@proto.ui/core/authoring';

export type CommandInputPaint04 = {
  command: boolean;
  presentation: 'default' | 'menu';
};

/** Portable 0.4 command input paint context key bridged alongside 0.3 COMMAND_INPUT_PAINT. */
export const COMMAND_INPUT_PAINT_04 = createContextKey<CommandInputPaint04>(
  'shadcn-command-input-paint-04'
);

/** Private owned composition fact; never inferred from wrapped editor DOM. */
export const COMMAND_INPUT_PAINT = createContextKey<{
  command: boolean;
  presentation?: 'default' | 'menu';
}>('shadcn-command-input-paint');
