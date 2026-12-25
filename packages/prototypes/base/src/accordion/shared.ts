import {
  createAnatomyFamily,
  createContextKey,
  list,
  type ActionContext,
} from '@proto.ui/core/authoring';
import type { AccordionReason } from './types';

export const ACCORDION_FAMILY = createAnatomyFamily('base-accordion', {
  roles: {
    root: { actions: { requestOpen: ['string', 'boolean', 'string'], reconcile: [] } },
    // `itemDisabled` is the author's own input. `disabled` also follows the Root.
    item: { states: { value: 'string', itemDisabled: 'boolean' } },
    trigger: { states: { disabled: 'boolean', focused: 'boolean' }, focusSelf: true },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
    trigger: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'item' },
    { kind: 'contains', parent: 'item', child: 'trigger' },
  ],
});
export const ACCORDION_ITEM_FAMILY = createAnatomyFamily('base-accordion-item', {
  roles: { root: {}, heading: {}, trigger: {}, content: {} },
  cardinality: {
    root: { min: 1, max: 1 },
    heading: { min: 1, max: 1 },
    trigger: { min: 1, max: 1 },
    content: { min: 1, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'heading' },
    { kind: 'contains', parent: 'heading', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
  ],
});

export type AccordionContext = {
  openItems: string[];
  openCount: number;
  disabled: boolean;
  allowEmpty: boolean;
  orientation: 'vertical' | 'horizontal';
  direction: 'ltr' | 'rtl';
  loop: boolean;
};
export type AccordionItemContext = {
  value: string;
  open: boolean;
  disabled: boolean;
  collapseBlocked: boolean;
};
export const ACCORDION_CONTEXT = createContextKey<AccordionContext>('base-accordion');
export const ACCORDION_ITEM_CONTEXT = createContextKey<AccordionItemContext>('base-accordion-item');

export function normalizeItems(values: readonly string[], multiple: boolean): string[] {
  return list.take(list.without(list.unique(values), ''), multiple ? 1000000000 : 1);
}

export function asReason(reason: string | undefined): AccordionReason {
  return reason === 'pointer' || reason === 'keyboard' ? reason : 'programmatic';
}

export function rejectDuplicateItems(run: ActionContext): void {
  const items = run.anatomy.order.partsOf(ACCORDION_FAMILY, 'item');
  for (let i = 0; i < items.length; i++) {
    const value = items.at(i).get('value');
    if (value === '' || items.where('value', value).length === 1) continue;
    throw Object.assign(new Error('Accordion Item values must be unique within a Root.'), {
      code: 'ACCORDION_DUPLICATE_VALUE',
    });
  }
}

export function rejectDuplicateHeading(run: ActionContext): void {
  if (run.anatomy.order.partsOf(ACCORDION_ITEM_FAMILY, 'heading').length <= 1) return;
  throw Object.assign(new Error('Accordion Item permits one heading.'), {
    code: 'ACCORDION_DUPLICATE_PART',
  });
}

export function rejectDuplicateTrigger(run: ActionContext): void {
  if (run.anatomy.order.partsOf(ACCORDION_ITEM_FAMILY, 'trigger').length <= 1) return;
  throw Object.assign(new Error('Accordion Item permits one trigger.'), {
    code: 'ACCORDION_DUPLICATE_PART',
  });
}

export function rejectDuplicateContent(run: ActionContext): void {
  if (run.anatomy.order.partsOf(ACCORDION_ITEM_FAMILY, 'content').length <= 1) return;
  throw Object.assign(new Error('Accordion Item permits one content.'), {
    code: 'ACCORDION_DUPLICATE_PART',
  });
}
