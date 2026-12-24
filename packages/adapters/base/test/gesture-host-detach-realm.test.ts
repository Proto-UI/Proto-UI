import { afterEach, describe, expect, it, vi } from 'vitest';
import { cap as createCap } from '@proto.ui/core';
import { createRootStyleEffect, resolveRootStyleEntry } from '@proto.ui/core/internal';
import {
  createViewEpochOwner,
  createWebAxisInputHost,
  createWebMoveGestureHost,
  createWebProtoEventRouter,
  createWebResidentMotionSink,
  isWebNativelyFocusable,
  resolveWebFocusEntryTarget,
} from '../src';

function pointerEvent(
  type: string,
  init: PointerEventInit & { clientX?: number; clientY?: number } = {}
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId: 7,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    ...init,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('adapter-base gesture and cross-realm host behavior', () => {
  describe('gesture detach inside ShadowRoot, detached defaultView, and cross-realm elements', () => {
    it('cancels web-move-gesture-host when target is removed from inside a ShadowRoot', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const target = document.createElement('div');
      shadow.append(target);

      const cancels: string[] = [];
      const lease = createWebMoveGestureHost().attach({
        target,
        axis: 'horizontal',
        activation: 'immediate',
        onStart: () => {},
        onMove: () => {},
        onEnd: () => {},
        onCancel: (reason) => cancels.push(reason),
      });

      target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
      target.remove();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(cancels).toEqual(['target-detached']);
      lease.dispose();
    });

    it('cancels web-axis-input-host when target is removed from inside a ShadowRoot', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const track = document.createElement('div');
      shadow.append(track);
      vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20));

      const samples: unknown[] = [];
      const lease = createWebAxisInputHost().attach({
        inputTarget: track,
        geometryTarget: track,
        config: {
          axis: 'horizontal',
          direction: 'ltr',
          reverse: false,
          disabled: false,
          readOnly: false,
        },
        onSample: (sample) => samples.push(sample),
      });

      track.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 10 }));
      expect(samples).toHaveLength(1);

      track.remove();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(samples.at(-1)).toEqual({ phase: 'cancel', reason: 'target-detached' });
      lease.dispose();
    });

    it('cancels web-axis-input-host cleanly when defaultView becomes null mid-gesture', () => {
      const track = document.createElement('div');
      track.style.width = '200px';
      track.style.boxSizing = 'border-box';
      document.body.append(track);
      vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20));
      let detachedView = false;
      const realDoc = track.ownerDocument;
      const proxyDoc = new Proxy(realDoc, {
        get(target, prop) {
          if (prop === 'defaultView') return detachedView ? null : target.defaultView;
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      Object.defineProperty(track, 'ownerDocument', {
        configurable: true,
        get: () => proxyDoc,
      });

      const samples: unknown[] = [];
      const lease = createWebAxisInputHost().attach({
        inputTarget: track,
        geometryTarget: track,
        config: {
          axis: 'horizontal',
          direction: 'ltr',
          reverse: false,
          disabled: false,
          readOnly: false,
          contactBasis: 'cancel-on-extent-change',
        },
        onSample: (sample) => samples.push(sample),
      });

      track.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 10 }));
      expect(samples).toHaveLength(1);

      detachedView = true;
      expect(() =>
        track.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 10 }))
      ).not.toThrow();
      expect(samples.at(-1)).toEqual({ phase: 'cancel', reason: 'invalid-geometry' });
      lease.dispose();
    });

    it('accepts cross-realm HTML elements in Move and Axis hosts while rejecting SVG/non-HTML', () => {
      const crossRealm = document.createElement('div');
      // Simulate an iframe realm whose HTMLElement constructor differs from the host realm.
      vi.stubGlobal('HTMLElement', class OtherRealmHTMLElement {});
      expect(crossRealm instanceof HTMLElement).toBe(false);

      const moveLease = createWebMoveGestureHost().attach({
        target: crossRealm,
        axis: 'horizontal',
        activation: 'immediate',
        onStart: () => {},
        onMove: () => {},
        onEnd: () => {},
        onCancel: () => {},
      });
      moveLease.dispose();

      const axisLease = createWebAxisInputHost().attach({
        inputTarget: crossRealm,
        geometryTarget: crossRealm,
        config: {
          axis: 'horizontal',
          direction: 'ltr',
          reverse: false,
          disabled: false,
          readOnly: false,
        },
        onSample: () => {},
      });
      axisLease.dispose();

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      expect(() =>
        createWebMoveGestureHost().attach({
          target: svg as unknown as HTMLElement,
          axis: 'horizontal',
          activation: 'immediate',
          onStart: () => {},
          onMove: () => {},
          onEnd: () => {},
          onCancel: () => {},
        })
      ).toThrow(TypeError);
      expect(() =>
        createWebAxisInputHost().attach({
          inputTarget: svg as unknown as HTMLElement,
          geometryTarget: svg as unknown as HTMLElement,
          config: {
            axis: 'horizontal',
            direction: 'ltr',
            reverse: false,
            disabled: false,
            readOnly: false,
          },
          onSample: () => {},
        })
      ).toThrow(TypeError);
    });
  });

  describe('createViewEpochOwner attach rollback', () => {
    it('rolls back direct first-attach throws cleanly and allows retry', async () => {
      const owner = createViewEpochOwner<any>({ prototypeName: 'direct-attach-retry' });
      const failure = new Error('first createSession failed');
      const disposeFailedView = vi.fn();
      let failedWiring: any = null;
      const afterUnmountSpy = vi.fn();
      const firstIsAdmitted = vi.fn(() => true);

      expect(() =>
        owner.attachView({
          modules: { event: () => [] },
          disposeView: disposeFailedView,
          isViewAdmitted: firstIsAdmitted,
          createSession: (wiring) => {
            failedWiring = wiring;
            vi.spyOn(wiring, 'afterUnmount').mockImplementation(afterUnmountSpy);
            throw failure;
          },
        })
      ).toThrow(failure);

      expect(failedWiring).not.toBeNull();
      expect(disposeFailedView).toHaveBeenCalledOnce();
      expect(afterUnmountSpy).toHaveBeenCalledOnce();
      expect(owner.hasView).toBe(false);
      expect(owner.session).toBeNull();
      expect(owner.captureViewOperation()).toBeNull();

      const session = {
        viewIntent: {
          getSnapshot: () => ({ present: true, version: 1 }),
          subscribe: () => () => {},
        },
        mount: vi.fn(async () => {}),
        unmount: vi.fn(async () => {}),
        dispose: vi.fn(async () => {}),
      } as any;
      const disposeRetry = vi.fn();
      const attached = owner.attachView({
        modules: { event: () => [] },
        disposeView: disposeRetry,
        isViewAdmitted: () => true,
        createSession: () => session,
      });

      expect(attached).toBe(session);
      expect(owner.hasView).toBe(true);
      expect(owner.captureViewOperation()?.isCurrent()).toBe(true);
      await owner.dispose();
      expect(disposeRetry).toHaveBeenCalledOnce();
    });

    it('invalidates view operations and clears isViewAdmitted when initialized attachView fails', async () => {
      const owner = createViewEpochOwner<any>({ prototypeName: 'init-attach-rollback' });
      const ownerCap = createCap<string>('test/owner');
      const viewCap = createCap<string>('test/view');
      let capturedOp: ReturnType<typeof owner.captureViewOperation> = null;
      const failure = new Error('mount failed');
      const session = {
        viewIntent: {
          getSnapshot: () => ({ present: true, version: 0 }),
          subscribe: () => () => {},
        },
        mount: vi.fn(() => {
          capturedOp = owner.captureViewOperation();
          throw failure;
        }),
        unmount: vi.fn(async () => {}),
        dispose: vi.fn(async () => {}),
      } as any;

      owner.initialize({
        modules: { feedback: () => [[ownerCap, 'owner']] },
        createSession: () => session,
      });

      const isAdmitted = vi.fn(() => true);
      expect(() =>
        owner.attachView({
          modules: { feedback: () => [[viewCap, 'view']] },
          disposeView: vi.fn(),
          isViewAdmitted: isAdmitted,
          createSession: () => session,
        })
      ).toThrow(failure);

      expect(capturedOp).not.toBeNull();
      expect(capturedOp!.isCurrent()).toBe(false);
      expect(owner.captureViewOperation()).toBeNull();
      isAdmitted.mockClear();
      expect(capturedOp!.isCurrent()).toBe(false);
      expect(isAdmitted).not.toHaveBeenCalled();

      await owner.dispose();
    });
  });

  describe('createWebProtoEventRouter host:* listener semantics and dispose isolation', () => {
    it('removes host:* listeners by normalized capture and evicts { once: true } records', () => {
      const rootEl = document.createElement('div');
      document.body.append(rootEl);
      const router = createWebProtoEventRouter({ rootEl, isEnabled: () => true });

      const captureCalls: number[] = [];
      const onKey = () => captureCalls.push(1);
      router.rootTarget.addEventListener('host:keydown', onKey, { capture: true });
      router.rootTarget.removeEventListener('host:keydown', onKey, { capture: true });
      rootEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      expect(captureCalls).toEqual([]);

      router.rootTarget.addEventListener('host:keydown', onKey, { capture: true });
      router.rootTarget.removeEventListener('host:keydown', onKey, true);
      rootEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
      expect(captureCalls).toEqual([]);

      const onceCalls: number[] = [];
      const onOnce = () => onceCalls.push(1);
      router.rootTarget.addEventListener('host:focus', onOnce, { once: true });
      router.dispatchHostRootEvent('focus', new FocusEvent('focus'));
      router.dispatchHostRootEvent('focus', new FocusEvent('focus'));
      expect(onceCalls).toEqual([1]);

      router.dispose();
    });

    it('snapshots hostListeners during dispatchHostRootEvent so self-removal does not skip siblings', () => {
      const rootEl = document.createElement('div');
      document.body.append(rootEl);
      const router = createWebProtoEventRouter({ rootEl, isEnabled: () => true });
      const seen: string[] = [];

      const first = () => {
        seen.push('first');
        router.rootTarget.removeEventListener('host:focus', first);
      };
      const second = () => {
        seen.push('second');
      };
      router.rootTarget.addEventListener('host:focus', first);
      router.rootTarget.addEventListener('host:focus', second);

      router.dispatchHostRootEvent('focus', new FocusEvent('focus'));
      expect(seen).toEqual(['first', 'second']);

      router.dispose();
    });

    it('isolates throwing listener removals during router dispose()', () => {
      const rootEl = document.createElement('div');
      const globalEl = new EventTarget();
      document.body.append(rootEl);

      let removedOnRoot = 0;
      const origRootRemove = rootEl.removeEventListener.bind(rootEl);
      vi.spyOn(rootEl, 'removeEventListener').mockImplementation((...args) => {
        removedOnRoot += 1;
        return origRootRemove(...args);
      });
      let failOnce = true;
      const origGlobalRemove = globalEl.removeEventListener.bind(globalEl);
      vi.spyOn(globalEl, 'removeEventListener').mockImplementation((...args) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('global remove boom');
        }
        return origGlobalRemove(...args);
      });

      const router = createWebProtoEventRouter({
        rootEl,
        globalEl,
        isEnabled: () => true,
      });
      const hostListener = vi.fn();
      router.rootTarget.addEventListener('host:click', hostListener);

      expect(() => router.dispose()).toThrow('global remove boom');
      expect(removedOnRoot).toBeGreaterThan(0);

      rootEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(hostListener).not.toHaveBeenCalled();
    });
  });

  describe('resolveWebFocusEntryTarget', () => {
    it('ignores invalid tabindex attributes on non-native elements and skips :disabled controls', () => {
      const container = document.createElement('div');
      container.innerHTML = `
        <div id="empty-tab" tabindex=""></div>
        <div id="nan-tab" tabindex="abc"></div>
        <fieldset disabled>
          <button id="fs-disabled" type="button">Disabled by fieldset</button>
        </fieldset>
        <button id="real-btn" type="button">Real</button>
      `;
      document.body.append(container);
      // Simulate real-browser :disabled matching for a button inside <fieldset disabled>
      // (happy-dom only matches :disabled for an own disabled attribute).
      const fsDisabled = container.querySelector<HTMLButtonElement>('#fs-disabled')!;
      const origMatches = fsDisabled.matches.bind(fsDisabled);
      vi.spyOn(fsDisabled, 'matches').mockImplementation((selector) =>
        selector === ':disabled' ? true : origMatches(selector)
      );

      const entry = resolveWebFocusEntryTarget(
        container,
        { strategy: 'descendant-first', fallback: 'self' },
        isWebNativelyFocusable
      );
      expect(entry?.id).toBe('real-btn');

      container.querySelector('#real-btn')!.remove();
      const fallback = resolveWebFocusEntryTarget(
        container,
        { strategy: 'descendant-first', fallback: 'self' },
        isWebNativelyFocusable
      );
      expect(fallback).toBe(container);
    });

    it('keeps native buttons tabbable even when tabindex attribute is invalid', () => {
      const container = document.createElement('div');
      container.innerHTML = `<button id="btn" tabindex="abc" type="button">Keep</button>`;
      document.body.append(container);

      const entry = resolveWebFocusEntryTarget(
        container,
        { strategy: 'descendant-first', fallback: 'self' },
        isWebNativelyFocusable
      );
      expect(entry?.id).toBe('btn');
    });
  });

  describe('createWebResidentMotionSink writingMode & cleanup isolation', () => {
    it('handles missing writingMode and sideways-rl in ResizeObserver and isolates throwing cleanup', () => {
      vi.spyOn(window.CSS, 'supports').mockReturnValue(true);
      const el = document.createElement('span');
      document.body.append(el);
      let now = 0;
      vi.spyOn(window.performance, 'now').mockImplementation(() => now);
      let resizeCb: ResizeObserverCallback | null = null;
      const resizeDisconnect = vi.fn();
      const mutationDisconnect = vi.fn();

      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: ResizeObserverCallback) {
            resizeCb = cb;
          }
          observe() {}
          unobserve() {}
          disconnect() {
            resizeDisconnect();
          }
        }
      );
      vi.stubGlobal(
        'MutationObserver',
        class {
          observe() {}
          disconnect() {
            mutationDisconnect();
          }
        }
      );
      vi.spyOn(window, 'matchMedia').mockImplementation(((query: string) => ({
        matches: !query.includes(': reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })) as any);
      const scheduled = new Map<number, FrameRequestCallback>();
      let nextFrame = 0;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        scheduled.set(++nextFrame, cb);
        return nextFrame;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        scheduled.delete(id);
      });

      let mode: string | undefined = undefined;
      const realGetComputedStyle = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((target) => {
        const style = realGetComputedStyle(target);
        return new Proxy(style, {
          get(obj, prop) {
            if (prop === 'writingMode') return mode;
            const value = Reflect.get(obj, prop, obj);
            return typeof value === 'function' ? value.bind(obj) : value;
          },
        });
      });

      const paletteUnsub = vi.fn(() => {
        throw new Error('palette unsub failed');
      });
      const sink = createWebResidentMotionSink(
        el,
        { queueStyle: () => {}, requestFlush: () => {} },
        {
          palette: {
            current: () => ({
              revision: 1,
              colors: { input: [0, 0, 0, 1], primary: [1, 1, 1, 1] },
            }),
            subscribe: () => paletteUnsub,
          },
        }
      );

      const commit = (tokens: string[], revision: number) =>
        sink.commit({
          view: 1,
          revision,
          style: createRootStyleEffect(tokens.map((t) => resolveRootStyleEntry(t, 'rule'))),
          declarations: [
            {
              properties: ['translate', 'background-color'],
              durationMs: 100,
              easing: [0, 0, 1, 1],
            },
          ],
        });

      commit(['translate-x-0', 'bg-input'], 1);
      expect(resizeCb).not.toBeNull();
      // Missing writingMode should not throw (treated as horizontal-tb).
      expect(() =>
        resizeCb!(
          [
            {
              target: el,
              borderBoxSize: [{ inlineSize: 120, blockSize: 40 }],
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver
        )
      ).not.toThrow();

      // Under sideways-rl, physical width comes from blockSize (40), not inlineSize (120).
      mode = 'sideways-rl';
      resizeCb!(
        [
          {
            target: el,
            borderBoxSize: [{ inlineSize: 120, blockSize: 40 }],
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver
      );
      for (const [id, cb] of [...scheduled]) {
        scheduled.delete(id);
        cb(now);
      }
      commit(['translate-x-[calc(100%_-_2px)]', 'bg-primary'], 2);
      now = 50;
      for (const [id, cb] of [...scheduled]) {
        scheduled.delete(id);
        cb(now);
      }
      // Midpoint of 0 -> (40 - 2) = 38px is 19px (would be 59px if inlineSize=120 were used).
      expect(Number.parseFloat(el.style.getPropertyValue('translate'))).toBeCloseTo(19);

      expect(() => sink.release(1)).toThrow('palette unsub failed');
      expect(paletteUnsub).toHaveBeenCalledOnce();
      expect(resizeDisconnect).toHaveBeenCalledOnce();
      expect(mutationDisconnect).toHaveBeenCalledOnce();
    });
  });
});
