import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SIDEBAR_SCROLL_STORAGE_KEY,
  revealScrollTop,
  initSidebarCurrentVisibility,
  nearestSidebarScroller,
  restoreSidebarScrollTop,
} from './site-sidebar-current-visibility';

let frames: Map<number, FrameRequestCallback>;
let id: number;
let stop: (() => void) | undefined;
beforeEach(() => {
  sessionStorage.removeItem(SIDEBAR_SCROLL_STORAGE_KEY);
  frames = new Map();
  id = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((key) => {
    frames.delete(key);
  });
});
afterEach(() => {
  stop?.();
  stop = undefined;
  sessionStorage.removeItem(SIDEBAR_SCROLL_STORAGE_KEY);
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
async function flush() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    const next = [...frames.entries()];
    frames.clear();
    for (const [, callback] of next) callback(i);
  }
  expect(frames.size, 'request is bounded after actual layout settles').toBe(0);
}
function fixture(mobile = false) {
  document.body.innerHTML =
    '<button id="focus">Keep focus</button><nav class="docs-sidebar"><div id="starlight__sidebar" class="sidebar-pane"><ul class="top-level"><li><details><summary>Group</summary><a href="/current" aria-current="page">Current article</a></details></li></ul></div></nav>';
  const root = document.querySelector<HTMLElement>('.docs-sidebar')!;
  const pane = root.querySelector<HTMLElement>('.sidebar-pane')!;
  const owner = mobile ? pane : root;
  owner.style.overflowY = 'auto';
  Object.defineProperties(owner, {
    clientHeight: { configurable: true, value: 300 },
    clientTop: { configurable: true, value: 0 },
    scrollHeight: { configurable: true, value: 1500 },
  });
  const rect = (top: number, height: number) => ({
    x: 0,
    y: top,
    top,
    bottom: top + height,
    left: 0,
    right: 240,
    width: 240,
    height,
    toJSON() {},
  });
  vi.spyOn(owner, 'getBoundingClientRect').mockImplementation(() => rect(100, 300));
  const link = root.querySelector<HTMLAnchorElement>('a')!;
  vi.spyOn(link, 'getBoundingClientRect').mockImplementation(() => rect(900 - owner.scrollTop, 44));
  return { root, pane, owner, link };
}
describe('current article comfortable reveal and scroll persistence', () => {
  // With viewportTop=100, viewportHeight=300, itemHeight=44, link at 900-scrollTop:
  // targetTop = 100 + 300/2 - 44/2 = 228 -> scrollTop = 900 - 228 = 672.
  const expectedColdReveal = 672;

  it.each([false, true])(
    'places an out-of-view cold-load item in the center without moving focus or document scroll (%s)',
    async (mobile) => {
      const { root, owner, link } = fixture(mobile);
      const focused = document.querySelector<HTMLButtonElement>('#focus')!;
      focused.focus();
      const oldY = window.scrollY;
      expect(nearestSidebarScroller(link, root)).toBe(owner);
      stop = initSidebarCurrentVisibility(root);
      expect(initSidebarCurrentVisibility(root)).toBe(stop);
      await flush();
      expect(root.querySelector('details')!.open).toBe(true);
      expect(owner.scrollTop).toBe(expectedColdReveal);
      expect(document.activeElement).toBe(focused);
      expect(window.scrollY).toBe(oldY);
      const linkRect = link.getBoundingClientRect();
      expect(linkRect.top).toBe(228);
      expect(linkRect.bottom).toBeLessThan(400);
    }
  );

  it('restores saved scrollTop before auto-reveal so sidebar stays rock-steady across navigation when active item is already in view', async () => {
    // Saved scrollTop=680 places link at top=900-680=220, bottom=264 (inside [100, 400]).
    sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, '680');
    const { root, owner } = fixture(false);
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(owner.scrollTop).toBe(680);
  });

  it('keeps the current row still at the bottom edge after navigation', async () => {
    sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, '544');
    const { root, owner } = fixture();
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(owner.scrollTop).toBe(544);
  });

  it('persists desktop sidebar scrollTop on link click, pagehide, and astro:before-swap', async () => {
    const { root, owner, link } = fixture(false);
    stop = initSidebarCurrentVisibility(root);
    await flush();
    owner.scrollTop = 625;
    link.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY)).toBe('625');

    owner.scrollTop = 410;
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY)).toBe('410');

    owner.scrollTop = 333;
    document.dispatchEvent(new Event('astro:before-swap'));
    expect(sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY)).toBe('333');
  });

  it('restores saved scrollTop directly via restoreSidebarScrollTop and clamps to scrollable bounds', () => {
    const { root, owner } = fixture(false);
    sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, '5000');
    expect(restoreSidebarScrollTop(root)).toBe(true);
    expect(owner.scrollTop).toBe(1200);
  });

  it('reveals comfortably when saved scrollTop leaves the new active article out of view', async () => {
    sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, '120');
    const { root, owner } = fixture(false);
    stop = initSidebarCurrentVisibility(root);
    await flush();
    // 900 - 120 = 780 is outside viewport [100, 400] -> lands comfortably at 672.
    expect(owner.scrollTop).toBe(expectedColdReveal);
  });

  it('does not schedule forever without a current article', async () => {
    const { root } = fixture();
    root.querySelector('a')!.remove();
    stop = initSidebarCurrentVisibility(root);
    await flush();
  });
  it.each([false, true])(
    'distinguishes a pending layout scroll from a user wheel (%s)',
    async (manual) => {
      const { root, owner, link } = fixture();
      stop = initSidebarCurrentVisibility(root);
      const initial = [...frames.values()];
      frames.clear();
      for (const callback of initial) callback(0);
      expect(owner.scrollTop).toBe(expectedColdReveal);

      // Projection changes the row geometry while the browser adjusts the
      // same scroller before the initial reveal has settled.
      vi.mocked(link.getBoundingClientRect).mockImplementation(
        () => new DOMRect(0, 1172 - owner.scrollTop, 240, 44)
      );
      if (manual) root.dispatchEvent(new WheelEvent('wheel'));
      owner.scrollTop = 776;
      owner.dispatchEvent(new Event('scroll'));
      await flush();
      expect(owner.scrollTop).toBe(manual ? 776 : 944);
    }
  );
  it('waits for the actual mobile drawer opening', async () => {
    const { root, owner, link } = fixture(true);
    let open = false;
    vi.mocked(link.getBoundingClientRect).mockImplementation(() => ({
      x: 0,
      y: 900 - owner.scrollTop,
      top: 900 - owner.scrollTop,
      bottom: 944 - owner.scrollTop,
      left: 0,
      right: open ? 240 : 0,
      width: open ? 240 : 0,
      height: open ? 44 : 0,
      toJSON() {},
    }));
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(owner.scrollTop).toBe(0);
    open = true;
    document.dispatchEvent(new CustomEvent('site-contents:open'));
    await flush();
    expect(owner.scrollTop).toBe(expectedColdReveal);
  });
  it.each(['wheel', 'touchstart', 'pointerdown'])(
    'yields to manual %s before late layout/open callbacks',
    async (type) => {
      const { root, owner } = fixture();
      stop = initSidebarCurrentVisibility(root);
      root.dispatchEvent(new Event(type));
      document.dispatchEvent(new CustomEvent('site-contents:open'));
      await flush();
      expect(owner.scrollTop).toBe(0);
    }
  );
  it('does not pull back after the user scrolls away from the revealed item', async () => {
    const { root, owner } = fixture();
    stop = initSidebarCurrentVisibility(root);
    await flush();
    root.dispatchEvent(new WheelEvent('wheel'));
    owner.scrollTop = 10;
    document.dispatchEvent(new CustomEvent('site-contents:open'));
    await flush();
    expect(owner.scrollTop).toBe(10);
  });
  it('cancels queued work on disposal and allows a later route owner', async () => {
    const { root, owner } = fixture();
    const old = initSidebarCurrentVisibility(root);
    old();
    await flush();
    expect(owner.scrollTop).toBe(0);
    stop = initSidebarCurrentVisibility(root);
    expect(stop).not.toBe(old);
    await flush();
    expect(owner.scrollTop).toBe(expectedColdReveal);
  });
  it('never selects the body/document as a scroll owner', () => {
    const { root, link } = fixture();
    root.style.overflowY = 'visible';
    document.body.style.overflowY = 'auto';
    expect(nearestSidebarScroller(link, root)).toBeNull();
  });
  it('re-measures an inner scroll owner when the same tree relocates', async () => {
    const { root, pane, owner, link } = fixture();
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(owner).toBe(root);
    expect(root.scrollTop).toBe(expectedColdReveal);

    // Retain the original inner-pane geometry control. The current public
    // Popover owns an enclosing viewport, exercised separately below.
    const dialog = document.createElement('div');
    document.body.append(dialog);
    root.style.overflowY = 'visible';
    Object.defineProperties(root, {
      clientHeight: { configurable: true, value: 0 },
      scrollHeight: { configurable: true, value: 0 },
    });
    pane.style.overflowY = 'auto';
    Object.defineProperties(pane, {
      clientHeight: { configurable: true, value: 300 },
      clientTop: { configurable: true, value: 0 },
      scrollHeight: { configurable: true, value: 1500 },
    });
    vi.spyOn(pane, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0,
      y: 100,
      top: 100,
      bottom: 400,
      left: 0,
      right: 240,
      width: 240,
      height: 300,
      toJSON() {},
    }));
    vi.mocked(link.getBoundingClientRect).mockImplementation(() => ({
      x: 0,
      y: 900 - pane.scrollTop,
      top: 900 - pane.scrollTop,
      bottom: 944 - pane.scrollTop,
      left: 0,
      right: 240,
      width: 240,
      height: 44,
      toJSON() {},
    }));
    const { promise: relocated, resolve: resolveRelocation } = Promise.withResolvers<void>();
    const observer = new MutationObserver(() => {
      observer.disconnect();
      resolveRelocation();
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-site-contents-popover-tree'],
    });
    root.setAttribute('data-site-contents-popover-tree', '');
    dialog.append(root);
    // Observe actual mutation delivery before draining the owned layout frames.
    // HappyDOM delivers these notifications in a task, beyond Promise jobs.
    await relocated;
    await flush();
    expect(nearestSidebarScroller(link, root)).toBe(pane);
    expect(pane.scrollTop).toBe(expectedColdReveal);
    expect(window.scrollY).toBe(0);
  });
  it.each([false, true])(
    'reveals the same tree in its enclosing viewport (shadowHost=%s) and yields to its input',
    async (shadowHost) => {
      const { root, pane, link } = fixture();
      const focused = document.querySelector<HTMLButtonElement>('#focus')!;
      focused.focus();
      const documentY = window.scrollY;
      stop = initSidebarCurrentVisibility(root);
      await flush();
      expect(root.scrollTop).toBe(expectedColdReveal);

      // HappyDOM models parent/ShadowRoot.host ancestry but has no assignedSlot
      // accessor. The existing homepage browser carrier owns the real slotted
      // case with native CSS/layout/input; no slot answer is injected here.
      const content = document.createElement('div');
      const nativeSlot = document.createElement('div');
      document.body.append(content);
      if (shadowHost) {
        const host = document.createElement('div');
        content.append(host);
        host.attachShadow({ mode: 'open' }).append(nativeSlot);
      } else content.append(nativeSlot);
      root.style.overflowY = 'visible';
      pane.style.overflowY = 'visible';
      content.style.overflowY = 'auto';
      Object.defineProperties(content, {
        clientHeight: { configurable: true, value: 300 },
        clientTop: { configurable: true, value: 0 },
        scrollHeight: { configurable: true, value: 1500 },
      });
      vi.spyOn(content, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 100, 240, 300)
      );
      vi.mocked(link.getBoundingClientRect).mockImplementation(
        () => new DOMRect(0, 900 - content.scrollTop, 240, 44)
      );
      const { promise: relocated, resolve: resolveRelocation } = Promise.withResolvers<void>();
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolveRelocation();
      });
      observer.observe(root, {
        attributes: true,
        attributeFilter: ['data-site-contents-popover-tree'],
      });
      root.setAttribute('data-site-contents-popover-tree', '');
      nativeSlot.append(root);
      await relocated;
      await flush();
      expect(nearestSidebarScroller(link, root)).toBe(content);
      expect(content.scrollTop).toBe(expectedColdReveal);
      expect(link.getBoundingClientRect().top).toBe(228);
      expect(document.activeElement).toBe(focused);
      expect(window.scrollY).toBe(documentY);

      content.dispatchEvent(new WheelEvent('wheel'));
      content.scrollTop = 10;
      document.dispatchEvent(new CustomEvent('site-contents:open'));
      await flush();
      expect(content.scrollTop).toBe(10);
      expect(document.activeElement).toBe(focused);
      expect(window.scrollY).toBe(documentY);
    }
  );
  it('keeps comfortably visible rows stable, positions out-of-view rows in the center, clamps bounds, and aligns over-tall rows', () => {
    const input = {
      top: 180,
      bottom: 224,
      viewportTop: 100,
      viewportHeight: 300,
      scrollTop: 50,
      scrollHeight: 1000,
    };
    // Comfortably inside [100, 400] -> zero jump.
    expect(revealScrollTop(input)).toBe(50);
    // Above comfortable zone -> clamps to 0.
    expect(revealScrollTop({ ...input, top: 20, bottom: 64 })).toBe(0);
    // Over-tall row -> aligns row start to viewportTop.
    expect(revealScrollTop({ ...input, top: 120, bottom: 700 })).toBe(70);
    // Far below -> clamps to maxScroll (700).
    expect(revealScrollTop({ ...input, top: 1600, bottom: 1644 })).toBe(700);
    // A fully visible row touching either edge must not trigger a jump.
    expect(revealScrollTop({ ...input, top: 356, bottom: 400 })).toBe(50);
    expect(revealScrollTop({ ...input, top: 100, bottom: 144 })).toBe(50);
    expect(revealScrollTop({ ...input, top: 357, bottom: 401 })).toBe(179);
    expect(revealScrollTop({ ...input, top: 99, bottom: 143, scrollTop: 200 })).toBe(71);
  });
});

