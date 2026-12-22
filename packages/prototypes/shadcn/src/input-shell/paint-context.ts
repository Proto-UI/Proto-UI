import { createContextKey } from '@proto.ui/core/authoring';

/** Portable 0.4 private visual containment key bridged alongside 0.3 INPUT_SHELL_PAINT. */
export const INPUT_SHELL_PAINT_04 = createContextKey<{ grouped: boolean }>(
  'shadcn-input-shell-paint-04'
);
