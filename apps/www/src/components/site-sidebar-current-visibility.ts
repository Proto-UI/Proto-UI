import { sidebarDisclosureLease } from './site-sidebar-disclosure-policy';

export const SIDEBAR_SCROLL_STORAGE_KEY = 'proto-ui:docs-sidebar-scroll-top';

/** One route-entry layout request. Article identity remains Starlight's native
 * aria-current=page link; this helper never owns selection, focus or navigation. */
const owners = new WeakMap<HTMLElement, () => void>();

export function nearestSidebarScroller(
  link: HTMLElement,
  boundary: HTMLElement
): HTMLElement | null {
  const document = boundary.ownerDocument;
  const view = document.defaultView;
  if (!view || !boundary.contains(link)) return null;
  let node: Element | null = link;
  while (node) {
    const parent: Element | null = node.assignedSlot ?? node.parentElement;
    if (parent) node = parent;
    else {
      const root = node.getRootNode();
      node = root instanceof view.ShadowRoot ? root.host : null;
    }
    if (!node || node === document.body || node === document.documentElement) return null;
    if (!(node instanceof view.HTMLElement)) continue;
    if (isScrollableElement(node, view)) return node;
  }
  return null;
}

function isScrollableElement(element: HTMLElement, view: Window): boolean {
  const style = view.getComputedStyle(element);
  return (
    element.clientHeight > 0 &&
    element.scrollHeight > element.clientHeight &&
    /^(auto|scroll|overlay)$/.test(style.overflowY)
  );
}

function primarySidebarScroller(boundary: HTMLElement): HTMLElement | null {
  const view = boundary.ownerDocument.defaultView;
  if (!view) return null;
  if (isScrollableElement(boundary, view)) return boundary;
  const pane =
    boundary.querySelector<HTMLElement>('#starlight__sidebar') ??
    boundary.querySelector<HTMLElement>('.sidebar-pane');
  if (pane && isScrollableElement(pane, view)) return pane;
  return null;
}

