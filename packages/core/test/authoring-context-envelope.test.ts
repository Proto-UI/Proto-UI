import { describe, expect, it } from 'vitest';
import type { ContextKey as HostKey, JsonObject } from '@proto.ui/types';
import type { DefHandle, Prototype, RunHandle } from '../src';
import { createContextKey, definePrototype, type ContextKey } from '../src/authoring';

// Mirrors the private 0.4 authoring envelope used by transitional 0.3 primitive providers.
const LEGACY_ENVELOPE = '__proto_ui_authoring_context_envelope__';

type SubscriptionMode = 'required' | 'optional';

type Subscription = {
  key: HostKey;
  resolution: 'self' | 'ancestor';
  mode: SubscriptionMode;
  callback?: (run: RunHandle<any>, next: JsonObject | null, prev: JsonObject | null) => void;
  active: boolean;
};

type OwnerNode = {
  id: string;
  parent: OwnerNode | null;
  providers: Map<HostKey, JsonObject>;
  subscriptions: Set<Subscription>;
  subscriptionModes: {
    self: Map<HostKey, SubscriptionMode>;
    ancestor: Map<HostKey, SubscriptionMode>;
  };
  exposedValues: Record<string, { get(): unknown }>;
  exposedMethods: Record<string, (...args: any[]) => unknown>;
  render: () => unknown;
  run: RunHandle<any>;
  triggerUpdate: () => void;
  unmount: () => void;
  dispose: () => void;
  updateCount: number;
  subscriptionCount: () => number;
};

