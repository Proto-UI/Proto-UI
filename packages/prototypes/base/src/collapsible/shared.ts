import {
  createAnatomyFamily,
  createContextKey,
  type ActionContext,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type CollapsibleOpenReason = 'pointer' | 'keyboard' | 'programmatic';

export type CollapsibleContextValue = {
  open: boolean;
  controlled: boolean;
  disabled: boolean;
};

export const COLLAPSIBLE_FAMILY = createAnatomyFamily('base-collapsible', {
  roles: {
    root: {
      states: { open: 'boolean', disabled: 'boolean' },
      actions: { requestOpen: ['boolean', 'string'] },
    },
    trigger: {
      states: { expanded: 'boolean', disabled: 'boolean', focused: 'boolean' },
      focusSelf: true,
    },
    content: { states: { open: 'boolean', hidden: 'boolean' } },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 1, max: 1 },
    content: { min: 1, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
  ],
});

export type CollapsibleFamily =
  typeof COLLAPSIBLE_FAMILY extends AnatomyFamily<infer R> ? R : never;
export const COLLAPSIBLE_CONTEXT = createContextKey<CollapsibleContextValue>('base-collapsible');

export function rejectDuplicateCollapsiblePart(
  run: ActionContext,
  role: 'root' | 'trigger' | 'content'
): void {
  if (run.anatomy.order.partsOf(COLLAPSIBLE_FAMILY, role).length <= 1) return;
  throw Object.assign(new Error(`Collapsible permits only one ${role} per domain.`), {
    code: 'COLLAPSIBLE_DUPLICATE_PART',
  });
}

export function rejectDuplicateCollapsibleTrigger(run: ActionContext): void {
  if (run.anatomy.order.partsOf(COLLAPSIBLE_FAMILY, 'trigger').length <= 1) return;
  throw Object.assign(new Error('Collapsible permits only one trigger per domain.'), {
    code: 'COLLAPSIBLE_DUPLICATE_PART',
  });
}

export function rejectDuplicateCollapsibleContent(run: ActionContext): void {
  if (run.anatomy.order.partsOf(COLLAPSIBLE_FAMILY, 'content').length <= 1) return;
  throw Object.assign(new Error('Collapsible permits only one content per domain.'), {
    code: 'COLLAPSIBLE_DUPLICATE_PART',
  });
}

export function requestCollapsibleOpen(
  run: ActionContext,
  nextOpen: boolean,
  reason: CollapsibleOpenReason
): void {
  const roots = run.anatomy.order.partsOf(COLLAPSIBLE_FAMILY, 'root');
  if (roots.length > 0) roots.at(0).call('requestOpen', nextOpen, reason);
}
