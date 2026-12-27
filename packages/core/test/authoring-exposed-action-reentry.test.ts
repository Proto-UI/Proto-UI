import { expect, it } from 'vitest';
import type { DefHandle, Prototype, RunHandle } from '../src';
import { definePrototype } from '../src/authoring';

function mount(proto: Prototype) {
  const exposedValues: Record<
    string,
    { get(): unknown; subscribe(fn: (event: any) => void): () => void }
  > = Object.create(null);
  const exposedMethods: Record<string, (...args: any[]) => unknown> = Object.create(null);
  const created: Array<(run: RunHandle<any>) => void> = [];
  const mounted: Array<(run: RunHandle<any>) => void> = [];
  const unmounted: Array<(run: RunHandle<any>) => void> = [];
  const beforeDispose: Array<() => void> = [];
  const run = {
    props: { getRaw: () => ({}) },
    update: () => undefined,
    context: {
      tryReadAncestor: () => null,
      update: () => undefined,
    },
    expose: { emit: () => undefined },
  } as unknown as RunHandle<any>;
  const empty = () => () => undefined;
  const def = {
    props: {
      define: () => undefined,
      setDefaults: () => undefined,
      watch: empty,
      watchAll: empty,
      watchRaw: empty,
      watchRawAll: empty,
    },
    context: {
      provide: () => undefined,
      subscribe: () => () => undefined,
      trySubscribe: () => () => undefined,
      trySubscribeAncestor: () => () => undefined,
    },
    expose: {
      value(name: string, value: any) {
        exposedValues[name] = value;
      },
      method(name: string, fn: (...args: any[]) => unknown) {
        exposedMethods[name] = fn;
      },
      event: () => undefined,
      controlled: () => undefined,
    },
    event: { on: () => undefined, onGlobal: () => undefined, off: () => undefined },
    lifecycle: {
      onCreated: (cb: (run: RunHandle<any>) => void) => created.push(cb),
      onMounted: (cb: (run: RunHandle<any>) => void) => mounted.push(cb),
      onUpdated: () => undefined,
      onUnmounted: (cb: (run: RunHandle<any>) => void) => unmounted.push(cb),
      onBeforeDispose: (cb: () => void) => beforeDispose.push(cb),
    },
    anatomy: { claim: () => undefined, subscribeParts: () => () => undefined },
    rule: () => undefined,
    meta: {},
  } as unknown as DefHandle<any>;
  const render = proto.setup(def);
  if (typeof render === 'function')
    (render as (r: unknown) => unknown)({
      el: () => ({ type: 'div' }),
      slot: () => ({ type: 'div' }),
    });
  for (const cb of created) cb(run);
  for (const cb of mounted) cb(run);
  return {
    exposedValues,
    exposedMethods,
    dispose() {
      for (const cb of beforeDispose) cb();
      for (const cb of unmounted) cb(run);
    },
  };
}

it('runs an exposed action reentered by a value subscriber after the current publication', () => {
  const Counter = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'exposed-action-reentry',
    setup(def) {
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const set = def.action<[number], boolean>('set', (run, next) => {
        run.set(value, next);
        return true;
      });
      def.expose.state('value', value);
      def.expose.action('set', set);
      return (r) => null;
    },
  });
  const node = mount(Counter);
  try {
    const seen: number[] = [];
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next' && event.next === 1) node.exposedMethods.set(2);
    });
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next') seen.push(event.next);
    });
    expect(node.exposedMethods.set(1)).toBe(true);
    expect(seen).toEqual([1, 2]);
  } finally {
    node.dispose();
  }
});

it('snapshots exposed action arguments before a queued reentrant call executes', () => {
  const Counter = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'exposed-action-arg-snapshot',
    setup(def) {
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const set = def.action<[{ value: number }], boolean>('set', (run, arg) => {
        run.set(value, arg.value);
        return true;
      });
      def.expose.state('value', value);
      def.expose.action('set', set);
      return (r) => null;
    },
  });
  const node = mount(Counter);
  try {
    const seen: number[] = [];
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next' && event.next === 1) {
        const arg = { value: 2 };
        node.exposedMethods.set(arg);
        arg.value = 3;
      }
    });
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next') seen.push(event.next);
    });
    expect(node.exposedMethods.set({ value: 1 })).toBe(true);
    expect(seen).toEqual([1, 2]);
    expect(node.exposedValues.value.get()).toBe(2);
  } finally {
    node.dispose();
  }
});
