import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type RadioGroupItemContextValue = {
  checked: boolean;
  disabled: boolean;
};

export const RADIO_GROUP_FAMILY = createAnatomyFamily('base-radio-group', {
  roles: {
    root: {
      actions: { __collectionSetCurrent: ['string'], __collectionRefresh: [] },
      requests: { requestValue: { params: ['string'], result: 'boolean' } },
    },
    item: {
      states: {
        __collectionValue: 'string',
        __collectionDisabled: 'boolean',
        __collectionActive: 'boolean',
        focused: 'boolean',
      },
    },
    indicator: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 1, max: 100 },
    indicator: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'item' },
    { kind: 'contains', parent: 'item', child: 'indicator' },
  ],
});

export type RadioGroupFamily = typeof RADIO_GROUP_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const RADIO_GROUP_ITEM_CONTEXT =
  createContextKey<RadioGroupItemContextValue>('base-radio-group-item');
