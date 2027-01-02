import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewGeometry, type PositionSample } from '@proto.ui/module-positioning/web';
import { OverlaySurface, type DismissReason, type OverlayLayerInputs } from '../src/web';

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON() {},
  } as DOMRect;
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed = new Set<Element>();
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.observed.add(target);
  }

  unobserve(target: Element) {
    this.observed.delete(target);
  }

  disconnect() {
    this.observed.clear();
  }

  trigger() {
    this.#callback([], this as unknown as ResizeObserver);
  }
}

interface RafHarness {
  scheduledIds: number[];
  cancelledIds: number[];
  pendingCount(): number;
  flush(): void;
  invokeStale(id: number): void;
  restore(): void;
}

function stubAnimationFrames(win: Window): RafHarness {
  const originalRaf = Object.getOwnPropertyDescriptor(win, 'requestAnimationFrame');
  const originalCaf = Object.getOwnPropertyDescriptor(win, 'cancelAnimationFrame');
  let nextId = 1;
  const active = new Map<number, FrameRequestCallback>();
  const allCallbacks = new Map<number, FrameRequestCallback>();
  const scheduledIds: number[] = [];
  const cancelledIds: number[] = [];

  Object.defineProperty(win, 'requestAnimationFrame', {
    configurable: true,
    value: (cb: FrameRequestCallback) => {
      const id = nextId++;
      scheduledIds.push(id);
      active.set(id, cb);
      allCallbacks.set(id, cb);
      return id;
    },
  });

  Object.defineProperty(win, 'cancelAnimationFrame', {
    configurable: true,
    value: (id: number) => {
      cancelledIds.push(id);
      active.delete(id);
    },
  });

  return {
    scheduledIds,
    cancelledIds,
    pendingCount: () => active.size,
    flush() {
      const batch = [...active.entries()];
      active.clear();
      for (const [, cb] of batch) cb(16);
    },
    invokeStale(id: number) {
      allCallbacks.get(id)?.(16);
    },
    restore() {
      if (originalRaf) Object.defineProperty(win, 'requestAnimationFrame', originalRaf);
      else Reflect.deleteProperty(win, 'requestAnimationFrame');
      if (originalCaf) Object.defineProperty(win, 'cancelAnimationFrame', originalCaf);
      else Reflect.deleteProperty(win, 'cancelAnimationFrame');
    },
  };
}

