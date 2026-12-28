import type { CapsVaultView, ProtoPhase } from '@proto.ui/core';
import { inspectJsonValue, ModuleBase } from '@proto.ui/module-base';
import type { ContextKey, JsonObject } from '@proto.ui/types';

import {
  CONTEXT_INSTANCE_TOKEN_CAP,
  CONTEXT_PARENT_CAP,
  type ContextInstanceToken,
  type ContextParentGetter,
} from './caps';
import type { ContextCallbackDispatcher, ContextChangeCb, ContextChangeCbOptional } from './types';
import { CONTEXT_CENTER, type SubscriptionMode } from './center';

const ERR = {
  PHASE: 'CONTEXT_PHASE_VIOLATION',
  PROVIDER_MISSING: 'CONTEXT_PROVIDER_MISSING',
  SUB_REQUIRED: 'CONTEXT_SUBSCRIPTION_REQUIRED',
  DUP_PROVIDE: 'CONTEXT_DUPLICATE_PROVIDE',
  DISCONNECTED: 'CONTEXT_DISCONNECTED',
  VALUE_INVALID: 'CONTEXT_VALUE_INVALID',
};

type ContextErrorCode = (typeof ERR)[keyof typeof ERR];

function contextError(code: ContextErrorCode, message: string): Error {
  const err = new Error(message) as Error & { code?: ContextErrorCode };
  (err as any).code = code;
  return err;
}

const keyName = (key: ContextKey<any> | undefined): string => key?.debugName ?? '(unknown)';
const illegalPhase = (op: string, phase: unknown) =>
  contextError(ERR.PHASE, `[Context] illegal phase for ${op}: ${phase}`);
const requireProviderValue = (
  provider: ContextInstanceToken | null,
  key: ContextKey<any>
): JsonObject => {
  const value = provider === null ? null : CONTEXT_CENTER.getProviderValue(provider, key);
  if (!value) {
    throw contextError(ERR.DISCONNECTED, `[Context] provider missing for key: ${keyName(key)}`);
  }
  return value;
};

function isPlainObject(v: any): v is Record<string, any> {
  if (!v || typeof v !== 'object') return false;
  return Object.getPrototypeOf(v) === Object.prototype;
}

function assertJsonObject(value: any, op: string): asserts value is JsonObject {
  if (value === null) {
    throw contextError(ERR.VALUE_INVALID, `[Context] ${op} does not allow null as context value`);
  }

  if (!isPlainObject(value)) {
    throw contextError(ERR.VALUE_INVALID, `[Context] ${op} requires a plain JSON object`);
  }

  const rejected = inspectJsonValue(value);
  if (rejected) {
    throw contextError(
      ERR.VALUE_INVALID,
      rejected === 'illegal-type'
        ? '[Context] illegal value type'
        : rejected === 'circular'
          ? '[Context] circular reference detected'
          : '[Context] value must be JSON-serializable'
    );
  }
}

export class ContextModuleImpl extends ModuleBase {
  private readonly prototypeName: string;
  private readonly registeredTokens = new Set<ContextInstanceToken>();
  private callbackDispatcher: ContextCallbackDispatcher | null = null;

  constructor(caps: CapsVaultView, prototypeName: string) {
    super(caps);
    this.prototypeName = prototypeName;
  }

  // setup-only API

  provide<T extends JsonObject>(key: ContextKey<T>, defaultValue: NoInfer<T>): void {
    this.guardSetupOnly('def.context.provide');

    const self = this.getSelfToken();
    assertJsonObject(defaultValue, 'provide');

    try {
      CONTEXT_CENTER.provide(self, key, defaultValue);
      this.registeredTokens.add(self);
    } catch {
      throw contextError(ERR.DUP_PROVIDE, `[Context] duplicate provide for key: ${keyName(key)}`);
    }
  }

  subscribe<T extends JsonObject>(key: ContextKey<T>, onChange?: ContextChangeCb<T>): () => void {
    this.guardSetupOnly('def.context.subscribe');

    const self = this.getSelfToken();
    const getParent = this.getParentGetter();

    const provider = CONTEXT_CENTER.resolveProvider(self, key, getParent);
    if (provider === null) {
      throw contextError(
        ERR.PROVIDER_MISSING,
        `[Context] provider missing for key: ${keyName(key)}`
      );
    }

    return this.registerSubscription(self, key, 'required', onChange);
  }

  trySubscribe<T extends JsonObject>(
    key: ContextKey<T>,
    onChange?: ContextChangeCbOptional<T>
  ): () => void {
    this.guardSetupOnly('def.context.trySubscribe');

    return this.registerSubscription(this.getSelfToken(), key, 'optional', onChange);
  }

  trySubscribeAncestor<T extends JsonObject>(
    key: ContextKey<T>,
    onChange?: ContextChangeCbOptional<T>
  ): () => void {
    this.guardSetupOnly('def.context.trySubscribeAncestor');
    return this.registerSubscription(this.getSelfToken(), key, 'optional', onChange, 'ancestor');
  }