function createContextTree() {
  const nodes = new Set<OwnerNode>();

  function resolveProvider(
    node: OwnerNode,
    key: HostKey,
    resolution: 'self' | 'ancestor' = 'self'
  ): OwnerNode | null {
    let current: OwnerNode | null = resolution === 'ancestor' ? node.parent : node;
    while (current !== null) {
      if (current.providers.has(key)) return current;
      current = current.parent;
    }
    return null;
  }

  function readValue(
    node: OwnerNode,
    key: HostKey,
    resolution: 'self' | 'ancestor' = 'self'
  ): JsonObject | null {
    const provider = resolveProvider(node, key, resolution);
    return provider ? (provider.providers.get(key) ?? null) : null;
  }

  function notify(providerNode: OwnerNode, key: HostKey, next: JsonObject, prev: JsonObject) {
    const targets: Array<{ node: OwnerNode; subscription: Subscription }> = [];
    for (const node of nodes) {
      for (const subscription of node.subscriptions) {
        if (!subscription.active || subscription.key !== key) continue;
        if (resolveProvider(node, key, subscription.resolution) !== providerNode) continue;
        targets.push({ node, subscription });
      }
    }
    for (const { node, subscription } of targets) {
      if (!subscription.active || !nodes.has(node)) continue;
      if (resolveProvider(node, key, subscription.resolution) !== providerNode) continue;
      subscription.callback?.(node.run, next, prev);
    }
  }

  function updateProvider(providerNode: OwnerNode, key: HostKey, next: JsonObject) {
    const prev = providerNode.providers.get(key) ?? null;
    providerNode.providers.set(key, next);
    if (prev !== null) notify(providerNode, key, next, prev);
  }

  function updateFrom(
    node: OwnerNode,
    key: HostKey,
    next: JsonObject | ((prev: JsonObject) => JsonObject)
  ) {
    const target = node.providers.has(key) ? node : resolveProvider(node, key);
    if (!target) throw new Error(`[Context] provider missing for key: ${key.debugName}`);
    const prev = target.providers.get(key) as JsonObject;
    const resolved = typeof next === 'function' ? next(prev) : next;
    updateProvider(target, key, resolved);
  }

  function hasSubscription(
    node: OwnerNode,
    key: HostKey,
    mode?: SubscriptionMode,
    resolution: 'self' | 'ancestor' = 'self'
  ): boolean {
    const recorded = node.subscriptionModes[resolution].get(key);
    return recorded !== undefined && (mode === undefined || recorded === mode);
  }

  function requireSubscription(
    node: OwnerNode,
    key: HostKey,
    mode: SubscriptionMode,
    resolution: 'self' | 'ancestor' = 'self'
  ) {
    if (!hasSubscription(node, key, mode, resolution)) {
      const error = new Error(
        `[Context] ${mode} subscription required for key: ${key.debugName ?? '(unknown)'}`
      ) as Error & { code?: string };
      error.code = 'CONTEXT_SUBSCRIPTION_REQUIRED';
      throw error;
    }
  }

  function addSubscription(
    node: OwnerNode,
    key: HostKey,
    resolution: 'self' | 'ancestor',
    mode: SubscriptionMode,
    callback?: Subscription['callback']
  ) {
    const modes = node.subscriptionModes[resolution];
    const recorded = modes.get(key);
    if (recorded !== undefined && recorded !== mode) {
      throw new Error(
        `[Context] subscription mode mismatch for key: ${key.debugName ?? '(unknown)'}`
      );
    }
    modes.set(key, mode);
    const subscription: Subscription = {
      key,
      resolution,
      mode,
      callback,
      active: true,
    };
    node.subscriptions.add(subscription);
    return () => {
      subscription.active = false;
      node.subscriptions.delete(subscription);
    };
  }

  function mount(
    id: string,
    proto: Prototype,
    options: { parent?: OwnerNode | null; props?: Record<string, unknown> } = {}
  ): OwnerNode {
    const node = {
      id,
      parent: options.parent ?? null,
      providers: new Map(),
      subscriptions: new Set(),
      subscriptionModes: { self: new Map(), ancestor: new Map() },
      exposedValues: Object.create(null),
      exposedMethods: Object.create(null),
      render: () => null,
      triggerUpdate: () => undefined,
      unmount: () => undefined,
      dispose: () => undefined,
      updateCount: 0,
      subscriptionCount: () => {
        let total = 0;
        for (const subscription of node.subscriptions) {
          if (subscription.active) total += 1;
        }
        return total;
      },
    } as unknown as OwnerNode;
    nodes.add(node);

    const onCreatedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onMountedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onUpdatedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onUnmountedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onBeforeDisposeCbs: Array<(run: RunHandle<any>) => void> = [];
    const rawProps = { ...(options.props ?? {}) };

    const run = {
      props: {
        getRaw: () => ({ ...rawProps }),
        get: () => ({ ...rawProps }),
        isProvided: (key: string) => Object.prototype.hasOwnProperty.call(rawProps, key),
      },
      update: () => {
        node.updateCount += 1;
        for (const cb of [...onUpdatedCbs]) cb(run);
      },
      context: {
        read(key: HostKey) {
          requireSubscription(node, key, 'required');
          const value = readValue(node, key);
          if (value === null) {
            throw new Error(`[Context] provider missing for key: ${key.debugName}`);
          }
          return value;
        },
        tryRead(key: HostKey) {
          requireSubscription(node, key, 'optional');
          return readValue(node, key);
        },
        tryReadAncestor(key: HostKey) {
          requireSubscription(node, key, 'optional', 'ancestor');
          return readValue(node, key, 'ancestor');
        },
        update(key: HostKey, next: JsonObject | ((prev: JsonObject) => JsonObject)) {
          if (!node.providers.has(key) && !hasSubscription(node, key)) {
            const error = new Error(
              `[Context] update requires prior subscription: ${key.debugName}`
            ) as Error & { code?: string };
            error.code = 'CONTEXT_SUBSCRIPTION_REQUIRED';
            throw error;
          }
          updateFrom(node, key, next);
        },
        tryUpdate(key: HostKey, next: JsonObject | ((prev: JsonObject) => JsonObject)) {
          requireSubscription(node, key, 'optional');
          if (!resolveProvider(node, key)) return false;
          updateFrom(node, key, next);
          return true;
        },
        readProvider(key: HostKey) {
          const value = readValue(node, key);
          if (value === null) {
            throw new Error(`[Context] provider missing for key: ${key.debugName}`);
          }
          return value;
        },
        tryReadProvider(key: HostKey) {
          return readValue(node, key);
        },
        updateProvider(key: HostKey, next: JsonObject | ((prev: JsonObject) => JsonObject)) {
          if (!resolveProvider(node, key)) {
            throw new Error(`[Context] provider missing for key: ${key.debugName}`);
          }
          updateFrom(node, key, next);
        },
        tryUpdateProvider(key: HostKey, next: JsonObject | ((prev: JsonObject) => JsonObject)) {
          if (!resolveProvider(node, key)) return false;
          updateFrom(node, key, next);
          return true;
        },
      },
      expose: {
        emit: () => undefined,
      },
    } as unknown as RunHandle<any>;
    node.run = run;

    const def = {
      props: {
        define: () => undefined,
        setDefaults: () => undefined,
        watch: () => () => undefined,
        watchAll: () => () => undefined,
        watchRaw: () => () => undefined,
        watchRawAll: () => () => undefined,
      },
      context: {
        provide(key: HostKey, defaultValue: JsonObject) {
          node.providers.set(key, defaultValue);
        },
        subscribe(key: HostKey, cb?: Subscription['callback']) {
          return addSubscription(node, key, 'self', 'required', cb);
        },
        trySubscribe(key: HostKey, cb?: Subscription['callback']) {
          return addSubscription(node, key, 'self', 'optional', cb);
        },
        trySubscribeAncestor(key: HostKey, cb?: Subscription['callback']) {
          return addSubscription(node, key, 'ancestor', 'optional', cb);
        },
      },
      expose: {
        value(name: string, val: { get(): unknown }) {
          node.exposedValues[name] = val;
        },
        state(name: string, val: { get(): unknown }) {
          node.exposedValues[name] = val;
        },
        method(name: string, fn: (...args: any[]) => unknown) {
          node.exposedMethods[name] = fn;
        },
        event: () => undefined,
        controlled: () => undefined,
      },
      event: {
        on: () => undefined,
        onGlobal: () => undefined,
        off: () => undefined,
      },
      lifecycle: {
        onCreated: (cb: (run: RunHandle<any>) => void) => onCreatedCbs.push(cb),
        onMounted: (cb: (run: RunHandle<any>) => void) => onMountedCbs.push(cb),
        onUpdated: (cb: (run: RunHandle<any>) => void) => onUpdatedCbs.push(cb),
        onUnmounted: (cb: (run: RunHandle<any>) => void) => onUnmountedCbs.push(cb),
        onBeforeDispose: (cb: (run: RunHandle<any>) => void) => onBeforeDisposeCbs.push(cb),
      },
      anatomy: {
        claim: () => undefined,
        subscribeParts: () => () => undefined,
      },
      rule: () => undefined,
      meta: {},
    } as unknown as DefHandle<any>;

    const renderFn = proto.setup(def) as ((r: any) => unknown) | void;
    node.render =
      typeof renderFn === 'function'
        ? () =>
            renderFn({
              el: (tag: string, props: unknown, children: unknown) => ({
                tag,
                props,
                children,
              }),
              slot: () => ({ slot: true }),
            })
        : () => null;

    for (const cb of [...onCreatedCbs]) cb(run);
    for (const cb of [...onMountedCbs]) cb(run);

    node.triggerUpdate = () => {
      node.updateCount += 1;
      for (const cb of [...onUpdatedCbs]) cb(run);
    };
    node.unmount = () => {
      for (const cb of [...onUnmountedCbs]) cb(run);
    };
    node.dispose = () => {
      for (const cb of [...onBeforeDisposeCbs]) cb(run);
      for (const subscription of node.subscriptions) subscription.active = false;
      node.subscriptions.clear();
      node.subscriptionModes.self.clear();
      node.subscriptionModes.ancestor.clear();
      node.providers.clear();
      nodes.delete(node);
    };
    return node;
  }

  return { mount };
}

