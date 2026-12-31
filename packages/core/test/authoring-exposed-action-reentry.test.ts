import { expect, it } from 'vitest';
import type { DefHandle, Prototype, RunHandle } from '../src';
import { defineAsHook, definePrototype } from '../src/authoring';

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

it('原生 hook 分别捕获同一 owner 的方法，重复安装复用投影，重入动作等待提交', async () => {
  const child = defineAsHook({
    name: 'child',
    setup(def) {
      def.expose.method(
        'readChild',
        def.action('readChild', () => 13)
      );
      return { marker: 'child' };
    },
    projectHandle: (captured) => captured,
  });
  const handles: any[] = [];
  const parent = defineAsHook<{
    count: unknown;
    nested: unknown;
    marker: string;
    getMethod?(name: string): (...args: number[]) => unknown;
  }>({
    name: 'parent',
    setup(def) {
      const nested = child();
      const count = def.state.define<number>('count', { initialize: () => 0 });
      def.expose.state('count', count);
      def.expose.query('read', (read) => read.get(count));
      def.expose.action(
        'write',
        def.action<[number], boolean>('write', (run, next) => {
          run.set(count, next);
          return true;
        })
      );
      return { count, nested, marker: 'raw' };
    },
    projectHandle(captured, result) {
      return { ...captured, marker: 'projected', original: result.count };
    },
  });
  const proto = definePrototype({
    name: 'native-hook-capture',
    setup(def) {
      def.expose.method(
        'other',
        def.action('other', () => 42)
      );
      const first = parent();
      const again = parent();
      const nested = child();
      def.expose.method(
        'inspect',
        def.action('inspect', () => {
          handles.push(first, again, nested);
        })
      );
      def.expose.action(
        'outer',
        def.action('outer', () => {
          const queued = first.getMethod!('write')(7);
          return { queued, during: first.getMethod!('read')() };
        })
      );
      return (r) => r.el('div');
    },
  });
  const one = mount(proto);
  const two = mount(proto);
  one.exposedMethods.inspect();
  two.exposedMethods.inspect();
  const [first, again, nested, second] = handles;
  expect(first).toBe(again);
  expect(first).not.toBe(second);
  expect(first.marker).toBe('projected');
  expect(first.count).toBe(first.original);
  expect(first.nested).toBe(nested);
  expect(nested.marker).toBe('child');
  expect(first.getAsHookHandle('child')).toBe(nested);
  expect(first.getMethod('readChild')).toBeUndefined();
  expect(first.getMethod('other')).toBeUndefined();
  expect(nested.getMethod('write')).toBeUndefined();
  expect(nested.getMethod('readChild')).toBe(one.exposedMethods.readChild);
  expect(first.getMethod('write')).toBe(one.exposedMethods.write);
  expect(first.getMethod('read')).toBe(one.exposedMethods.read);
  expect(first.methods.write(3)).toBe(true);
  expect(first.getState('count').get()).toBe(3);
  const result = one.exposedMethods.outer() as any;
  expect(result.during).toBe(3);
  expect(result.queued.status).toBe('queued');
  await expect(result.queued.completion).resolves.toEqual({ status: 'committed', value: true });
  expect(first.getMethod('read')()).toBe(7);
  expect(second.getMethod('read')()).toBe(0);
  one.dispose();
  expect(first.getMethod('write')(8)).toEqual({ status: 'disposed' });
  two.dispose();
});

function mountCounter() {
  const Counter = definePrototype({
    name: 'exposed-action-reentry',
    setup(def) {
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const set = def.action<[number], boolean>('set', (run, next) => {
        run.set(value, next);
        return true;
      });
      def.expose.state('value', value);
      def.expose.action('set', set);
      return (r) => r.el('div');
    },
  });
  return mount(Counter);
}