// Read-only disclosure arbitration. Native details remains the sole activation
// owner; this fixture models its policy lease, not synthetic trusted events.
function disclosurePolicy(root: HTMLElement, initial: 'none' | 'pending' | 'manual') {
  const policyRoot = root.querySelector<HTMLElement>('.sidebar-pane')!;
  policyRoot.dataset.siteSidebarPolicy = '';
  policyRoot.dataset.siteSidebarPolicyRoute = location.pathname;
  let intent = initial;
  const callbacks = new Set<(status: 'settled' | 'retired') => void>();
  const canceled = vi.fn();
  const afterSettled = vi.fn((callback: (status: 'settled' | 'retired') => void) => {
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
      canceled();
    };
  });
  Object.assign(policyRoot, {
    [Symbol.for('proto-ui.site-sidebar-disclosure.v1')]: {
      dispose() {},
      readIntent: () => intent,
      afterSettled,
    },
  });
  return {
    policyRoot,
    callbacks,
    canceled,
    afterSettled,
    set(next: typeof intent) {
      intent = next;
    },
    settle(next: typeof intent) {
      intent = next;
      const pending = [...callbacks];
      callbacks.clear();
      for (const callback of pending) callback('settled');
    },
  };
}
describe('native disclosure entry arbitration', () => {
  const expectedColdReveal = 672;

  it('preserves a manual closure that happened before the visibility owner initialized', async () => {
    const { root, owner } = fixture();
    disclosurePolicy(root, 'manual');
    stop = initSidebarCurrentVisibility(root);
    document.dispatchEvent(new CustomEvent('site-contents:open'));
    await flush();
    expect(root.querySelector('details')!.open).toBe(false);
    expect(owner.scrollTop).toBe(0);
  });
  it.each(['none', 'manual'] as const)(
    'waits for native default, then respects %s instead of opening early',
    async (settled) => {
      const { root, owner } = fixture();
      const policy = disclosurePolicy(root, 'pending');
      stop = initSidebarCurrentVisibility(root);
      document.dispatchEvent(new CustomEvent('site-contents:open'));
      await flush();
      expect(root.querySelector('details')!.open).toBe(false);
      expect(owner.scrollTop).toBe(0);
      expect(policy.callbacks.size).toBe(1);
      policy.settle(settled); // none = prevented click/no actual native toggle.
      await flush();
      expect(root.querySelector('details')!.open).toBe(settled === 'none');
      expect(owner.scrollTop).toBe(settled === 'none' ? expectedColdReveal : 0);
      expect(policy.canceled).toHaveBeenCalledOnce();
    }
  );
  it.each(['dispose', 'user'] as const)(
    'cancels pending intent at %s and ignores a late callback',
    async (cause) => {
      const { root, owner } = fixture();
      const policy = disclosurePolicy(root, 'pending');
      stop = initSidebarCurrentVisibility(root);
      const stale = [...policy.callbacks][0]!;
      if (cause === 'dispose') stop();
      else root.dispatchEvent(new WheelEvent('wheel'));
      expect(policy.callbacks.size).toBe(0);
      policy.set('none');
      stale('settled');
      await flush();
      expect(root.querySelector('details')!.open).toBe(false);
      expect(owner.scrollTop).toBe(0);
      expect(policy.canceled).toHaveBeenCalledOnce();
    }
  );
  it('retires old-route waiting and does not reuse stale manual history for a new request', async () => {
    const { root, owner } = fixture();
    const policy = disclosurePolicy(root, 'pending');
    stop = initSidebarCurrentVisibility(root);
    const stale = [...policy.callbacks][0]!;
    policy.policyRoot.dataset.siteSidebarPolicyRoute = '/previous-route/';
    policy.set('manual');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    stale('settled');
    await flush();
    expect(root.querySelector('details')!.open).toBe(true);
    expect(owner.scrollTop).toBe(expectedColdReveal);
    expect(policy.canceled).toHaveBeenCalledOnce();
  });
  it('does not retain a stale unsubscribe when settlement synchronously reenters request', async () => {
    const { root, owner } = fixture();
    const policy = disclosurePolicy(root, 'pending');
    const off = vi.fn();
    policy.afterSettled.mockImplementation((callback) => {
      policy.set('none');
      callback('settled');
      return off;
    });
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(root.querySelector('details')!.open).toBe(true);
    expect(owner.scrollTop).toBe(expectedColdReveal);
    expect(off).toHaveBeenCalledOnce();
    stop();
    expect(off).toHaveBeenCalledOnce();
  });
  it('releases a synchronously retired registration without resurrecting its owner', async () => {
    const { root, owner } = fixture();
    const policy = disclosurePolicy(root, 'pending');
    const off = vi.fn();
    policy.afterSettled.mockImplementation((callback) => {
      document.dispatchEvent(new Event('astro:before-swap'));
      policy.set('none');
      callback('settled');
      return off;
    });
    stop = initSidebarCurrentVisibility(root);
    await flush();
    expect(root.querySelector('details')!.open).toBe(false);
    expect(owner.scrollTop).toBe(0);
    expect(off).toHaveBeenCalledOnce();
    stop();
    expect(off).toHaveBeenCalledOnce();
  });
});

