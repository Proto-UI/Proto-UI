import { describe, expect, it } from 'vitest';
import type { ContextKey as HostKey, JsonObject } from '@proto.ui/types';
import type { DefHandle, Prototype, RunHandle } from '../src';
import {
  createContextKey,
  definePrototype,
  equals,
  type Option,
  type Presence,
} from '../src/authoring';

type OwnerNode = {
  id: string;
  parent: OwnerNode | null;
  providers: Map<HostKey, JsonObject>;
  subscribers: Map<HostKey, Set<() => void>>;
  exposedValues: Record<string, { get(): unknown }>;
  exposedMethods: Record<string, (...args: unknown[]) => unknown>;
  render: () => unknown;
  triggerUpdate: () => void;
  triggerMount: () => void;
  unmount: () => void;
  dispose: () => void;
  updateCount: number;
  subscriptionCount: () => number;
};

function createContextTree() {
  const nodes = new Set<OwnerNode>();

  function resolveStrictAncestor(node: OwnerNode, key: HostKey): OwnerNode | null {
    let cur = node.parent;
    while (cur !== null) {
      if (cur.providers.has(key)) return cur;
      cur = cur.parent;
    }
    return null;
  }

  function mount(
    id: string,
    proto: Prototype,
    options: {
      parent?: OwnerNode | null;
      props?: Record<string, unknown>;
      deferMount?: boolean;
    } = {}
  ): OwnerNode {
    const node: OwnerNode = {
      id,
      parent: options.parent ?? null,
      providers: new Map(),
      subscribers: new Map(),
      exposedValues: Object.create(null),
      exposedMethods: Object.create(null),
      render: () => null,
      triggerUpdate: () => undefined,
      triggerMount: () => undefined,
      unmount: () => undefined,
      dispose: () => undefined,
      updateCount: 0,
      subscriptionCount: () => {
        let total = 0;
        for (const set of node.subscribers.values()) total += set.size;
        return total;
      },
    };
    nodes.add(node);

    const onCreatedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onMountedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onUpdatedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onUnmountedCbs: Array<(run: RunHandle<any>) => void> = [];
    const onBeforeDisposeCbs: Array<() => void> = [];
    const rawProps = { ...(options.props ?? {}) };

    const run = {
      props: { getRaw: () => ({ ...rawProps }) },
      update: () => {
        node.updateCount += 1;
        for (const cb of onUpdatedCbs) cb(run);
      },
      context: {
        tryReadAncestor(key: HostKey) {
          const prov = resolveStrictAncestor(node, key);
          return prov ? (prov.providers.get(key) ?? null) : null;
        },
        update(key: HostKey, next: JsonObject) {
          node.providers.set(key, next);
          for (const candidate of [...nodes]) {
            const cbs = candidate.subscribers.get(key);
            if (!cbs?.size) continue;
            if (resolveStrictAncestor(candidate, key) !== node) continue;
            for (const cb of [...cbs]) {
              if (cbs.has(cb) && resolveStrictAncestor(candidate, key) === node) cb();
            }
          }
        },
      },
      expose: {
        emit: () => undefined,
      },
    } as unknown as RunHandle<any>;

    const def = {
      props: {
        define: () => undefined,
        watchRawAll: () => () => undefined,
      },
      context: {
        provide(key: HostKey, defaultValue: JsonObject) {
          node.providers.set(key, defaultValue);
        },
        trySubscribeAncestor(key: HostKey, cb?: (r: RunHandle<any>) => void) {
          let set = node.subscribers.get(key);
          if (!set) {
            set = new Set();
            node.subscribers.set(key, set);
          }
          if (!cb) return () => undefined;
          const listener = () => cb(run);
          set.add(listener);
          return () => {
            set.delete(listener);
          };
        },
      },
      expose: {
        value(name: string, val: { get(): unknown }) {
          node.exposedValues[name] = val;
        },
        method(name: string, fn: (...args: unknown[]) => unknown) {
          node.exposedMethods[name] = fn;
        },
        event: () => undefined,
      },
      event: {
        on: () => undefined,
        onGlobal: () => undefined,
      },
      lifecycle: {
        onCreated: (cb: (r: RunHandle<any>) => void) => onCreatedCbs.push(cb),
        onMounted: (cb: (r: RunHandle<any>) => void) => onMountedCbs.push(cb),
        onUpdated: (cb: (r: RunHandle<any>) => void) => onUpdatedCbs.push(cb),
        onUnmounted: (cb: (r: RunHandle<any>) => void) => onUnmountedCbs.push(cb),
        onBeforeDispose: (cb: () => void) => onBeforeDisposeCbs.push(cb),
      },
    } as unknown as DefHandle<any>;

    const renderFn = proto.setup(def) as (r: any) => unknown;
    node.render = () =>
      renderFn({
        el: (tag: string, props: unknown, children: unknown) => ({ tag, props, children }),
        slot: () => ({ slot: true }),
      });

    for (const cb of onCreatedCbs) cb(run);
    node.triggerMount = () => {
      for (const cb of onMountedCbs) cb(run);
    };
    if (!options.deferMount) node.triggerMount();

    node.triggerUpdate = () => {
      for (const cb of onUpdatedCbs) cb(run);
    };
    node.unmount = () => {
      for (const cb of onUnmountedCbs) cb(run);
    };
    node.dispose = () => {
      for (const cb of onBeforeDisposeCbs) cb();
      node.providers.clear();
      node.subscribers.clear();
      nodes.delete(node);
    };
    return node;
  }

  return { mount };
}

