/** Attach native listeners for exactly one mounted root, including its window. */
export function bindInputView(attach: (root: HTMLElement, signal: AbortSignal) => void) {
  let current: Element | null = null;
  let controller: AbortController | undefined;
  return (root: Element | null): void => {
    if (root === current) return;
    controller?.abort();
    current = root;
    if (root) {
      controller = new AbortController();
      attach(root as HTMLElement, controller.signal);
    }
  };
}

/** A view with author cleanup ends the old epoch on detach; cleanup may switch the root node synchronously. */
export function bindViewEpoch(
  attach: ((root: HTMLElement, signal: AbortSignal) => void) | undefined,
  cleanup: () => void
) {
  let current: Element | null = null;
  let controller: AbortController | undefined;
  return (root: Element | null): void => {
    if (root === current) return;
    const previous = current;
    const old = controller;
    current = root;
    controller = undefined;
    old?.abort();
    if (previous) cleanup();
    if (root && current === root && attach) {
      controller = new AbortController();
      attach(root as HTMLElement, controller.signal);
    }
  };
}

export function pointerFacts(event: PointerEvent) {
  let pointerType: 'mouse' | 'touch' | 'pen' | 'unknown' = 'unknown';
  let pointerButtons: 'none' | 'active' | 'unknown' = 'unknown';
  try {
    const type = event.pointerType;
    if (type === 'mouse' || type === 'touch' || type === 'pen') pointerType = type;
  } catch {
    /* This sample has no readable device type. */
  }
  try {
    const buttons = event.buttons;
    if (Number.isInteger(buttons) && buttons >= 0)
      pointerButtons = buttons === 0 ? 'none' : 'active';
  } catch {
    /* Button state is independent of device type. */
  }
  return { pointerType, pointerButtons };
}