describe('OverlaySurface capture scroll rAF coalescing', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    FakeResizeObserver.instances = [];
    document.body.innerHTML = '';
  });

  function setupPositionedOverlay(
    options: Partial<OverlayLayerInputs> = {},
    root: HTMLElement = document.createElement('div'),
    beforeCommit?: (surface: OverlaySurface, controller: AbortController) => void
  ) {
    const win = document.defaultView!;
    const docEl = document.documentElement;
    const origWidth = Object.getOwnPropertyDescriptor(docEl, 'clientWidth');
    const origHeight = Object.getOwnPropertyDescriptor(docEl, 'clientHeight');
    const origResizeObserver = globalThis.ResizeObserver;
    const origWinResizeObserver = Object.getOwnPropertyDescriptor(win, 'ResizeObserver');

    Object.defineProperty(docEl, 'clientWidth', { configurable: true, value: 1000 });
    Object.defineProperty(docEl, 'clientHeight', { configurable: true, value: 800 });
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    Object.defineProperty(win, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });

    const raf = stubAnimationFrames(win);
    cleanups.push(() => {
      raf.restore();
      globalThis.ResizeObserver = origResizeObserver;
      if (origWinResizeObserver)
        Object.defineProperty(win, 'ResizeObserver', origWinResizeObserver);
      else Reflect.deleteProperty(win, 'ResizeObserver');
      if (origWidth) Object.defineProperty(docEl, 'clientWidth', origWidth);
      else Reflect.deleteProperty(docEl, 'clientWidth');
      if (origHeight) Object.defineProperty(docEl, 'clientHeight', origHeight);
      else Reflect.deleteProperty(docEl, 'clientHeight');
    });

    const scrollContainer = document.createElement('div');
    const anchor = document.createElement('button');
    const owner = document.createElement('div');
    scrollContainer.append(anchor);
    owner.append(root);
    document.body.append(scrollContainer, owner);

    let anchorTop = 100;
    const setAnchorTop = (top: number) => {
      anchorTop = top;
    };

    const anchorRect = () => makeRect(50, anchorTop, 80, 40);
    const rootRect = () => makeRect(0, 0, 120, 60);

    vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(anchorRect);
    vi.spyOn(anchor, 'getClientRects').mockImplementation(
      () => [anchorRect()] as unknown as DOMRectList
    );
    vi.spyOn(root, 'getBoundingClientRect').mockImplementation(rootRect);
    vi.spyOn(root, 'getClientRects').mockImplementation(
      () => [rootRect()] as unknown as DOMRectList
    );

    const controller = new AbortController();
    cleanups.push(() => controller.abort());

    const geometry = new ViewGeometry();
    geometry.attach(root, controller.signal);

    let inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: false,
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
      ...options,
    };

    const reports: PositionSample[] = [];
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root,
      owner,
      controller.signal,
      () => inputs,
      { anchor: () => [anchor] },
      undefined,
      (sample) => reports.push(sample)
    );

    beforeCommit?.(surface, controller);
    geometry.publish(1);
    geometry.commit(1);

    // Find the ResizeObserver owned by OverlaySurface (observing the anchor).
    const anchorObserver = FakeResizeObserver.instances.find((obs) => obs.observed.has(anchor));

    return {
      win,
      raf,
      scrollContainer,
      anchor,
      root,
      controller,
      surface,
      reports,
      anchorObserver,
      setAnchorTop,
      setInputs: (next: OverlayLayerInputs) => {
        inputs = next;
      },
    };
  }

  it.each(['close', 'reopen', 'abort'] as const)(
    'retires unfinished resources when a real style reaction requests %s',
    (action) => {
      class ClosingOverlay extends HTMLElement {
        static observedAttributes = ['style'];
        changed?: () => void;
        attributeChangedCallback() {
          this.changed?.();
        }
      }
      const tag = `overlay-retire-during-layer-style-${action}`;
      if (!customElements.get(tag)) customElements.define(tag, ClosingOverlay);
      const root = document.createElement(tag) as ClosingOverlay;
      const overflow = document.body.style.overflow;
      let changed = false;
      const layerWrites: string[] = [];
      const fixture = setupPositionedOverlay(
        { layerRole: 'panel', modal: true, availableSpace: true },
        root,
        (surface, controller) => {
          root.changed = () => {
            const z = root.style.zIndex;
            if (layerWrites.at(-1) !== z) layerWrites.push(z);
            if (changed || !z) return;
            changed = true;
            if (action === 'abort') controller.abort();
            else {
              surface.closeOverlay();
              if (action === 'reopen') surface.openOverlay();
            }
          };
        }
      );
      expect(changed).toBe(true);
      if (action === 'reopen') {
        expect(fixture.surface.isOpen()).toBe(true);
        expect(root.style.zIndex).not.toBe('');
        expect(document.body.style.overflow).toBe('hidden');
        expect(document.querySelectorAll('[data-pui-available-space-probe]')).toHaveLength(1);
        fixture.surface.closeOverlay();
      }
      expect(fixture.surface.isOpen()).toBe(false);
      expect(root.style.zIndex).toBe('');
      expect(document.body.style.overflow).toBe(overflow);
      expect(document.querySelectorAll('[data-pui-available-space-probe]')).toHaveLength(0);
      // A close/reopen must actually retire the old style lease before its successor,
      // even when both leases assign the same z-index.
      expect(layerWrites.filter((value, i) => i || value)).toEqual(
        action === 'reopen' ? ['10000', '', '10000', ''] : ['10000', '']
      );
    }
  );

  it('shares the modal lock and available region until the last layer retires', () => {
    const overflow = document.body.style.overflow;
    const options = { modal: true, layerRole: 'panel', availableSpace: true };
    const first = setupPositionedOverlay(options);
    const second = setupPositionedOverlay(options);
    const probes = () => document.querySelectorAll('[data-pui-available-space-probe]').length;
    expect(probes()).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');
    expect(Number(second.root.style.zIndex)).toBeGreaterThan(Number(first.root.style.zIndex));
    first.surface.close();
    expect(first.root.style.zIndex).toBe('');
    expect(document.body.style.overflow).toBe('hidden');
    expect(probes()).toBe(1);
    second.controller.abort();
    expect(second.root.style.zIndex).toBe('');
    expect(document.body.style.overflow).toBe(overflow);
    expect(probes()).toBe(0);
  });

  it('coalesces multiple capture-phase scroll events into one animation frame', () => {
    const { raf, scrollContainer, reports, setAnchorTop } = setupPositionedOverlay();
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(140);
    reports.length = 0;

    // Dispatch multiple scroll events before the next animation frame flushes.
    setAnchorTop(120);
    scrollContainer.dispatchEvent(new Event('scroll'));
    setAnchorTop(150);
    scrollContainer.dispatchEvent(new Event('scroll'));
    setAnchorTop(180);
    document.dispatchEvent(new Event('scroll'));

    expect(raf.scheduledIds).toHaveLength(1);
    expect(raf.pendingCount()).toBe(1);
    expect(reports).toHaveLength(0);

    raf.flush();
    expect(raf.pendingCount()).toBe(0);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(220);

    // A subsequent scroll after the frame finishes schedules a fresh frame.
    setAnchorTop(200);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toHaveLength(2);
    expect(reports).toHaveLength(1);

    raf.flush();
    expect(reports).toHaveLength(2);
    expect(reports[1]!.y).toBe(240);
  });

  it('keeps resize and ResizeObserver updates synchronous and cancels superseded scroll frames', () => {
    const { win, raf, scrollContainer, reports, anchorObserver, setAnchorTop } =
      setupPositionedOverlay();
    expect(anchorObserver).toBeDefined();
    reports.length = 0;

    setAnchorTop(130);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(reports).toHaveLength(0);

    // Window resize updates position synchronously and cancels the pending scroll frame.
    setAnchorTop(160);
    win.dispatchEvent(new Event('resize'));
    expect(reports).toHaveLength(1);
    expect(reports[0]!.y).toBe(200);
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    raf.flush();
    expect(reports).toHaveLength(1);

    // ResizeObserver updates position synchronously without queueing a scroll rAF.
    setAnchorTop(190);
    anchorObserver!.trigger();
    expect(reports).toHaveLength(2);
    expect(reports[1]!.y).toBe(230);
    expect(raf.scheduledIds).toEqual([1]);
  });

  it('cancels a pending scroll animation frame on close and leaks zero callbacks', () => {
    const { raf, scrollContainer, surface, reports, setAnchorTop } = setupPositionedOverlay();
    reports.length = 0;

    setAnchorTop(140);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(1);

    surface.close();
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    // Even if a stale rAF callback fires after close, it must not measure or report.
    raf.invokeStale(1);
    expect(reports).toHaveLength(0);

    // Further scroll events after close must not schedule new frames.
    setAnchorTop(180);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
  });

  it('cancels a pending scroll animation frame on abort (unmount) and leaks zero callbacks', () => {
    const { raf, scrollContainer, controller, reports, setAnchorTop } = setupPositionedOverlay();
    reports.length = 0;

    setAnchorTop(170);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(1);

    controller.abort();
    expect(raf.cancelledIds).toEqual([1]);
    expect(raf.pendingCount()).toBe(0);

    // Even if a stale rAF callback fires after unmount, it must not measure or report.
    raf.invokeStale(1);
    expect(reports).toHaveLength(0);

    // Further scroll events after unmount must not schedule new frames.
    setAnchorTop(210);
    scrollContainer.dispatchEvent(new Event('scroll'));
    expect(raf.scheduledIds).toEqual([1]);
  });

  it('projects open overrides before refreshing the layer', () => {
    const { root, surface } = setupPositionedOverlay();
    expect(root.hidden).toBe(false);

    surface.closeOverlay();
    expect(root.hidden).toBe(true);
    expect(surface.isOpen()).toBe(false);

    surface.openOverlay();
    expect(root.hidden).toBe(false);
    expect(surface.isOpen()).toBe(true);

    surface.toggleOverlay();
    expect(root.hidden).toBe(true);
    expect(surface.isOpen()).toBe(false);

    surface.toggleOverlay();
    expect(root.hidden).toBe(false);
    expect(surface.isOpen()).toBe(true);
  });
});