describe('FR-2 optional context (def.context.consumeOptional)', () => {
  it('yields { kind: "none" } when absent and distinguishes provided falsy/empty/Option.none/Presence.omitted values', () => {
    const BOOL = createContextKey<boolean>('bool');
    const NUM = createContextKey<number>('num');
    const STR = createContextKey<string>('str');
    const OPT = createContextKey<Option<string>>('opt');
    const PRES = createContextKey<Presence<string>>('pres');

    const Provider = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'falsy-provider',
      setup(def) {
        def.context.provide(BOOL, () => false);
        def.context.provide(NUM, () => 0);
        def.context.provide(STR, () => '');
        def.context.provide(OPT, (): Option<string> => ({ kind: 'none' }));
        def.context.provide(PRES, (): Presence<string> => ({ kind: 'omitted' }));
        return (r) => r.slot();
      },
    });

    const Reader = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'optional-reader',
      setup(def) {
        const b = def.context.consumeOptional(BOOL);
        const n = def.context.consumeOptional(NUM);
        const s = def.context.consumeOptional(STR);
        const o = def.context.consumeOptional(OPT);
        const p = def.context.consumeOptional(PRES);
        def.expose.state('bool', b);
        def.expose.state('num', n);
        def.expose.state('str', s);
        def.expose.state('opt', o);
        def.expose.state('pres', p);
        def.expose.state(
          'optIsAbsent',
          def.derive('optIsAbsent', (read) => equals(read.get(o), { kind: 'none' }))
        );
        return (r) => null;
      },
    });

    const tree = createContextTree();
    const standalone = tree.mount('standalone', Reader);
    expect(standalone.exposedValues.bool.get()).toEqual({ kind: 'none' });
    expect(standalone.exposedValues.num.get()).toEqual({ kind: 'none' });
    expect(standalone.exposedValues.str.get()).toEqual({ kind: 'none' });
    expect(standalone.exposedValues.opt.get()).toEqual({ kind: 'none' });
    expect(standalone.exposedValues.pres.get()).toEqual({ kind: 'none' });
    expect(standalone.exposedValues.optIsAbsent.get()).toBe(true);

    const provider = tree.mount('provider', Provider);
    const inside = tree.mount('inside', Reader, { parent: provider });
    expect(inside.exposedValues.bool.get()).toEqual({ kind: 'some', value: false });
    expect(inside.exposedValues.num.get()).toEqual({ kind: 'some', value: 0 });
    expect(inside.exposedValues.str.get()).toEqual({ kind: 'some', value: '' });
    expect(inside.exposedValues.opt.get()).toEqual({
      kind: 'some',
      value: { kind: 'none' },
    });
    expect(inside.exposedValues.pres.get()).toEqual({
      kind: 'some',
      value: { kind: 'omitted' },
    });
    expect(inside.exposedValues.optIsAbsent.get()).toBe(false);
  });

  it('resolves nearest strict ancestor, allows self provide+consumeOptional without cycles, and handles provider replacement & removal', () => {
    const SCOPE = createContextKey<string>('scope');

    const ScopeProvider = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'scope-provider',
      setup(def) {
        const props = def.props.define({ initial: { type: 'string', default: 'seed' } });
        const parentScope = def.context.consumeOptional(SCOPE);
        const value = def.state.define<string>('value', {
          initialize: (read) => read.get(props.initial),
        });
        def.context.provide(SCOPE, (read) => read.get(value));
        def.expose.state('parentScope', parentScope);
        def.expose.action(
          'setValue',
          def.action<[string], void>('setValue', (run, next) => run.set(value, next))
        );
        return (r) => r.slot();
      },
    });

    const observed: Option<string>[] = [];
    const Consumer = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'scope-consumer',
      setup(def) {
        const scope = def.context.consumeOptional(SCOPE);
        def.observe(
          scope,
          def.action('record', (run) => {
            observed.push(run.get(scope));
          })
        );
        def.expose.state('scope', scope);
        return (r) => null;
      },
    });

    const tree = createContextTree();
    const outer = tree.mount('outer', ScopeProvider, { props: { initial: 'outer' } });
    const inner = tree.mount('inner', ScopeProvider, {
      parent: outer,
      props: { initial: 'inner' },
    });
    const replacement = tree.mount('replacement', ScopeProvider, {
      props: { initial: 'alt' },
    });

    // Strict ancestor: outer sees none; inner sees outer (not itself).
    expect(outer.exposedValues.parentScope.get()).toEqual({ kind: 'none' });
    expect(inner.exposedValues.parentScope.get()).toEqual({ kind: 'some', value: 'outer' });

    // Start absent, then reparent under inner (nearest ancestor shadowing outer).
    const consumer = tree.mount('consumer', Consumer);
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'none' });
    expect(observed).toEqual([]);

    consumer.parent = inner;
    consumer.triggerUpdate();
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'inner' });
    expect(observed).toEqual([{ kind: 'some', value: 'inner' }]);

    // Outer updates must NOT reach consumer while inner shadows outer.
    outer.exposedMethods.setValue('outer-2');
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'inner' });
    expect(observed).toEqual([{ kind: 'some', value: 'inner' }]);
    expect(inner.exposedValues.parentScope.get()).toEqual({ kind: 'some', value: 'outer-2' });

    // Inner updates DO reach consumer.
    inner.exposedMethods.setValue('inner-2');
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'inner-2' });
    expect(observed).toEqual([
      { kind: 'some', value: 'inner' },
      { kind: 'some', value: 'inner-2' },
    ]);

    // Replace provider: reparent to replacement; old inner updates must NOT reach consumer.
    consumer.parent = replacement;
    consumer.triggerUpdate();
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'alt' });
    inner.exposedMethods.setValue('inner-stale');
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'alt' });
    replacement.exposedMethods.setValue('alt-2');
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'some', value: 'alt-2' });

    // Remove provider: transition back to absent { kind: 'none' }.
    consumer.parent = null;
    consumer.triggerUpdate();
    expect(consumer.exposedValues.scope.get()).toEqual({ kind: 'none' });
    expect(observed.at(-1)).toEqual({ kind: 'none' });

    // Dispose consumer: unsubscribes cleanly and ignores later provider updates.
    expect(consumer.subscriptionCount()).toBe(1);
    const seenBeforeDispose = observed.length;
    consumer.unmount();
    consumer.dispose();
    expect(consumer.subscriptionCount()).toBe(0);
    replacement.exposedMethods.setValue('alt-after-dispose');
    expect(observed.length).toBe(seenBeforeDispose);
  });

  it('refreshes consumed context on mount after reparenting before first mount', () => {
    const KEY = createContextKey<string>('mount-refresh');
    const Provider = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-refresh-provider',
      setup(def) {
        const props = def.props.define({ value: { type: 'string', default: '' } });
        def.context.provide(KEY, (read) => read.get(props.value));
        return (r) => null;
      },
    });
    const observed: Option<string>[] = [];
    const Consumer = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-refresh-consumer',
      setup(def) {
        const value = def.context.consumeOptional(KEY);
        def.observe(
          value,
          def.action('recordMountRefresh', (run) => {
            observed.push(run.get(value));
          })
        );
        def.expose.state('value', value);
        return (r) => null;
      },
    });

    const tree = createContextTree();
    const enabled = tree.mount('enabled', Provider, { props: { value: 'enabled' } });
    const disabled = tree.mount('disabled', Provider, { props: { value: 'disabled' } });
    const consumer = tree.mount('consumer', Consumer, {
      parent: enabled,
      deferMount: true,
    });
    expect(consumer.exposedValues.value.get()).toEqual({ kind: 'some', value: 'enabled' });
    expect(observed).toEqual([]);

    consumer.parent = disabled;
    consumer.triggerMount();

    expect(consumer.exposedValues.value.get()).toEqual({ kind: 'some', value: 'disabled' });
    expect(observed).toEqual([{ kind: 'some', value: 'disabled' }]);
  });

  it('keeps required consume fail-closed when no provider exists (independent negative test)', () => {
    const REQ = createContextKey<string>('required-only');
    const RequiredReader = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'required-reader',
      setup(def) {
        const val = def.context.consume(REQ);
        def.expose.state('val', val);
        return (r) => null;
      },
    });
    const tree = createContextTree();
    expect(() => tree.mount('missing-req', RequiredReader)).toThrow(
      /required Context unavailable: required-only/
    );
  });

  it('rejects optional context misuse: outside setup, invalid key, writing to consumed handle, and cross-owner reads', () => {
    const KEY = createContextKey<string>('guarded');

    // 1. Calling consumeOptional outside setup fails closed.
    let leakedContextApi: { consumeOptional(k: typeof KEY): unknown } | undefined;
    const OutsideSetup = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'outside-setup',
      setup(def) {
        leakedContextApi = def.context;
        return (r) => null;
      },
    });
    const tree = createContextTree();
    tree.mount('outside-setup', OutsideSetup);
    expect(() => leakedContextApi!.consumeOptional(KEY)).toThrow(
      /context\.consumeOptional requires setup/
    );

    // 2. Passing a non-key fails closed.
    const InvalidKey = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'invalid-key',
      setup(def) {
        def.context.consumeOptional({ debugName: 'fake' } as never);
        return (r) => null;
      },
    });
    expect(() => tree.mount('invalid-key', InvalidKey)).toThrow(
      /requires a key from createContextKey/
    );

    // 3. Writing to an optional consumed handle fails closed.
    const WriteConsumed = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'write-consumed',
      setup(def) {
        const opt = def.context.consumeOptional(KEY);
        def.expose.action(
          'mutate',
          def.action('mutate', (run) => {
            run.set(opt as never, { kind: 'none' } as never);
          })
        );
        return (r) => null;
      },
    });
    const writer = tree.mount('write-consumed', WriteConsumed);
    expect(() => writer.exposedMethods.mutate()).toThrow(/expected an owned state/);

    // 4. Cross-owner leak: Owner B reading Owner A's optional context handle fails closed.
    let ownerAHandle: unknown;
    const OwnerA = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'owner-a',
      setup(def) {
        ownerAHandle = def.context.consumeOptional(KEY);
        return (r) => null;
      },
    });
    const OwnerB = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'owner-b',
      setup(def) {
        def.expose.action(
          'steal',
          def.action('steal', (run) => run.get(ownerAHandle as never))
        );
        return (r) => null;
      },
    });
    tree.mount('owner-a', OwnerA);
    const ownerB = tree.mount('owner-b', OwnerB);
    expect(() => ownerB.exposedMethods.steal()).toThrow(/foreign or uninitialized handle/);
  });
});