it('同步方法在订阅回调内返回嵌套调用的实际结果，并在销毁后失效', () => {
  const node = mount(
    definePrototype({
      name: 'synchronous-method-reentry',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.expose.method(
          'replace',
          def.action<[number], number>('replace', (run, next) => {
            const previous = run.get(value);
            run.set(value, next);
            return previous;
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  const replace = node.exposedMethods.replace;
  let nested: unknown;
  try {
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next' && event.next === 1) nested = replace(2);
    });
    expect(replace(1)).toBe(0);
    expect(nested).toBe(1);
    expect(node.exposedValues.value.get()).toBe(2);
  } finally {
    node.dispose();
  }
  expect(replace(3)).toBeUndefined();
});

it('嵌套读取不会提前交付外层观察者，调用中销毁会取消尚未提交的写入', () => {
  const trace: unknown[] = [];
  let retire = () => {};
  const node = mount(
    definePrototype({
      name: 'synchronous-method-lifetime',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.observe(
          value,
          def.action('watch', (run) => {
            trace.push(run.get(value));
          })
        );
        def.expose.method(
          'read',
          def.action('read', (run) => run.get(value))
        );
        def.expose.method(
          'write',
          def.action('write', (run, next: number = 1) => {
            run.set(value, next);
            retire();
            trace.push(run.isCurrentView());
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  node.exposedValues.value.subscribe((event) => {
    if (event.type !== 'next') return;
    trace.push('start', node.exposedMethods.read(), 'end');
  });
  node.exposedMethods.write(undefined);
  expect(trace).toEqual([true, 'start', 1, 'end', 1]);
  retire = node.dispose;
  node.exposedMethods.write(2);
  expect(trace).toEqual([true, 'start', 1, 'end', 1, false]);
});

it('同步方法交付完订阅和观察者后才执行监听器排队的普通 action', async () => {
  const trace: string[] = [];
  const node = mount(
    definePrototype({
      name: 'method-action-order',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.observe(
          value,
          def.action('watch', (run) => {
            trace.push(`observe ${run.get(value)}`);
          })
        );
        def.expose.method(
          'publish',
          def.action('publish', (run) => {
            run.set(value, 1);
            return 'published';
          })
        );
        def.expose.action(
          'replace',
          def.action('replace', (run) => {
            trace.push('action');
            run.set(value, 2);
            return 'replaced';
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  let queued: unknown;
  try {
    node.exposedValues.value.subscribe((event) => {
      if (event.type !== 'next' || event.next !== 1) return;
      queued = node.exposedMethods.replace();
      trace.push('listener returned');
    });
    node.exposedValues.value.subscribe((event) => {
      if (event.type === 'next') trace.push(`published ${event.next}`);
    });
    expect(node.exposedMethods.publish()).toBe('published');
    expect(trace).toEqual([
      'listener returned',
      'published 1',
      'observe 1',
      'action',
      'published 2',
      'observe 2',
    ]);
    expect(queued).toMatchObject({ status: 'queued' });
    await expect((queued as { completion: Promise<unknown> }).completion).resolves.toEqual({
      status: 'committed',
      value: 'replaced',
    });
  } finally {
    node.dispose();
  }
});

it('runs an exposed action reentered by a value subscriber after the current publication', () => {
  const node = mountCounter();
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

it('keeps a committed result when its subscriber disposes the owner before reentry', async () => {
  const node = mountCounter();
  const set = node.exposedMethods.set;
  let queued: unknown;
  node.exposedValues.value.subscribe((event) => {
    if (event.type === 'next' && event.next === 1) {
      queued = set(2);
      node.dispose();
    }
  });
  expect(set(1)).toBe(true);
  expect(queued).toMatchObject({ status: 'queued' });
  const { completion } = queued as { completion: Promise<unknown> };
  await expect(completion).resolves.toEqual({ status: 'disposed' });
  expect(set(3)).toEqual({ status: 'disposed' });
});

it('reads the current publication synchronously and honors a disposed command fallback', () => {
  const node = mount(
    definePrototype({
      name: 'read-current-publication',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.expose.query('current', (read) => read.get(value));
        def.expose.action(
          'activate',
          def.action('activate', (run) => {
            run.set(value, 1);
            return true;
          }),
          { disposed: false }
        );
        return (r) => r.el('div');
      },
    })
  );
  const seen: unknown[] = [];
  node.exposedValues.value.subscribe((event) => {
    if (event.type === 'next') seen.push(node.exposedMethods.current());
  });
  expect(node.exposedMethods.activate()).toBe(true);
  expect(seen).toEqual([1]);
  node.dispose();
  expect(node.exposedMethods.activate()).toBe(false);
  expect(node.exposedMethods.current()).toBeUndefined();
});

it('abandons pending state when an action disposes its own owner before publication', () => {
  let retire: () => void;
  const node = mount(
    definePrototype({
      name: 'dispose-before-publication',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.expose.action(
          'retire',
          def.action('retire', (run) => {
            run.set(value, 1);
            retire();
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  retire = node.dispose;
  const seen: unknown[] = [];
  node.exposedValues.value.subscribe((event) => {
    if (event.type === 'next') seen.push(event.next);
  });
  expect(node.exposedMethods.retire()).toEqual({ status: 'disposed' });
  expect(seen).toEqual([]);
});

it('执行中销毁且尚未提交时，显式 disposed 回退覆盖动作的返回值', () => {
  let retire: () => void;
  const node = mount(
    definePrototype({
      name: 'disposed-action-fallback',
      setup(def) {
        def.expose.action(
          'retire',
          def.action('retire', () => {
            retire();
            return true;
          }),
          { disposed: false }
        );
        return (r) => r.el('div');
      },
    })
  );
  retire = node.dispose;
  expect(node.exposedMethods.retire()).toBe(false);
});

it('显式 disposed 回退保留重入排队结果和已提交的外层返回值', async () => {
  const node = mount(
    definePrototype({
      name: 'queued-action-fallback',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 0 });
        def.expose.state('value', value);
        def.expose.action(
          'set',
          def.action('set', (run, next: number) => {
            run.set(value, next);
            return true;
          }),
          { disposed: false }
        );
        return (r) => r.el('div');
      },
    })
  );
  let queued: unknown;
  node.exposedValues.value.subscribe((event) => {
    if (event.type !== 'next' || event.next !== 1) return;
    queued = node.exposedMethods.set(2);
    node.dispose();
  });
  expect(node.exposedMethods.set(1)).toBe(true);
  expect(queued).toMatchObject({ status: 'queued' });
  await expect((queued as { completion: Promise<unknown> }).completion).resolves.toEqual({
    status: 'disposed',
  });
});

it('snapshots exposed action arguments before a queued reentrant call executes', () => {
  const Counter = definePrototype({
    name: 'exposed-action-arg-snapshot',
    setup(def) {
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const set = def.action<[{ value: number }], boolean>('set', (run, arg) => {
        run.set(value, arg.value);
        return true;
      });
      def.expose.state('value', value);
      def.expose.action('set', set);
      return (r) => r.el('div');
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

it('shares derivations across unrelated writes and invalidates transitive reads', () => {
  let evaluations = 0;
  let escaped!: () => number;
  const node = mount(
    definePrototype({
      name: 'shared-read-view',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 1 });
        const scratch = def.state.define<number>('scratch', { initialize: () => 0 });
        const first = def.derive('first', (read) => {
          evaluations++;
          return read.get(value);
        });
        const doubled = def.derive('doubled', (read) => read.get(first) + read.get(first));
        const total = def.derive('total', (read) => read.get(doubled) + read.get(doubled));
        def.expose.state('first', first);
        def.expose.state('total', total);
        def.expose.action(
          'set',
          def.action<[number], number[]>('set', (run, next) => {
            run.get(first); // total will consume a cached child.
            const before = run.get(total);
            run.set(scratch, run.get(scratch) + 1);
            const unchanged = run.get(total);
            run.set(value, 0);
            const zero = run.get(total);
            run.set(value, next);
            escaped = () => run.get(total);
            return [before, unchanged, zero, run.get(total)];
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  try {
    expect(evaluations).toBe(1);
    expect(node.exposedMethods.set(-0)).toEqual([4, 4, 0, -0]);
    expect(evaluations).toBe(5); // Three action views and the new publication.
    expect(() => escaped()).toThrow(/expired read context/);
    expect(node.exposedValues.total.get()).toBe(-0);
    const seen: unknown[] = [];
    node.exposedValues.total.subscribe((event) => {
      if (event.type !== 'next') return;
      seen.push(event.next);
      if (event.next === 8) node.exposedMethods.set(3);
    });
    expect(node.exposedMethods.set(2)).toEqual([-0, -0, 0, 8]);
    expect(seen).toEqual([8, 12]);
    expect(node.exposedValues.total.get()).toBe(12);
  } finally {
    node.dispose();
  }
});

it('retires a failed derived read without publishing a partial value or hiding a cycle', () => {
  const node = mount(
    definePrototype({
      name: 'failed-read-view',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 1 });
        const checked = def.derive('checked', (read): number => {
          const n = read.get(value);
          if (n === 0) throw new Error('zero');
          if (n < 0) return read.get(checked);
          return n * 2;
        });
        def.expose.state('value', value);
        def.expose.state('checked', checked);
        def.expose.action(
          'set',
          def.action<[number], void>('set', (run, n) => run.set(value, n))
        );
        return (r) => r.el('div');
      },
    })
  );
  try {
    expect(() => node.exposedMethods.set(0)).toThrow('zero');
    expect(() => node.exposedMethods.set(-1)).toThrow(/cyclic read/);
    expect(node.exposedValues.value.get()).toBe(1);
    expect(node.exposedValues.checked.get()).toBe(2);
    node.exposedMethods.set(2);
    expect(node.exposedValues.checked.get()).toBe(4);
  } finally {
    node.dispose();
  }
});
