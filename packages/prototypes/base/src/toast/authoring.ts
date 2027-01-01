import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';
import type { ToastPosition, ToastSwipeDirection, ToastType } from './types';

export const TOAST_FAMILY = createAnatomyFamily('base-toast', {
  roles: {
    root: {
      actions: {
        close: ['string'],
        __setFocused: ['string', 'boolean'],
      },
    },
    title: {},
    description: {},
    close: {},
    action: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    close: { min: 0, max: 1 },
    action: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'title' },
    { kind: 'contains', parent: 'root', child: 'description' },
    { kind: 'contains', parent: 'root', child: 'close' },
    { kind: 'contains', parent: 'root', child: 'action' },
  ],
});

export type ToastFamily = typeof TOAST_FAMILY extends AnatomyFamily<infer R> ? R : never;

/** The viewport and the toasts in it. A toast tells the viewport when it opens and how high it is. */
export const TOAST_STACK_FAMILY = createAnatomyFamily('base-toast-stack', {
  roles: {
    root: {
      actions: {
        __join: ['string', 'number'],
        __leave: ['string'],
        __hover: ['string', 'boolean'],
        __tap: [],
      },
    },
    toast: { states: { toastId: 'string' } },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    toast: { min: 0, max: '*' },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'toast' }],
});

export const TOAST_DEFAULT_GAP = 14;
export const TOAST_DEFAULT_DURATION = 5000;
export const TOAST_DEFAULT_VISIBLE = 3;

export type ToastViewportContextValue = {
  position: ToastPosition;
  expanded: boolean;
  paused: boolean;
  visibleToasts: number;
  /** In milliseconds. -1 when the viewport gives none. */
  duration: number;
  swipeDirection: ToastSwipeDirection;
  dismissEpoch: number;
  dismissReason: string;
  /** Newest first. */
  openIds: readonly string[];
  /** Natural layout height in CSS pixels of the open toasts, in the order of `openIds`. */
  heights: readonly number[];
  /** Inter-card stack gap in CSS pixels. */
  gap: number;
};

export const TOAST_VIEWPORT_CONTEXT =
  createContextKey<ToastViewportContextValue>('base-toast-viewport');

export const TOAST_CONTEXT = createContextKey<{
  id: string;
  open: boolean;
  type: ToastType;
  dismissible: boolean;
}>('base-toast');
