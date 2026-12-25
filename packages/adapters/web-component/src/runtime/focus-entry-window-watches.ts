import {
  ENTRY_STYLESHEET_ATTRS,
  bumpEntryStyleEpoch,
  invalidatesEntryStyles,
  isEntryStylesheetElement,
  listenToEntryEvents,
  setEntryStyleWatchActive,
} from './focus-entry-selector';

// attachShadow() produces no MutationObserver record, so an open root that an
// already-upgraded descendant attaches after observation started is invisible
// to DOM observation and to upgrade watches alike. While at least one caller
// observes a region, wrap the window's attachShadow once (reference-counted)
// and report late open roots to every subscriber; the original method is
// restored when the last subscriber unsubscribes.
type LateAttachShadowSubscriber = {
  contains(host: Element): boolean;
  onLateRoot(): void;
};
const lateAttachShadowWatches = new WeakMap<
  Window,
  {
    original: Element['attachShadow'];
    patched: Element['attachShadow'];
    subscribers: Set<LateAttachShadowSubscriber>;
  }
>();

export function watchLateAttachShadow(
  view: (Window & typeof globalThis) | null,
  contains: (host: Element) => boolean,
  onLateRoot: () => void
): (() => void) | null {
  const ElementCtor = view?.Element;
  if (!ElementCtor) return null;
  let watch = lateAttachShadowWatches.get(view as Window);
  if (!watch) {
    const subscribers = new Set<LateAttachShadowSubscriber>();
    const original = ElementCtor.prototype.attachShadow;
    const patched = function (this: Element, init: ShadowRootInit): ShadowRoot {
      const root = original.call(this, init);
      // Defer past the attaching turn so callers that populate the root
      // synchronously (e.g. connectedCallback) are sampled with content.
      if (root.mode === 'open' && subscribers.size > 0) {
        const host = this;
        queueMicrotask(() => {
          for (const subscriber of subscribers) {
            if (subscriber.contains(host)) subscriber.onLateRoot();
          }
        });
      }
      return root;
    };
    ElementCtor.prototype.attachShadow = patched as typeof original;
    watch = { original, patched, subscribers };
    lateAttachShadowWatches.set(view as Window, watch);
  }
  const subscriber: LateAttachShadowSubscriber = { contains, onLateRoot };
  watch.subscribers.add(subscriber);
  return () => {
    const current = lateAttachShadowWatches.get(view as Window);
    if (!current?.subscribers.delete(subscriber) || current.subscribers.size) return;
    // Ownership-safe restore: page code or an independently bundled copy may
    // have wrapped attachShadow after this watch. Never clobber a method
    // installed after ours; in that case our empty pass-through wrapper
    // stays in the chain rather than silently deleting the newer patch.
    if (ElementCtor.prototype.attachShadow === current.patched) {
      ElementCtor.prototype.attachShadow = current.original;
    }
    lateAttachShadowWatches.delete(view as Window);
  };
}

const entryStyleWatches = new WeakMap<
  Window,
  {
    subscribers: Set<(inlineOnly: boolean) => void>;
    inlineSubscribers: Set<(inlineOnly: boolean) => void>;
    restorePatches: Array<() => void>;
    observer: MutationObserver;
    stopEvents: () => void;
  }
>();

