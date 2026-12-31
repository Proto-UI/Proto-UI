import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostSurfaceProjection } from '@proto.ui/adapter-base';
import { FOCUS_SET_ENTRY_FOCUSABLE_CAP } from '@proto.ui/module-focus';
import { createWebComponentModules } from '../src/runtime/modules';

const settle = async () => {
  await Promise.resolve();
  await (
    window as unknown as { happyDOM: { waitUntilComplete(): Promise<void> } }
  ).happyDOM.waitUntilComplete();
};
let authorSerial = 0;

afterEach(async () => {
  document.body.replaceChildren();
  await settle();
  vi.restoreAllMocks();
});

function entryFixture(styleText = '.entry-refresh-button { visibility: visible; }') {
  const nativeObserver = window.MutationObserver;
  const observers: DeliveryObserver[] = [];
  const observations: Array<{ node: Node; options?: MutationObserverInit }> = [];
  const delivered: MutationRecord[] = [];
  class DeliveryObserver extends nativeObserver {
    constructor(private readonly callback: MutationCallback) {
      super(callback);
      observers.push(this);
    }
    override observe(node: Node, options?: MutationObserverInit) {
      observations.push({ node, options });
      super.observe(node, options);
    }
    deliverPendingRecords(normalize?: (record: MutationRecord) => void) {
      const records = this.takeRecords();
      for (const record of records) normalize?.(record);
      delivered.push(...records);
      if (records.length) this.callback(records, this);
    }
  }
  vi.spyOn(window, 'MutationObserver').mockImplementation(
    (callback) => new DeliveryObserver(callback)
  );
  const target = document.createElement('div');
  const ancestor = document.createElement('div');
  const style = document.createElement('style');
  style.textContent = styleText;
  ancestor.append(target);
  document.body.append(style, ancestor);
  const modules = createWebComponentModules({
    el: target,
    surfaceProjection: createHostSurfaceProjection(target),
    instanceToken: {} as never,
    router: { rootTarget: target, globalTarget: window },
    rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
    effectsPort: {} as never,
    textControlTarget: null,
    imageViewTarget: null,
    getMeta: () => undefined,
    setExposes() {},
    runInCallbackScope: (fn) => fn(),
    isViewReady: () => true,
    isEntryAcquisitionReady: () => true,
    subscribeTargetReady: () => () => {},
    retryTargetReady() {},
  });
  const setEntry = modules.focus!({ prototypeName: 'entry-refresh-coalescing' }).find(
    ([key]) => key === FOCUS_SET_ENTRY_FOCUSABLE_CAP
  )![1] as (
    target: HTMLElement,
    config: { strategy: 'descendant-first'; fallback: 'self' },
    enabled: boolean
  ) => void;
  const config = { strategy: 'descendant-first', fallback: 'self' } as const;
  setEntry(target, config, true);
  return {
    target,
    ancestor,
    style,
    observations,
    delivered,
    setEntry: (next: HTMLElement, enabled: boolean) => setEntry(next, config, enabled),
    // Happy DOM normally delivers observers through its task manager. Deliver
    // its real pending records explicitly to exercise the browser's allowed
    // same-checkpoint CSSOM/DOM ordering, without inventing mutation facts.
    deliver: (normalize?: (record: MutationRecord) => void) => {
      for (const observer of [...observers]) observer.deliverPendingRecords(normalize);
    },
    rebuilds: (node = target) =>
      observations.filter(
        (observation) =>
          observation.node === node && observation.options?.attributeFilter?.includes('tabindex')
      ).length,
    dispose: () => setEntry(target, config, false),
  };
}

