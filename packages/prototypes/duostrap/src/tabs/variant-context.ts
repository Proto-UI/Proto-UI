import { createContextKey } from '@proto.ui/core/authoring';

export const DUOSTRAP_TABS_LIST_VARIANT = createContextKey<{ variant: 'default' | 'line' }>(
  'duostrap-tabs-list-variant'
);
