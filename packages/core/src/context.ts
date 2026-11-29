import type { ContextKey, JsonObject } from '@proto.ui/types';
import { createHandle } from './handle';

export function createContextKey<T extends JsonObject>(debugName: string): ContextKey<T> {
  return createHandle({
    __brand: 'ContextKey',
    debugName,
  }) as ContextKey<T>;
}
