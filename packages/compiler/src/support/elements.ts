/** Web Components runtime helpers. */
import {
  HOST_DISPLAY_CLASS,
  HOST_DISPLAY_RULE,
  isDisplayUtilityClass,
} from '@proto.ui/module-feedback/web/host-display';

const HOST_DISPLAY_STYLE = 'proto-ui-compiled-host-display';
type Fn = () => void;
type Attach = (root: HTMLElement, signal: AbortSignal) => void;
type Handlers = Partial<
  Record<'start' | 'end' | 'cancel' | 'commit', readonly ((e: Event) => void)[]>
>;
type Receive<T> = (read: () => T, unsub?: Fn) => void;
type Ctx<T> = ElementContext<T>;

export function bindViewEpoch(attach?: Attach, cleanup?: Fn) {
  let current: Element | null = null,
    requested: Element | null = null;
  let controller: AbortController | undefined,
    changing = false;
  return (root: Element | null) => {
    // Abort listeners and cleanup can synchronously replace the requested root.
    // Finish retiring the live view before acquiring its successor.
    requested = root;
    if (changing || current === root) return;
    changing = true;
    try {
      while (current !== requested) {
        if (current) {
          current = null;
          controller?.abort();
          controller = undefined;
          cleanup?.();
          continue;
        }
        const next = requested!;
        if (attach) {
          controller = new AbortController();
          try {
            attach(next as HTMLElement, controller.signal);
          } catch (error) {
            controller.abort();
            controller = undefined;
            throw error;
          }
        }
        current = next;
      }
    } finally {
      requested = current;
      changing = false;
    }
  };
}
/**
 * View epoch for a host ref that can detach and reattach within one instance (React).
 * StrictMode replays a detach and reattaches the same root synchronously; a hidden
 * Activity or Suspense stays detached. A detach suspends listeners at once and ends
 * the epoch, running cleanup, only if the root is still detached at the next microtask,
 * so a failing cleanup throws from that microtask. `view` is the ref; instance end calls
 * the binder, which ends a live or pending epoch synchronously.
 */
export function bindReattachableViewEpoch(attach?: Attach, cleanup?: Fn) {
  let root: Element | null = null,
    epoch: AbortSignal | undefined;
  let live: AbortController | undefined,
    armed = false;
  const open = (el: Element) => {
    const own = (live = new AbortController());
    epoch!.addEventListener('abort', () => own.abort(), { once: true, signal: own.signal });
    try {
      attach!(el as HTMLElement, own.signal);
    } catch (error) {
      own.abort();
      live = undefined;
      throw error;
    }
  };
  const bind = bindViewEpoch(
    attach &&
      ((el, signal) => {
        epoch = signal;
        open(el);
      }),
    cleanup
  );
  const end = (next: Element | null) => {
    armed = false;
    root = null;
    bind(next);
    root = next;
  };
  const view = (el: Element | null) => {
    if (el === null) {
      if (root && !armed) {
        armed = true;
        live?.abort();
        live = undefined;
        queueMicrotask(() => {
          if (armed) end(null);
        });
      }
      return;
    }
    if (armed && el === root) {
      // A failed reattach stays armed, so the pending settle ends the epoch.
      if (attach) open(el);
      armed = false;
      return;
    }
    end(el);
  };
  return Object.assign(end, { view });
}
// A property set or installed before upgrade shadows the generated accessor. Replay it.
export function upgradeProperties(host: object, names: readonly string[]) {
  for (const name of names) {
    const desc = Object.getOwnPropertyDescriptor(host, name);
    if (!desc?.configurable) continue;
    const value = 'value' in desc ? desc.value : (host as Record<string, unknown>)[name];
    if (!Reflect.deleteProperty(host, name)) continue;
    (host as Record<string, unknown>)[name] = value;
  }
}

export function pointerFacts(e: PointerEvent) {
  let pt: 'mouse' | 'touch' | 'pen' | 'unknown' = 'unknown',
    pb: 'none' | 'active' | 'unknown' = 'unknown';
  try {
    const t = e.pointerType;
    if (t === 'mouse' || t === 'touch' || t === 'pen') pt = t;
  } catch {}
  try {
    const b = e.buttons;
    if (Number.isInteger(b) && b >= 0) pb = b ? 'active' : 'none';
  } catch {}
  return { pointerType: pt, pointerButtons: pb };
}
export const keyFacts = ({
  key,
  code,
  repeat,
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
}: KeyboardEvent) => ({ key, code, repeat, altKey, ctrlKey, metaKey, shiftKey });

