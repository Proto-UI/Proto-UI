/** Web Components runtime helpers. */
import { settleTouchPressFocus } from '@proto.ui/module-focus/web/touch-press-focus';
import {
  HOST_DISPLAY_CLASS,
  HOST_DISPLAY_RULE,
  isDisplayUtilityClass,
} from '@proto.ui/module-feedback/web/host-display';

const HOST_DISPLAY_STYLE = 'proto-ui-compiled-host-display';
type Fn = () => void;
type Attach<T> = (root: T, signal: AbortSignal) => void;
type Handlers = Partial<
  Record<'start' | 'end' | 'cancel' | 'commit', readonly ((e: Event) => void)[]>
>;
type Receive<T> = (read: () => T, unsub?: Fn) => void;
type Ctx<T> = ElementContext<T>;

export const bindViewEpoch = bindEpoch<Element, HTMLElement>;
export function bindOwnerEpoch(attach?: Attach<null>, cleanup?: Fn) {
  return bindEpoch<true>(attach && ((_, signal) => attach(null, signal)), cleanup);
}
function bindEpoch<T extends Element | true, Root extends T = T>(
  attach?: Attach<Root>,
  cleanup?: Fn
) {
  let current: T | null = null,
    requested: T | null = null;
  let controller: AbortController | undefined,
    changing = false;
  return (root: T | null) => {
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
            attach(next as Root, controller.signal);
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
export const bindReattachableViewEpoch = reattachableEpoch<Element, HTMLElement>;
export function bindReattachableOwnerEpoch(attach?: Attach<null>, cleanup?: Fn) {
  return reattachableEpoch<true>(attach && ((_, signal) => attach(null, signal)), cleanup);
}
function reattachableEpoch<T extends Element | true, Root extends T = T>(
  attach?: Attach<Root>,
  cleanup?: Fn
) {
  let root: T | null = null,
    epoch: AbortSignal | undefined;
  let live: AbortController | undefined,
    armed = false;
  const open = (el: T) => {
    const own = (live = new AbortController());
    epoch!.addEventListener('abort', () => own.abort(), { once: true, signal: own.signal });
    try {
      attach!(el as Root, own.signal);
    } catch (error) {
      own.abort();
      live = undefined;
      throw error;
    }
  };
  const bind = bindEpoch<T>(
    attach &&
      ((el, signal) => {
        epoch = signal;
        open(el);
      }),
    cleanup
  );
  const end = (next: T | null) => {
    armed = false;
    root = null;
    bind(next);
    root = next;
  };
  const view = (el: T | null) => {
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
export function withMountConfirmation<T extends (root: Element | null) => void>(
  make: (attach: Attach<HTMLElement>, cleanup: Fn) => T
) {
  return (
    attach: Attach<HTMLElement> | undefined,
    cleanup: Fn | undefined,
    mounted: readonly Fn[],
    waitForCreation = false
  ) => {
    let ready = !waitForCreation;
    let current: { view: Element; signal: AbortSignal; next: number } | undefined;
    const confirm = () => {
      const ticket = current;
      if (!ready || !ticket || ticket.next === mounted.length) return;
      queueMicrotask(() => {
        while (ticket.next < mounted.length) {
          if (current !== ticket || ticket.signal.aborted || ticket.view.isConnected === false)
            return;
          mounted[ticket.next++]!();
        }
      });
    };
    const bind = make(
      (view, signal) => {
        attach?.(view, signal);
        if (current) current.signal = signal;
        else current = { view, signal, next: 0 };
        confirm();
      },
      () => {
        current = undefined;
        cleanup?.();
      }
    );
    return Object.assign(bind, {
      created() {
        ready = true;
        confirm();
      },
    });
  };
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
    sub('pointerup', (v) => {
      if (id !== v.pointerId) return;
      const stationaryTouch =
        v.pointerType === 'touch' && v.clientX === e.clientX && v.clientY === e.clientY;
      const yes =
        hit(v) &&
        (stationaryTouch ||
          !(v.isTrusted && el.hasPointerCapture(v.pointerId)) ||
          el.contains((el.getRootNode() as Document).elementFromPoint(v.clientX, v.clientY)));
      if (yes && ok() && !e.defaultPrevented) settleTouchPressFocus(v, el);
      end(v, yes);
    });
    sub('pointercancel', lost);
    sub('lostpointercapture', lost, false);
    emit('start', e);
  });
  on(el, 'keydown', (e) => {
    if (e.key === 'Escape') return end(e);
    if (!ok()) return;
    if (e.key === 'Enter') {
      emit('start', e);
      emit('end', e);
      emit('commit', e);
      return;
    }
    if (e.key !== ' ' || id !== undefined || e.repeat) return;
    arm(' ');
    sub('keyup', (v) => id === ' ' && v.key === ' ' && end(v, hit(v)));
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

export { bindContentSlot } from './content-slot.ts';

type HostStyles = Partial<CSSStyleDeclaration> & { readonly [name: `--${string}`]: string };

type SurfaceDeclaration = Readonly<{
  before: string;
  beforePriority: string;
  written: string;
  priority: string;
}>;

/** An explicit caller appearance layer on a real child root. Withdraw before the next
 * authored render, then apply before the authored style projection. Other runtime
 * writers keep newer values; a discarded view cannot affect a replacement root. */
export class CallerSurfaceStyles {
  readonly #root: HTMLElement;
  readonly #owned = new Map<string, SurfaceDeclaration>();
  #probe?: CSSStyleDeclaration;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  clear(): void {
    const { style } = this.#root;
    for (const [name, claim] of this.#owned) {
      if (
        style.getPropertyValue(name) !== claim.written ||
        style.getPropertyPriority(name) !== claim.priority
      )
        continue;
      if (claim.before) style.setProperty(name, claim.before, claim.beforePriority);
      else style.removeProperty(name);
    }
    this.#owned.clear();
  }

  write(next: Readonly<Record<string, string>> | undefined): void {
    if (!next || !Object.keys(next).length) return;
    const probe = (this.#probe ??= this.#root.ownerDocument.createElement('span').style);
    probe.cssText = '';
    for (const [key, value] of Object.entries(next)) {
      const name = key.startsWith('--')
        ? key
        : key === 'cssFloat'
          ? 'float'
          : key
              .replace(/^ms(?=[A-Z])/, '-ms')
              .replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
      const text = value.replace(/\s*!important\s*$/i, '');
      probe.setProperty(name, text, text === value ? '' : 'important');
    }
    const { style } = this.#root;
    for (let i = 0; i < probe.length; i++) {
      const name = probe.item(i),
        value = probe.getPropertyValue(name),
        priority = probe.getPropertyPriority(name);
      const before = style.getPropertyValue(name),
        beforePriority = style.getPropertyPriority(name);
      style.setProperty(name, value, priority);
      this.#owned.set(name, {
        before,
        beforePriority,
        written: style.getPropertyValue(name),
        priority: style.getPropertyPriority(name),
      });
    }
  }
}

const words = (text: string | null) => (text ?? '').split(/\s+/).filter(Boolean);

/**
 * A custom element that is also the root of its view. The element belongs to the caller and
 * outlives the view. So this records what the view writes over the caller's own classes,
 * attributes and inline styles, and `release` withdraws exactly that.
 *
 * The element observes the attributes that the view writes. The caller may write them as well, or
 * rewrite `class` as a whole. Then `changed` records the new value as the caller's, and puts the
 * view's part back. Focus modules move `tabindex` themselves, so nothing observes it.
 */
export class HostRoot {
  readonly #el: HTMLElement;
  /** What the view wants, and which classes of it the caller did not have. */
  #classes: string[] | undefined;
  readonly #added = new Set<string>();
  /** What the caller has under each name that the view writes. */
  readonly #attributes = new Map<string, { own: string | null; set: string }>();
  /** The caller's own styles, the same with those of the view on top, and the latter alone. */
  #styles: { own: CSSStyleDeclaration; all: CSSStyleDeclaration; next: HostStyles } | undefined;
  #input: AbortController | undefined;
  #writing = false;

  constructor(el: HTMLElement) {
    this.#el = el;
  }

  #write(change: Fn): void {
    this.#writing = true;
    try {
      change();
    } finally {
      this.#writing = false;
    }
  }

  #set(name: string, value: string | null): void {
    const el = this.#el;
    if (el.getAttribute(name) === value) return;
    this.#write(() => (value === null ? el.removeAttribute(name) : el.setAttribute(name, value)));
  }

  /** The view's classes, and the block display of a root whose classes set no display. */
  classes(next: string): void {
    this.#classes = words(next);
    this.#dress();
  }

  // A move can keep the live root without repainting it. The class travels with
  // the element, but the rule that makes it a block belongs to its document.
  reconnect(): void {
    const el = this.#el;
    if (this.#classes && el.isConnected && el.classList.contains(HOST_DISPLAY_CLASS))
      addDisplayRule(el.ownerDocument);
  }

  #dress(): void {
    const added = this.#added;
    const live = new Set<string>();
    this.#el.classList.forEach((token) => live.add(token));
    const wanted = new Set(this.#classes);
    if (
      this.#classes &&
      !this.#classes.some(isDisplayUtilityClass) &&
      !words(this.#el.getAttribute('data-pui-style')).some(isDisplayUtilityClass) &&
      ![...live].some((token) => !added.has(token) && isDisplayUtilityClass(token))
    ) {
      addDisplayRule(this.#el.ownerDocument);
      wanted.add(HOST_DISPLAY_CLASS);
    }
    // Preserve the live order and ownership of caller classes, including overlaps.
    // Serialize once, only if the same removals and additions would change the list.
    let changed = false;
    for (const token of added) {
      if (!wanted.has(token)) {
        added.delete(token);
        if (live.delete(token)) changed = true;
      }
    }
    for (const token of wanted) {
      if (!live.has(token)) {
        added.add(token);
        live.add(token);
        changed = true;
      }
    }
    if (changed) this.#set('class', [...live].join(' '));
  }

  /** Undefined leaves the name to the caller. */
  attribute(name: string, value: unknown): void {
    // A registered roving provider owns the live tab stop. Keep the original
    // attribute record for release, and resume normal writes after unregister.
    if (
      name === 'tabindex' &&
      value !== undefined &&
      this.#el.hasAttribute('data-pui-focus-roving-member')
    )
      return;
    const held = this.#attributes.get(name);
    const now = this.#el.getAttribute(name);
    if (value === undefined) {
      this.#attributes.delete(name);
      if (held) this.#set(name, held.own);
    } else {
      this.#attributes.set(name, { own: held ? held.own : now, set: String(value) });
      this.#set(name, String(value));
    }
  }

  /** A `--*` key sets a custom property. */
  styles(next: HostStyles = {}): void {
    if (!this.#styles && !Object.keys(next).length) return;
    const doc = this.#el.ownerDocument;
    const style = this.#el.style;
    if (!this.#styles) {
      const own = doc.createElement('i').style;
      own.cssText = style.cssText;
      this.#styles = { own, all: own, next };
    }
    const held = this.#styles;
    // A separate declaration expands shorthands, and keeps the priority of the caller's values.
    const all = doc.createElement('i').style;
    all.cssText = held.own.cssText;
    for (const [key, value] of Object.entries(next))
      if (key.startsWith('--')) all.setProperty(key, String(value));
      else Object.assign(all, { [key]: value });
    held.next = next;
    held.all = all;
    if (style.cssText !== all.cssText) this.#write(() => (style.cssText = all.cssText));
  }

  /** The element's `attributeChangedCallback`. */
  changed(name: string, before: string | null, now: string | null): void {
    if (this.#writing) return;
    if (name === 'class') {
      if (!this.#classes) return;
      const old = words(before);
      const list = words(now);
      const lost = [...this.#added].filter((token) => !list.includes(token));
      // `classList` takes one class away. A rewrite takes more, or brings others in: the classes
      // that it names are then the caller's own, also if the view wants the same ones.
      if (lost.length > 1 || (lost.length && list.some((token) => !old.includes(token))))
        this.#added.clear();
      this.#dress();
    } else if (name === 'style') {
      const held = this.#styles;
      if (!held) return;
      const { own, all } = held;
      const style = this.#el.style;
      for (const key of new Set([...Array.from(all), ...Array.from(style)])) {
        const value = style.getPropertyValue(key);
        const priority = style.getPropertyPriority(key);
        if (value !== all.getPropertyValue(key) || priority !== all.getPropertyPriority(key))
          own.setProperty(key, value, priority);
      }
      this.styles(held.next);
    } else {
      const held = this.#attributes.get(name);
      if (!held) return;
      held.own = now;
      this.#set(name, held.set);
    }
  }

  onClick(listener: (e: Event) => void): void {
    if (this.#input) return;
    this.#input = new AbortController();
    this.#el.addEventListener('click', (e) => isDomEvent(e) && listener(e), {
      signal: this.#input.signal,
    });
  }

  release(): void {
    const el = this.#el;
    this.#input?.abort();
    this.#input = undefined;
    this.#classes = undefined;
    this.#dress();
    for (const name of [...this.#attributes.keys()]) this.attribute(name, undefined);
    const own = this.#styles?.own.cssText;
    this.#styles = undefined;
    if (own !== undefined) this.#write(() => (el.style.cssText = own));
    for (const name of ['class', 'style']) if (!el.getAttribute(name)) this.#set(name, null);
  }
}

function addDisplayRule(doc: Document): void {
  if (doc.getElementById(HOST_DISPLAY_STYLE)) return;
  const style = doc.createElement('style');
  style.id = HOST_DISPLAY_STYLE;
  style.textContent = HOST_DISPLAY_RULE;
  (doc.head ?? doc.documentElement).append(style);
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
/** Reusable element context subscription slot with epoch-guarded reentrancy protection. */
export class ContextSlot<T> {
  #off?: Fn;
  read: () => T;
  readonly #missing: () => T;
  constructor(missing: () => T) {
    this.#missing = missing;
    this.read = missing;
  }
  subscribe(
    el: Element,
    ctx: Ctx<T>,
    live: () => boolean,
    onUpdate?: () => void,
    onMissing?: () => void
  ): boolean {
    return this.subscribeWith(el, ctx, live, (read) => read, onUpdate, onMissing);
  }
  subscribeWith<V>(
    el: Element,
    ctx: Ctx<V>,
    live: () => boolean,
    wrap: (read: () => V) => () => T,
    onUpdate?: () => void,
    onMissing?: () => void
  ): boolean {
    const prev = this.#off;
    this.#off = undefined;
    prev?.();
    if (!live()) return false;
    const off = requestContext(el, ctx, (read) => {
      if (!live()) return;
      this.read = wrap(read);
      onUpdate?.();
    });
    if (!live()) {
      off?.();
      return false;
    }
    this.#off = off;
    if (off === undefined) {
      this.read = this.#missing;
      if (onMissing) onMissing();
      else onUpdate?.();
    }
    return live();
  }
  unsubscribe(clear = false): void {
    const off = this.#off;
    if (clear) this.#off = undefined;
    off?.();
  }
}
