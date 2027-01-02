import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype, type ScrollSurfaceHandle } from '@proto.ui/core';
import {
  definePrototype as defineAuthored,
  bindAuthoring,
  type WindowSample,
} from '@proto.ui/core/authoring';
import { createRuntimeSession } from '@proto.ui/runtime';
import type { ScrollPort } from '@proto.ui/module-scroll';
import { asScrollSurface } from '@proto.ui/hooks';
import { AdaptToWebComponent } from '../src';

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

afterEach(() => document.body.replaceChildren());

describe('adapter-web-component: privileged scroll surface', () => {
  it('installs once, resolves adapter projection, and updates facts after host requests', async () => {
    let first: ScrollSurfaceHandle | undefined;
    let second: ScrollSurfaceHandle | undefined;
    const proto = definePrototype<any, any>({
      name: 'x-scroll-module-contract-20260729',
      setup(def) {
        first = asScrollSurface();
        second = asScrollSurface();
        first.configure({ axes: 'vertical', projection: 'auto' });
        def.expose.state('position', first.vertical.position);
        def.expose.state('visibleRatio', first.vertical.visibleRatio);
        def.expose.state('projection', first.projection);
        def.expose.method('scrollTo', (position: number) =>
          first?.request({ kind: 'to', axis: 'vertical', position })
        );
        return (renderer) => renderer.slot();
      },
    });

    const name = proto.name;
    const Ctor = AdaptToWebComponent(proto, {
      register: false,
      registerAs: name,
      scrollProjection: 'composed',
    });
    if (!customElements.get(name)) customElements.define(name, Ctor);
    const element = document.createElement(name) as InstanceType<typeof Ctor>;
    Object.defineProperties(element, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 1000 },
      clientWidth: { configurable: true, value: 100 },
      scrollWidth: { configurable: true, value: 100 },
      scrollTop: { configurable: true, value: 0, writable: true },
      scrollLeft: { configurable: true, value: 0, writable: true },
    });
    document.body.append(element);
    await flush();

    expect(first).toBe(second);
    expect(element.dataset.puiScrollProjection).toBe('composed');
    const exposes = element.getExposes() as any;
    expect(exposes.projection.get()).toBe('composed');
    expect(exposes.visibleRatio.get()).toBe(0.2);

    exposes.scrollTo(0.5);
    expect(element.scrollTop).toBe(400);
    expect(exposes.position.get()).toBe(0.5);

    element.remove();
    await flush();
    expect(element.hasAttribute('data-pui-scroll-projection')).toBe(false);
  });

  it('moves an authored surface along the axis of the moment, and keeps the other one still', async () => {
    const proto = defineAuthored({
      name: 'x-scroll-moves-04',
      setup(def) {
        const props = def.props.define({
          axis: { type: 'enum', options: ['vertical', 'horizontal'], default: 'vertical' },
        });
        const turned = def.state.define('turned', { initialize: () => false });
        const axis = def.derive('axis', (view) =>
          view.get(turned) === (view.get(props.axis) === 'vertical') ? 'horizontal' : 'vertical'
        );
        const surface = def.view.scroll({ mode: axis });
        def.expose.action(
          'turn',
          def.action('turn', (run, position: number, smooth: boolean) => {
            run.set(turned, !run.get(turned));
            surface.moveTo(position, smooth);
          })
        );
        def.expose.state('axes', surface.axes);
        def.expose.state('x', surface.horizontal.position);
        def.expose.state('y', surface.vertical.position);
        def.expose.state('yAfter', surface.vertical.canScrollAfter);
        def.expose.action(
          'go',
          def.action('go', (_run, position: number, smooth: boolean) =>
            surface.moveTo(position, smooth)
          )
        );
        return (view) => view.el('div', {}, [view.slot()]);
      },
    });
    const element = new (AdaptToWebComponent(proto, {
      registerAs: proto.name,
    }))() as any;
    document.body.append(element);
    await flush();
    const size = (width: number, height: number) =>
      Object.defineProperties(element, {
        clientHeight: { configurable: true, value: height },
        scrollHeight: { configurable: true, value: height * 5 },
        clientWidth: { configurable: true, value: width },
        scrollWidth: { configurable: true, value: width * 3 },
      });
    size(0, 0);
    const exposes = element.getExposes();
    const facts = () => [exposes.axes, exposes.x, exposes.y, exposes.yAfter].map((s) => s.get());

    // It waits for a box, and the last call wins.
    exposes.go(1, false);
    exposes.go(0.5, false);
    expect(element.scrollTop).toBe(0);
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect(element.scrollTop).toBe(400);
    expect(facts()).toEqual(['vertical', 0, 0.5, true]);

    element.setProps({ axis: 'horizontal' });
    await flush();
    exposes.go(7, false);
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 400]);
    expect(facts()).toEqual(['horizontal', 1, 0, false]);

    // One action chooses the other axis and where to go on it.
    exposes.turn(0.25, false);
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 200]);
    expect(facts()).toEqual(['vertical', 0, 0.25, true]);
    const moves: unknown[] = [];
    Object.defineProperty(element, 'scrollLeft', {
      configurable: true,
      get: () => 200,
      set: (to: number) => moves.push([to, element.style.scrollBehavior]),
    });
    exposes.turn(0, true);
    expect(moves).toEqual([[0, 'smooth']]);
    delete element.scrollLeft;
    await flush();

    // Another axis drops what waits for a box. What came with the axis still waits.
    size(0, 0);
    exposes.go(0, false);
    element.setProps({ axis: 'vertical' });
    await flush();
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 200]);
    size(0, 0);
    exposes.turn(0.5, false);
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect([element.scrollLeft, element.scrollTop]).toEqual([100, 200]);

    element.remove();
    await flush();
    expect(() => exposes.go(0, false)).toThrow(/terminal disposal/);
    expect(element.scrollLeft).toBe(100);
  });

  it('keeps an authored surface at its end until it is led away', async () => {
    const proto = defineAuthored({
      name: 'x-scroll-follows-04',
      setup(def) {
        const surface = def.view.scroll({ mode: 'vertical', follow: 'end' });
        def.expose.state('atEnd', surface.atEnd);
        def.expose.state('following', surface.following);
        def.expose.action(
          'toEnd',
          def.action('toEnd', () => surface.toEnd())
        );
        def.expose.action(
          'pause',
          def.action('pause', () => surface.pauseFollowing())
        );
        def.expose.action(
          'go',
          def.action('go', () => surface.moveTo(0, false))
        );
        return (view) => view.el('div', {}, [view.slot()]);
      },
    });
    const Ctor = AdaptToWebComponent(proto, { registerAs: proto.name });
    const place = () => {
      const element = new Ctor() as any;
      const grow = async (to: number) => {
        Object.defineProperties(element, {
          clientHeight: { configurable: true, value: 200 },
          scrollHeight: { configurable: true, value: to },
        });
        window.dispatchEvent(new Event('resize'));
        await new Promise((resolve) => setTimeout(resolve, 40));
        return [element.scrollTop, exposes.atEnd.get(), exposes.following.get()];
      };
      document.body.append(element);
      const exposes = element.getExposes();
      return { exposes, grow };
    };
    const { exposes, grow } = place();
    expect([exposes.atEnd.get(), exposes.following.get()]).toEqual([true, true]);
    expect(await grow(600)).toEqual([400, true, true]);
    expect(await grow(800)).toEqual([600, true, true]);
    exposes.go();
    expect(await grow(900)).toEqual([0, false, false]);
    exposes.toEnd();
    expect(await grow(1000)).toEqual([800, true, true]);
    exposes.pause();
    expect(exposes.following.get()).toBe(false);
    expect(await grow(1200)).toEqual([800, false, false]);

    // What is asked for before the first layout counts.
    const early = place();
    early.exposes.pause();
    expect(await early.grow(600)).toEqual([0, false, false]);
  });

  it('follows only the end of an axis that stays', async () => {
    for (const [index, options] of [
      { mode: 'both', follow: 'end' },
      { mode: 'vertical', follow: 'start' },
    ].entries()) {
      const proto = defineAuthored({
        name: `x-scroll-follows-wrong-${index}`,
        setup(def) {
          expect(() => def.view.scroll(options as never)).toThrow(/scroll/);
          return (view) => view.el('div', {}, []);
        },
      });
      document.body.append(new (AdaptToWebComponent(proto, { registerAs: proto.name }))());
      await flush();
    }
  });
});