export function pressCommitFacts(e: Event) {
  const k = e as KeyboardEvent & MouseEvent;
  return {
    key: typeof k.key === 'string' ? k.key : '',
    altKey: Boolean(k.altKey),
    ctrlKey: Boolean(k.ctrlKey),
    metaKey: Boolean(k.metaKey),
    shiftKey: Boolean(k.shiftKey),
  };
}

/**
 * A component publishes its events as CustomEvents, which bubble and may carry the name of a DOM
 * event. An input listener acts on the DOM event only, so a component does not take its own
 * event, or one from a component in its content, as input. `element.click()` is a DOM event.
 */
export const isDomEvent = (e: Event) => !('initCustomEvent' in e);

export function bindPress(el: HTMLElement, sig: AbortSignal, hs: Handlers, ok = () => true) {
  let id: number | string | undefined, rel: AbortController | undefined, kc: unknown;
  const hit = (e: Event) => e.composedPath().includes(el);
  const key = (k: string) => k === ' ' || k === 'Enter';
  const on = (t: EventTarget, ev: string, fn: (e: any) => void, s = sig, capture = false) =>
    t.addEventListener(ev, fn, { signal: s, capture });
  const emit = (p: keyof Handlers, e: Event) =>
    hs[p]?.forEach((f) => {
      if (!sig.aborted)
        try {
          f(e);
        } catch (err) {
          reportError(err);
        }
    });
  const end = (e: Event, yes = false) => {
    if (id !== undefined) {
      id = undefined;
      rel?.abort();
      emit('end', e);
      emit(yes && ok() ? 'commit' : 'cancel', e);
    }
  };
  // Resolve the window per gesture: an adopted element keeps its view and listeners
  // while its ownerDocument changes to the current document realm.
  const arm = (k: number | string) => {
    id = k;
    rel = new AbortController();
    const win = el.ownerDocument.defaultView;
    if (win) on(win, 'blur', end, rel.signal);
  };
  const sub = (ev: string, fn: (e: any) => void, both = true) => {
    const s = rel!.signal;
    on(el, ev, fn, s);
    const win = el.ownerDocument.defaultView;
    both && win && on(win, ev, (v) => !hit(v) && fn(v), s, true);
  };
  sig.addEventListener('abort', () => rel?.abort(), { once: true });
  on(el, 'pointerdown', (e) => {
    if (id !== undefined || e.button || !e.isPrimary || !ok()) return;
    arm(e.pointerId);
    const lost = (v: any) => id === v.pointerId && end(v);
    sub(
      'pointerup',
      (v) =>
        id === v.pointerId &&
        end(
          v,
          hit(v) &&
            (!(v.isTrusted && el.hasPointerCapture(v.pointerId)) ||
              el.contains((el.getRootNode() as Document).elementFromPoint(v.clientX, v.clientY)))
        )
    );
    sub('pointercancel', lost);
    sub('lostpointercapture', lost, false);
    emit('start', e);
  });
  on(el, 'keydown', (e) => {
    if (e.key === 'Escape') return end(e);
    if (id !== undefined || e.repeat || !key(e.key) || !ok()) return;
    arm(e.key);
    sub('keyup', (v) => id === v.key && end(v, hit(v)));
    sub('focusout', (v) => !el.contains(v.relatedTarget) && end(v), false);
    emit('start', e);
  });
  if (hs.commit) {
    const mark = (e: any) => {
      if (e.isTrusted && key(e.key)) {
        kc = e;
        setTimeout(() => kc === e && (kc = 0), 0);
      }
    };
    on(el, 'keydown', mark);
    on(el, 'keyup', mark);
    on(
      el,
      'click',
      (e) => isDomEvent(e) && !e.detail && !(e.isTrusted && kc) && ok() && emit('commit', e)
    );
  }
}

const composed = /* @__PURE__ */ new WeakSet<Element>();
export class UnregisteredChildError extends Error {
  readonly code = 'unregistered-child';
  override name = 'UnregisteredChildError';
  constructor(name: string) {
    super(`${name} must be defined before rendering.`);
  }
}
export function createChild<T extends HTMLElement>(T: new () => T, name: string): T {
  if (customElements.getName(T) === null) throw new UnregisteredChildError(name);
  const el = new T();
  composed.add(el);
  return el;
}
export function ownsInput(el: Element, e: Event) {
  for (const t of e.composedPath()) {
    if (t === el) return true;
    if (composed.has(t as Element)) return false;
  }
  return true;
}