export function keyFacts({ key, code, repeat, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) {
  return { key, code, repeat, altKey, ctrlKey, metaKey, shiftKey };
}

type PressPhase = 'start' | 'end' | 'cancel' | 'commit';
type PressHandlers = Partial<Record<PressPhase, readonly ((sample: Event) => void)[]>>;

/** Track one activation on this root. Observe releases outside it only during a gesture. */
export function bindPress(
  root: HTMLElement,
  signal: AbortSignal,
  handlers: PressHandlers,
  enabled: () => boolean = () => true
): void {
  const host = root.ownerDocument.defaultView;
  if (!host) return;
  let active: { pointer: number } | { key: string } | undefined;
  let release: AbortController | undefined;
  let followup: KeyboardEvent | undefined;
  function markKeyboardDefault(sample: KeyboardEvent): void {
    if (!sample.isTrusted || !handlers.commit || (sample.key !== ' ' && sample.key !== 'Enter'))
      return;
    followup = sample;
    host!.setTimeout(() => {
      if (followup === sample) followup = undefined;
    }, 0);
  }
  function deliver(phase: PressPhase, sample: Event): void {
    for (const handler of handlers[phase] ?? []) {
      if (signal.aborted) break;
      try {
        handler(sample);
      } catch (error) {
        reportError(error);
      }
    }
  }
  function finish(sample: Event, confirmed: boolean): void {
    if (!active) return;
    active = undefined;
    release?.abort();
    deliver('end', sample);
    deliver(confirmed && enabled() ? 'commit' : 'cancel', sample);
  }
  const cancel = (sample: Event) => finish(sample, false);
  function begin(): AbortSignal {
    release = new AbortController();
    host!.addEventListener('blur', cancel, { signal: release.signal });
    return release.signal;
  }
  // On the root, raw input listeners run before the gesture finishes. Capture only outside releases.
  function track<K extends 'keyup' | 'pointerup' | 'pointercancel'>(
    type: K,
    receive: (e: GlobalEventHandlersEventMap[K]) => void,
    during: AbortSignal
  ): void {
    root.addEventListener(type, receive, { signal: during });
    host!.addEventListener(
      type,
      (e) => {
        if (!e.composedPath().includes(root)) receive(e);
      },
      { signal: during, capture: true }
    );
  }
  signal.addEventListener('abort', () => release?.abort(), { once: true });
  root.addEventListener(
    'pointerdown',
    (sample) => {
      if (active || sample.button !== 0 || !sample.isPrimary || !enabled()) return;
      active = { pointer: sample.pointerId };
      const during = begin();
      const matching = (event: PointerEvent) =>
        active && 'pointer' in active && active.pointer === event.pointerId;
      track(
        'pointerup',
        (event) => {
          if (matching(event)) {
            let inside = event.composedPath().includes(root);
            if (inside && event.isTrusted && root.hasPointerCapture(event.pointerId)) {
              const tree = root.getRootNode() as Document | ShadowRoot;
              const hit = tree.elementFromPoint(event.clientX, event.clientY);
              inside = root.contains(hit);
            }
            finish(event, inside);
          }
        },
        during
      );
      const lost = (event: PointerEvent) => {
        if (matching(event)) cancel(event);
      };
      track('pointercancel', lost, during);
      root.addEventListener('lostpointercapture', lost, { signal: during });
      deliver('start', sample);
    },
    { signal }
  );
  root.addEventListener(
    'keydown',
    (sample) => {
      markKeyboardDefault(sample);
      if (sample.key === 'Escape') {
        cancel(sample);
        return;
      }
      if (active || sample.repeat || (sample.key !== ' ' && sample.key !== 'Enter') || !enabled())
        return;
      active = { key: sample.key };
      const during = begin();
      track(
        'keyup',
        (event) => {
          if (active && 'key' in active && event.key === active.key)
            finish(event, event.composedPath().includes(root));
        },
        during
      );
      root.addEventListener(
        'focusout',
        (event) => {
          if (!root.contains(event.relatedTarget as Node | null)) cancel(event);
        },
        { signal: during }
      );
      deliver('start', sample);
    },
    { signal }
  );
  // A direct activation (including accessibility input) has no preceding press.
  // Trusted keyboard clicks can arrive on either side of keyup, depending on the key.
  if (handlers.commit) {
    root.addEventListener('keyup', markKeyboardDefault, { signal });
    root.addEventListener(
      'click',
      (event) => {
        if (event.detail === 0 && !(event.isTrusted && followup) && enabled())
          deliver('commit', event);
      },
      { signal }
    );
  }
}

/** Every child element a generated parent composed. Input inside one belongs to it. */
const composed = new WeakSet<Element>();

/** A composed child's class is not registered under any tag. */
export class UnregisteredChildError extends Error {
  readonly code = 'unregistered-child';

  constructor(component: string) {
    super(
      `${component} is composed by another element, so its own class must be registered with customElements.define before that element renders. A subclass registered in its place is a different class.`
    );
    this.name = 'UnregisteredChildError';
  }
}

/** Builds a child with its own constructor, so the consumer's tag stands. */
export function createChild<Child extends HTMLElement>(
  type: new () => Child,
  component: string
): Child {
  if (customElements.getName(type) === null) throw new UnregisteredChildError(component);
  const child = new type();
  composed.add(child);
  return child;
}

/** Whether an input that reached `host` belongs to it: it does not when a child
 * element composed between its target and `host` owns it, as the Adapter routes it. */
export function ownsInput(host: Element, event: Event): boolean {
  for (const target of event.composedPath()) {
    if (target === host) return true;
    if (composed.has(target as Element)) return false;
  }
  return true;
}

/**
 * The DOM has no keyed children. A custom element that composes child
 * components keeps, per host parent and child component, the child element of
 * each key, so a patch retains an instance whose key it still renders and
 * removes one whose key it no longer renders.
 */
export class KeyedChildren<Child extends Element> {
  readonly #create: () => Child;
  #byKey = new Map<string, Child>();
  #kept = new Set<Child>();
  #next = new Map<string, Child>();
  #claimed = new Set<Child>();

  constructor(create: () => Child) {
    this.#create = create;
  }

  /** The child for this key: the one the last patch had for it, or a new one.
   * A key that two siblings share retains only the first of them. */
  claim(key: string): Child {
    const kept = this.#next.has(key) ? undefined : this.#byKey.get(key);
    const child = kept ?? this.#create();
    if (!this.#next.has(key)) this.#next.set(key, child);
    this.#claimed.add(child);
    return child;
  }

  /** Removes every child this patch did not claim. Removal disconnects it,
   * and a custom element retires on a disconnect that lasts past the turn. */
  settle(): void {
    for (const child of this.#kept) if (!this.#claimed.has(child)) child.remove();
    this.#kept = this.#claimed;
    this.#byKey = this.#next;
    this.#claimed = new Set();
    this.#next = new Map();
  }
}

/** Puts children directly before `anchor` in order, moving only those out of
 * place. A move within one turn keeps a custom element's instance. */
export function placeChildren(
  parent: Element,
  anchor: Node | null,
  children: readonly Element[]
): void {
  let next = anchor;
  for (let index = children.length - 1; index >= 0; index--) {
    const child = children[index]!;
    if (child.parentNode !== parent || child.nextSibling !== next) parent.insertBefore(child, next);
    next = child;
  }
}

/** Project caller-owned light DOM between fixed anchors for one mounted view. */
export function bindContentSlot(
  host: HTMLElement,
  root: Element,
  start: Text,
  end: Text
): () => void {
  const project = () => {
    let before = root.parentNode === host;
    const first = start.nextSibling;
    for (const child of Array.from(host.childNodes)) {
      if (child === root) {
        before = false;
        continue;
      }
      if (child.parentNode !== host) continue;
      end.parentNode?.insertBefore(
        child,
        before && first?.parentNode === end.parentNode ? first : end
      );
    }
  };
  const observer = new MutationObserver(project);
  observer.observe(host, { childList: true });
  project();
  return () => {
    observer.disconnect();
    if (start.parentNode !== end.parentNode) return;
    while (start.nextSibling && start.nextSibling !== end)
      host.insertBefore(start.nextSibling, root.parentNode === host ? root : null);
  };
}

declare const provided: unique symbol;

/** A nominal Context key on custom elements. The key object is the identity,
 * so two keys with one label stay apart. A provider hands down a read. */
export interface ElementContext<T> {
  readonly debugName: string;
  readonly [provided]?: () => T;
}

export function createElementContext<T>(debugName: string): ElementContext<T> {
  return Object.freeze({ debugName });
}

type Receive<T> = (read: () => T, unsubscribe?: () => void) => void;

/** The request of the community context protocol: a consumer asks its
 * ancestors, nearest first, for the value of one key. */
export class ContextRequestEvent<T> extends Event {
  readonly context: ElementContext<T>;
  readonly contextTarget: Element;
  readonly callback: Receive<T>;
  readonly subscribe: boolean;

  constructor(context: ElementContext<T>, contextTarget: Element, callback: Receive<T>) {
    super('context-request', { bubbles: true, composed: true });
    this.context = context;
    this.contextTarget = contextTarget;
    this.callback = callback;
    this.subscribe = true;
  }
}

/** What one element provides for one key. It answers each request from a
 * descendant with a read of its current value, and tells each subscriber when
 * a write may have changed it. */
export class ElementProvider<T> {
  readonly #read: () => T;
  readonly #subscribers = new Map<Receive<T>, () => void>();

  constructor(host: Element, context: ElementContext<T>, read: () => T) {
    this.#read = read;
    host.addEventListener('context-request', (event) => {
      const request = event as ContextRequestEvent<T>;
      // An element is not its own provider, even when it provides the key it reads.
      if (request.context !== context || request.contextTarget === host) return;
      event.stopPropagation();
      if (!request.subscribe) return request.callback(read);
      const unsubscribe = () => void this.#subscribers.delete(request.callback);
      this.#subscribers.set(request.callback, unsubscribe);
      request.callback(read, unsubscribe);
    });
  }

  publish(): void {
    for (const [receive, unsubscribe] of [...this.#subscribers]) receive(this.#read, unsubscribe);
  }
}

/** Asks the nearest provider of a key above `host` and subscribes to it.
 * Returns how to unsubscribe, or `undefined` where no provider answered. */
export function requestContext<T>(
  host: Element,
  context: ElementContext<T>,
  receive: (read: () => T) => void
): (() => void) | undefined {
  let answered: (() => void) | undefined;
  host.dispatchEvent(
    new ContextRequestEvent(context, host, (read, unsubscribe) => {
      answered ??= unsubscribe ?? (() => {});
      receive(read);
    })
  );
  return answered;
}