function fixedOwnedWindow(name: string) {
  return defineAuthored({
    name,
    setup(def) {
      const props = def.props.define({
        itemKeys: { type: 'string-list', default: [] },
        rejectTemplate: { type: 'boolean', default: false },
      });
      const surface = def.view.scroll({ mode: 'vertical' });
      def.expose.state('position', surface.vertical.position);
      const event = def.expose.event<WindowSample>('windowed');
      def.view.window({
        keys: props.itemKeys,
        itemExtent: 20,
        overscan: 0,
        limit: 3,
        onSample: def.action<[WindowSample], void>('sample', (run, s) => run.emit(event, s)),
      });
      return (r) => (r.get(props.rejectTemplate) ? r.el('div', {}, [r.slot()]) : r.el('div'));
    },
  });
}
const settleWindow = async () => {
  await flush();
  await new Promise((r) => setTimeout(r, 40));
  await flush();
};
const windowKeys = (target: HTMLElement) =>
  Array.from(target.firstElementChild?.children ?? [], (n) => n.getAttribute('data-window-key'));
function viewport(target: HTMLElement) {
  const rect = new DOMRect(0, 0, 120, 60);
  Object.defineProperties(target, {
    clientHeight: { configurable: true, value: 60 },
    clientWidth: { configurable: true, value: 120 },
    scrollHeight: {
      configurable: true,
      get: () =>
        Math.max(
          60,
          Number.parseFloat((target.firstElementChild as HTMLElement)?.style.height) || 0
        ),
    },
    scrollWidth: { configurable: true, value: 120 },
    getBoundingClientRect: { configurable: true, value: () => rect },
    getClientRects: { configurable: true, value: () => [rect] },
  });
}
function rowRenderer(prefix: string) {
  return (key: string) => {
    const row = document.createElement('div');
    row.textContent = prefix + key;
    row.setAttribute('role', 'listitem');
    return row;
  };
}