function readSavedSidebarScrollTop(view: Window | null): number | null {
  if (!view) return null;
  try {
    const raw = view.sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

function saveSidebarScrollTop(scroller: HTMLElement): void {
  const view = scroller.ownerDocument.defaultView;
  if (!view || scroller.clientHeight <= 0 || scroller.scrollHeight <= scroller.clientHeight) return;
  try {
    view.sessionStorage.setItem(
      SIDEBAR_SCROLL_STORAGE_KEY,
      String(Math.max(0, scroller.scrollTop))
    );
  } catch {
    /* Optional session persistence; never break navigation or sandboxed frames. */
  }
}

export function restoreSidebarScrollTop(boundary: HTMLElement): boolean {
  const view = boundary.ownerDocument.defaultView;
  const saved = readSavedSidebarScrollTop(view);
  if (saved === null) return false;
  const scroller = primarySidebarScroller(boundary);
  if (!scroller) return false;
  scroller.scrollTop = Math.min(scroller.scrollHeight - scroller.clientHeight, saved);
  return true;
}

export function restoreSiteSidebarScrollTop(document: Document): void {
  document.querySelectorAll<HTMLElement>('.docs-sidebar').forEach((boundary) => {
    restoreSidebarScrollTop(boundary);
  });
}

export function revealScrollTop(input: {
  top: number;
  bottom: number;
  viewportTop: number;
  viewportHeight: number;
  scrollTop: number;
  scrollHeight: number;
}): number {
  const { top, bottom, viewportTop, viewportHeight, scrollTop, scrollHeight } = input;
  const itemHeight = bottom - top;
  const delta =
    itemHeight > viewportHeight
      ? top - viewportTop
      : top < viewportTop || bottom > viewportTop + viewportHeight
        ? (top + bottom - viewportHeight) / 2 - viewportTop
        : 0;
  return Math.max(0, Math.min(Math.max(0, scrollHeight - viewportHeight), scrollTop + delta));
}

export function initSidebarCurrentVisibility(boundary: HTMLElement): () => void {
  const existing = owners.get(boundary);
  if (existing) return existing;
  const document = boundary.ownerDocument;
  const view = document.defaultView;
  if (!view) return () => {};
  let alive = true;
  let current: HTMLAnchorElement | null = null;
  let pending = true;
  let yielded = false;
  let projectionSeen = false;
  let fontsReady = !document.fonts || document.fonts.status === 'loaded';
  let frame: number | undefined;
  let stableFrames = 0;
  let previousGeometry = '';
  let measured = false;
  let restoredSavedScroll = false;
  let policyWaiting = false;
  let policyGeneration = 0;
  let releasePolicyWait: (() => void) | undefined;
  const cancelPolicyWait = () => {
    policyGeneration++;
    policyWaiting = false;
    const release = releasePolicyWait;
    releasePolicyWait = undefined;
    release?.();
  };
  let expectedScroll: { owner: HTMLElement; top: number } | null = null;
  let scrollOwner: HTMLElement | null = null;
  const currentLink = () =>
    boundary.querySelector<HTMLAnchorElement>('.top-level a[aria-current="page"]');
  const persistNow = () => {
    const target = primarySidebarScroller(boundary);
    if (target) saveSidebarScrollTop(target);
  };
  const cancelFrame = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
  };
  const yieldToUser = () => {
    cancelPolicyWait();
    yielded = true;
    pending = false;
    cancelFrame();
    observeScrollOwner(null);
  };
  const schedule = () => {
    if (!alive || policyWaiting || !pending || yielded || frame !== undefined) return;
    frame = view.requestAnimationFrame(measure);
  };
  const request = () => {
    cancelPolicyWait();
    if (!alive) return;
    const policy = sidebarDisclosureLease(boundary);
    const intent = policy?.readIntent();
    if (intent === 'manual') {
      yieldToUser();
      return;
    }
    if (intent === 'pending' && policy) {
      cancelFrame();
      pending = false;
      policyWaiting = true;
      const generation = policyGeneration;
      let completed = false;
      const release = policy.afterSettled((status) => {
        if (completed) return;
        completed = true;
        if (!alive || generation !== policyGeneration) return;
        if (status === 'retired') {
          yieldToUser();
          return;
        }
        request(); // Re-read current route/owner intent; never replay cached open state.
      });
      // A legal observer may settle synchronously. Never restore its old off
      // after a nested request, user yield or disposal has retired this wait.
      if (completed || !alive || generation !== policyGeneration) release();
      else releasePolicyWait = release;
      return;
    }
    observeScrollOwner(null);
    if (current) resize?.unobserve(current);
    current = currentLink();
    if (current) resize?.observe(current);
    pending = true;
    yielded = false;
    measured = false;
    restoredSavedScroll = false;
    expectedScroll = null;
    stableFrames = 0;
    previousGeometry = '';
    projectionSeen = current?.dataset.siteLinkEnhanced === 'true';
    if (current) {
      for (
        let node = current.parentElement;
        node && boundary.contains(node);
        node = node.parentElement
      ) {
        if (node instanceof view.HTMLDetailsElement) node.open = true;
        if (node === boundary) break;
      }
    }
    schedule();
  };
  function measure() {
    frame = undefined;
    if (!alive || policyWaiting || !pending || yielded) return;
    if (!boundary.isConnected) {
      destroy();
      return;
    }
    if (!current) {
      pending = false;
      return;
    }
    if (!current.isConnected || current !== currentLink()) {
      request();
      return;
    }
    let rect = current.getBoundingClientRect();
    // A closed mobile drawer waits for its real opening event, without polling.
    if (rect.width <= 0 || rect.height <= 0 || current.closest('[hidden]')) return;
    const owner = nearestSidebarScroller(current, boundary);
    observeScrollOwner(owner);
    if (!owner) {
      pending = false;
      return;
    }
    if (!restoredSavedScroll) {
      restoredSavedScroll = true;
      // A closed mobile pane can only restore after opening. Keep native history
      // restoration and the enclosing Contents popover's scroll position intact.
      if (owner.scrollTop === 0 && boundary.contains(owner) && restoreSidebarScrollTop(boundary)) {
        expectedScroll = { owner, top: owner.scrollTop };
        rect = current.getBoundingClientRect();
      }
    }
    const viewport = owner.getBoundingClientRect();
    const top = revealScrollTop({
      top: rect.top,
      bottom: rect.bottom,
      viewportTop: viewport.top + owner.clientTop,
      viewportHeight: owner.clientHeight,
      scrollTop: owner.scrollTop,
      scrollHeight: owner.scrollHeight,
    });
    measured = true;
    if (Math.abs(top - owner.scrollTop) > 0.5) {
      expectedScroll = { owner, top };
      owner.scrollTop = top;
      stableFrames = 0;
    }
    const geometry = [
      rect.top,
      rect.bottom,
      viewport.top,
      owner.clientHeight,
      owner.scrollHeight,
      owner.scrollTop,
    ].join('/');
    stableFrames = geometry === previousGeometry ? stableFrames + 1 : 0;
    previousGeometry = geometry;
    const surfacePending =
      current.hasAttribute('data-site-native-link') && !current.querySelector('[data-pui-style]');
    if (!fontsReady || surfacePending) return; // actual font/projection observations resume work
    if (stableFrames >= 2) {
      pending = false;
      return;
    }
    schedule();
  }
  const mutations = new view.MutationObserver((records) => {
    if (!alive) return;
    if (currentLink() !== current) {
      request();
      return;
    }
    const relocated = records.some(
      (record) =>
        record.type === 'attributes' && record.attributeName === 'data-site-contents-popover-tree'
    );
    if (relocated) observeScrollOwner(null);
    if (yielded) return;
    const projected = current?.dataset.siteLinkEnhanced === 'true';
    if (projected && !projectionSeen) {
      projectionSeen = true;
      pending = true;
      stableFrames = 0;
    }
    // The public Contents Popover physically relocates this same native tree
    // between its home rail and public Content. The nearest actual scroll
    // owner can change without another contents-open event, so re-measure the
    // settled row against that new owner. Never reopen a collapsed group,
    // move focus or scroll the document on this relocation.
    if (relocated) {
      pending = true;
      stableFrames = 0;
    }
    schedule();
  });
  mutations.observe(boundary, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'aria-current',
      'open',
      'data-site-link-enhanced',
      'data-pui-style',
      'data-site-contents-popover-tree',
    ],
  });
  const resize =
    typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(schedule) : null;
  resize?.observe(boundary);
  const open = () => {
    if (!yielded) {
      pending = true;
      stableFrames = 0;
      schedule();
    }
  };
  const pageShow = (event: PageTransitionEvent) => {
    if (event.persisted) request();
  };
  const click = (event: MouseEvent) => {
    if (!(event.target instanceof view.Element)) return;
    if (event.target.closest('a[href]')) persistNow();
  };
  const keydown = (event: KeyboardEvent) => {
    if (
      ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab', 'Enter'].includes(
        event.key
      )
    )
      yieldToUser();
  };
  const scroll = (event: Event) => {
    const target = event.target instanceof view.HTMLElement ? event.target : null;
    if (!measured || !target || target !== scrollOwner) return;
    if (expectedScroll?.owner === target && Math.abs(target.scrollTop - expectedScroll.top) <= 0.5)
      return;
    // Layout can adjust our own pending scroll before projection has settled.
    if (pending && expectedScroll?.owner === target) {
      schedule();
      return;
    }
    yieldToUser();
  };
  function observeScrollOwner(next: HTMLElement | null) {
    if (scrollOwner === next) return;
    if (scrollOwner && scrollOwner !== boundary) {
      resize?.unobserve(scrollOwner);
      scrollOwner.removeEventListener('wheel', yieldToUser);
      scrollOwner.removeEventListener('touchstart', yieldToUser);
      scrollOwner.removeEventListener('pointerdown', yieldToUser);
      scrollOwner.removeEventListener('keydown', keydown);
      scrollOwner.removeEventListener('scroll', scroll);
    }
    scrollOwner = next;
    expectedScroll = null;
    if (scrollOwner && scrollOwner !== boundary) {
      resize?.observe(scrollOwner);
      // An enclosing viewport receives input outside the retained nav too.
      // Reuse this request's existing yield policy and retire the binding when
      // the tree moves, the user takes over or this visibility owner ends.
      if (!boundary.contains(scrollOwner)) {
        scrollOwner.addEventListener('wheel', yieldToUser, { passive: true });
        scrollOwner.addEventListener('touchstart', yieldToUser, { passive: true });
        scrollOwner.addEventListener('pointerdown', yieldToUser, { passive: true });
        scrollOwner.addEventListener('keydown', keydown);
        scrollOwner.addEventListener('scroll', scroll);
      }
    }
  }
  const beforeSwap = () => {
    persistNow();
    destroy();
  };
  function destroy() {
    if (!alive) return;
    alive = false;
    cancelPolicyWait();
    cancelFrame();
    mutations.disconnect();
    observeScrollOwner(null);
    resize?.disconnect();
    boundary.removeEventListener('wheel', yieldToUser);
    boundary.removeEventListener('touchstart', yieldToUser);
    boundary.removeEventListener('pointerdown', yieldToUser);
    boundary.removeEventListener('click', click);
    boundary.removeEventListener('keydown', keydown);
    boundary.removeEventListener('scroll', scroll, true);
    document.removeEventListener('site-contents:open', open);
    document.removeEventListener('astro:before-swap', beforeSwap);
    view?.removeEventListener('pageshow', pageShow);
    view?.removeEventListener('pagehide', persistNow);
    owners.delete(boundary);
  }
  boundary.addEventListener('wheel', yieldToUser, { passive: true });
  boundary.addEventListener('touchstart', yieldToUser, { passive: true });
  boundary.addEventListener('pointerdown', yieldToUser, { passive: true });
  boundary.addEventListener('click', click);
  boundary.addEventListener('keydown', keydown);
  boundary.addEventListener('scroll', scroll, { capture: true, passive: true });
  document.addEventListener('site-contents:open', open);
  document.addEventListener('astro:before-swap', beforeSwap);
  view.addEventListener('pageshow', pageShow);
  view.addEventListener('pagehide', persistNow);
  document.fonts?.ready.then(() => {
    if (!alive) return;
    fontsReady = true;
    if (!yielded) {
      pending = true;
      stableFrames = 0;
      schedule();
    }
  });
  owners.set(boundary, destroy);
  request();
  return destroy;
}

export function initSiteSidebarCurrentVisibility(document: Document): void {
  document.querySelectorAll<HTMLElement>('.docs-sidebar').forEach(initSidebarCurrentVisibility);
}