function createProvider04<T>(name: string, key: ContextKey<T>, initial: T): Prototype {
  return definePrototype({
    name,
    setup(def) {
      const value = def.state.define<T>('value', { initialize: () => initial });
      def.context.provide(key, (read) => read.get(value) as T);
      def.expose.state('value', value);
      def.expose.action(
        'set',
        def.action<[T], void>('setValue', (run, next) => {
          run.set(value, next);
        })
      );
      return (r) => r.slot();
    },
  });
}

function createOptionalConsumer04<T>(name: string, key: ContextKey<T>): Prototype {
  return definePrototype({
    name,
    setup(def) {
      const consumed = def.context.consumeOptional(key);
      def.expose.state('consumed', consumed);
      return (r) => r.el('div');
    },
  });
}

function createRequiredConsumer04<T>(name: string, key: ContextKey<T>): Prototype {
  return definePrototype({
    name,
    setup(def) {
      const consumed = def.context.consume(key);
      def.expose.state('consumed', consumed);
      return (r) => r.el('div');
    },
  });
}

function createLegacyProvider(name: string, key: HostKey, initial: JsonObject): Prototype {
  return {
    name,
    setup(def) {
      let currentRun: RunHandle<any> | null = null;
      (def.context as any).provide(key, initial);
      def.lifecycle.onCreated((run) => {
        currentRun = run;
      });
      def.expose.method('update', (next: JsonObject) => {
        if (!currentRun) throw new Error('[Test] legacy provider not mounted');
        currentRun.context.update(key as never, next as never);
      });
      return (r) => r.el('div');
    },
  };
}