it('owns a fixed window track across actual prop commits, renderer replacement and retirement', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-window');
  const Ctor = AdaptToWebComponent(proto, { shadow: false, getProps: () => ({ itemKeys: keys }) });
  const el = new Ctor() as InstanceType<typeof Ctor> & {
    setProps(v: Record<string, unknown>): void;
  };
  viewport(el);
  const samples: WindowSample[] = [];
  el.addEventListener('windowed', (e) => samples.push((e as CustomEvent).detail));
  try {
    document.body.append(el);
    await settleWindow();
    const track = el.firstElementChild!;
    console.log(
      'OWNED_WINDOW_MISSING',
      JSON.stringify({ track: !!track, keys: windowKeys(el), sample: samples.at(-1) })
    );
    expect(track).not.toBeNull();
    expect(windowKeys(el)).toEqual([]);
    expect(samples.at(-1)).toMatchObject({ available: false, keys: [] });
    el.renderItem = rowRenderer('Item ');
    await settleWindow();
    console.log(
      'OWNED_WINDOW_FIRST',
      JSON.stringify({
        sameTrack: el.firstElementChild === track,
        keys: windowKeys(el),
        sample: samples.at(-1),
      })
    );
    expect(el.firstElementChild).toBe(track);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(samples.at(-1)).toMatchObject({ available: true, keys: ['k0', 'k1', 'k2'] });
    const retained = track.children[1];
    el.scrollTop = 20;
    el.dispatchEvent(new Event('scroll'));
    await settleWindow();
    expect(windowKeys(el)).toEqual(['k1', 'k2', 'k3']);
    expect(track.children[0]).toBe(retained);
    const next = [...keys];
    next[2] = 'new';
    el.setProps({ itemKeys: next });
    await settleWindow();
    console.log(
      'OWNED_WINDOW_PROPS',
      JSON.stringify({
        sameTrack: el.firstElementChild === track,
        keys: windowKeys(el),
        sample: samples.at(-1),
      })
    );
    expect(el.firstElementChild).toBe(track);
    expect(windowKeys(el)).toEqual(['k1', 'new', 'k3']);
    expect(track.children[0]).toBe(retained);
    expect(samples.at(-1)).toMatchObject({ available: true, keys: ['k1', 'new', 'k3'] });
    el.renderItem = rowRenderer('New ');
    await settleWindow();
    expect(el.firstElementChild).toBe(track);
    expect(track.children[0]).not.toBe(retained);
    expect(track.children[0].textContent).toBe('New k1');
    el.renderItem = undefined;
    await settleWindow();
    expect(windowKeys(el)).toEqual([]);
    expect(samples.at(-1)).toMatchObject({ available: false, keys: [] });
    el.renderItem = rowRenderer('Again ');
    await settleWindow();
    expect(windowKeys(el)).toEqual(['k1', 'new', 'k3']);
    const count = samples.length;
    el.remove();
    await settleWindow();
    expect(track.children).toHaveLength(0);
    el.dispatchEvent(new Event('scroll'));
    await settleWindow();
    expect(samples).toHaveLength(count);
    el.scrollTop = 0;
    document.body.append(el);
    await settleWindow();
    expect(el.firstElementChild).not.toBe(track);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'new']);
    console.log(
      'OWNED_WINDOW_RECONNECT',
      JSON.stringify({ keys: windowKeys(el), sample: samples.at(-1) })
    );
  } finally {
    el.remove();
    await settleWindow();
  }
});