  private registerSubscription<T extends JsonObject>(
    self: ContextInstanceToken,
    key: ContextKey<T>,
    mode: 'required' | 'optional',
    onChange?: (ctx: any, next: any, prev: any) => void,
    resolution: 'self' | 'ancestor' = 'self'
  ): () => void {
    let active = true;
    const wrapped =
      typeof onChange === 'function'
        ? (ctx: unknown, next: T | null, prev: T | null, isCurrent?: () => boolean) => {
            const deliver = (callbackCtx: unknown) => {
              if (active && (!isCurrent || isCurrent())) onChange(callbackCtx, next, prev);
            };
            if (this.callbackDispatcher) this.callbackDispatcher(deliver);
            else deliver(ctx);
          }
        : undefined;
    const off = CONTEXT_CENTER.subscribe(self, key, mode, wrapped, resolution);
    this.registeredTokens.add(self);
    return () => {
      active = false;
      off();
    };
  }

  // runtime-only API

  read<T extends JsonObject>(key: ContextKey<T>): T {
    this.guardRuntimeOnly('run.context.read');

    const self = this.getSelfToken();
    this.ensureSubscribed(self, key, 'required', 'read');

    const provider = CONTEXT_CENTER.resolveProvider(self, key, this.getParentGetter());
    return requireProviderValue(provider, key) as T;
  }

  tryRead<T extends JsonObject>(key: ContextKey<T>): T | null {
    this.guardRuntimeOnly('run.context.tryRead');

    const self = this.getSelfToken();
    this.ensureSubscribed(self, key, 'optional', 'tryRead');

    const provider = CONTEXT_CENTER.resolveProvider(self, key, this.getParentGetter());
    return provider === null
      ? null
      : ((CONTEXT_CENTER.getProviderValue(provider, key) as T) ?? null);
  }

  tryReadAncestor<T extends JsonObject>(key: ContextKey<T>): T | null {
    this.guardRuntimeOnly('run.context.tryReadAncestor');
    const self = this.getSelfToken();
    if (!CONTEXT_CENTER.hasSubscription(self, key, 'optional', 'ancestor')) {
      throw contextError(
        ERR.SUB_REQUIRED,
        `[Context] tryReadAncestor requires optional ancestor subscription: ${keyName(key)}`
      );
    }
    const provider = CONTEXT_CENTER.resolveProvider(self, key, this.getParentGetter(), 'ancestor');
    return provider === null ? null : (CONTEXT_CENTER.getProviderValue(provider, key) as T);
  }