function createLegacyConsumer(name: string, key: HostKey): Prototype {
  return {
    name,
    setup(def) {
      let currentRun: RunHandle<any> | null = null;
      const updates: JsonObject[] = [];
      (def.context as any).subscribe(key, (_run: RunHandle<any>, next: JsonObject) => {
        updates.push(next);
      });
      def.lifecycle.onCreated((run) => {
        currentRun = run;
      });
      def.expose.method('snapshot', () =>
        currentRun ? currentRun.context.read(key as never) : null
      );
      def.expose.method('updates', () => [...updates]);
      return (r) => r.el('div');
    },
  };
}

describe('0.4 Authoring context-envelope interop', () => {
  it.each([
    { label: 'string', initial: 'alpha', updated: 'beta' },
    { label: 'number', initial: 7, updated: 8 },
    { label: 'boolean', initial: false, updated: true },
    { label: 'null primitive', initial: null, updated: 'after-null' },
    { label: 'array', initial: [1, 'two'], updated: [3, 'four'] },
    {
      label: 'object without value',
      initial: { open: true, count: 2 },
      updated: { open: false, count: 3 },
    },
    {
      label: 'object with own value',
      initial: { value: 42, disabled: false },
      updated: { value: 43, disabled: true },
    },
    {
      label: 'object with null own value',
      initial: { value: null, disabled: false },
      updated: { value: null, disabled: true },
    },
  ])(
    '0.4 provider -> 0.4 optional and required consumers round-trip $label reactively',
    ({ label, initial, updated }) => {
      const key = createContextKey<unknown>(`interop-04-04-${label}`);
      const provider = createProvider04<unknown>(`provider-${label}`, key, initial);
      const optional = createOptionalConsumer04(`optional-${label}`, key);
      const required = createRequiredConsumer04(`required-${label}`, key);
      const tree = createContextTree();

      const providerNode = tree.mount(`provider-${label}`, provider);
      const optionalNode = tree.mount(`optional-${label}`, optional, {
        parent: providerNode,
      });
      const requiredNode = tree.mount(`required-${label}`, required, {
        parent: providerNode,
      });

      expect(optionalNode.exposedValues.consumed!.get()).toEqual({
        kind: 'some',
        value: initial,
      });
      expect(requiredNode.exposedValues.consumed!.get()).toEqual(initial);

      providerNode.exposedMethods.set(updated);

      expect(optionalNode.exposedValues.consumed!.get()).toEqual({
        kind: 'some',
        value: updated,
      });
      expect(requiredNode.exposedValues.consumed!.get()).toEqual(updated);
    }
  );

  it('rejects undefined object/primitive payloads instead of treating them as missing context', () => {
    const key = createContextKey<unknown>('undefined-rejected');
    const provider = createProvider04<unknown>('provider-undefined', key, {
      value: undefined,
    });
    const tree = createContextTree();
    expect(() => tree.mount('provider-undefined', provider)).toThrow(/\[Authoring\] expected data/);
  });

  it('0.4 record provider -> 0.3 consumer reads fields directly without clobbering own value', () => {
    const key = createContextKey<{ value: number; disabled: boolean }>('interop-04-03');
    const provider = createProvider04('provider-04-03', key, {
      value: 42,
      disabled: false,
    });
    const consumer = createLegacyConsumer('consumer-03', key);
    const tree = createContextTree();

    const providerNode = tree.mount('provider-04-03', provider);
    const consumerNode = tree.mount('consumer-03', consumer, { parent: providerNode });

    const initial = consumerNode.exposedMethods.snapshot() as {
      value: unknown;
      disabled: unknown;
    };
    expect(initial.value).toBe(42);
    expect(initial.disabled).toBe(false);
    expect(initial.value).not.toBe(initial);

    providerNode.exposedMethods.set({ value: 43, disabled: true });

    const updated = consumerNode.exposedMethods.snapshot() as {
      value: unknown;
      disabled: unknown;
    };
    expect(updated.value).toBe(43);
    expect(updated.disabled).toBe(true);
    expect(consumerNode.exposedMethods.updates()).toEqual([{ value: 43, disabled: true }]);
  });

  it('0.4 record provider without own value -> 0.3 consumer sees the record fields, not a nested envelope', () => {
    const key = createContextKey<{ open: boolean; count: number }>('interop-04-03-no-value');
    const provider = createProvider04('provider-04-03-no-value', key, {
      open: true,
      count: 2,
    });
    const consumer = createLegacyConsumer('consumer-03-no-value', key);
    const tree = createContextTree();

    const providerNode = tree.mount('provider-04-03-no-value', provider);
    const consumerNode = tree.mount('consumer-03-no-value', consumer, {
      parent: providerNode,
    });

    const initial = consumerNode.exposedMethods.snapshot() as {
      open?: unknown;
      count?: unknown;
      value?: unknown;
    };
    expect(initial.open).toBe(true);
    expect(initial.count).toBe(2);
    expect('value' in initial).toBe(false);

    providerNode.exposedMethods.set({ open: false, count: 5 });
    const updated = consumerNode.exposedMethods.snapshot() as {
      open?: unknown;
      count?: unknown;
    };
    expect(updated.open).toBe(false);
    expect(updated.count).toBe(5);
  });

  it.each([
    { label: 'string', initial: 'hello', updated: 'world' },
    { label: 'number', initial: 12, updated: 13 },
    { label: 'null', initial: null, updated: 'after-null' },
    { label: 'array', initial: [1, 2], updated: [3, 4] },
  ])(
    '0.4 non-record provider ($label) -> 0.3 consumer still reads .value reactively',
    ({ label, initial, updated }) => {
      const key = createContextKey<unknown>(`interop-04-03-${label}`);
      const provider = createProvider04<unknown>(`provider-03-${label}`, key, initial);
      const consumer = createLegacyConsumer(`consumer-03-${label}`, key);
      const tree = createContextTree();

      const providerNode = tree.mount(`provider-03-${label}`, provider);
      const consumerNode = tree.mount(`consumer-03-${label}`, consumer, {
        parent: providerNode,
      });

      const readValue = () => (consumerNode.exposedMethods.snapshot() as { value?: unknown }).value;
      expect(readValue()).toEqual(initial);

      providerNode.exposedMethods.set(updated);
      expect(readValue()).toEqual(updated);
      const updates = consumerNode.exposedMethods.updates() as Array<{ value?: unknown }>;
      expect(updates[updates.length - 1]?.value).toEqual(updated);
    }
  );

  it('0.3 FIELD_CONTEXT-shaped provider -> 0.4 optional and required consumers receive the full object reactively', () => {
    const KEY = createContextKey<{
      id: string;
      disabled: boolean;
      invalid: boolean;
      required: boolean;
      errors: string[];
    }>('base-field');
    const initial = {
      id: 'field-1',
      disabled: false,
      invalid: false,
      required: true,
      errors: [],
    };
    const updated = {
      id: 'field-1',
      disabled: true,
      invalid: true,
      required: false,
      errors: ['required'],
    };
    const provider = createLegacyProvider('legacy-field-provider', KEY as never, initial);
    const optional = createOptionalConsumer04('optional-field-reader', KEY);
    const required = createRequiredConsumer04('required-field-reader', KEY);
    const tree = createContextTree();

    const providerNode = tree.mount('legacy-field-provider', provider);
    const optionalNode = tree.mount('optional-field-reader', optional, {
      parent: providerNode,
    });
    const requiredNode = tree.mount('required-field-reader', required, {
      parent: providerNode,
    });

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: initial,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(initial);

    providerNode.exposedMethods.update(updated);

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: updated,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(updated);
  });

  it('0.3 provider with its own value field -> 0.4 consumers receive the whole record, never just .value', () => {
    const KEY = createContextKey<{ value: number; disabled: boolean }>('legacy-own-value');
    const initial = { value: 42, disabled: false };
    const updated = { value: 43, disabled: true };
    const provider = createLegacyProvider('legacy-own-value-provider', KEY as never, initial);
    const optional = createOptionalConsumer04('optional-own-value-reader', KEY);
    const required = createRequiredConsumer04('required-own-value-reader', KEY);
    const tree = createContextTree();

    const providerNode = tree.mount('legacy-own-value-provider', provider);
    const optionalNode = tree.mount('optional-own-value-reader', optional, {
      parent: providerNode,
    });
    const requiredNode = tree.mount('required-own-value-reader', required, {
      parent: providerNode,
    });

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: initial,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(initial);

    providerNode.exposedMethods.update(updated);

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: updated,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(updated);
  });

  it('0.3 marked-envelope primitive provider -> 0.4 consumers unwrap while 0.3 consumers keep .value', () => {
    const KEY = createContextKey<string>('legacy-primitive');
    const initial = { [LEGACY_ENVELOPE]: 1, value: 'inherit' };
    const updated = { [LEGACY_ENVELOPE]: 1, value: 'nova' };
    const provider = createLegacyProvider('legacy-primitive-provider', KEY as never, initial);
    const optional = createOptionalConsumer04('optional-primitive-reader', KEY);
    const required = createRequiredConsumer04('required-primitive-reader', KEY);
    const legacyConsumer = createLegacyConsumer('legacy-primitive-consumer', KEY as never);
    const tree = createContextTree();

    const providerNode = tree.mount('legacy-primitive-provider', provider);
    const optionalNode = tree.mount('optional-primitive-reader', optional, {
      parent: providerNode,
    });
    const requiredNode = tree.mount('required-primitive-reader', required, {
      parent: providerNode,
    });
    const legacyNode = tree.mount('legacy-primitive-consumer', legacyConsumer, {
      parent: providerNode,
    });

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: 'inherit',
    });
    expect(requiredNode.exposedValues.consumed!.get()).toBe('inherit');
    expect((legacyNode.exposedMethods.snapshot() as { value?: unknown }).value).toBe('inherit');

    providerNode.exposedMethods.update(updated);

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: 'nova',
    });
    expect(requiredNode.exposedValues.consumed!.get()).toBe('nova');
    expect((legacyNode.exposedMethods.snapshot() as { value?: unknown }).value).toBe('nova');
  });

  it('missing ancestor: consumeOptional yields OPTION_NONE and consume throws the missing-context error', () => {
    const KEY = createContextKey<{ id: string }>('missing-context');
    const optional = createOptionalConsumer04('missing-optional', KEY);
    const required = createRequiredConsumer04('missing-required', KEY);
    const tree = createContextTree();

    const optionalNode = tree.mount('missing-optional', optional);
    expect(optionalNode.exposedValues.consumed!.get()).toEqual({ kind: 'none' });

    expect(() => tree.mount('missing-required', required)).toThrow(
      /required Context unavailable: missing-context/
    );
  });

  it('0.4 provider { value: 42, disabled: false } is consumed by both 0.4 and 0.3 prototypes reactively', () => {
    const KEY = createContextKey<{ value: number; disabled: boolean }>('shared-04-03');
    const initial = { value: 42, disabled: false };
    const updated = { value: 99, disabled: true };
    const provider = createProvider04('shared-provider', KEY, initial);
    const optional04 = createOptionalConsumer04('shared-optional-04', KEY);
    const required04 = createRequiredConsumer04('shared-required-04', KEY);
    const legacy03 = createLegacyConsumer('shared-legacy-03', KEY as never);
    const tree = createContextTree();

    const providerNode = tree.mount('shared-provider', provider);
    const optionalNode = tree.mount('shared-optional-04', optional04, {
      parent: providerNode,
    });
    const requiredNode = tree.mount('shared-required-04', required04, {
      parent: providerNode,
    });
    const legacyNode = tree.mount('shared-legacy-03', legacy03, {
      parent: providerNode,
    });

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: initial,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(initial);
    expect(legacyNode.exposedMethods.snapshot()).toEqual(initial);

    providerNode.exposedMethods.set(updated);

    expect(optionalNode.exposedValues.consumed!.get()).toEqual({
      kind: 'some',
      value: updated,
    });
    expect(requiredNode.exposedValues.consumed!.get()).toEqual(updated);
    expect(legacyNode.exposedMethods.snapshot()).toEqual(updated);
    expect(legacyNode.exposedMethods.updates()).toEqual([updated]);
  });

  it('run.context typed read/tryRead/update/tryUpdate unwraps and wraps 0.4 context values', () => {
    const KEY = createContextKey<{ tone: string }>('typed-runtime-context');
    const proto = definePrototype({
      name: 'typed-runtime-provider',
      setup(def) {
        const tone = def.state.define<string>('tone', { initialize: () => 'neutral' });
        def.context.provide(KEY, (read) => ({ tone: read.get(tone) }));
        const probe = def.action('probe', (run) => {
          const before = run.context.read(KEY);
          const optional = run.context.tryRead(KEY);
          run.context.update(KEY, (previous) => ({ tone: `${previous.tone}-updated` }));
          const after = run.context.read(KEY);
          const updated = run.context.tryUpdate(KEY, { tone: 'final' });
          run.set(tone, `${before.tone}|${optional?.tone ?? 'none'}|${after.tone}|${updated}`);
        });
        def.expose.action('probe', probe);
        def.expose.action(
          'replace',
          def.action('replace', (run) => {
            run.context.update(KEY, { tone: 'first' });
            run.context.tryUpdate(KEY, (prev) => ({ tone: `${prev.tone}-second` }));
          })
        );
        def.expose.action(
          'rollback',
          def.action('rollback', (run) => {
            run.context.update(KEY, { tone: 'first' });
            run.context.update(KEY, (previous) => ({ tone: `${previous.tone}-second` }));
            throw new Error(run.context.read(KEY).tone);
          })
        );
        def.expose.state('tone', tone);
        return (r) => r.slot();
      },
    });
    const missing = definePrototype({
      name: 'typed-runtime-missing',
      setup(def) {
        def.context.consumeOptional(KEY);
        const result = def.state.define<string>('result', { initialize: () => '' });
        def.expose.state('result', result);
        def.expose.action(
          'probe',
          def.action('probe', (run) => {
            const value = run.context.tryRead(KEY);
            const updated = run.context.tryUpdate(KEY, { tone: 'missing' });
            run.set(result, `${value === null}|${updated}`);
          })
        );
        return (r) => r.el('div');
      },
    });
    const tree = createContextTree();
    const providerNode = tree.mount('typed-runtime-provider', proto);
    const child = tree.mount('consumer', createRequiredConsumer04('consumer', KEY), {
      parent: providerNode,
    });
    expect(() => providerNode.exposedMethods.rollback()).toThrow('first-second');
    expect(child.exposedValues.consumed!.get()).toEqual({ tone: 'neutral' });
    providerNode.exposedMethods.probe();
    expect(providerNode.exposedValues.tone!.get()).toBe('neutral|neutral|neutral-updated|true');
    expect(child.exposedValues.consumed!.get()).toEqual({
      tone: 'neutral|neutral|neutral-updated|true',
    });
    providerNode.exposedMethods.replace();
    expect(child.exposedValues.consumed!.get()).toEqual({ tone: 'first-second' });

    const missingNode = tree.mount('typed-runtime-missing', missing);
    missingNode.exposedMethods.probe();
    expect(missingNode.exposedValues.result!.get()).toBe('true|false');
  });

  it('runs onUpdated actions after updates and onBeforeDispose actions before disposal', () => {
    const calls: string[] = [];
    const proto = definePrototype({
      name: 'lifecycle-updated-dispose',
      setup(def) {
        const append = (label: string) =>
          def.action(`append-${label}`, () => {
            calls.push(label);
          });
        def.lifecycle.onCreated(append('created'));
        def.lifecycle.onUpdated(append('updated'));
        def.lifecycle.onBeforeDispose(append('beforeDispose'));
        return (r) => r.el('div');
      },
    });
    const tree = createContextTree();
    const node = tree.mount('lifecycle-updated-dispose', proto);
    expect(calls).toEqual(['created']);
    node.triggerUpdate();
    expect(calls).toEqual(['created', 'updated']);
    node.dispose();
    expect(calls).toEqual(['created', 'updated', 'beforeDispose']);
  });
});