it('does not fabricate a window commit/sample on an unbound runtime with no scroll host', async () => {
  const proto = bindAuthoring(fixedOwnedWindow('local-owned-fixed-nohost'), {
    target: 'web-components',
  });
  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => ({ itemKeys: ['one', 'two', 'three'] }),
    schedule: (f) => f(),
    commit: (_children, signal) => signal?.done(),
  });
  try {
    await session.mount();
    let result: unknown;
    session.invokeInCallbackScope(() => {
      result = session.caps
        .getPort<ScrollPort>('scroll')!
        .request({ kind: 'to', axis: 'vertical', position: 0.5 });
    });
    expect(result).toEqual({ kind: 'rejected', reason: 'unavailable' });
  } finally {
    await session.dispose();
  }
});

it('retains the committed physical fixed window when an authored blueprint is rejected', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-rejected-blueprint');
  const Ctor = AdaptToWebComponent(proto, {
    shadow: false,
    getProps: () => ({ itemKeys: keys }),
    schedule: (task) => task(),
  });
  const el = new Ctor() as InstanceType<typeof Ctor> & {
    setProps(v: Record<string, unknown>): void;
  };
  viewport(el);
  el.renderItem = rowRenderer('Stable ');
  const samples: WindowSample[] = [];
  el.addEventListener('windowed', (e) => samples.push((e as CustomEvent).detail));
  try {
    document.body.append(el);
    await settleWindow();
    const track = el.firstElementChild!;
    const row = track.firstChild;
    const count = samples.length;
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(() => el.setProps({ itemKeys: keys, rejectTemplate: true })).toThrow(
      /window requires a standalone fixed scroll root/
    );
    await settleWindow();
    expect(el.firstElementChild).toBe(track);
    expect(track.firstChild).toBe(row);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(samples).toHaveLength(count);
    el.setProps({ itemKeys: keys, rejectTemplate: false });
    await settleWindow();
    expect(el.firstElementChild).toBe(track);
    expect(track.firstChild).toBe(row);
  } finally {
    el.remove();
    await settleWindow();
  }
});

