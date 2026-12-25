import { createContextKey } from '@proto.ui/core/authoring';

/** Present for every part inside a card of rows. It carries no data. */
export const FIELDSET_ROWS = createContextKey<{ readonly rows: true }>(
  'liquid-glass-fieldset-rows'
);
