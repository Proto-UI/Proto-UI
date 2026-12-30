import { createContextKey } from '@proto.ui/core/authoring';

export const LIQUID_GLASS_TABS_LIST_VARIANT = createContextKey<{
  variant: 'default' | 'line' | 'bar';
  prominence: 'regular' | 'prominent';
  material: 'auto' | 'opaque';
}>('liquid-glass-tabs-list-variant');
