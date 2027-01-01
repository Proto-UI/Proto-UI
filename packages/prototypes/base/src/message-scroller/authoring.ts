import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const MESSAGE_SCROLLER_FAMILY = createAnatomyFamily('base-message-scroller', {
  roles: {
    root: {
      actions: {
        /** Whether the Viewport is at its end, and whether it follows it. */
        __see: ['boolean', 'boolean'],
      },
    },
    viewport: {
      actions: {
        jumpToEnd: [],
      },
    },
    jump: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    viewport: { min: 1, max: 1 },
    jump: { min: 0, max: 1 },
  },
});

export type MessageScrollerFamily =
  typeof MESSAGE_SCROLLER_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type MessageScrollerContext = {
  atEnd: boolean;
  following: boolean;
  newContentCount: number;
  a11yLabel: string;
};

export const MESSAGE_SCROLLER_CONTEXT =
  createContextKey<MessageScrollerContext>('base-message-scroller');