describe('OverlaySurface Shadow DOM focus scope and restoration', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    FakeResizeObserver.instances = [];
    document.body.innerHTML = '';
  });

  function makeMeasurable(el: HTMLElement, width = 100, height = 30) {
    el.style.visibility = 'visible';
    const rect = makeRect(0, 0, width, height);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(el, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList);
  }

  function setupShadowOverlay(
    initialInputs: OverlayLayerInputs,
    triggers: HTMLElement[] = [],
    dynamicScopeActive = false,
    dismiss?: (reason: DismissReason) => void
  ) {
    const win = document.defaultView!;
    const origResizeObserver = globalThis.ResizeObserver;
    const origWinResizeObserver = Object.getOwnPropertyDescriptor(win, 'ResizeObserver');
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    Object.defineProperty(win, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });
    const controller = new AbortController();
    cleanups.push(() => {
      controller.abort();
      globalThis.ResizeObserver = origResizeObserver;
      if (origWinResizeObserver)
        Object.defineProperty(win, 'ResizeObserver', origWinResizeObserver);
      else Reflect.deleteProperty(win, 'ResizeObserver');
    });

    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const opener = document.createElement('button');
    const trigger2 = document.createElement('button');
    const outside = document.createElement('button');
    const owner = document.createElement('div');
    const root = document.createElement('div');
    const btn1 = document.createElement('button');
    const btn2 = document.createElement('button');
    for (const el of [opener, trigger2, outside, root, btn1, btn2]) makeMeasurable(el);
    for (const btn of [opener, trigger2, outside, btn1, btn2]) btn.tabIndex = 0;
    root.append(btn1, btn2);
    owner.append(root);
    shadow.append(opener, trigger2, outside, owner);

    let currentInputs = initialInputs;
    const geometry = new ViewGeometry();
    geometry.attach(root, controller.signal);
    const surface = new OverlaySurface();
    const readInputs = (): OverlayLayerInputs =>
      dynamicScopeActive
        ? { ...currentInputs, scopeOnly: true, scopeActive: surface.isScopeActive() }
        : currentInputs;
    surface.attach(
      geometry,
      root,
      owner,
      controller.signal,
      readInputs,
      { trigger: () => (triggers.length ? triggers : [opener, trigger2]) },
      dismiss
    );

    const commit = (rev: number) => {
      geometry.publish(rev);
      geometry.commit(rev);
    };

    return {
      host,
      shadow,
      opener,
      trigger2,
      outside,
      root,
      btn1,
      btn2,
      surface,
      controller,
      commit,
      setInputs(next: OverlayLayerInputs) {
        currentInputs = next;
      },
    };
  }

  it('tracks shadowRoot.activeElement for Tab trap and loop navigation inside Shadow DOM', () => {
    const { shadow, btn1, btn2, outside, commit, setInputs } = setupShadowOverlay({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    });
    commit(1);

    // Focus btn1 inside ShadowRoot: Tab must NOT be prevented so focus can advance to btn2.
    btn1.focus();
    expect(shadow.activeElement).toBe(btn1);
    const tabFromFirst = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabFromFirst);
    expect(tabFromFirst.defaultPrevented).toBe(false);

    // Focus btn2 (last tabbable): Tab must preventDefault and wrap to btn1.
    btn2.focus();
    const tabFromLast = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabFromLast);
    expect(tabFromLast.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(btn1);

    // Shift+Tab on btn1 must preventDefault and wrap to btn2.
    const shiftTabFromFirst = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTabFromFirst);
    expect(shiftTabFromFirst.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(btn2);

    // Under { trap: false, loop: true }, Tab on btn2 wraps to btn1, while Tab on outside is untouched.
    setInputs({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: false, loop: true, entry: 'manual', restore: 'none' },
    });
    btn2.focus();
    const loopTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(loopTab);
    expect(loopTab.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(btn1);

    outside.focus();
    const outsideTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(outsideTab);
    expect(outsideTab.defaultPrevented).toBe(false);
  });

  it('captures and restores the focused Shadow DOM element for restore=previous and restore=trigger', () => {
    const s1 = setupShadowOverlay({
      open: false,
      shown: false,
      portal: false,
      scope: { trap: true, loop: true, entry: 'container', restore: 'previous' },
    });
    s1.opener.focus();
    expect(s1.shadow.activeElement).toBe(s1.opener);
    s1.setInputs({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'container', restore: 'previous' },
    });
    s1.commit(1);
    expect(s1.shadow.activeElement).toBe(s1.root);

    s1.surface.close();
    expect(s1.shadow.activeElement).toBe(s1.opener);

    // When multiple triggers exist and trigger2 opened the layer, restore='trigger' must prefer trigger2 over trigger1.
    const s2 = setupShadowOverlay({
      open: false,
      shown: false,
      portal: false,
      scope: { trap: true, loop: true, entry: 'container', restore: 'trigger' },
    });
    s2.trigger2.focus();
    expect(s2.shadow.activeElement).toBe(s2.trigger2);
    s2.setInputs({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'container', restore: 'trigger' },
    });
    s2.commit(1);
    expect(s2.shadow.activeElement).toBe(s2.root);

    s2.surface.close();
    expect(s2.shadow.activeElement).toBe(s2.trigger2);
  });

  it('activates a manual-entry scope without moving focus', () => {
    const { shadow, outside, surface, commit } = setupShadowOverlay({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    });
    commit(1);
    outside.focus();
    expect(shadow.activeElement).toBe(outside);

    surface.activateScope();
    expect(surface.isScopeActive()).toBe(true);
    expect(shadow.activeElement).toBe(outside);

    surface.activateScope({ entry: 'configured' });
    expect(shadow.activeElement).toBe(outside);

    surface.deactivateScope();
    expect(surface.isScopeActive()).toBe(false);
  });

  it('honors an explicit manual activation on a first-entry scope', () => {
    const { shadow, outside, surface, commit } = setupShadowOverlay({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'first', restore: 'none' },
    });
    commit(1);
    outside.focus();
    surface.activateScope({ entry: 'manual' });
    expect(surface.isScopeActive()).toBe(true);
    expect(shadow.activeElement).toBe(outside);
  });

  it('keeps an explicit activation made before the layer opens', () => {
    const { surface, setInputs, commit } = setupShadowOverlay({
      open: false,
      shown: false,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    });
    surface.activateScope();
    expect(surface.isScopeActive()).toBe(true);

    setInputs({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    });
    commit(1);
    expect(surface.isScopeActive()).toBe(true);
  });

  it('moves scope focus from outside the list and respects loop', () => {
    const { shadow, btn1, btn2, outside, surface, commit, setInputs } = setupShadowOverlay({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: false, entry: 'manual', restore: 'none' },
    });
    commit(1);

    outside.focus();
    surface.focusScopeNext();
    expect(shadow.activeElement).toBe(btn1);

    outside.focus();
    surface.focusScopePrev();
    expect(shadow.activeElement).toBe(btn2);

    btn2.focus();
    surface.focusScopeNext();
    expect(shadow.activeElement).toBe(btn2);

    btn1.focus();
    surface.focusScopePrev();
    expect(shadow.activeElement).toBe(btn1);

    setInputs({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    });
    btn2.focus();
    surface.focusScopeNext();
    expect(shadow.activeElement).toBe(btn1);

    btn1.focus();
    surface.focusScopePrev();
    expect(shadow.activeElement).toBe(btn2);
  });

  it('removes an inactive scope from Tab trapping after deactivation', () => {
    const { shadow, opener, btn1, surface, commit } = setupShadowOverlay({
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'previous' },
    });
    opener.focus();
    commit(1);
    surface.activateScope();
    btn1.focus();
    surface.deactivateScope();
    expect(shadow.activeElement).toBe(opener);

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(shadow.activeElement).toBe(opener);
  });

  it('keeps a standalone scope inactive until activated and restores on deactivation', () => {
    const { shadow, opener, btn1, btn2, surface, commit } = setupShadowOverlay(
      {
        open: true,
        shown: true,
        portal: false,
        scope: { trap: true, loop: true, entry: 'first', restore: 'previous' },
      },
      undefined,
      true
    );
    opener.focus();
    commit(1);
    expect(surface.isScopeActive()).toBe(false);
    expect(shadow.activeElement).toBe(opener);

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);

    surface.activateScope();
    expect(surface.isScopeActive()).toBe(true);
    expect(shadow.activeElement).toBe(btn1);

    btn2.focus();
    const loopTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(loopTab);
    expect(loopTab.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(btn1);

    surface.deactivateScope();
    expect(surface.isScopeActive()).toBe(false);
    expect(shadow.activeElement).toBe(opener);
  });
  it('captures the pre-activation focus for manual standalone activation', () => {
    const { shadow, opener, btn2, surface, commit } = setupShadowOverlay(
      {
        open: true,
        shown: true,
        portal: false,
        scope: { trap: true, loop: true, entry: 'first', restore: 'previous' },
      },
      undefined,
      true
    );
    opener.focus();
    commit(1);
    btn2.focus();
    surface.activateScope({ entry: 'manual' });
    expect(shadow.activeElement).toBe(btn2);
    surface.deactivateScope();
    expect(shadow.activeElement).toBe(btn2);
  });

  it('does not restore focus when deactivating an inactive scope', () => {
    const { shadow, opener, btn1, btn2, outside, surface, commit } = setupShadowOverlay(
      {
        open: true,
        shown: true,
        portal: false,
        scope: { trap: true, loop: true, entry: 'manual', restore: 'previous' },
      },
      undefined,
      true
    );
    opener.focus();
    commit(1);
    btn2.focus();
    surface.deactivateScope();
    expect(shadow.activeElement).toBe(btn2);
    surface.activateScope({ entry: 'manual' });
    btn1.focus();
    surface.deactivateScope();
    expect(shadow.activeElement).toBe(btn2);
    outside.focus();
    surface.deactivateScope();
    expect(shadow.activeElement).toBe(outside);
  });

  it('keeps a pending manual activation from moving focus when the layer appears', () => {
    const { shadow, opener, surface, commit } = setupShadowOverlay(
      {
        open: true,
        shown: true,
        portal: false,
        scope: { trap: true, loop: true, entry: 'first', restore: 'previous' },
      },
      undefined,
      true
    );
    opener.focus();
    surface.activateScope({ entry: 'manual' });
    expect(surface.isScopeActive()).toBe(true);
    commit(1);
    expect(shadow.activeElement).toBe(opener);
  });

  it('keeps nested standalone scopes out of dismissal ownership while preserving Tab trap', () => {
    const reasons: DismissReason[] = [];
    const opener = document.createElement('button');
    const outside = document.createElement('button');
    const owner = document.createElement('div');
    const root = document.createElement('div');
    const btn1 = document.createElement('button');
    const btn2 = document.createElement('button');
    for (const el of [opener, outside, owner, root, btn1, btn2]) makeMeasurable(el);
    for (const btn of [opener, outside, btn1, btn2]) btn.tabIndex = 0;
    root.append(btn1, btn2);
    owner.append(root);
    document.body.append(opener, outside, owner);
    opener.focus();

    const ac = new AbortController();
    cleanups.push(() => ac.abort());
    const geometry = new ViewGeometry();
    geometry.attach(root, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root,
      owner,
      ac.signal,
      () => ({
        open: true,
        shown: true,
        portal: false,
        scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
        boundary: { closeOnEscape: true, closeOnOutsidePress: true, closeOnFocusOutside: true },
      }),
      {},
      (reason) => reasons.push(reason)
    );
    geometry.publish(1);
    geometry.commit(1);

    const standaloneRoot = document.createElement('div');
    const sbtn1 = document.createElement('button');
    const sbtn2 = document.createElement('button');
    for (const el of [standaloneRoot, sbtn1, sbtn2]) makeMeasurable(el);
    sbtn1.tabIndex = 0;
    sbtn2.tabIndex = 0;
    standaloneRoot.append(sbtn1, sbtn2);
    root.append(standaloneRoot);
    const sac = new AbortController();
    cleanups.push(() => sac.abort());
    const standaloneGeometry = new ViewGeometry();
    standaloneGeometry.attach(standaloneRoot, sac.signal);
    const standalone = new OverlaySurface();
    standalone.attachStandalone(standaloneGeometry, standaloneRoot, sac.signal, () => ({
      open: true,
      shown: true,
      portal: false,
      scopeOnly: true,
      scopeActive: standalone.isScopeActive(),
      scope: { trap: true, loop: true, entry: 'manual', restore: 'none' },
    }));
    standaloneGeometry.publish(1);
    standaloneGeometry.commit(1);
    expect(standaloneRoot.parentNode).toBe(root);

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    expect(reasons).toEqual(['escape']);

    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.dispatchEvent(new Event('pointerup', { bubbles: true }));
    expect(reasons).toEqual(['escape', 'outside.press']);

    outside.focus();
    if (!reasons.includes('focus.outside'))
      outside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(reasons).toContain('focus.outside');

    sbtn2.focus();
    const inactiveTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(inactiveTab);
    expect(inactiveTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn1);

    standalone.activateScope();
    const activeEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(activeEscape);
    expect(reasons).toHaveLength(4);

    sbtn2.focus();
    const activeTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(activeTab);
    expect(activeTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(sbtn1);
  });

  it('leaves outside presses to the layer below a passive one, which still takes its Escape', () => {
    const heard: string[] = [];
    const outside = document.createElement('button');
    makeMeasurable(outside);
    document.body.append(outside);
    const layer = (name: string, inputs: Partial<OverlayLayerInputs>) => {
      const owner = document.createElement('div');
      const root = document.createElement('div');
      for (const el of [owner, root]) makeMeasurable(el);
      owner.append(root);
      document.body.append(owner);
      const ac = new AbortController();
      cleanups.push(() => ac.abort());
      const geometry = new ViewGeometry();
      geometry.attach(root, ac.signal);
      new OverlaySurface().attach(
        geometry,
        root,
        owner,
        ac.signal,
        () => ({ open: true, shown: true, portal: false, ...inputs }),
        {},
        (reason) => heard.push(`${name} ${reason}`)
      );
      geometry.publish(1);
      geometry.commit(1);
    };
    const press = () => outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    const escape = () =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    layer('dialog', { boundary: { closeOnEscape: true, closeOnOutsidePress: true } });
    layer('notice', { boundaryStack: false });
    press();
    escape();
    expect(heard.splice(0)).toEqual(['dialog outside.press', 'dialog escape']);

    layer('submenu', { boundaryStack: false, boundary: { closeOnEscape: true } });
    press();
    escape();
    expect(heard).toEqual(['dialog outside.press', 'submenu escape']);
  });
});
