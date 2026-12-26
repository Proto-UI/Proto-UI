// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { ViewGeometry, type PositionSample } from '@proto.ui/module-positioning/web';
import { OverlaySurface, type DismissReason, type OverlayLayerInputs } from '../src/web';

type EventListenerFn = (event: unknown) => void;
interface ListenerEntry {
  readonly fn: EventListenerFn;
}
interface ListenerOptions {
  readonly signal?: AbortSignal;
  readonly capture?: boolean;
}
interface FakeRect {
  x: number;
  y: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
interface FakeStyle {
  position: string;
  left: string;
  top: string;
  display: string;
  getPropertyValue(name: string): string;
  setProperty(name: string, value: string): void;
}
interface FakeObserverInstance {
  readonly observed: Set<object>;
  disconnected: boolean;
  trigger(): void;
}
interface FakeWindow {
  readonly Node: new (doc: FakeDocument) => unknown;
  readonly HTMLElement: new (doc: FakeDocument, tagName: string) => FakeElement;
  readonly ResizeObserver: new (callback: () => void) => {
    observe(target: object): void;
    unobserve(target: object): void;
    disconnect(): void;
  };
  getComputedStyle(el: FakeElement): { readonly visibility: string };
  requestAnimationFrame(cb: (time: number) => void): number;
  cancelAnimationFrame(id: number): void;
  addEventListener(type: string, fn: EventListenerFn, options?: ListenerOptions): void;
  dispatch(type: string, event: unknown): void;
  listenerCount(type: string): number;
}
interface FakeDocument {
  readonly nodeType: 9;
  activeElement: FakeElement | null;
  readonly documentElement: { readonly clientWidth: number; readonly clientHeight: number };
  body: FakeElement;
  readonly defaultView: FakeWindow | null;
  getElementById(id: string): FakeElement | null;
  createElement(tag: string): FakeElement;
  addEventListener(type: string, fn: EventListenerFn, options?: ListenerOptions): void;
  dispatch(type: string, event: unknown): void;
  listenerCount(type: string): number;
}
interface FakeElement {
  readonly nodeType: 1;
  readonly namespaceURI: string;
  readonly tagName: string;
  ownerDocument: FakeDocument;
  parentNode: FakeElement | null;
  readonly children: FakeElement[];
  hidden: boolean;
  disabled: boolean;
  readonly shadowRoot: null;
  readonly offsetParent: null;
  rect: FakeRect;
  readonly style: FakeStyle;
  tabIndex: number;
  readonly isConnected: boolean;
  contains(other: unknown): boolean;
  append(...nodes: FakeElement[]): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  focus(): void;
  matches(selector: string): boolean;
  closest(selector: string): FakeElement | null;
  querySelectorAll(): FakeElement[];
  getBoundingClientRect(): FakeRect;
  getClientRects(): FakeRect[];
}

function createListenerHub() {
  const map = new Map<string, Set<ListenerEntry>>();
  return {
    addEventListener(type: string, fn: EventListenerFn, options?: ListenerOptions) {
      const signal = options?.signal;
      if (signal?.aborted) return;
      let existing = map.get(type);
      if (!existing) map.set(type, (existing = new Set()));
      const bucket = existing;
      const entry: ListenerEntry = { fn };
      bucket.add(entry);
      signal?.addEventListener(
        'abort',
        () => {
          bucket.delete(entry);
        },
        { once: true }
      );
    },
    dispatch(type: string, event: unknown) {
      const bucket = map.get(type);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        if (bucket.has(entry)) entry.fn(event);
      }
    },
    listenerCount(type: string) {
      return map.get(type)?.size ?? 0;
    },
  };
}

function adoptSubtree(node: FakeElement, doc: FakeDocument) {
  node.ownerDocument = doc;
  for (const child of node.children) adoptSubtree(child, doc);
}

function makeRect(left: number, top: number, width: number, height: number): FakeRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

