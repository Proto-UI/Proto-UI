import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const MESSAGE_SCROLLER_FAMILY = createAnatomyFamily('base-message-scroller', {
  roles: {
    root: {},
    viewport: {
      states: {
        readingMode: 'string',
      },
      actions: {
        resumeReading: [],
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
  following: string;
  newContentCount: number;
  a11yLabel: string;
};

export const MESSAGE_SCROLLER_CONTEXT = createContextKey<MessageScrollerContext>(
  'base-message-scroller'
);

export type MessageScrollerContextPatch = {
  atEnd?: boolean;
  following?: string;
  newContentCount?: number;
  a11yLabel?: string;
};

/**
 * Root and Viewport still publish through the 0.3 context module. Plain record
 * payloads are readable by both 0.3 readers and 0.4 consumers.
 */
export function messageScrollerContextPayload(
  current: MessageScrollerContext,
  patch: MessageScrollerContextPatch = {}
): MessageScrollerContext {
  const next: MessageScrollerContext = {
    atEnd: current.atEnd,
    following: current.following,
    newContentCount: current.newContentCount,
    a11yLabel: current.a11yLabel,
    ...patch,
  };
  return next;
}
