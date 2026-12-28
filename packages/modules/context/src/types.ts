import type { ModuleInstance, Unsubscribe } from '@proto.ui/core';
import type { ContextKey, JsonObject } from '@proto.ui/types';
import type { ContextInstanceToken } from './caps';

export type ContextCallbackCtx = unknown;
export type ContextCallbackDispatcher = (fn: (ctx: unknown) => void) => void;

export type ContextChangeCb<T extends JsonObject> = (
  ctx: ContextCallbackCtx,
  next: T,
  prev: T
) => void;

export type ContextChangeCbOptional<T extends JsonObject> = (
  ctx: ContextCallbackCtx,
  next: T | null,
  prev: T | null
) => void;

export type ContextFacade = {
  // setup-only
  provide<T extends JsonObject>(key: ContextKey<T>, defaultValue: NoInfer<T>): void;

  subscribe<T extends JsonObject>(
    key: ContextKey<T>,
    onChange?: ContextChangeCb<NoInfer<T>>
  ): Unsubscribe;

  trySubscribe<T extends JsonObject>(
    key: ContextKey<T>,
    onChange?: ContextChangeCbOptional<NoInfer<T>>
  ): Unsubscribe;

  /** Optional nearest strict-ancestor dependency; independent of self-inclusive intent. */
  trySubscribeAncestor<T extends JsonObject>(
    key: ContextKey<T>,
    onChange?: ContextChangeCbOptional<NoInfer<T>>
  ): Unsubscribe;

  // runtime-only
  read<T extends JsonObject>(key: ContextKey<T>): T;
  tryRead<T extends JsonObject>(key: ContextKey<T>): T | null;
  /** Requires trySubscribeAncestor; excludes this instance's provider. */
  tryReadAncestor<T extends JsonObject>(key: ContextKey<T>): T | null;
  /** Mode-agnostic provider access for authoring bridges; requires no prior subscription. */
  readProvider<T extends JsonObject>(key: ContextKey<T>): T;
  tryReadProvider<T extends JsonObject>(key: ContextKey<T>): T | null;

  update<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): void;

  tryUpdate<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): boolean;
  /** Mode-agnostic provider update for authoring bridges; requires no prior subscription. */
  updateProvider<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): void;
  tryUpdateProvider<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): boolean;
};

export type ContextProviderEntry = {
  instance: ContextInstanceToken;
  key: ContextKey<any>;
  value: JsonObject;
};

export type ContextSubscriptionEntry = {
  instance: ContextInstanceToken;
  key: ContextKey<any>;
  mode: 'required' | 'optional';
  callbackCount: number;
  /** Omitted for the existing self-inclusive channel. */
  resolution?: 'ancestor';
};

export type ContextCallbackTask = {
  instance: ContextInstanceToken;
  key: ContextKey<any>;
  next: JsonObject | null;
  prev: JsonObject | null;
  callbackCount: number;
  /** Omitted for the existing self-inclusive channel. */
  resolution?: 'ancestor';
};

export type ContextPort = {
  setCallbackDispatcher(dispatch: ContextCallbackDispatcher): void;
  /** Module-internal logical scope identity. Never place this token in a Context value. */
  /** Omission validates the owner identity; an explicit consumer (including undefined) is preserved. */
  resolveScope(key: ContextKey<any>, consumer?: ContextInstanceToken): ContextInstanceToken | null;
  dumpProviders(): readonly ContextProviderEntry[];
  dumpSubscriptions(): readonly ContextSubscriptionEntry[];
  dumpCallbackQueue(): readonly ContextCallbackTask[];
};

export type ContextModule = ModuleInstance<ContextFacade> & {
  name: 'context';
  scope: 'singleton';
};