it('stages a replacement track before moving existing owned or caller DOM', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-failing-stage');
  const Ctor = AdaptToWebComponent(proto, {
    shadow: false,
    getProps: () => ({ itemKeys: keys }),
    schedule: (task) => task(),
  });
  const el = new Ctor() as InstanceType<typeof Ctor> & {
    setProps(v: Record<string, unknown>): void;
  };
  viewport(el);
  el.renderItem = rowRenderer('Old ');
  const samples: WindowSample[] = [];
  el.addEventListener('windowed', (e) => samples.push((e as CustomEvent).detail));
  const caller = document.createElement('strong');
  caller.textContent = 'caller';
  try {
    document.body.append(el);
    await settleWindow();
    const track = el.firstElementChild!;
    const first = track.firstChild;
    const count = samples.length;
    const next = [...keys];
    next[2] = 'changed';
    el.append(caller);
    const oldCreate = document.createElement;
    let failed = false;
    document.createElement = function (
      this: Document,
      ...args: Parameters<typeof document.createElement>
    ) {
      if (args[0] === 'div' && !failed) {
        failed = true;
        throw new Error('real staged element creation failed');
      }
      return oldCreate.apply(this, args);
    } as typeof document.createElement;
    try {
      expect(() => el.setProps({ itemKeys: next })).toThrow('real staged element creation failed');
      expect(failed).toBe(true);
    } finally {
      document.createElement = oldCreate;
    }
    expect(el.firstElementChild).toBe(track);
    expect(track.firstChild).toBe(first);
    expect(caller.parentNode).toBe(el);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(samples).toHaveLength(count);
    caller.remove();
    el.setProps({ itemKeys: next });
    await settleWindow();
    expect(el.firstElementChild).toBe(track);
    expect(track.firstChild).toBe(first);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'changed']);
  } finally {
    el.remove();
    await settleWindow();
  }
});

it('suppresses retired and reentrant renderer samples until current physical rows commit', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-reentrant-renderer');
  const Ctor = AdaptToWebComponent(proto, { shadow: false, getProps: () => ({ itemKeys: keys }) });
  const el = new Ctor();
  viewport(el);
  const accepted: string[][] = [];
  el.addEventListener('windowed', (e) => {
    const sample = (e as CustomEvent<WindowSample>).detail;
    if (sample.available)
      accepted.push(Array.from(el.firstElementChild!.children, (c) => c.textContent!));
  });
  let replacement = false;
  const next = rowRenderer('New ');
  const old = rowRenderer('Old ');
  el.renderItem = (key) => {
    if (!replacement) {
      replacement = true;
      el.renderItem = next;
    }
    return old(key);
  };
  try {
    document.body.append(el);
    await settleWindow();
    expect(replacement).toBe(true);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(accepted).toEqual([['New k0', 'New k1', 'New k2']]);
    const track = el.firstElementChild!;
    let removed = false;
    el.renderItem = (key) => {
      if (!removed) {
        removed = true;
        el.remove();
      }
      return old(key);
    };
    await settleWindow();
    expect(removed).toBe(true);
    expect(track.children).toHaveLength(0);
    expect(accepted).toHaveLength(1);
    el.renderItem = next;
    document.body.append(el);
    await settleWindow();
    expect(el.firstElementChild).not.toBe(track);
    expect(accepted.at(-1)).toEqual(['New k0', 'New k1', 'New k2']);
    expect(accepted).toHaveLength(2);
  } finally {
    el.remove();
    await settleWindow();
  }
});

