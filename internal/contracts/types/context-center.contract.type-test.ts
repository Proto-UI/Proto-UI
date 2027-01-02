import { createContextKey } from '@proto.ui/core';
import { ContextCenter } from '../../../packages/modules/context/src/center';

const center = new ContextCenter();
const owner = {};
const consumer = {};
const parent = () => owner;
const countKey = createContextKey<{ count: number }>('count');
const titleKey = createContextKey<{ title: string }>('title');

center.provide(owner, countKey, { count: 1 });
center.provide(owner, titleKey, { title: 'first' });
const count: number | undefined = center.getProviderValue(owner, countKey)?.count;
const title: string | undefined = center.getProviderValue(owner, titleKey)?.title;
center.updateFromProvider(owner, countKey, { count: 2 }, undefined, parent);
center.updateFromConsumer(consumer, titleKey, { title: 'next' }, undefined, parent);
void count;
void title;

// @ts-expect-error heterogeneous storage must recover exactly the selected key's value shape
center.getProviderValue(owner, countKey)?.title;
// @ts-expect-error only the key determines the type admitted to provider storage
center.provide(owner, countKey, { title: 'wrong' });
// @ts-expect-error updating the provider cannot write another key's shape
center.updateFromProvider(owner, countKey, { title: 'wrong' }, undefined, parent);
// @ts-expect-error updating the consumer cannot write another key's shape
center.updateFromConsumer(consumer, titleKey, { count: 3 }, undefined, parent);