  update<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): void {
    this.guardCallbackOnly('run.context.update');

    const self = this.getSelfToken();
    const selfProvidesKey = CONTEXT_CENTER.getProviderValue(self, key) !== null;
    if (!selfProvidesKey) {
      this.ensureSubscribedAny(self, key, 'update');
    }

    const getParent = this.getParentGetter();
    const provider = selfProvidesKey ? self : CONTEXT_CENTER.resolveProvider(self, key, getParent);
    const prev = requireProviderValue(provider, key);

    const resolved = typeof next === 'function' ? (next as any)(prev) : next;
    assertJsonObject(resolved, 'update');

    CONTEXT_CENTER.updateFromProvider(
      provider!,
      key,
      resolved,
      this.sys.getCallbackCtx(),
      getParent
    );
  }

  tryUpdate<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): boolean {
    this.guardCallbackOnly('run.context.tryUpdate');

    const self = this.getSelfToken();
    this.ensureSubscribed(self, key, 'optional', 'tryUpdate');

    const getParent = this.getParentGetter();
    const provider = CONTEXT_CENTER.resolveProvider(self, key, getParent);
    if (provider === null) return false;

    const prev = CONTEXT_CENTER.getProviderValue(provider, key);
    if (!prev) return false;

    const resolved = typeof next === 'function' ? (next as any)(prev) : next;
    assertJsonObject(resolved, 'update');

    const ctx = this.sys.getCallbackCtx();
    CONTEXT_CENTER.updateFromProvider(provider, key, resolved, ctx, getParent);
    return true;
  }

  readProvider<T extends JsonObject>(key: ContextKey<T>): T {
    this.guardRuntimeOnly('run.context.readProvider');
    const provider = CONTEXT_CENTER.resolveProvider(
      this.getSelfToken(),
      key,
      this.getParentGetter()
    );
    return requireProviderValue(provider, key) as T;
  }

  tryReadProvider<T extends JsonObject>(key: ContextKey<T>): T | null {
    this.guardRuntimeOnly('run.context.tryReadProvider');
    const provider = CONTEXT_CENTER.resolveProvider(
      this.getSelfToken(),
      key,
      this.getParentGetter()
    );
    return provider === null
      ? null
      : ((CONTEXT_CENTER.getProviderValue(provider, key) as T) ?? null);
  }

  updateProvider<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): void {
    this.guardCallbackOnly('run.context.updateProvider');
    const getParent = this.getParentGetter();
    const provider = CONTEXT_CENTER.resolveProvider(this.getSelfToken(), key, getParent);
    const prev = requireProviderValue(provider, key);
    const resolved = typeof next === 'function' ? (next as any)(prev) : next;
    assertJsonObject(resolved, 'updateProvider');
    CONTEXT_CENTER.updateFromProvider(
      provider!,
      key,
      resolved,
      this.sys.getCallbackCtx(),
      getParent
    );
  }

  tryUpdateProvider<T extends JsonObject>(
    key: ContextKey<T>,
    next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
  ): boolean {
    this.guardCallbackOnly('run.context.tryUpdateProvider');
    const getParent = this.getParentGetter();
    const provider = CONTEXT_CENTER.resolveProvider(this.getSelfToken(), key, getParent);
    if (provider === null) return false;
    const prev = CONTEXT_CENTER.getProviderValue(provider, key);
    if (!prev) return false;
    const resolved = typeof next === 'function' ? (next as any)(prev) : next;
    assertJsonObject(resolved, 'updateProvider');
    CONTEXT_CENTER.updateFromProvider(
      provider,
      key,
      resolved,
      this.sys.getCallbackCtx(),
      getParent
    );
    return true;
  }

  // lifecycle

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    if (phase === 'unmounted') {
      this.dispose();
    }
  }

  dispose(): void {
    const self = this.tryGetSelfToken();
    if (self !== null) this.registeredTokens.add(self);
    for (const token of this.registeredTokens) {
      CONTEXT_CENTER.removeInstance(token);
    }
    this.registeredTokens.clear();
  }

  // port (diagnostics)

  portDumpProviders() {
    return CONTEXT_CENTER.dumpProviders();
  }

  portDumpSubscriptions() {
    return CONTEXT_CENTER.dumpSubscriptions();
  }

  portDumpCallbackQueue() {
    return CONTEXT_CENTER.dumpCallbackQueue();
  }

  setCallbackDispatcher(dispatch: ContextCallbackDispatcher): void {
    this.callbackDispatcher = dispatch;
  }

  resolveScope(key: ContextKey<any>, consumer?: ContextInstanceToken): ContextInstanceToken | null {
    const from = arguments.length < 2 ? this.getSelfToken() : consumer;
    if (from === null) return null;
    return CONTEXT_CENTER.resolveProvider(from, key, this.getParentGetter());
  }

  // helpers

  private guardSetupOnly(op: string) {
    if (this.sys.execPhase() !== 'setup') throw illegalPhase(op, this.sys.execPhase());
  }

  private guardCallbackOnly(op: string) {
    if (this.sys.execPhase() !== 'callback') throw illegalPhase(op, this.sys.execPhase());
  }

  private guardRuntimeOnly(op: string) {
    try {
      this.sys.ensureRuntime(op);
    } catch {
      throw illegalPhase(op, this.sys.execPhase());
    }
  }

  private ensureSubscribed(
    instance: ContextInstanceToken,
    key: ContextKey<any>,
    mode: SubscriptionMode,
    op: string
  ) {
    if (!CONTEXT_CENTER.hasSubscription(instance, key, mode)) {
      throw contextError(
        ERR.SUB_REQUIRED,
        `[Context] ${op} requires ${mode} subscription: ${keyName(key)}`
      );
    }
  }

  private ensureSubscribedAny(instance: ContextInstanceToken, key: ContextKey<any>, op: string) {
    if (!CONTEXT_CENTER.hasSubscription(instance, key)) {
      throw contextError(
        ERR.SUB_REQUIRED,
        `[Context] ${op} requires prior subscription: ${keyName(key)}`
      );
    }
  }

  private getParentGetter(): ContextParentGetter {
    if (!this.caps.has(CONTEXT_PARENT_CAP)) {
      throw contextError(
        ERR.PROVIDER_MISSING,
        `[Context] host caps missing: parent getter (${this.prototypeName})`
      );
    }

    const fn = this.caps.get(CONTEXT_PARENT_CAP) as ContextParentGetter;
    if (typeof fn !== 'function') {
      throw contextError(
        ERR.PROVIDER_MISSING,
        `[Context] host caps invalid: parent getter (${this.prototypeName})`
      );
    }
    return fn;
  }

  private getSelfToken(): ContextInstanceToken {
    if (!this.caps.has(CONTEXT_INSTANCE_TOKEN_CAP)) {
      throw contextError(
        ERR.PROVIDER_MISSING,
        `[Context] host caps missing: instance token (${this.prototypeName})`
      );
    }

    const token = this.caps.get(CONTEXT_INSTANCE_TOKEN_CAP);
    if (token === null) {
      throw contextError(ERR.PROVIDER_MISSING, '[Context] host caps invalid: null instance token');
    }
    return token as ContextInstanceToken;
  }

  private tryGetSelfToken(): ContextInstanceToken | null {
    if (!this.caps.has(CONTEXT_INSTANCE_TOKEN_CAP)) return null;
    return this.caps.get(CONTEXT_INSTANCE_TOKEN_CAP) as ContextInstanceToken;
  }
}
