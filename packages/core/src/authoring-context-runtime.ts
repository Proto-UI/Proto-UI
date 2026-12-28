/** Runtime bridge for 0.4 typed Context access from actions and 0.3 context-envelope interop. */
import type { ContextKey as HostKey, JsonObject } from '@proto.ui/types';
import type { ActionContextContext, ContextKey } from './authoring-types.ts';
import { snapshot } from './authoring-values.ts';
import type { Effect } from './authoring-publication.ts';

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
};

export function ensureContextSubscription(
  context: unknown,
  subscribed: Set<HostKey>,
  disposers: Effect[],
  key: HostKey
): void {
  if (subscribed.has(key)) return;
  subscribed.add(key);
  const bridge = context as Record<string, unknown> | undefined;
  const subscribe =
    typeof bridge?.trySubscribe === 'function' ? bridge.trySubscribe : bridge?.subscribe;
  if (typeof subscribe !== 'function') return;
  const off = (subscribe as (key: HostKey, cb: () => void) => unknown).call(
    context,
    key,
    () => undefined
  );
  if (typeof off === 'function') disposers.push(off as Effect);
}

export function createContextSubscriptionTracker(def: unknown, disposers: Effect[]) {
  const subscribed = new Set<HostKey>();
  const declared = new Set<HostKey>();
  const ensure = (key: HostKey): void => {
    ensureContextSubscription(def, subscribed, disposers, key);
  };
  return {
    declared,
    track(key: HostKey): void {
      declared.add(key);
      ensure(key);
    },
    actionContext(runtime: () => ContextRuntimeBridge, check: () => void): ActionContextContext {
      return createActionContextContext(runtime, (key) => declared.has(key), check);
    },
  };
}

export function createActionContextContext(
  bridge: () => ContextRuntimeBridge,
  declared: (key: HostKey) => boolean,
  check: () => void
): ActionContextContext {
  const requireKey = (key: HostKey) => {
    if (!declared(key)) throw new TypeError('[Authoring] context key is not declared');
  };
  const unwrap = <T>(raw: JsonObject | null): T | null => {
    if (raw === null) return null;
    const value = providedContextValue(raw);
    return value === CONTEXT_MISSING ? null : (value as T);
  };
  return {
    read<T>(key: ContextKey<T>): T {
      check();
      requireKey(key);
      const value = unwrap<T>(bridge().read(key));
      if (value === null) throw new Error('[Authoring] required Context unavailable');
      return value;
    },
    tryRead<T>(key: ContextKey<T>): T | null {
      check();
      requireKey(key);
      return unwrap<T>(bridge().tryRead(key));
    },
    update<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): void {
      check();
      requireKey(key);
      const prev = unwrap<T>(bridge().read(key));
      if (prev === null) throw new Error('[Authoring] required Context unavailable');
      const resolved = snapshot(typeof next === 'function' ? (next as (prev: T) => T)(prev) : next);
      if (resolved === undefined)
        throw new TypeError('[Authoring] context update value cannot be undefined');
      bridge().update(key, wrapProvidedContext(resolved));
    },
    tryUpdate<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): boolean {
      check();
      requireKey(key);
      const prev = unwrap<T>(bridge().tryRead(key));
      if (prev === null) return false;
      const resolved = snapshot(typeof next === 'function' ? (next as (prev: T) => T)(prev) : next);
      if (resolved === undefined)
        throw new TypeError('[Authoring] context update value cannot be undefined');
      return bridge().tryUpdate(key, wrapProvidedContext(resolved));
    },
  };
}
