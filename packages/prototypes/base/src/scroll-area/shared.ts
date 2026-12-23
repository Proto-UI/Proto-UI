import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';

export type ScrollAreaContextValue = {
  family: 'base-scroll-area';
};

export const SCROLL_AREA_CONTEXT = createContextKey<ScrollAreaContextValue>('base-scroll-area');

export const SCROLL_AREA_FAMILY = createAnatomyFamily('base-scroll-area', {
  roles: {
    root: {},
    viewport: {},
    scrollbar: {
      states: {
        orientation: 'string',
      },
    },
    thumb: {},
  },
});