function createFakeRealm(options: { readonly viewless?: boolean } = {}) {
  const docHub = createListenerHub();
  const winHub = createListenerHub();
  const observers: FakeObserverInstance[] = [];
  const scheduled: number[] = [];
  const cancelled: number[] = [];
  const pendingRaf = new Map<number, (time: number) => void>();
  let nextRafId = 1;
  let getComputedStyleCalls = 0;

  class RealmNode {
    readonly nodeType = 1 as const;
    readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
    ownerDocument: FakeDocument;
    parentNode: FakeElement | null = null;
    readonly children: FakeElement[] = [];

    constructor(doc: FakeDocument) {
      this.ownerDocument = doc;
    }

    contains(other: unknown): boolean {
      let cur = other as FakeElement | null;
      while (cur) {
        if (cur === (this as unknown as FakeElement)) return true;
        cur = cur.parentNode ?? null;
      }
      return false;
    }

    append(...nodes: FakeElement[]) {
      for (const child of nodes) {
        if (child.parentNode) {
          const idx = child.parentNode.children.indexOf(child);
          if (idx >= 0) child.parentNode.children.splice(idx, 1);
        }
        child.parentNode = this as unknown as FakeElement;
        this.children.push(child);
        adoptSubtree(child, this.ownerDocument);
      }
    }
  }

  class RealmHTMLElement extends RealmNode implements FakeElement {
    readonly tagName: string;
    hidden = false;
    disabled = false;
    readonly shadowRoot = null;
    readonly offsetParent = null;
    rect = makeRect(0, 0, 120, 60);
    readonly #attrs = new Map<string, string>();
    readonly #inline = new Map<string, string>();
    readonly #defaultTabIndex: number;
    #tabIndex: number;
    readonly style: FakeStyle;

    constructor(doc: FakeDocument, tagName: string) {
      super(doc);
      this.tagName = tagName.toUpperCase();
      this.#defaultTabIndex = this.tagName === 'BUTTON' ? 0 : -1;
      this.#tabIndex = this.#defaultTabIndex;
      const inline = this.#inline;
      this.style = {
        get position() {
          return inline.get('position') ?? '';
        },
        set position(value: string) {
          if (value) inline.set('position', value);
          else inline.delete('position');
        },
        get left() {
          return inline.get('left') ?? '';
        },
        set left(value: string) {
          if (value) inline.set('left', value);
          else inline.delete('left');
        },
        get top() {
          return inline.get('top') ?? '';
        },
        set top(value: string) {
          if (value) inline.set('top', value);
          else inline.delete('top');
        },
        get display() {
          return inline.get('display') ?? '';
        },
        set display(value: string) {
          if (value) inline.set('display', value);
          else inline.delete('display');
        },
        getPropertyValue(name: string) {
          return inline.get(name) ?? '';
        },
        setProperty(name: string, value: string) {
          if (value) inline.set(name, value);
          else inline.delete(name);
        },
      };
    }

    get tabIndex() {
      return this.#tabIndex;
    }

    set tabIndex(value: number) {
      this.#tabIndex = value;
      this.#attrs.set('tabindex', String(value));
    }

    get isConnected() {
      let cur: FakeElement | null = this;
      while (cur) {
        if (cur === this.ownerDocument.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    getAttribute(name: string) {
      return this.#attrs.get(name) ?? null;
    }

    removeAttribute(name: string) {
      this.#attrs.delete(name);
      if (name === 'tabindex') this.#tabIndex = this.#defaultTabIndex;
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }

    matches(selector: string): boolean {
      if (selector === ':focus') return this.ownerDocument.activeElement === this;
      return this.disabled;
    }

    closest(selector: string): FakeElement | null {
      if (selector.includes('[hidden]')) {
        let cur: FakeElement | null = this;
        while (cur) {
          if (cur.hidden) return cur;
          cur = cur.parentNode;
        }
      }
      return null;
    }

    querySelectorAll() {
      const out: FakeElement[] = [];
      const walk = (node: FakeElement) => {
        for (const child of node.children) {
          if (child.tagName === 'BUTTON' || child.getAttribute('tabindex') !== null)
            out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }

    getBoundingClientRect() {
      return { ...this.rect };
    }

    getClientRects() {
      return this.hidden ? [] : [{ ...this.rect }];
    }
  }

  class RealmResizeObserver implements FakeObserverInstance {
    readonly observed = new Set<object>();
    disconnected = false;
    readonly #callback: () => void;

    constructor(callback: () => void) {
      this.#callback = callback;
      observers.push(this);
    }

    observe(target: object) {
      this.observed.add(target);
    }

    unobserve(target: object) {
      this.observed.delete(target);
    }

    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }

    trigger() {
      if (!this.disconnected) this.#callback();
    }
  }

  const win: FakeWindow | null = options.viewless
    ? null
    : {
        Node: RealmNode,
        HTMLElement: RealmHTMLElement,
        ResizeObserver: RealmResizeObserver,
        getComputedStyle(el: FakeElement) {
          if (this !== win) throw new TypeError('Illegal invocation');
          getComputedStyleCalls += 1;
          return { visibility: el.hidden ? 'hidden' : 'visible' };
        },
        requestAnimationFrame(cb: (time: number) => void) {
          const id = nextRafId++;
          scheduled.push(id);
          pendingRaf.set(id, cb);
          return id;
        },
        cancelAnimationFrame(id: number) {
          cancelled.push(id);
          pendingRaf.delete(id);
        },
        addEventListener: winHub.addEventListener,
        dispatch: winHub.dispatch,
        listenerCount: winHub.listenerCount,
      };

  const doc: FakeDocument = {
    nodeType: 9,
    activeElement: null,
    documentElement: { clientWidth: 800, clientHeight: 600 },
    body: null as unknown as FakeElement,
    defaultView: win,
    getElementById: () => null,
    createElement(tag: string) {
      return new RealmHTMLElement(doc, tag);
    },
    addEventListener: docHub.addEventListener,
    dispatch: docHub.dispatch,
    listenerCount: docHub.listenerCount,
  };
  doc.body = new RealmHTMLElement(doc, 'body');

  const pathOf = (node: FakeElement): unknown[] => {
    const path: unknown[] = [];
    let cur: FakeElement | null = node;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    path.push(node.ownerDocument);
    if (node.ownerDocument.defaultView) path.push(node.ownerDocument.defaultView);
    return path;
  };

  return {
    doc,
    win,
    observers,
    pathOf,
    get getComputedStyleCalls() {
      return getComputedStyleCalls;
    },
    raf: {
      scheduled,
      cancelled,
      pending: pendingRaf,
      flush() {
        const batch = [...pendingRaf.entries()];
        pendingRaf.clear();
        for (const [, cb] of batch) cb(16);
      },
    },
  };
}

function makeKeyEvent(key: string, shiftKey = false) {
  return {
    key,
    shiftKey,
    isComposing: false,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

describe('OverlaySurface and ViewGeometry cross-document realm and adoption', () => {
  const restorers: Array<() => void> = [];

  function stubGlobal(name: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    if (value === undefined) {
      Reflect.deleteProperty(globalThis, name);
    } else {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value,
      });
    }
    restorers.push(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function installPoisonModuleGlobals() {
    class PoisonNode {}
    class PoisonHTMLElement extends PoisonNode {}
    stubGlobal('Node', PoisonNode);
    stubGlobal('HTMLElement', PoisonHTMLElement);
    stubGlobal('getComputedStyle', () => {
      throw new Error('module-realm getComputedStyle was called');
    });
    stubGlobal(
      'ResizeObserver',
      class {
        constructor() {
          throw new Error('module-realm ResizeObserver was called');
        }
      }
    );
  }

  afterEach(() => {
    while (restorers.length > 0) restorers.pop()!();
  });

  it('uses the owning document realm for containment, activeElement, Tab focus, getComputedStyle, and ResizeObserver', () => {
    installPoisonModuleGlobals();
    const realm = createFakeRealm();
    const { doc } = realm;
    const opener = doc.createElement('button');
    const outside = doc.createElement('button');
    const anchor = doc.createElement('button');
    anchor.rect = makeRect(40, 100, 80, 40);
    const owner = doc.createElement('div');
    const root = doc.createElement('section');
    const btn1 = doc.createElement('button');
    const btn2 = doc.createElement('button');
    root.append(btn1, btn2);
    owner.append(root);
    doc.body.append(opener, outside, anchor, owner);
    opener.focus();

    const ac = new AbortController();
    restorers.push(() => ac.abort());

    const reasons: DismissReason[] = [];
    const samples: PositionSample[] = [];
    let inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: false,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'previous' },
      boundary: { closeOnEscape: true, closeOnOutsidePress: true, closeOnFocusOutside: true },
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
    };

    const geometry = new ViewGeometry();
    geometry.attach(root as unknown as HTMLElement, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root as unknown as HTMLElement,
      owner as unknown as HTMLElement,
      ac.signal,
      () => inputs,
      { anchor: () => [anchor as unknown as HTMLElement] },
      (reason) => reasons.push(reason),
      (sample) => samples.push(sample)
    );
    geometry.publish(1);
    geometry.commit(1);

    expect(realm.observers).toHaveLength(2);
    expect(realm.observers[0]!.observed.has(root)).toBe(true);
    expect(realm.observers[1]!.observed.has(anchor)).toBe(true);
    expect(samples).toHaveLength(1);
    expect(samples[0]!.x).toBe(40);
    expect(samples[0]!.y).toBe(140);

    // Inside pointerdown and focusin on foreign-realm nodes must not dismiss the overlay.
    doc.dispatch('pointerdown', { composedPath: () => realm.pathOf(btn1) });
    doc.dispatch('pointerup', { composedPath: () => realm.pathOf(btn1) });
    btn1.focus();
    doc.dispatch('focusin', { target: btn1, composedPath: () => realm.pathOf(btn1) });
    expect(reasons).toEqual([]);
    expect(doc.activeElement).toBe(btn1);

    // Tab navigation must recognize foreign activeElement and use realm getComputedStyle.
    const tabFromFirst = makeKeyEvent('Tab');
    doc.dispatch('keydown', tabFromFirst);
    expect(tabFromFirst.defaultPrevented).toBe(false);
    expect(realm.getComputedStyleCalls).toBeGreaterThan(0);

    btn2.focus();
    const tabFromLast = makeKeyEvent('Tab');
    doc.dispatch('keydown', tabFromLast);
    expect(tabFromLast.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(btn1);

    // Outside press in the foreign document still dismisses.
    doc.dispatch('pointerdown', { composedPath: () => realm.pathOf(outside) });
    doc.dispatch('pointerup', { composedPath: () => realm.pathOf(outside) });
    expect(reasons).toEqual(['outside.press']);

    // Closing restores focus to the foreign-realm opener captured before open.
    inputs = { ...inputs, open: false, shown: false };
    surface.close();
    expect(doc.activeElement).toBe(opener);
  });

  it('rebinds LayerStack, ResizeObserver, scroll rAF, and resize listeners when adopted into another document', () => {
    installPoisonModuleGlobals();
    const first = createFakeRealm();
    const second = createFakeRealm();

    const opener = first.doc.createElement('button');
    const anchor = first.doc.createElement('button');
    anchor.rect = makeRect(40, 100, 80, 40);
    const owner = first.doc.createElement('div');
    const root = first.doc.createElement('section');
    const btn1 = first.doc.createElement('button');
    const btn2 = first.doc.createElement('button');
    root.append(btn1, btn2);
    owner.append(root);
    first.doc.body.append(opener, anchor, owner);
    opener.focus();

    const ac = new AbortController();
    restorers.push(() => ac.abort());

    const reasons: DismissReason[] = [];
    const samples: PositionSample[] = [];
    let inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: true,
      scope: { trap: true, loop: true, entry: 'manual', restore: 'previous' },
      boundary: { closeOnEscape: true, closeOnOutsidePress: true },
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
    };

    const geometry = new ViewGeometry();
    geometry.attach(root as unknown as HTMLElement, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root as unknown as HTMLElement,
      owner as unknown as HTMLElement,
      ac.signal,
      () => inputs,
      { anchor: () => [anchor as unknown as HTMLElement] },
      (reason) => reasons.push(reason),
      (sample) => samples.push(sample)
    );
    surface.project();
    geometry.publish(1);
    geometry.commit(1);

    expect(root.parentNode).toBe(first.doc.body);
    expect(first.observers).toHaveLength(2);
    expect(second.observers).toHaveLength(0);
    expect(first.doc.listenerCount('keydown')).toBe(1);
    expect(first.doc.listenerCount('scroll')).toBe(1);
    expect(first.win!.listenerCount('resize')).toBe(1);
    expect(samples.at(-1)?.y).toBe(140);

    // Queue a scroll rAF in the original realm before adoption.
    first.doc.dispatch('scroll', {});
    expect(first.raf.scheduled).toEqual([1]);
    expect(first.raf.pending.size).toBe(1);

    // Adopt owner, opener, and anchor into the second document while keeping the same view signal.
    second.doc.body.append(opener, anchor, owner);
    surface.project();
    expect(root.parentNode).toBe(second.doc.body);
    expect(root.ownerDocument).toBe(second.doc);
    anchor.rect = makeRect(40, 180, 80, 40);
    geometry.commit(1);

    // Original document and window listeners, observers, and pending rAF are completely retired.
    expect(first.raf.cancelled).toEqual([1]);
    expect(first.raf.pending.size).toBe(0);
    expect(first.observers.every((obs) => obs.disconnected)).toBe(true);
    expect(first.doc.listenerCount('keydown')).toBe(0);
    expect(first.doc.listenerCount('pointerdown')).toBe(0);
    expect(first.doc.listenerCount('focusin')).toBe(0);
    expect(first.doc.listenerCount('scroll')).toBe(0);
    expect(first.win!.listenerCount('resize')).toBe(0);
    expect(first.win!.listenerCount('blur')).toBe(0);

    // Second document and window now own the live overlay layer and both ResizeObservers.
    expect(second.observers).toHaveLength(2);
    expect(second.observers[0]!.disconnected).toBe(false);
    expect(second.observers[0]!.observed.has(root)).toBe(true);
    expect(second.observers[1]!.disconnected).toBe(false);
    expect(second.observers[1]!.observed.has(anchor)).toBe(true);
    expect(second.doc.listenerCount('keydown')).toBe(1);
    expect(second.doc.listenerCount('scroll')).toBe(1);
    expect(second.win!.listenerCount('resize')).toBe(1);
    expect(samples.at(-1)?.y).toBe(220);

    // Escape in the old document does nothing; adopted buttons work inside the new document.
    first.doc.dispatch('keydown', makeKeyEvent('Escape'));
    expect(reasons).toEqual([]);

    second.doc.dispatch('pointerdown', { composedPath: () => second.pathOf(btn1) });
    second.doc.dispatch('pointerup', { composedPath: () => second.pathOf(btn1) });
    expect(reasons).toEqual([]);

    btn2.focus();
    const wrapTab = makeKeyEvent('Tab');
    second.doc.dispatch('keydown', wrapTab);
    expect(wrapTab.defaultPrevented).toBe(true);
    expect(second.doc.activeElement).toBe(btn1);

    // Scroll rAF and ResizeObserver updates run in the adopted realm.
    anchor.rect = makeRect(40, 240, 80, 40);
    second.doc.dispatch('scroll', {});
    expect(first.raf.scheduled).toEqual([1]);
    expect(second.raf.scheduled).toEqual([1]);
    second.raf.flush();
    expect(samples.at(-1)?.y).toBe(280);

    anchor.rect = makeRect(40, 260, 80, 40);
    second.observers[1]!.trigger();
    expect(samples.at(-1)?.y).toBe(300);

    const escapeInSecond = makeKeyEvent('Escape');
    second.doc.dispatch('keydown', escapeInSecond);
    expect(escapeInSecond.defaultPrevented).toBe(true);
    expect(reasons).toEqual(['escape']);

    // Closing restores focus to the adopted opener and clears managed tabindex/styles.
    inputs = { ...inputs, open: false, shown: false };
    surface.project();
    expect(second.doc.activeElement).toBe(opener);
    expect(root.getAttribute('tabindex')).toBeNull();
    expect(root.style.left).toBe('');

    ac.abort();
    expect(second.observers.every((obs) => obs.disconnected)).toBe(true);
    expect(second.doc.listenerCount('keydown')).toBe(0);
    expect(second.win!.listenerCount('resize')).toBe(0);
  });

  it('retires the old document while an adopted portal is hidden and resumes without reentry', () => {
    installPoisonModuleGlobals();
    const first = createFakeRealm();
    const second = createFakeRealm();
    const opener = first.doc.createElement('button');
    const owner = first.doc.createElement('div');
    const root = first.doc.createElement('section');
    const item = first.doc.createElement('button');
    const outside = second.doc.createElement('button');
    root.append(item);
    owner.append(root);
    first.doc.body.append(opener, owner);
    second.doc.body.append(outside);
    opener.focus();

    const ac = new AbortController();
    restorers.push(() => ac.abort());
    const reasons: DismissReason[] = [];
    const inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: true,
      scope: { entry: 'first', restore: 'previous' },
      boundary: { closeOnEscape: true },
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
    };
    const geometry = new ViewGeometry();
    geometry.attach(root as unknown as HTMLElement, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root as unknown as HTMLElement,
      owner as unknown as HTMLElement,
      ac.signal,
      () => inputs,
      { anchor: () => [opener as unknown as HTMLElement] },
      (reason) => reasons.push(reason)
    );
    geometry.publish(1);
    geometry.commit(1);
    expect(first.doc.activeElement).toBe(item);
    first.doc.dispatch('scroll', {});

    second.doc.body.append(opener, owner);
    outside.focus();
    inputs.shown = false;
    surface.project();
    const oldEscape = makeKeyEvent('Escape');
    first.doc.dispatch('keydown', oldEscape);
    expect(oldEscape.defaultPrevented).toBe(false);
    geometry.commit(1);
    expect(geometry.current()?.measurable).toBe(false);
    expect(first.doc.listenerCount('keydown')).toBe(0);
    expect(first.doc.listenerCount('scroll')).toBe(0);
    expect(first.win!.listenerCount('resize')).toBe(0);
    expect(first.raf.pending.size).toBe(0);
    expect(second.doc.listenerCount('keydown')).toBe(0);
    expect(reasons).toEqual([]);

    inputs.shown = true;
    surface.project();
    second.observers[0]!.trigger();
    expect(geometry.current()?.measurable).toBe(true);
    expect(second.doc.activeElement).toBe(outside);
    second.doc.dispatch('keydown', makeKeyEvent('Escape'));
    expect(reasons).toEqual(['escape']);
    surface.close();
    expect(second.doc.activeElement).toBe(opener);
  });

  it('binds directly to the adopted document when attached closed and opened after adoption', () => {
    installPoisonModuleGlobals();
    const first = createFakeRealm();
    const second = createFakeRealm();

    const owner = first.doc.createElement('div');
    const root = first.doc.createElement('section');
    owner.append(root);
    first.doc.body.append(owner);

    const ac = new AbortController();
    restorers.push(() => ac.abort());

    const reasons: DismissReason[] = [];
    let inputs: OverlayLayerInputs = {
      open: false,
      shown: false,
      portal: true,
      boundary: { closeOnEscape: true },
    };

    const geometry = new ViewGeometry();
    geometry.attach(root as unknown as HTMLElement, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root as unknown as HTMLElement,
      owner as unknown as HTMLElement,
      ac.signal,
      () => inputs,
      {},
      (reason) => reasons.push(reason)
    );

    second.doc.body.append(owner);
    inputs = { ...inputs, open: true, shown: true };
    surface.project();
    geometry.publish(1);
    geometry.commit(1);

    expect(first.doc.listenerCount('keydown')).toBe(0);
    expect(second.doc.listenerCount('keydown')).toBe(1);
    second.doc.dispatch('keydown', makeKeyEvent('Escape'));
    expect(reasons).toEqual(['escape']);
  });

  it('tolerates a viewless document without throwing on open, scroll, or close', () => {
    stubGlobal('ResizeObserver', undefined);
    stubGlobal('requestAnimationFrame', undefined);
    stubGlobal('cancelAnimationFrame', undefined);
    const realm = createFakeRealm({ viewless: true });
    const { doc } = realm;
    const owner = doc.createElement('div');
    const root = doc.createElement('section');
    const anchor = doc.createElement('button');
    anchor.rect = makeRect(20, 30, 50, 20);
    owner.append(root);
    doc.body.append(anchor, owner);

    const ac = new AbortController();
    restorers.push(() => ac.abort());

    const reasons: DismissReason[] = [];
    const samples: PositionSample[] = [];
    const inputs: OverlayLayerInputs = {
      open: true,
      shown: true,
      portal: false,
      scope: { entry: 'manual', restore: 'none' },
      boundary: { closeOnEscape: true },
      position: { placement: 'bottom', align: 'start', avoidCollisions: false },
    };

    const geometry = new ViewGeometry();
    geometry.attach(root as unknown as HTMLElement, ac.signal);
    const surface = new OverlaySurface();
    surface.attach(
      geometry,
      root as unknown as HTMLElement,
      owner as unknown as HTMLElement,
      ac.signal,
      () => inputs,
      { anchor: () => [anchor as unknown as HTMLElement] },
      (reason) => reasons.push(reason),
      (sample) => samples.push(sample)
    );
    geometry.publish(1);
    geometry.commit(1);

    expect(samples).toHaveLength(1);
    expect(samples[0]!.y).toBe(50);

    anchor.rect = makeRect(20, 70, 50, 20);
    doc.dispatch('scroll', {});
    expect(samples.at(-1)?.y).toBe(90);

    doc.dispatch('keydown', makeKeyEvent('Escape'));
    expect(reasons).toEqual(['escape']);

    surface.close();
    ac.abort();
    expect(doc.listenerCount('keydown')).toBe(0);
    expect(doc.listenerCount('scroll')).toBe(0);
  });
});
