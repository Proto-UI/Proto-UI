import { createContextKey } from '@proto.ui/core/authoring';

export const NAVIGATION_CONTENT_PAINT = createContextKey<{ content: boolean }>(
  'shadcn-navigation-content-paint'
);