export class KeyedChildren<T extends Element> {
  readonly claim: (key: string) => T;
  readonly settle: Fn;
  constructor(make: () => T) {
    let old = new Map<string, T>(),
      cur = new Map<string, T>(),
      dup: T[] = [],
      nd: T[] = [];
    this.claim = (k) => {
      const el = old.get(k) ?? make();
      old.delete(k);
      cur.has(k) ? nd.push(el) : cur.set(k, el);
      return el;
    };
    this.settle = () => {
      [...old.values(), ...dup].forEach((e) => e.remove());
      old = cur;
      dup = nd;
      cur = new Map();
      nd = [];
    };
  }
}
export function placeChildren(p: Element, ref: Node | null, kids: readonly Element[]) {
  for (let i = kids.length - 1, nx = ref; i >= 0; i--) {
    const el = kids[i]!;
    if (el.parentNode !== p || el.nextSibling !== nx) p.insertBefore(el, nx);
    nx = el;
  }
}

export function bindContentSlot(el: HTMLElement, root: Element, s0: Text, s1: Text) {
  const move = () => {
    const p = s1.parentNode,
      first = s0.nextSibling;
    let before = root.parentNode === el;
    if (p)
      for (let n = el.firstChild, nx: ChildNode | null; n; n = nx) {
        nx = n.nextSibling;
        n === root
          ? (before = false)
          : p.insertBefore(n, before && first?.parentNode === p ? first : s1);
      }
  };
  const Observer = el.ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
  const obs = new Observer(move);
  obs.observe(el, { childList: true });
  move();
  return () => {
    obs.disconnect();
    if (s0.parentNode === s1.parentNode)
      while (s0.nextSibling && s0.nextSibling !== s1)
        el.insertBefore(s0.nextSibling, root.parentNode === el ? root : null);
  };
}

/** What a view had written to one name, and what the caller had there before it. */
type Held = { own: string | null; set: string };

/**
 * A custom element that is also the root of its view. The element belongs to the caller and
 * outlives the view, so this records what the view writes over the caller's own classes,
 * attributes and inline styles, and `release` withdraws exactly that.
 */
export class HostRoot {
  readonly #el: HTMLElement;
  #tokens = new Set<string>();
  #attributes = new Map<string, Held>();
  #styles = new Map<string, Held>();
  #input: AbortController | undefined;

  constructor(el: HTMLElement) {
    this.#el = el;
  }

  /** The view's classes, and the block display of a root whose classes set no display. */
  classes(next: string): void {
    const list = this.#el.classList;
    const tokens = new Set(next.split(' ').filter(Boolean));
    for (const token of this.#tokens)
      if (!tokens.has(token) && token !== HOST_DISPLAY_CLASS) this.#remove(token);
    for (const token of tokens) this.#add(token);
    if (!Array.from(list).some((token) => isDisplayUtilityClass(token))) this.#display();
    else if (this.#tokens.has(HOST_DISPLAY_CLASS)) this.#remove(HOST_DISPLAY_CLASS);
  }

  #remove(token: string): void {
    this.#tokens.delete(token);
    this.#el.classList.remove(token);
  }

  #add(token: string): void {
    if (this.#el.classList.contains(token)) return;
    this.#el.classList.add(token);
    this.#tokens.add(token);
  }

  #display(): void {
    const doc = this.#el.ownerDocument;
    if (!doc.getElementById(HOST_DISPLAY_STYLE)) {
      const style = doc.createElement('style');
      style.id = HOST_DISPLAY_STYLE;
      style.textContent = HOST_DISPLAY_RULE;
      (doc.head ?? doc.documentElement).append(style);
    }
    this.#add(HOST_DISPLAY_CLASS);
  }

  /** Undefined leaves the name to the caller. */
  attribute(name: string, value: unknown): void {
    const el = this.#el;
    write(
      this.#attributes,
      name,
      value === undefined ? undefined : String(value),
      () => el.getAttribute(name),
      (next) => (next === null ? el.removeAttribute(name) : el.setAttribute(name, next))
    );
  }

