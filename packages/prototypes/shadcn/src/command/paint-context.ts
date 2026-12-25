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
export type LegacyCommandInputPaint = {
  command: boolean;
  presentation: 'default' | 'menu';
  /** Keeps this 0.3 record nominally distinct from the 0.4 bridge for native modules. */
  legacy: boolean;
};

export const COMMAND_INPUT_PAINT = createContextKey<LegacyCommandInputPaint>(
  'shadcn-command-input-paint'
);
