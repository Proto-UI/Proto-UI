import { createAnatomyFamily, type AnatomyFamily } from '@proto.ui/core/authoring';

export const ALERT_DIALOG_FAMILY = createAnatomyFamily('base-alert-dialog', {
  roles: {
    root: {},
    trigger: {},
    mask: {},
    content: {},
    title: {},
    description: {},
    header: {},
    footer: {},
    action: {},
    cancel: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 100 },
    mask: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    header: { min: 0, max: 1 },
    footer: { min: 0, max: 1 },
    action: { min: 0, max: 100 },
    cancel: { min: 0, max: 100 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'mask' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'title' },
    { kind: 'contains', parent: 'content', child: 'description' },
    { kind: 'contains', parent: 'content', child: 'header' },
    { kind: 'contains', parent: 'content', child: 'footer' },
    { kind: 'contains', parent: 'content', child: 'cancel' },
    { kind: 'contains', parent: 'content', child: 'action' },
  ],
});

export type AlertDialogFamily =
  typeof ALERT_DIALOG_FAMILY extends AnatomyFamily<infer R> ? R : never;