  styles(next: Partial<CSSStyleDeclaration> | undefined): void {
    const style = this.#el.style;
    const keys = new Set([...this.#styles.keys(), ...Object.keys(next ?? {})]);
    // Every key names a text property of the style, as `color` does.
    for (const key of keys as Set<'color'>)
      write(
        this.#styles,
        key,
        next?.[key] || undefined,
        () => style[key],
        (value) => (style[key] = value ?? '')
      );
  }

  onClick(listener: (e: Event) => void): void {
    this.#input ??= new AbortController();
    this.#el.addEventListener('click', (e) => isDomEvent(e) && listener(e), {
      signal: this.#input.signal,
    });
  }

  release(): void {
    this.#input?.abort();
    this.#input = undefined;
    for (const token of this.#tokens) this.#remove(token);
    for (const name of [...this.#attributes.keys()]) this.attribute(name, undefined);
    this.styles(undefined);
  }
}

function write(
  held: Map<string, Held>,
  name: string,
  next: string | undefined,
  read: () => string | null,
  apply: (value: string | null) => void
): void {
  const entry = held.get(name);
  if (next === undefined) {
    held.delete(name);
    // A value that the caller wrote since then stays. Roving focus also moves the tab stop.
    if (entry && (read() === entry.set || name === 'tabindex')) apply(entry.own);
    return;
  }
  const own = entry ? entry.own : read();
  if (read() !== next) apply(next);
  // A style reads back normalized.
  held.set(name, { own, set: read() ?? next });
}

declare const provided: unique symbol;
export interface ElementContext<T> {
  readonly debugName: string;
  readonly [provided]?: () => T;
}
export const createElementContext = <T>(debugName: string): Ctx<T> => Object.freeze({ debugName });
const CTX_REQ = 'context-request';
export class ContextRequestEvent<T> extends Event {
  readonly context!: Ctx<T>;
  readonly contextTarget!: Element;
  readonly callback!: Receive<T>;
  readonly subscribe!: boolean;
  constructor(context: Ctx<T>, contextTarget: Element, callback: Receive<T>, subscribe = true) {
    super(CTX_REQ, { bubbles: true, composed: true });
    Object.assign(this, { context, contextTarget, callback, subscribe });
  }
}
export function createContextRequestEvent<T>(
  dispatcher: Element,
  context: Ctx<T>,
  contextTarget: Element,
  callback: Receive<T>,
  subscribe = true
): ContextRequestEvent<T> {
  const ViewEvent = dispatcher.ownerDocument?.defaultView?.Event;
  if (typeof ViewEvent === 'function' && ViewEvent !== Object.getPrototypeOf(ContextRequestEvent)) {
    return Object.assign(new ViewEvent(CTX_REQ, { bubbles: true, composed: true }), {
      context,
      contextTarget,
      callback,
      subscribe,
    }) as ContextRequestEvent<T>;
  }
  return new ContextRequestEvent(context, contextTarget, callback, subscribe);
}
export class ElementProvider<T> {
  readonly publish: Fn;
  constructor(el: Element, ctx: Ctx<T>, read: () => T) {
    const subs = new Set<Fn>();
    el.addEventListener(CTX_REQ, (e) => {
      const r = e as Partial<ContextRequestEvent<T>>;
      if (
        r.context !== ctx ||
        (r.contextTarget ?? e.target) === el ||
        typeof r.callback !== 'function'
      )
        return;
      e.stopPropagation();
      const receive = r.callback;
      if (!r.subscribe) return receive(read);
      const notify: Fn = () => receive(read, release);
      const release = () => void subs.delete(notify);
      subs.add(notify);
      try {
        notify();
      } catch (error) {
        release();
        throw error;
      }
    });
    this.publish = () => {
      // A preceding callback may move a reader to another provider during publication.
      let errors: unknown[] | undefined;
      for (const notify of [...subs]) {
        if (!subs.has(notify)) continue;
        try {
          notify();
        } catch (error) {
          (errors ??= []).push(error);
        }
      }
      if (errors)
        throw errors.length === 1
          ? errors[0]
          : new AggregateError(errors, 'Context subscribers failed.');
    };
  }
}
export function requestContext<T>(el: Element, ctx: Ctx<T>, recv: (r: () => T) => void) {
  let off: Fn | undefined;
  let initial = true;
  el.dispatchEvent(
    createContextRequestEvent(el, ctx, el, (r, u) => {
      const first = initial;
      initial = false;
      try {
        recv(r);
        if (first) off = u ?? (() => {});
      } catch (error) {
        if (first) off = undefined;
        throw error;
      }
    })
  );
  return off;
}
