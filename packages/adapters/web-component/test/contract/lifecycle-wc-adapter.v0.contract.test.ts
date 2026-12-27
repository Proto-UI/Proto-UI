import { describe, it, expect } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { getLogicalParent } from '../../src/platform/instance-tree';

describe('contract: adapter-web-component / lifecycle (v0)', () => {
  it('created before mounted; mounted scheduled by adapter.schedule', async () => {
    const calls: string[] = [];

    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wc-life-contract-1',
      setup(def) {
        def.lifecycle.onCreated(() => calls.push('created'));
        def.lifecycle.onMounted(() => calls.push('mounted'));
        return (r) => [r.el('div', 'ok')];
      },
    };

    AdaptToWebComponent(P);

    const el = document.createElement('x-wc-life-contract-1') as any;
    document.body.appendChild(el);

    // WC adapter default schedule is microtask, but keep it general:
    await Promise.resolve();

    expect(calls[0]).toBe('created');
    expect(calls[1]).toBe('mounted');
  });

  it('disconnected triggers unmounted (adapter must call invokeUnmounted)', async () => {
    const calls: string[] = [];

    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wc-life-contract-2',
      setup(def) {
        def.lifecycle.onMounted(() => calls.push('mounted'));
        def.lifecycle.onUnmounted(() => calls.push('unmounted'));
        return (r) => [r.el('div', 'ok')];
      },
    };

    AdaptToWebComponent(P);

    const el = document.createElement('x-wc-life-contract-2') as any;
    document.body.appendChild(el);

    el.remove();
    await Promise.resolve();

    expect(calls).toEqual(['unmounted']);
    await Promise.resolve();
    expect(calls).toEqual(['unmounted']);
  });

  it('intra-document synchronous move must not trigger real unmounted/dispose', async () => {
    const calls: string[] = [];

    const P: Prototype = {
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      name: 'x-wc-life-contract-3',
      setup(def) {
        def.feedback.style.use({ kind: 'tw', tokens: ['inline-flex'] } as any);
        def.lifecycle.onUnmounted(() => calls.push('unmounted'));
        return (r) => [r.el('div', 'ok')];
      },
    };

    AdaptToWebComponent(P);

    const hostA = document.createElement('div');
    const hostB = document.createElement('div');
    document.body.appendChild(hostA);
    document.body.appendChild(hostB);

    const el = document.createElement('x-wc-life-contract-3') as any;
    hostA.appendChild(el);

    await Promise.resolve();
    await Promise.resolve();

    hostB.appendChild(el);

    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toEqual([]);
    expect(el.classList.contains('inline-flex')).toBe(false);
    expect(el.getAttribute('data-pui-style')).toBe('inline-flex');

    el.remove();
    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toEqual(['unmounted']);
  });

  it('does not restore style from a superseded disconnect checkpoint', async () => {
    const disposed: string[] = [];
    const tag = 'x-wc-life-contract-stale-disconnect';
    AdaptToWebComponent({
      name: tag,
      setup(def) {
        def.feedback.style.use({ kind: 'tw', tokens: ['inline-flex'] } as any);
        def.lifecycle.onBeforeDispose(() => disposed.push('disposed'));
        return (r) => [r.el('div', 'ok')];
      },
    });
    const el = document.createElement(tag);
    document.body.append(el);
    await Promise.resolve();
    expect(el.getAttribute('data-pui-style')).toBe('inline-flex');

    el.remove();
    document.body.append(el);
    expect(el.getAttribute('data-pui-style')).toBe('inline-flex');
    const betweenCheckpoints = Promise.resolve().then(() => el.getAttribute('data-pui-style'));
    el.remove();
    expect(el.hasAttribute('data-pui-style')).toBe(false);

    expect(await betweenCheckpoints).toBeNull();
    await Promise.resolve();
    expect(el.hasAttribute('data-pui-style')).toBe(false);
    expect(disposed).toEqual(['disposed']);
  });

  it('register=false returns a usable custom element class without auto-defining it', async () => {
    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wc-life-contract-4',
      setup() {
        return (r) => [r.el('div', 'ok')];
      },
    };

    const tag = 'x-wc-life-contract-4-manual';
    const Ctor = AdaptToWebComponent(P, {
      register: false,
      registerAs: tag,
    });

    expect(customElements.get(tag)).toBeUndefined();

    customElements.define(tag, Ctor);

    const el = document.createElement(tag) as any;
    document.body.appendChild(el);

    await Promise.resolve();

    expect(el.tagName.toLowerCase()).toBe(tag);
  });

  it('confirmed disconnect disposes the Proto instance and reconnect materializes a new one', async () => {
    const calls = { setup: 0, created: 0, disposed: 0 };
    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wc-life-contract-terminal-reconnect',
      setup(def) {
        calls.setup += 1;
        def.lifecycle.onCreated(() => (calls.created += 1));
        def.lifecycle.onBeforeDispose(() => (calls.disposed += 1));
        return (r) => [r.el('div', 'ok')];
      },
    };

    AdaptToWebComponent(P);
    const el = document.createElement(P.name);
    document.body.appendChild(el);
    await Promise.resolve();

    el.remove();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual({ setup: 1, created: 1, disposed: 1 });

    document.body.appendChild(el);
    await Promise.resolve();
    expect(calls).toEqual({ setup: 2, created: 2, disposed: 1 });

    el.remove();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.disposed).toBe(2);
  });

  it('detaches every terminal predecessor token before reconnecting a fresh logical instance', async () => {
    const Parent = AdaptToWebComponent(
      { name: 'x-wc-life-contract-logical-parent', setup: () => undefined },
      { shadow: false }
    );
    const Child = AdaptToWebComponent(
      { name: 'x-wc-life-contract-logical-child', setup: () => undefined },
      { shadow: false }
    );
    const parent = new Parent();
    const child = new Child();
    parent.append(child);
    document.body.append(parent);
    await Promise.resolve();
    const parentToken = (parent as any)._instanceToken;
    const predecessors: object[] = [];

    try {
      for (let generation = 0; generation < 3; generation += 1) {
        const predecessor = (child as any)._instanceToken as object;
        predecessors.push(predecessor);
        expect(getLogicalParent(predecessor)).toBe(parentToken);

        child.remove();
        await Promise.resolve();
        await Promise.resolve();
        expect(getLogicalParent(predecessor)).toBeNull();

        parent.append(child);
        await Promise.resolve();
        const successor = (child as any)._instanceToken as object;
        expect(successor).not.toBe(predecessor);
        expect(getLogicalParent(successor)).toBe(parentToken);
      }
      expect(new Set(predecessors).size).toBe(3);
    } finally {
      parent.remove();
      await Promise.resolve();
      await Promise.resolve();
    }
  });
});