describe('WC entry dependency refresh coalescing', () => {
  it('defers dependency scans under an inert ancestor and reads current inputs on reveal', async () => {
    const fixture = entryFixture();
    const { ancestor, target, style } = fixture;
    try {
      ancestor.setAttribute('inert', '');
      await settle();
      fixture.observations.length = 0;
      const button = document.createElement('button');
      button.tabIndex = 0;
      button.className = 'entry-refresh-button';
      target.append(button);
      ancestor.className = 'unrelated-while-inert';
      const rule = style.sheet!.cssRules[0] as CSSStyleRule;
      // Happy DOM's computed style reads the parsed rule text rather than
      // later CSSStyleRule.style mutations. Supply that native CSSOM input at
      // the platform boundary; the Adapter still owns every refresh and write.
      const nativeGetComputedStyle = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudoElement) => {
        const computed = nativeGetComputedStyle(element, pseudoElement);
        if (element !== button) return computed;
        return new Proxy(computed, {
          get(target, property) {
            if (property === 'display')
              return (
                rule.style.getPropertyValue('display') || Reflect.get(target, property, target)
              );
            return Reflect.get(target, property, target);
          },
        });
      });
      rule.style.setProperty('display', 'none');
      await settle();
      expect(fixture.rebuilds()).toBe(0);
      expect(target.tabIndex).toBe(0);

      ancestor.removeAttribute('inert');
      await settle();
      expect(fixture.rebuilds()).toBe(1);
      expect(target.tabIndex).toBe(0);

      rule.style.removeProperty('display');
      await settle();
      expect(target.hasAttribute('tabindex')).toBe(false);

      button.style.visibility = 'hidden';
      await settle();
      expect(target.tabIndex).toBe(0);
    } finally {
      fixture.dispose();
    }
  });

  it('rebuilds when a dormant entry moves outside its inert ancestor', async () => {
    const fixture = entryFixture();
    const { ancestor, target } = fixture;
    try {
      ancestor.setAttribute('inert', '');
      const button = document.createElement('button');
      button.tabIndex = 0;
      target.append(button);
      await settle();
      fixture.observations.length = 0;

      target.remove();
      document.body.append(target);
      fixture.deliver();
      expect(
        fixture.delivered.some((record) => Array.from(record.removedNodes).includes(target))
      ).toBe(true);
      await settle();
      expect(fixture.rebuilds()).toBe(1);
      expect(target.hasAttribute('tabindex')).toBe(false);
    } finally {
      fixture.dispose();
    }
  });

  it('rebuilds nothing for the frames of a spring, and still sees a style that hides', async () => {
    const fixture = entryFixture();
    try {
      const button = document.createElement('button');
      button.tabIndex = 0;
      fixture.target.append(button);
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      fixture.observations.length = 0;
      for (const scale of [0.2, 0.6, 1]) {
        const picture = `url("data:image/svg+xml;utf8,<a b='${scale}; visibility: hidden'>")`;
        fixture.target.setAttribute('style', `scale: ${scale}; background-image: ${picture};`);
        await settle();
      }
      expect(fixture.rebuilds()).toBe(0);
      button.setAttribute('style', 'scale: 1; visibility: hidden;');
      await settle();
      expect(fixture.rebuilds()).toBe(1);
      expect(fixture.target.tabIndex).toBe(0);
    } finally {
      fixture.dispose();
    }
  });

  it('keeps every style change when a selector reads the style', async () => {
    const fixture = entryFixture('button[style*="scale: 0.5"] { visibility: hidden; }');
    try {
      const button = document.createElement('button');
      button.tabIndex = 0;
      fixture.target.append(button);
      await settle();
      fixture.observations.length = 0;
      button.setAttribute('style', 'scale: 0.5;');
      await settle();
      expect(fixture.rebuilds()).toBe(1);
    } finally {
      fixture.dispose();
    }
  });

  it.each([
    ['descendant', 'class'],
    ['descendant', 'style'],
    ['ancestor', 'class'],
    ['ancestor', 'style'],
  ] as const)('does not rebuild for an unchanged %s %s attribute', async (location, attribute) => {
    const fixture = entryFixture();
    try {
      const button = document.createElement('button');
      button.tabIndex = 0;
      fixture.target.append(button);
      const subject = location === 'descendant' ? button : fixture.ancestor;
      const value = attribute === 'class' ? 'entry-refresh-button' : 'visibility: visible;';
      subject.setAttribute(attribute, value);
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      fixture.observations.length = 0;
      for (let i = 0; i < 3; i += 1) subject.setAttribute(attribute, value);
      fixture.deliver();
      expect(
        fixture.delivered.filter(
          (record) => record.target === subject && record.attributeName === attribute
        )
      ).toHaveLength(3);
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      expect(fixture.rebuilds()).toBe(0);
    } finally {
      fixture.dispose();
    }
  });

  it('keeps later changed records when an attribute returns to its original value', async () => {
    const fixture = entryFixture();
    try {
      const button = document.createElement('button');
      button.tabIndex = 0;
      button.className = 'entry-refresh-button';
      fixture.target.append(button);
      await settle();
      fixture.observations.length = 0;
      button.className = 'transient-entry-class';
      button.className = 'entry-refresh-button';
      fixture.deliver();
      expect(
        fixture.delivered.filter(
          (record) => record.target === button && record.attributeName === 'class'
        )
      ).toHaveLength(2);
      await settle();
      expect(fixture.rebuilds()).toBe(1);
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
    } finally {
      fixture.dispose();
    }
  });

  it('compares a namespaced attribute against its own current value', async () => {
    const fixture = entryFixture();
    const namespace = 'urn:proto-ui:entry-refresh-test';
    const normalizeNamespace = (record: MutationRecord) => {
      if (record.target === fixture.ancestor && record.attributeName === 'entry:input') {
        // Happy DOM omits attributeNamespace and uses the qualified name.
        // Keep its real mutation/oldValue, but model the browser's namespace
        // metadata explicitly. This is host-model evidence, not Chromium.
        Object.defineProperties(record, {
          attributeName: { value: 'input' },
          attributeNamespace: { value: namespace },
        });
      }
    };
    try {
      fixture.ancestor.setAttribute('input', 'different-unqualified-value');
      fixture.ancestor.setAttributeNS(namespace, 'entry:input', 'original');
      await settle();
      fixture.observations.length = 0;
      fixture.ancestor.setAttributeNS(namespace, 'entry:input', 'original');
      fixture.deliver(normalizeNamespace);
      expect(fixture.delivered.some((record) => record.attributeNamespace === namespace)).toBe(
        true
      );
      await settle();
      expect(fixture.rebuilds()).toBe(0);

      fixture.ancestor.setAttributeNS(namespace, 'entry:input', 'changed');
      fixture.deliver(normalizeNamespace);
      await settle();
      expect(fixture.rebuilds()).toBe(1);
    } finally {
      fixture.dispose();
    }
  });

  it.each(['disabled', 'style'] as const)(
    'retains a real %s change made by an author callback during an unchanged write',
    async (effect) => {
      const fixture = entryFixture();
      let armed = false;
      let callbacks = 0;
      const button = document.createElement('button');
      button.tabIndex = 0;
      class AuthorElement extends HTMLElement {
        static observedAttributes = ['class'];
        attributeChangedCallback() {
          if (!armed) return;
          callbacks += 1;
          if (effect === 'disabled') button.disabled = true;
          else button.style.visibility = 'hidden';
        }
      }
      const name = `entry-refresh-author-${++authorSerial}`;
      customElements.define(name, AuthorElement);
      const author = document.createElement(name);
      author.className = 'same-author-input';
      fixture.target.append(button, author);
      try {
        await settle();
        expect(fixture.target.hasAttribute('tabindex')).toBe(false);
        fixture.observations.length = 0;
        armed = true;
        author.setAttribute('class', 'same-author-input');
        expect(callbacks).toBe(1);
        fixture.deliver();
        await settle();
        expect(fixture.rebuilds()).toBe(1);
        expect(fixture.target.tabIndex).toBe(0);
      } finally {
        fixture.dispose();
      }
    }
  );

  it.each(['dom-first', 'cssom-first'] as const)(
    'rebuilds once for a shared %s invalidation checkpoint',
    async (order) => {
      const fixture = entryFixture();
      const { target, style } = fixture;
      try {
        await settle();
        expect(target.tabIndex).toBe(0);
        fixture.observations.length = 0;
        const button = document.createElement('button');
        button.className = 'entry-refresh-button';
        button.tabIndex = 0;
        const mutateDom = () => {
          target.append(button);
        };
        const mutateCss = () => {
          (style.sheet!.cssRules[0] as CSSStyleRule).style.setProperty('visibility', 'visible');
        };
        if (order === 'dom-first') {
          mutateDom();
          mutateCss();
        } else {
          mutateCss();
          mutateDom();
        }
        fixture.deliver();
        await settle();
        expect(target.hasAttribute('tabindex')).toBe(false);
        expect(fixture.rebuilds()).toBe(1);

        // A later checkpoint still samples the current DOM and stylesheet.
        fixture.observations.length = 0;
        button.remove();
        fixture.deliver();
        await settle();
        expect(target.tabIndex).toBe(0);
        expect(fixture.rebuilds()).toBe(1);
      } finally {
        fixture.dispose();
      }
    }
  );

  it('merges DOM delivery into a sample already queued by the stylesheet notification', async () => {
    const fixture = entryFixture();
    try {
      await settle();
      fixture.observations.length = 0;
      (fixture.style.sheet!.cssRules[0] as CSSStyleRule).style.setProperty('visibility', 'visible');
      const button = document.createElement('button');
      button.tabIndex = 0;
      fixture.target.append(button);
      await Promise.resolve();
      fixture.deliver();
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      expect(fixture.rebuilds()).toBe(1);
    } finally {
      fixture.dispose();
    }
  });

  it('still rebuilds stylesheet-only dependencies without a DOM signal', async () => {
    const fixture = entryFixture();
    try {
      await settle();
      fixture.observations.length = 0;
      const rule = fixture.style.sheet!.cssRules[0] as CSSStyleRule;
      rule.style.setProperty('display', 'none');
      await settle();
      expect(fixture.rebuilds()).toBe(1);
      expect(rule.style.getPropertyValue('display')).toBe('none');
    } finally {
      fixture.dispose();
    }
  });

  it('retains a newer stylesheet invalidation raised during the current graph rebuild', async () => {
    const fixture = entryFixture();
    try {
      await settle();
      fixture.observations.length = 0;
      const query = fixture.target.querySelectorAll.bind(fixture.target);
      const rule = fixture.style.sheet!.cssRules[0] as CSSStyleRule;
      let changed = false;
      vi.spyOn(fixture.target, 'querySelectorAll').mockImplementation((selector: string) => {
        if (!changed) {
          changed = true;
          rule.style.setProperty('display', 'none');
        }
        return query(selector);
      });
      rule.style.setProperty('color', 'red');
      await settle();
      expect(changed).toBe(true);
      expect(fixture.rebuilds()).toBe(2);
      expect(rule.style.getPropertyValue('display')).toBe('none');
    } finally {
      fixture.dispose();
    }
  });

  it('cancels a queued stylesheet refresh when the entry is disabled', async () => {
    const fixture = entryFixture();
    try {
      await settle();
      fixture.observations.length = 0;
      (fixture.style.sheet!.cssRules[0] as CSSStyleRule).style.setProperty('display', 'none');
      // Let the window-wide notification enqueue the generation-owned sample,
      // then retire that generation before the sample is allowed to run.
      await Promise.resolve();
      fixture.observations.length = 0;
      fixture.setEntry(fixture.target, false);
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      expect(fixture.rebuilds()).toBe(0);
    } finally {
      fixture.dispose();
    }
  });

  it('does not rebuild a retired target when its replacement receives the pending signal', async () => {
    const fixture = entryFixture();
    const replacement = document.createElement('div');
    document.body.append(replacement);
    try {
      await settle();
      (fixture.style.sheet!.cssRules[0] as CSSStyleRule).style.setProperty('visibility', 'hidden');
      fixture.setEntry(replacement, true);
      fixture.observations.length = 0;
      await settle();
      expect(fixture.rebuilds()).toBe(0);
      expect(replacement.tabIndex).toBe(0);
      const button = document.createElement('button');
      button.tabIndex = 0;
      replacement.append(button);
      fixture.deliver();
      await settle();
      expect(replacement.hasAttribute('tabindex')).toBe(false);
    } finally {
      fixture.setEntry(replacement, false);
      fixture.dispose();
    }
  });
});