it('retired disclosure settlement cancels this auto-reveal rather than reopening the retiring group', async () => {
  const { root, owner } = fixture();
  const policy = disclosurePolicy(root, 'pending');
  stop = initSidebarCurrentVisibility(root);
  const callback = [...policy.callbacks][0]!;
  delete (policy.policyRoot as HTMLElement & { [key: symbol]: unknown })[
    Symbol.for('proto-ui.site-sidebar-disclosure.v1')
  ];
  callback('retired');
  callback('settled'); // Old callback cannot revive the retired request.
  await flush();
  expect(root.querySelector('details')!.open).toBe(false);
  expect(owner.scrollTop).toBe(0);
  expect(policy.canceled).toHaveBeenCalledOnce();
});

it('records fontsReady even if user interacted before document.fonts.ready settled', async () => {
  const { root, owner } = fixture();
  const fontsDeferred = Promise.withResolvers<void>();
  const origFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { status: 'loading', ready: fontsDeferred.promise },
  });
  try {
    stop = initSidebarCurrentVisibility(root);
    // User interacts before fonts finish loading -> yielded = true.
    root.dispatchEvent(new WheelEvent('wheel'));
    fontsDeferred.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Returning via bfcache resets yielded/pending and must now settle instead of staying stuck on fontsReady=false.
    const pageShow = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(pageShow, 'persisted', { value: true });
    window.dispatchEvent(pageShow);
    await flush();
    expect(owner.scrollTop).toBe(672);
  } finally {
    if (origFonts) Object.defineProperty(document, 'fonts', origFonts);
    else delete (document as unknown as Record<string, unknown>).fonts;
  }
});
