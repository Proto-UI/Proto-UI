import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';

export type TooltipInteractionPart = 'trigger' | 'content';

export type TooltipInteractionReason =
  | 'trigger.pointerenter'
  | 'trigger.pointerleave'
  | 'trigger.focus'
  | 'trigger.blur'
  | 'content.pointerenter'
  | 'content.pointerleave'
  | 'escape';

/** The fields Content reads from Root; optional parts of the record stay absent here. */
export type TooltipContentContextValue = {
  rootId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  contentHovered: boolean;
  groupHandoff: boolean;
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

export const TOOLTIP_CONTEXT = createContextKey<TooltipContentContextValue>('base-tooltip');
export const TOOLTIP_GROUP_CONTEXT = createContextKey<{
  activeTooltipId: string;
  requestTooltipId: string;
  requestOpen: boolean;
}>('base-tooltip-group');