describe('WC external entry invalidation preserves native attribute changes', () => {
  const relationalStyle =
    'body:has(> [data-entry-external="hidden"]) .entry-refresh-button { visibility: hidden; }';

  function externalFixture() {
    const fixture = entryFixture(relationalStyle);
    const button = document.createElement('button');
    button.className = 'entry-refresh-button';
    fixture.target.append(button);
    const external = document.createElement('aside');
    external.className = 'entry-external-marker';
    external.setAttribute('style', 'color: red;');
    external.setAttribute('data-entry-external', 'visible');
    document.body.append(external);
    return { fixture, button, external };
  }

  it.each(['class', 'style', 'data-entry-external'])(
    'does not resample an unchanged external %s attribute',
    async (attribute) => {
      const { fixture, external } = externalFixture();
      try {
        await settle();
        const projected = fixture.target.getAttribute('tabindex');
        const computed = vi.spyOn(window, 'getComputedStyle');
        external.setAttribute(attribute, external.getAttribute(attribute)!);
        fixture.deliver();
        expect(
          fixture.delivered.some(
            (record) => record.target === external && record.attributeName === attribute
          )
        ).toBe(true);
        await settle();
        expect(computed).not.toHaveBeenCalled();
        expect(fixture.target.getAttribute('tabindex')).toBe(projected);
      } finally {
        fixture.dispose();
      }
    }
  );

  it('still resamples an external A to B to A attribute batch', async () => {
    const { fixture, external } = externalFixture();
    try {
      await settle();
      const computed = vi.spyOn(window, 'getComputedStyle');
      external.setAttribute('data-entry-external', 'hidden');
      external.setAttribute('data-entry-external', 'visible');
      fixture.deliver();
      expect(
        fixture.delivered.some(
          (record) => record.target === external && record.oldValue === 'hidden'
        )
      ).toBe(true);
      await settle();
      expect(computed).toHaveBeenCalled();
    } finally {
      fixture.dispose();
    }
  });

  it('retains an external change raised by an author during an unchanged write', async () => {
    const { fixture, button, external } = externalFixture();
    try {
      const nativeGetComputedStyle = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudoElement) => {
        const computed = nativeGetComputedStyle(element, pseudoElement);
        if (element !== button) return computed;
        // Happy DOM does not reevaluate this native relational selector. Supply
        // only the platform style result, as in the original observer controls.
        return new Proxy(computed, {
          get(target, property) {
            if (property === 'visibility')
              return external.getAttribute('data-entry-external') === 'hidden'
                ? 'hidden'
                : 'visible';
            return Reflect.get(target, property, target);
          },
        });
      });
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
      const name = `entry-external-author-${++authorSerial}`;
      customElements.define(
        name,
        class extends HTMLElement {
          static observedAttributes = ['data-input'];
          attributeChangedCallback() {
            external.setAttribute('data-entry-external', 'hidden');
          }
        }
      );
      const author = document.createElement(name);
      author.setAttribute('data-input', 'same');
      document.body.append(author);
      external.setAttribute('data-entry-external', 'visible');
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);

      author.setAttribute('data-input', 'same');
      fixture.deliver();
      await settle();
      expect(fixture.target.tabIndex).toBe(0);

      external.setAttribute('data-entry-external', 'visible');
      await settle();
      expect(fixture.target.hasAttribute('tabindex')).toBe(false);
    } finally {
      fixture.dispose();
    }
  });
});
