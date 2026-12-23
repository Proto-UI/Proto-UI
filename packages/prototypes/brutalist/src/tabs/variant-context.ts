import { createContextKey } from '@proto.ui/core/authoring';

export const BRUTALIST_TABS_LIST_VARIANT = createContextKey<{ variant: 'default' | 'line' }>(
  'brutalist-tabs-list-variant'
);
