import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import type { HoverCardInteractionPart } from './types';

export type HoverCardInteractionReason =
  | 'trigger.pointerenter'
  | 'trigger.pointerleave'
  | 'trigger.focus'
  | 'trigger.blur'
  | 'content.pointerenter'
  | 'content.pointerleave';

export type HoverCardContextValue = {
  // P-BASE-HOVER-CARD-CONTEXT
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  openDelay: number;
  closeDelay: number;
  triggerHovered: boolean;
  triggerFocused: boolean;
  contentHovered: boolean;
  /** 0 means no current interaction contribution owns the Trigger. */
  triggerInteractionOwner: number;
  /** 0 means no current interaction contribution owns the Content. */
  contentInteractionOwner: number;
  /** Empty string before the first interaction; otherwise the last interaction reason. */
  interactionReason: HoverCardInteractionReason | '';
  interactionVersion: number;
  requestedOpen: boolean;
  /** Empty string before the first request; otherwise the last request reason. */
  requestReason: string;
  requestVersion: number;
};

export const DEFAULT_HOVER_CARD_OPEN_DELAY = 700;
export const DEFAULT_HOVER_CARD_CLOSE_DELAY = 300;

export function deriveHoverCardInteractionOpen(ctx: HoverCardContextValue): boolean {
  // P-BASE-HOVER-CARD-INTERACTION-INTENT, P-BASE-HOVER-CARD-CONTENT-HOVER-BRIDGE
  return ctx.triggerHovered || ctx.triggerFocused || ctx.contentHovered;
}

// P-BASE-HOVER-CARD-ANATOMY
export const HOVER_CARD_FAMILY = createAnatomyFamily('base-hover-card', {
  roles: {
    root: {
      actions: {
        releaseInteraction: ['string', 'number'],
        __markTriggerHover: ['string', 'boolean'],
        __markTriggerFocus: ['string', 'boolean'],
        __clearTrigger: ['string'],
        __markContentHover: ['string', 'boolean'],
        __withdrawTrigger: ['string'],
        __withdrawContent: ['string'],
      },
    },
    trigger: {},
    content: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
  ],
});

// P-BASE-HOVER-CARD-CONTEXT
export const HOVER_CARD_CONTEXT = createContextKey<HoverCardContextValue>('base-hover-card');

export type HoverCardFamilyRole = HoverCardInteractionPart;
