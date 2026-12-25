import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const POPOVER_FAMILY = createAnatomyFamily('base-popover', {
  roles: {
    // Open, reason and focus reason of a request by a trigger or close part.
    root: { actions: { requestFromCommand: ['boolean', 'string', 'string'] } },
    trigger: {},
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

/** What trigger and close read of the popover. */
export type PopoverCommandFacts = { open: boolean; disabled: boolean; contentId: string };

export const POPOVER_COMMAND_CONTEXT =
  createContextKey<PopoverCommandFacts>('base-popover-command');
