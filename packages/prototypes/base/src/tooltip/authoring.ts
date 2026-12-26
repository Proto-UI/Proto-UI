import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';

export const DEFAULT_TOOLTIP_OPEN_DELAY = 700;
export const DEFAULT_TOOLTIP_CLOSE_DELAY = 100;
export const DEFAULT_TOOLTIP_SKIP_DELAY = 300;

export type TooltipInteractionPart = 'trigger' | 'content';

export type TooltipInteractionReason =
  | 'trigger.pointerenter'
  | 'trigger.pointerleave'
  | 'trigger.focus'
  | 'trigger.blur'
  | 'content.pointerenter'
  | 'content.pointerleave'
  | 'escape';

export type TooltipContextValue = {
  rootId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  openDelay: number;
  closeDelay: number;
  triggerHovered: boolean;
  triggerFocused: boolean;
  contentHovered: boolean;
  groupHandoff: boolean;
  /** Empty string means no current interaction contribution owns the Trigger. */
  triggerInteractionOwner: string;
  /** Empty string means no current interaction contribution owns the Content. */
  contentInteractionOwner: string;
  /** Empty string before the first interaction; otherwise the last interaction reason. */
  interactionReason: TooltipInteractionReason | '';
  interactionVersion: number;
  requestedOpen: boolean;
  /** Empty string before the first request; otherwise the last request reason. */
  requestReason: string;
  requestVersion: number;
};

/** The fields Content reads from Root; full TooltipContextValue satisfies this shape. */
export type TooltipContentContextValue = {
  rootId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  contentHovered: boolean;
  groupHandoff: boolean;
};

export type TooltipGroupContextValue = {
  openDelay: number;
  closeDelay: number;
  skipDelay: number;
  warm: boolean;
  /** Empty string means no Tooltip currently owns the Group. */
  activeTooltipId: string;
  /** Empty string before the first request or after retirement. */
  requestTooltipId: string;
  requestOpen: boolean;
  requestReason: string;
  requestVersion: number;
};

export const TOOLTIP_FAMILY = createAnatomyFamily('base-tooltip', {
  roles: {
    // The Root owns the interaction bridge and dismissal requests of its parts.
    root: {
      actions: {
        __updateTriggerInteraction: ['string', 'string'],
        __updateContentInteraction: ['string', 'boolean', 'string'],
        __dismissFromEscape: [],
        __releaseInteraction: ['string', 'string'],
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

export const TOOLTIP_GROUP_FAMILY = createAnatomyFamily('base-tooltip-group', {
  roles: {
    root: {
      actions: {
        __announce: ['string', 'string', 'boolean', 'string'],
        __retire: ['string'],
      },
    },
    item: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'item' }],
});

export const TOOLTIP_CONTEXT = createContextKey<TooltipContextValue>('base-tooltip');
export const TOOLTIP_GROUP_CONTEXT =
  createContextKey<TooltipGroupContextValue>('base-tooltip-group');
