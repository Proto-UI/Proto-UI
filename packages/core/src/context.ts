import type { ContextKey, JsonObject } from '@proto.ui/types';
import { freezeHandle } from './handle';

export function createContextKey<T extends JsonObject>(debugName: string): ContextKey<T> {
  return freezeHandle({
    __brand: 'ContextKey',
    debugName,
  }) as ContextKey<T>;
}
