import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';
import type { OverlayFocusReason } from '../behaviors/overlay-root';

export const POPOVER_FAMILY = createAnatomyFamily('base-popover', {
  roles: {
    // Open, reason and focus reason of a request by another part.
    root: { actions: { request: ['boolean', 'string', 'string'], returnFocus: [] } },
    trigger: { focusSelf: true },
    content: {},
    title: {},
    description: {},
    header: {},
    footer: {},
    close: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 100 },
    content: { min: 0, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    header: { min: 0, max: 1 },
    footer: { min: 0, max: 1 },
    close: { min: 0, max: 100 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'title' },
    { kind: 'contains', parent: 'content', child: 'description' },
    { kind: 'contains', parent: 'content', child: 'header' },
    { kind: 'contains', parent: 'content', child: 'footer' },
    { kind: 'contains', parent: 'content', child: 'close' },
  ],
});

export type PopoverFamily = typeof POPOVER_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type PopoverOpenFocusReason = OverlayFocusReason;

/** What the parts read of the popover. */
export type PopoverContextValue = {
  open: boolean;
  /** Counts the accepted openings of this root. */
  openSessionId: number;
  disabled: boolean;
  a11yLabel: string;
  /** What caused the last request, and what moved the focus with it. */
  requestReason: string;
  focusReason: PopoverOpenFocusReason;
};

export const POPOVER_CONTEXT = createContextKey<PopoverContextValue>('base-popover');
