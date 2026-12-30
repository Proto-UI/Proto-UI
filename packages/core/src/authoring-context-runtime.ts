/** Runtime bridge for 0.4 typed Context access from actions and 0.3 context-envelope interop. */
import type { ContextKey as HostKey, JsonObject } from '@proto.ui/types';
import type { ActionContextContext, ConsumedContext, ContextDefinition, ContextKey, Option } from './authoring-types.ts';
import { snapshot } from './authoring-values.ts';

// 旧宿主可以直接在当前实例提供 Context。仅组合桥接使用此入口，
// 普通 consume / consumeOptional 始终从严格祖先开始查找。
export const providerConsumers = new WeakMap<
  ContextDefinition,
  <T>(key: ContextKey<T>, required: boolean) => ConsumedContext<Option<T>>
>();

export function consumeProvider<T>(context: ContextDefinition, key: ContextKey<T>, required: boolean) {
  const consume = providerConsumers.get(context);
  if (!consume) throw new Error('[Authoring] expected a Context definition during setup');
  return consume(key, required);
}

// Private envelope for 0.4 Context values that are not records (primitives, arrays, null).
// Records travel unchanged so 0.3 consumers read their fields directly and own `value` stays intact.
export const CONTEXT_ENVELOPE = '__proto_ui_authoring_context_envelope__';
export const CONTEXT_MISSING = {};

export function wrapProvidedContext(next: unknown): JsonObject {
  return next !== null && typeof next === 'object' && !Array.isArray(next)
    ? (next as JsonObject)
    : ({ [CONTEXT_ENVELOPE]: 1, value: next } as JsonObject);
}

export function providedContextValue(next: unknown): unknown {
  if (next === null || typeof next !== 'object' || Array.isArray(next)) return CONTEXT_MISSING;
  if (!Object.hasOwn(next, CONTEXT_ENVELOPE)) return next;
  const provided = next as Record<string, unknown>;
  return provided[CONTEXT_ENVELOPE] === 1 && Object.hasOwn(provided, 'value')
    ? provided.value
    : CONTEXT_MISSING;
}

type ContextRuntimeBridge = {
  read(key: HostKey): JsonObject;
  tryRead(key: HostKey): JsonObject | null;
  update(key: HostKey, next: JsonObject): void;
  tryUpdate(key: HostKey, next: JsonObject): boolean;
  readProvider?(key: HostKey): JsonObject;
  tryReadProvider?(key: HostKey): JsonObject | null;
  updateProvider?(key: HostKey, next: JsonObject): void;
  tryUpdateProvider?(key: HostKey, next: JsonObject): boolean;
};

/**
 * Declares authoring Context keys without registering a 0.3 self subscription.
 * Provider/consumer keys are accessed through the mode-agnostic provider bridge so a
 * bridged 0.3 prototype may keep its own required/optional subscription on the same key.
 */
export function createContextSubscriptionTracker() {
  const declared = new Set<HostKey>();
  return {
    declared,
    track(key: HostKey): void {
      declared.add(key);
    },
    actionContext(runtime: () => ContextRuntimeBridge, check: () => void): ActionContextContext {
      return createActionContextContext(runtime, (key) => declared.has(key), check);
    },
  };
}

function rawTryRead(bridge: ContextRuntimeBridge, key: HostKey): JsonObject | null {
  if (typeof bridge.tryReadProvider === 'function') return bridge.tryReadProvider(key);
  if (typeof bridge.readProvider === 'function') {
    try {
      return bridge.readProvider(key);
    } catch {
      return null;
    }
  }
  return bridge.tryRead(key);
}

function rawRead(bridge: ContextRuntimeBridge, key: HostKey): JsonObject | null {
  if (typeof bridge.tryReadProvider === 'function') return bridge.tryReadProvider(key);
  if (typeof bridge.readProvider === 'function') return bridge.readProvider(key);
  return bridge.read(key);
}

export function createActionContextContext(
  bridge: () => ContextRuntimeBridge,
  declared: (key: HostKey) => boolean,
  check: () => void
): ActionContextContext {
  const requireKey = (key: HostKey) => {
    if (!declared(key)) throw new TypeError('[Authoring] context key is not declared');
  };
  const readValue = (raw: JsonObject | null): unknown =>
    raw === null ? CONTEXT_MISSING : providedContextValue(raw);
  return {
    read<T>(key: ContextKey<T>): T {
      check();
      requireKey(key);
      const value = readValue(rawRead(bridge(), key));
      if (value === CONTEXT_MISSING) throw new Error('[Authoring] required Context unavailable');
      return value as T;
    },
    tryRead<T>(key: ContextKey<T>): T | null {
      check();
      requireKey(key);
      const value = readValue(rawTryRead(bridge(), key));
      return value === CONTEXT_MISSING ? null : (value as T);
    },
    update<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): void {
      check();
      requireKey(key);
      const current = bridge();
      const prev = readValue(rawRead(current, key));
      if (prev === CONTEXT_MISSING) throw new Error('[Authoring] required Context unavailable');
      const resolved = snapshot(
        typeof next === 'function' ? (next as (prev: T) => T)(prev as T) : next
      );
      if (resolved === undefined)
        throw new TypeError('[Authoring] context update value cannot be undefined');
      const wrapped = wrapProvidedContext(resolved);
      if (typeof current.updateProvider === 'function') current.updateProvider(key, wrapped);
      else current.update(key, wrapped);
    },
    tryUpdate<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): boolean {
      check();
      requireKey(key);
      const current = bridge();
      const prev = readValue(rawTryRead(current, key));
      if (prev === CONTEXT_MISSING) return false;
      const resolved = snapshot(
        typeof next === 'function' ? (next as (prev: T) => T)(prev as T) : next
      );
      if (resolved === undefined)
        throw new TypeError('[Authoring] context update value cannot be undefined');
      const wrapped = wrapProvidedContext(resolved);
      if (typeof current.tryUpdateProvider === 'function')
        return current.tryUpdateProvider(key, wrapped);
      if (typeof current.updateProvider === 'function') {
        try {
          current.updateProvider(key, wrapped);
          return true;
        } catch {
          return false;
        }
      }
      return current.tryUpdate(key, wrapped);
    },
  };
}
