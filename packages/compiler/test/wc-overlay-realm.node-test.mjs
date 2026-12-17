import assert from 'node:assert/strict';
import test from 'node:test';
import { OverlaySurface } from '@proto.ui/compiler/support/overlay';
import { ViewGeometry } from '@proto.ui/compiler/support/view-geometry';

function createListenerHub() {
  const map = new Map();
  return {
    addEventListener(type, fn, options) {
      const signal = options && typeof options === 'object' ? options.signal : undefined;
      if (signal?.aborted) return;
      let bucket = map.get(type);
      if (!bucket) map.set(type, (bucket = new Set()));
      const entry = { fn };
      bucket.add(entry);
      signal?.addEventListener('abort', () => bucket.delete(entry), { once: true });
    },
    dispatch(type, event) {
      const bucket = map.get(type);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        if (bucket.has(entry)) entry.fn(event);
      }
    },
    listenerCount(type) {
      return map.get(type)?.size ?? 0;
    },
  };
}

function adoptSubtree(node, doc) {
  node.ownerDocument = doc;
  for (const child of node.children) adoptSubtree(child, doc);
}

function makeRect(left, top, width, height) {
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

function createFakeRealm({ viewless = false } = {}) {
  const docHub = createListenerHub();
  const winHub = createListenerHub();
  const observers = [];
  const scheduled = [];
  const cancelled = [];
  const pending = new Map();
  let nextRafId = 1;
  let getComputedStyleCalls = 0;

  class RealmNode {
    nodeType = 1;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    parentNode = null;
    children = [];

    constructor(doc) {
      this.ownerDocument = doc;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode ?? null;
      }
      return false;
    }

    append(...nodes) {
      for (const child of nodes) {
        if (child.parentNode) {
          const idx = child.parentNode.children.indexOf(child);
          if (idx >= 0) child.parentNode.children.splice(idx, 1);
        }
        child.parentNode = this;
        this.children.push(child);
        adoptSubtree(child, this.ownerDocument);
      }
    }
  }

  class RealmHTMLElement extends RealmNode {
    hidden = false;
    disabled = false;
    shadowRoot = null;
    offsetParent = null;
    rect = makeRect(0, 0, 120, 60);
    #attrs = new Map();
    #inline = new Map();
    #defaultTabIndex;
    #tabIndex;

    constructor(doc, tagName) {
      super(doc);
      this.tagName = tagName.toUpperCase();
      this.#defaultTabIndex = this.tagName === 'BUTTON' ? 0 : -1;
      this.#tabIndex = this.#defaultTabIndex;
      const inline = this.#inline;
      this.style = {
        get position() {
          return inline.get('position') ?? '';
        },
        set position(value) {
          if (value) inline.set('position', value);
          else inline.delete('position');
        },
        get left() {
          return inline.get('left') ?? '';
        },
        set left(value) {
          if (value) inline.set('left', value);
          else inline.delete('left');
        },
        get top() {
          return inline.get('top') ?? '';
        },
        set top(value) {
          if (value) inline.set('top', value);
          else inline.delete('top');
        },
        get display() {
          return inline.get('display') ?? '';
        },
        set display(value) {
          if (value) inline.set('display', value);
          else inline.delete('display');
        },
        getPropertyValue: (name) => inline.get(name) ?? '',
        setProperty: (name, value) => {
          if (value) inline.set(name, value);
          else inline.delete(name);
        },
      };
    }

    get tabIndex() {
      return this.#tabIndex;
    }

    set tabIndex(value) {
      this.#tabIndex = value;
      this.#attrs.set('tabindex', String(value));
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    getAttribute(name) {
      return this.#attrs.get(name) ?? null;
    }

    removeAttribute(name) {
      this.#attrs.delete(name);
      if (name === 'tabindex') this.#tabIndex = this.#defaultTabIndex;
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }

    matches(selector) {
      if (selector === ':focus') return this.ownerDocument.activeElement === this;
      return this.disabled;
    }

    closest(selector) {
      if (selector.includes('[hidden]')) {
        let cur = this;
        while (cur) {
          if (cur.hidden) return cur;
          cur = cur.parentNode;
        }
      }
      return null;
    }

    querySelectorAll() {
      const out = [];
      const walk = (node) => {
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

  class RealmResizeObserver {
    observed = new Set();
    disconnected = false;
    #callback;

    constructor(callback) {
      this.#callback = callback;
      observers.push(this);
    }

    observe(target) {
      this.observed.add(target);
    }

    unobserve(target) {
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

  const win = viewless
    ? null
    : {
        Node: RealmNode,
        HTMLElement: RealmHTMLElement,
        ResizeObserver: RealmResizeObserver,
        getComputedStyle(el) {
          if (this !== win) throw new TypeError('Illegal invocation');
          getComputedStyleCalls += 1;
          return { visibility: el.hidden ? 'hidden' : 'visible' };
        },
        requestAnimationFrame(cb) {
          const id = nextRafId++;
          scheduled.push(id);
          pending.set(id, cb);
          return id;
        },
        cancelAnimationFrame(id) {
          cancelled.push(id);
          pending.delete(id);
        },
        addEventListener: winHub.addEventListener,
        dispatch: winHub.dispatch,
        listenerCount: winHub.listenerCount,
      };

  const doc = {
    nodeType: 9,
    activeElement: null,
    documentElement: { clientWidth: 800, clientHeight: 600 },
    body: null,
    defaultView: win,
    getElementById: () => null,
    createElement(tag) {
      return new RealmHTMLElement(doc, tag);
    },
    addEventListener: docHub.addEventListener,
    dispatch: docHub.dispatch,
    listenerCount: docHub.listenerCount,
  };
  doc.body = new RealmHTMLElement(doc, 'body');

  const pathOf = (node) => {
    const path = [];
    let cur = node;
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
      pending,
      flush() {
        const batch = [...pending.entries()];
        pending.clear();
        for (const [, cb] of batch) cb(16);
      },
    },
  };
}

function makeKeyEvent(key, shiftKey = false) {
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

function stubGlobal(t, name, value) {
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
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, name, prev);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installPoisonModuleGlobals(t) {
  class PoisonNode {}
  class PoisonHTMLElement extends PoisonNode {}
  stubGlobal(t, 'Node', PoisonNode);
  stubGlobal(t, 'HTMLElement', PoisonHTMLElement);
  stubGlobal(t, 'getComputedStyle', () => {
    throw new Error('module-realm getComputedStyle was called');
  });
  stubGlobal(
    t,
    'ResizeObserver',
    class {
      constructor() {
        throw new Error('module-realm ResizeObserver was called');
      }
    }
  );
}

test('compiler overlay and geometry support rebind cleanly when adopted across document realms', (t) => {
  installPoisonModuleGlobals(t);
  const first = createFakeRealm();
  const second = createFakeRealm();

  const opener = first.doc.createElement('button');
  const outside = second.doc.createElement('button');
  const anchor = first.doc.createElement('button');
  anchor.rect = makeRect(40, 100, 80, 40);
  const owner = first.doc.createElement('div');
  const root = first.doc.createElement('section');
  const btn1 = first.doc.createElement('button');
  const btn2 = first.doc.createElement('button');
  root.append(btn1, btn2);
  owner.append(root);
  first.doc.body.append(opener, anchor, owner);
  second.doc.body.append(outside);
  opener.focus();

  const ac = new AbortController();
  t.after(() => ac.abort());

  const reasons = [];
  const samples = [];
  let inputs = {
    open: true,
    shown: true,
    portal: true,
    scope: { trap: true, loop: true, entry: 'manual', restore: 'previous' },
    boundary: { closeOnEscape: true, closeOnOutsidePress: true },
    position: { placement: 'bottom', align: 'start', avoidCollisions: false },
  };

  const geometry = new ViewGeometry();
  geometry.attach(root, ac.signal);
  const surface = new OverlaySurface();
  surface.attach(
    geometry,
    root,
    owner,
    ac.signal,
    () => inputs,
    { anchor: () => [anchor] },
    (reason) => reasons.push(reason),
    (sample) => samples.push(sample)
  );
  surface.project();
  geometry.publish(1);
  geometry.commit(1);

  assert.equal(first.observers.length, 2);
  assert.equal(second.observers.length, 0);
  assert.equal(samples.at(-1)?.y, 140);

  first.doc.dispatch('scroll', {});
  assert.deepEqual(first.raf.scheduled, [1]);

  // Synchronous adoption into the second document keeps the same view epoch AbortSignal.
  second.doc.body.append(opener, anchor, owner);
  surface.project();
  anchor.rect = makeRect(40, 180, 80, 40);
  geometry.commit(1);

  assert.deepEqual(first.raf.cancelled, [1]);
  assert.equal(
    first.observers.every((obs) => obs.disconnected),
    true
  );
  assert.equal(first.doc.listenerCount('keydown'), 0);
  assert.equal(first.doc.listenerCount('scroll'), 0);
  assert.equal(first.win.listenerCount('resize'), 0);

  assert.equal(second.observers.length, 2);
  assert.equal(second.observers[0].observed.has(root), true);
  assert.equal(second.observers[1].observed.has(anchor), true);
  assert.equal(samples.at(-1)?.y, 220);

  // Old document Escape is ignored; inside press in the adopted document stays open.
  first.doc.dispatch('keydown', makeKeyEvent('Escape'));
  second.doc.dispatch('pointerdown', { composedPath: () => second.pathOf(btn1) });
  second.doc.dispatch('pointerup', { composedPath: () => second.pathOf(btn1) });
  assert.deepEqual(reasons, []);

  // Tab focus cycling resolves adopted elements and uses the adopted realm's getComputedStyle.
  btn2.focus();
  const tab = makeKeyEvent('Tab');
  second.doc.dispatch('keydown', tab);
  assert.equal(tab.defaultPrevented, true);
  assert.equal(second.doc.activeElement, btn1);
  assert.ok(second.getComputedStyleCalls > 0);

  // Outside press and Escape in the adopted document dismiss normally, and close restores opener.
  second.doc.dispatch('pointerdown', { composedPath: () => second.pathOf(outside) });
  second.doc.dispatch('pointerup', { composedPath: () => second.pathOf(outside) });
  second.doc.dispatch('keydown', makeKeyEvent('Escape'));
  assert.deepEqual(reasons, ['outside.press', 'escape']);

  inputs = { ...inputs, open: false, shown: false };
  surface.project();
  assert.equal(second.doc.activeElement, opener);
  assert.equal(root.getAttribute('tabindex'), null);
  assert.equal(root.style.left, '');

  ac.abort();
  assert.equal(
    second.observers.every((obs) => obs.disconnected),
    true
  );
  assert.equal(second.doc.listenerCount('keydown'), 0);
  assert.equal(second.win.listenerCount('resize'), 0);
});

test('compiler overlay and geometry support tolerate a viewless document', (t) => {
  stubGlobal(t, 'ResizeObserver', undefined);
  stubGlobal(t, 'requestAnimationFrame', undefined);
  stubGlobal(t, 'cancelAnimationFrame', undefined);

  const realm = createFakeRealm({ viewless: true });
  const { doc } = realm;
  const owner = doc.createElement('div');
  const root = doc.createElement('section');
  const anchor = doc.createElement('button');
  anchor.rect = makeRect(20, 30, 50, 20);
  owner.append(root);
  doc.body.append(anchor, owner);

  const ac = new AbortController();
  t.after(() => ac.abort());

  const reasons = [];
  const samples = [];
  const inputs = {
    open: true,
    shown: true,
    portal: false,
    scope: { entry: 'manual', restore: 'none' },
    boundary: { closeOnEscape: true },
    position: { placement: 'bottom', align: 'start', avoidCollisions: false },
  };

  const geometry = new ViewGeometry();
  geometry.attach(root, ac.signal);
  const surface = new OverlaySurface();
  surface.attach(
    geometry,
    root,
    owner,
    ac.signal,
    () => inputs,
    { anchor: () => [anchor] },
    (reason) => reasons.push(reason),
    (sample) => samples.push(sample)
  );
  geometry.publish(1);
  geometry.commit(1);

  assert.equal(samples.length, 1);
  assert.equal(samples[0].y, 50);

  anchor.rect = makeRect(20, 70, 50, 20);
  doc.dispatch('scroll', {});
  assert.equal(samples.at(-1)?.y, 90);

  doc.dispatch('keydown', makeKeyEvent('Escape'));
  assert.deepEqual(reasons, ['escape']);

  surface.close();
  ac.abort();
  assert.equal(doc.listenerCount('keydown'), 0);
  assert.equal(doc.listenerCount('scroll'), 0);
});