export function watchEntryStyleInvalidation(
  view: (Window & typeof globalThis) | null,
  onInvalidate: (inlineOnly: boolean) => void
): { observeInline(enabled: boolean): void; dispose(): void } | null {
  const Sheet = view?.CSSStyleSheet;
  const StyleSheetCtor = view?.StyleSheet;
  const Declaration = view?.CSSStyleDeclaration;
  const DocumentCtor = view?.Document;
  const ShadowRootCtor = view?.ShadowRoot;
  const Grouping = (
    view as unknown as {
      CSSGroupingRule?: { prototype: Record<string, unknown> };
    }
  )?.CSSGroupingRule;
  const CustomStateSetCtor = (
    view as unknown as {
      CustomStateSet?: { prototype: Record<string, unknown> };
    }
  )?.CustomStateSet;
  const Observer = view?.MutationObserver;
  const doc = view?.document;
  if (!view || !Sheet || !Declaration || !Observer || !doc?.documentElement) return null;
  let watch = entryStyleWatches.get(view as Window);
  if (!watch) {
    const subscribers = new Set<(inlineOnly: boolean) => void>();
    const inlineSubscribers = new Set<(inlineOnly: boolean) => void>();
    let pendingInlineOnly: boolean | undefined;
    const schedule = (inlineOnly: boolean) => {
      // Inline element declarations never alter stylesheet rules; every
      // non-inline invalidation bumps the cached sheet plan epoch before any
      // subscriber microtask runs, so even same-tick reads see fresh rules.
      if (!inlineOnly) bumpEntryStyleEpoch(view);
      if (inlineOnly && !inlineSubscribers.size) return;
      if (pendingInlineOnly !== undefined) {
        pendingInlineOnly &&= inlineOnly;
        return;
      }
      pendingInlineOnly = inlineOnly;
      queueMicrotask(() => {
        const inlineOnly = pendingInlineOnly === true;
        pendingInlineOnly = undefined;
        for (const subscriber of inlineOnly ? inlineSubscribers : subscribers)
          subscriber(inlineOnly);
      });
    };
    const notify = () => schedule(false);
    const restorePatches: Array<() => void> = [];
    const customStateSize = CustomStateSetCtor
      ? Object.getOwnPropertyDescriptor(CustomStateSetCtor.prototype, 'size')?.get
      : undefined;
    const readCustomStateSize = (receiver: unknown) => {
      if (!customStateSize) return undefined;
      try {
        const size: unknown = customStateSize.call(receiver);
        return typeof size === 'number' ? size : undefined;
      } catch {
        // The mutator below must report its own native receiver/argument error.
        return undefined;
      }
    };
    // Inline declarations already deliver style-attribute records to the
    // entry's DOM observers. Only rule declarations need the window-wide
    // stylesheet invalidation, which rebuilds every entry's dependencies.
    const isInlineDeclaration = (target: object, receiver: unknown) =>
      target === Declaration.prototype && (receiver as CSSStyleDeclaration).parentRule === null;
    const patchMethods = (target: Record<string, unknown>, keys: readonly string[]) => {
      for (const key of keys) {
        const original = target[key];
        if (typeof original !== 'function') continue;
        const customState = target === CustomStateSetCtor?.prototype;
        const readsCustomStateSize = customState && key !== 'delete';
        const patched = function (this: unknown, ...args: unknown[]) {
          const previousSize =
            readsCustomStateSize && subscribers.size > 0 ? readCustomStateSize(this) : undefined;
          const result = Reflect.apply(original, this, args);
          if (customState && subscribers.size === 0) return result;
          // Native set mutators preserve membership on a repeated add, missing
          // delete or empty clear. Do not turn those no-ops into refresh loops.
          if (
            customState &&
            ((key === 'delete' && result === false) ||
              (key === 'clear' && previousSize === 0) ||
              (key === 'add' &&
                previousSize !== undefined &&
                readCustomStateSize(this) === previousSize))
          )
            return result;
          if (isInlineDeclaration(target, this)) schedule(true);
          else if (
            key === 'replace' &&
            result &&
            typeof (result as PromiseLike<unknown>).then === 'function'
          )
            Promise.resolve(result).then(notify, () => {});
          else notify();
          return result;
        };
        target[key] = patched;
        restorePatches.push(() => {
          if (target[key] === patched) target[key] = original;
        });
      }
    };
    const ElementInternalsCtor = (
      view as unknown as {
        ElementInternals?: { prototype: Record<string, unknown> };
      }
    ).ElementInternals;
    for (const [target, keys] of [
      [Sheet.prototype, ['insertRule', 'deleteRule', 'replaceSync', 'replace']],
      [Grouping?.prototype, ['insertRule', 'deleteRule']],
      [Declaration.prototype, ['setProperty', 'removeProperty']],
      [view.MediaList?.prototype, ['appendMedium', 'deleteMedium']],
      [CustomStateSetCtor?.prototype, ['add', 'delete', 'clear']],
      [view.HTMLInputElement?.prototype, ['stepUp', 'stepDown']],
      [ElementInternalsCtor?.prototype, ['setValidity']],
    ] as const) {
      if (target) patchMethods(target as unknown as Record<string, unknown>, keys);
    }
    for (const FormControl of [
      view.HTMLButtonElement,
      view.HTMLFieldSetElement,
      view.HTMLInputElement,
      view.HTMLObjectElement,
      view.HTMLOutputElement,
      view.HTMLSelectElement,
      view.HTMLTextAreaElement,
    ]) {
      if (FormControl)
        patchMethods(FormControl.prototype as unknown as Record<string, unknown>, [
          'setCustomValidity',
        ]);
    }

    const patchSetter = (target: object, key: string, cssName?: string) => {
      const original = Object.getOwnPropertyDescriptor(target, key);
      if (original ? !original.configurable || !original.set : !cssName) return;
      const patched = function (this: unknown, value: unknown) {
        if (original?.set) original.set.call(this, value);
        else (this as CSSStyleDeclaration).setProperty(cssName!, String(value));
        schedule(isInlineDeclaration(target, this));
      };
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: original?.enumerable ?? true,
        get:
          original?.get ??
          function (this: CSSStyleDeclaration) {
            return this.getPropertyValue(cssName!);
          },
        set: patched,
      });
      restorePatches.push(() => {
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        if (descriptor?.set === patched) {
          if (original) Object.defineProperty(target, key, original);
          else delete (target as Record<string, unknown>)[key];
        }
      });
    };
    patchSetter(Declaration.prototype, 'visibility', 'visibility');
    patchSetter(Declaration.prototype, 'display', 'display');
    patchSetter(Declaration.prototype, 'contentVisibility', 'content-visibility');
    patchSetter(Declaration.prototype, 'cssText');
    for (const [Ctor, keys] of [
      [StyleSheetCtor, ['disabled']],
      [DocumentCtor, ['adoptedStyleSheets']],
      [ShadowRootCtor, ['adoptedStyleSheets']],
      [view.CSSStyleRule, ['selectorText']],
      [view.MediaList, ['mediaText']],
      [view.HTMLInputElement, ['checked', 'indeterminate', 'value']],
      [view.HTMLTextAreaElement, ['value']],
      [view.HTMLOptionElement, ['selected']],
      [view.HTMLSelectElement, ['selectedIndex']],
    ] as const) {
      if (Ctor) for (const key of keys) patchSetter(Ctor.prototype, key);
    }

    const observer = new Observer((records) => {
      if (records.some(invalidatesEntryStyles)) notify();
    });
    observer.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ENTRY_STYLESHEET_ATTRS,
    });
    const onLoad = (event: Event) => {
      if (isEntryStylesheetElement(event.target as Node | null)) notify();
    };
    const stopLoadEvents = listenToEntryEvents([doc], ['load'], onLoad);
    const stopHashEvents = listenToEntryEvents([view], ['hashchange'], notify);
    const stopEvents = () => {
      stopLoadEvents();
      stopHashEvents();
    };
    watch = {
      subscribers,
      inlineSubscribers,
      restorePatches,
      observer,
      stopEvents,
    };
    entryStyleWatches.set(view as Window, watch);
    // A fresh watch starts with no prior cache guarantee: stylesheets may have
    // mutated while zero watches were subscribed on this window.
    setEntryStyleWatchActive(view as Window, true);
    bumpEntryStyleEpoch(view as Window);
  }
  watch.subscribers.add(onInvalidate);
  const current = watch;
  const dispose = () => {
    current.inlineSubscribers.delete(onInvalidate);
    if (!current.subscribers.delete(onInvalidate) || current.subscribers.size > 0) return;
    current.observer.disconnect();
    current.stopEvents();
    for (const restore of current.restorePatches) restore();
    entryStyleWatches.delete(view as Window);
    setEntryStyleWatchActive(view as Window, false);
    bumpEntryStyleEpoch(view as Window);
  };
  return {
    observeInline(enabled) {
      if (enabled) current.inlineSubscribers.add(onInvalidate);
      else current.inlineSubscribers.delete(onInvalidate);
    },
    dispose,
  };
}