it('rejects mixed/dual-axis fixed windows on WC without claiming the previous native adapter path', async () => {
  const proto = defineAuthored({
    name: 'local-window-dual-axis',
    setup(def) {
      const list = def.props.define({ keys: { type: 'string-list', default: ['one'] } }).keys;
      def.view.scroll({ mode: 'both' });
      def.view.window({ keys: list, itemExtent: 20 });
      return (r) => r.el('div');
    },
  });
  async function testTarget(target: 'web-components' | 'react') {
    const bound = bindAuthoring(proto, { target });
    const commits: unknown[] = [];
    const session = createRuntimeSession(bound, {
      prototypeName: bound.name,
      getRawProps: () => ({}),
      schedule: (f) => f(),
      commit: (children, signal) => {
        commits.push(children);
        signal?.done();
      },
    });
    try {
      if (target === 'web-components') {
        await expect(Promise.resolve().then(() => session.mount())).rejects.toThrow(
          /window requires a standalone fixed scroll root/
        );
        expect(commits).toHaveLength(0);
      } else {
        await session.mount();
        // The prior adapter behavior is still the explicit no-materializer case.
        expect(commits.at(-1)).toBeNull();
      }
    } finally {
      await session.dispose();
    }
  }
  await testTarget('web-components');
  await testTarget('react');
});

it('does not acknowledge obsolete keys when a renderer re-enters the authored props via setProps', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const next = Array.from({ length: 100 }, (_, i) => 'n' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-reentrant-keys');
  const Ctor = AdaptToWebComponent(proto, { shadow: false, getProps: () => ({ itemKeys: keys }) });
  const el = new Ctor() as InstanceType<typeof Ctor> & {
    setProps(v: Record<string, unknown>): void;
  };
  viewport(el);
  const accepted: string[][] = [];
  el.addEventListener('windowed', (e) => {
    const sample = (e as CustomEvent<WindowSample>).detail;
    if (sample.available) accepted.push([...sample.keys]);
  });
  let changed = false;
  const make = rowRenderer('Item ');
  el.renderItem = (key) => {
    if (!changed) {
      changed = true;
      el.setProps({ itemKeys: next });
    }
    return make(key);
  };
  try {
    document.body.append(el);
    await settleWindow();
    expect(changed).toBe(true);
    expect(windowKeys(el)).toEqual(['n0', 'n1', 'n2']);
    expect(accepted).toEqual([['n0', 'n1', 'n2']]);
  } finally {
    el.remove();
    await settleWindow();
  }
});

it('rejects duplicate or non-element renderer rows and recovers with a new renderer', async () => {
  const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
  const proto = fixedOwnedWindow('local-owned-fixed-invalid-row-renderer');
  const Ctor = AdaptToWebComponent(proto, { shadow: false, getProps: () => ({ itemKeys: keys }) });
  const el = new Ctor();
  const samples: WindowSample[] = [];
  el.addEventListener('windowed', (e) => samples.push((e as CustomEvent).detail));
  viewport(el);
  const duplicate = document.createElement('div');
  el.renderItem = () => duplicate;
  try {
    document.body.append(el);
    await settleWindow();
    const track = el.firstElementChild;
    expect(windowKeys(el)).toEqual([]);
    expect(samples.at(-1)?.available).toBe(false);
    el.renderItem = rowRenderer('Valid ');
    await settleWindow();
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(samples.at(-1)?.available).toBe(true);
    el.renderItem = () => document.createTextNode('invalid') as unknown as HTMLElement;
    await settleWindow();
    expect(windowKeys(el)).toEqual([]);
    expect(samples.at(-1)?.available).toBe(false);
    el.renderItem = rowRenderer('Valid again ');
    await settleWindow();
    expect(el.firstElementChild).toBe(track);
    expect(windowKeys(el)).toEqual(['k0', 'k1', 'k2']);
    expect(samples.at(-1)?.available).toBe(true);
  } finally {
    el.remove();
    await settleWindow();
  }
});
