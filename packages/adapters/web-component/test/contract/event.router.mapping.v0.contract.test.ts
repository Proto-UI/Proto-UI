import { describe, it, expect } from 'vitest';
import { createWebProtoEventRouter } from '@proto.ui/adapter-base';

function once<T = any>(t: EventTarget, type: string) {
  return new Promise<T>((resolve) => {
    const cb = (e: any) => {
      t.removeEventListener(type, cb as any);
      resolve(e);
    };
    t.addEventListener(type, cb as any);
  });
}

describe('contract: adapter-web-component / event router mapping (v0)', () => {
  it('pointerdown -> pointer.down with portable payload in detail', async () => {
    const el = document.createElement('div');
    const global = new EventTarget();
    let enabled = true;

    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: global,
      isEnabled: () => enabled,
    });

    const p = once<CustomEvent>(r.rootTarget, 'pointer.down');

    const native = new PointerEvent('pointerdown', { bubbles: true });
    el.dispatchEvent(native);

    const ev = await p;
    expect(ev).toBeInstanceOf(CustomEvent);
    expect((ev as any).detail).toMatchObject({ type: 'pointer.down' });
    expect((ev as any).detail.nativeEvent).toBe(native);
    expect((ev as any).detail.target).toBe(el);

    r.dispose();
  });

  it('click -> press.commit', async () => {
    const el = document.createElement('button');
    const global = new EventTarget();

    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: global,
      isEnabled: () => true,
    });

    const p = once<CustomEvent>(r.rootTarget, 'press.commit');

    const native = new MouseEvent('click', { bubbles: true });
    el.dispatchEvent(native);

    const ev = await p;
    expect((ev as any).detail).toMatchObject({ type: 'press.commit' });
    expect((ev as any).detail.nativeEvent).toBe(native);

    r.dispose();
  });

  it('keydown within root -> key.down on its root and global targets, and Enter/Space -> press.commit', async () => {
    const el = document.createElement('div');
    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: el,
      isEnabled: () => true,
    });

    const pKey = once<CustomEvent>(r.globalTarget, 'key.down');
    const pRootKey = once<CustomEvent>(r.rootTarget, 'key.down');
    const pPress = once<CustomEvent>(r.rootTarget, 'press.commit');

    const native = new KeyboardEvent('keydown', { key: 'Enter' });
    el.dispatchEvent(native);

    const evKey = await pKey;
    expect((evKey as any).detail).toMatchObject({ type: 'key.down', key: 'Enter' });
    expect((evKey as any).detail.nativeEvent).toBe(native);

    const evRootKey = await pRootKey;
    expect((evRootKey as any).detail).toMatchObject({ type: 'key.down', key: 'Enter' });
    expect((evRootKey as any).detail.nativeEvent).toBe(native);

    const evPress = await pPress;
    expect((evPress as any).detail).toMatchObject({ type: 'press.commit', key: 'Enter' });
    expect((evPress as any).detail.nativeEvent).toBe(native);

    r.dispose();
  });

  it.each(['Enter', ' '])(
    'keyboard activation %j commits once and suppresses follow-up zero-detail click',
    (key) => {
      const el = document.createElement('div');
      const button = document.createElement('button');
      el.appendChild(button);
      document.body.appendChild(el);

      const r = createWebProtoEventRouter({
        rootEl: el,
        globalEl: window,
        isEnabled: () => true,
      });

      const phases: string[] = [];
      const calls: Event[] = [];
      for (const type of ['press.start', 'press.end', 'press.cancel', 'press.commit'])
        r.rootTarget.addEventListener(type, (ev) => {
          phases.push(type);
          if (type === 'press.commit') calls.push((ev as CustomEvent).detail.nativeEvent);
        });

      button.focus();
      button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      expect(phases).toEqual(
        key === 'Enter' ? ['press.start', 'press.end', 'press.commit'] : ['press.start']
      );
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      expect(calls).toHaveLength(key === 'Enter' ? 1 : 0);

      if (key === ' ') {
        const keyup = new KeyboardEvent('keyup', { key, bubbles: true });
        button.dispatchEvent(keyup);
        expect(phases).toEqual(['press.start', 'press.end', 'press.commit']);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toBe(keyup);
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      }

      expect(calls).toHaveLength(1);
      expect(calls[0]).toBeInstanceOf(KeyboardEvent);
      expect(phases).toEqual(['press.start', 'press.end', 'press.commit']);

      r.dispose();
      el.remove();
    }
  );

  it('keydown on global target uses composedPath to map press.commit back to the adapter root', async () => {
    const el = document.createElement('div');
    const button = document.createElement('button');
    el.appendChild(button);
    document.body.appendChild(el);

    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: window,
      isEnabled: () => true,
    });

    const pPress = once<CustomEvent>(r.rootTarget, 'press.commit');
    const native = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(native, 'composedPath', {
      value: () => [button, el, document.body, document, window],
    });

    window.dispatchEvent(native);

    const evPress = await pPress;
    expect((evPress as any).detail).toMatchObject({ type: 'press.commit', key: 'Enter' });
    expect((evPress as any).detail.nativeEvent).toBe(native);

    r.dispose();
    el.remove();
  });

  it('nested proto roots route keyboard press.commit to the nearest owner only', () => {
    const parent = document.createElement('div');
    const child = document.createElement('button');
    const triggerMark = Symbol.for('@proto.ui/as-trigger/confirm-owner');

    (parent as any)[triggerMark] = true;
    (child as any)[triggerMark] = true;
    parent.appendChild(child);
    document.body.appendChild(parent);

    const parentRouter = createWebProtoEventRouter({
      rootEl: parent,
      globalEl: window,
      isEnabled: () => true,
    });
    const childRouter = createWebProtoEventRouter({
      rootEl: child,
      globalEl: window,
      isEnabled: () => true,
    });

    let parentCalls = 0;
    let childCalls = 0;
    parentRouter.rootTarget.addEventListener('press.commit', () => parentCalls++);
    childRouter.rootTarget.addEventListener('press.commit', () => childCalls++);

    child.focus();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
      })
    );

    expect(parentCalls).toBe(0);
    expect(childCalls).toBe(1);

    parentRouter.dispose();
    childRouter.dispose();
    parent.remove();
  });

  it('routes a nested native click by the logical event owner resolver', () => {
    const parent = document.createElement('div');
    const child = document.createElement('button');
    const childLabel = document.createTextNode('Open');
    const parentToken = {};
    const childToken = {};
    child.appendChild(childLabel);
    parent.appendChild(child);
    document.body.appendChild(parent);

    const resolveEventRouteOwner = (target: EventTarget | null) => {
      if (target === childLabel || target === child) return childToken;
      if (target === parent) return parentToken;
      return null;
    };
    const parentRouter = createWebProtoEventRouter({
      rootEl: parent,
      instanceToken: parentToken,
      resolveEventRouteOwner,
      globalEl: window,
      isEnabled: () => true,
    });
    const childRouter = createWebProtoEventRouter({
      rootEl: child,
      instanceToken: childToken,
      resolveEventRouteOwner,
      globalEl: window,
      isEnabled: () => true,
    });
    let parentCalls = 0;
    let childCalls = 0;
    parentRouter.rootTarget.addEventListener('press.commit', () => parentCalls++);
    childRouter.rootTarget.addEventListener('press.commit', () => childCalls++);

    child.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }));

    expect(parentCalls).toBe(0);
    expect(childCalls).toBe(1);
    parentRouter.dispose();
    childRouter.dispose();
    parent.remove();
  });

  it('rejects a native click that originates on a non-surface trigger-group member', () => {
    const parent = document.createElement('div');
    const child = document.createElement('button');
    const parentToken = {};
    const childToken = {};
    parent.appendChild(child);
    document.body.appendChild(parent);

    const resolveSemanticEventRoute = (target: EventTarget | null) => {
      if (target === parent) {
        return { matched: true as const, accepted: false, surface: childToken };
      }
      if (target === child) {
        return { matched: true as const, accepted: true, surface: childToken };
      }
      return null;
    };
    const childRouter = createWebProtoEventRouter({
      rootEl: child,
      instanceToken: childToken,
      resolveSemanticEventRoute,
      globalEl: window,
      isEnabled: () => true,
    });
    let childCalls = 0;
    childRouter.rootTarget.addEventListener('press.commit', () => childCalls++);

    parent.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }));
    expect(childCalls).toBe(0);

    child.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }));
    expect(childCalls).toBe(1);

    childRouter.dispose();
    parent.remove();
  });

  it('isEnabled gate: disabled => MUST NOT emit', async () => {
    const el = document.createElement('div');
    const global = new EventTarget();
    let enabled = false;

    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: global,
      isEnabled: () => enabled,
    });

    let called = 0;
    r.rootTarget.addEventListener('press.commit', () => called++);
    r.globalTarget.addEventListener('key.down', () => called++);

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    global.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(called).toBe(0);

    enabled = true;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(called).toBe(1);

    r.dispose();
  });

  it('dispose(): MUST detach native listeners', () => {
    const el = document.createElement('div');
    const global = new EventTarget();

    const r = createWebProtoEventRouter({
      rootEl: el,
      globalEl: global,
      isEnabled: () => true,
    });

    let called = 0;
    r.rootTarget.addEventListener('press.commit', () => called++);

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(called).toBe(1);

    r.dispose();

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(called).toBe(1);
  });
});
