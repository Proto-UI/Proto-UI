import { createContextKey } from '@proto.ui/core';
import type { ModuleFactoryArgs } from '@proto.ui/module-base';
import { createContextModule } from '../../../packages/modules/context/src/create';

declare const args: ModuleFactoryArgs;
const { facade } = createContextModule(args);
const key = createContextKey<{ count: number }>('typed owner');

facade.provide(key, { count: 1 });
facade.subscribe(key, (_ctx, next, prev) => {
  const sum: number = next.count + prev.count;
  void sum;
});
facade.trySubscribe(key, (_ctx, next, prev) => {
  const counts: [number | undefined, number | undefined] = [next?.count, prev?.count];
  void counts;
});
const count: number = facade.read(key).count;
const maybeProvider: number | undefined = facade.tryReadProvider(key)?.count;
facade.update(key, (previous) => ({ count: previous.count + 1 }));
facade.tryUpdate(key, { count: 2 });
facade.updateProvider(key, { count: 3 });
facade.tryUpdateProvider(key, (previous) => ({ count: previous.count + 1 }));
void count;
void maybeProvider;

// @ts-expect-error the context key determines the provided value type
facade.provide(key, { count: '1' });
// @ts-expect-error a required callback cannot change the context's type
facade.subscribe(key, (_ctx, next: { count: string }) => void next);
// @ts-expect-error an optional callback must also accept absence
facade.trySubscribe(key, (_ctx, next: { count: number }) => void next);
// @ts-expect-error an updater cannot replace the typed key's value shape
facade.update(key, () => ({ count: '2' }));
// @ts-expect-error the provider bridge shares the same key/value contract
facade.tryUpdateProvider(key, { count: '3' });
// @ts-expect-error optional consumers cannot bypass the key's value type
facade.tryUpdate(key, { count: '4' });
