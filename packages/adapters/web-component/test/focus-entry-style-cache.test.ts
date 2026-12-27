import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostSurfaceProjection } from '@proto.ui/adapter-base';
import { FOCUS_SET_ENTRY_FOCUSABLE_CAP } from '@proto.ui/module-focus';
import { createWebComponentModules } from '../src/runtime/modules';
import { collectEntryStyleDependencies } from '../src/runtime/focus-entry-selector';
import { watchEntryStyleInvalidation } from '../src/runtime/focus-entry-window-watches';

const disposals: Array<() => void> = [];
let serial = 0;
const settle = async () => {
  await Promise.resolve();
  await (
    window as unknown as { happyDOM: { waitUntilComplete(): Promise<void> } }
  ).happyDOM.waitUntilComplete();
};

afterEach(async () => {
  for (const dispose of disposals.splice(0)) dispose();
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  await settle();
  vi.restoreAllMocks();
});

function entryFixture(populate?: (target: HTMLElement) => HTMLElement) {
  const target = document.createElement('div');
  const name = `entry-style-cache-${++serial}`;
  target.className = name;
  const knob = populate?.(target) ?? document.createElement('div');
  if (!knob.parentNode) target.append(knob);
  const button = document.createElement('button');
  knob.append(button);
  document.body.append(target);

  const modules = createWebComponentModules({
    el: target,
    rootSurface: target,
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
  const set = modules.focus!({ prototypeName: name }).find(
    ([key]) => key === FOCUS_SET_ENTRY_FOCUSABLE_CAP
  )![1] as (
    target: HTMLElement,
    config: { strategy: 'descendant-first'; fallback: 'self' },
    enabled: boolean
  ) => void;
  const config = { strategy: 'descendant-first', fallback: 'self' } as const;
  set(target, config, true);
  const dispose = () => set(target, config, false);
  disposals.push(dispose);
  return { target, knob, button, dispose };
}

function countCssRulesReads(sheet: CSSStyleSheet) {
  let current = sheet.cssRules;
  const reads = vi.fn(() => current);
  Object.defineProperty(sheet, 'cssRules', {
    configurable: true,
    get: reads,
    set: (next: CSSRuleList) => {
      current = next;
    },
  });
  return reads;
}

describe('WC focus entry stylesheet plan cache', () => {
  it('does not re-walk cssRules across simulated Slider drag frames and attribute rebuilds', () => {
    const watch = watchEntryStyleInvalidation(window, () => {});
    disposals.push(() => watch?.dispose());
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(
      Array.from(
        { length: 500 },
        (_, i) => `.cache-util-${i} { background-color: rgb(${i % 255}, 0, 0); }`
      ).join('\n') +
        '\n.cache-drag-entry:has(.cache-flag) .knob { visibility: hidden; }' +
        '\n@media (min-width: 10px) { .cache-util-1 { color: red; } }'
    );
    document.adoptedStyleSheets = [sheet];
    const { target, knob, button } = entryFixture((target) => {
      target.classList.add('cache-drag-entry');
      const knob = document.createElement('div');
      knob.className = 'knob';
      return knob;
    });
    const observedRoots = new Set<Node>([target]);
    const scan = () =>
      collectEntryStyleDependencies(
        window,
        [document],
        target,
        [document.body, document.documentElement],
        false,
        observedRoots,
        true
      );

    const reads = countCssRulesReads(sheet);
    scan();
    expect(reads).toHaveBeenCalledTimes(1);
    reads.mockClear();

    // Inline geometry / custom property / attribute writes between scans must
    // never force the unchanged stylesheet's rule tree to be re-walked.
    for (let frame = 0; frame < 60; frame += 1) {
      knob.style.left = `${frame}px`;
      knob.style.setProperty('--knob-progress', `${frame}%`);
      knob.style.visibility = 'visible';
      knob.setAttribute('data-drag-frame', String(frame));
      button.className = `drag-state-${frame}`;
      scan();
    }
    expect(reads).not.toHaveBeenCalled();
  });

  it('re-reads 0 cssRules across live MutationObserver drag frames mutating style, aria-valuenow, data-* and class', async () => {
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(
      Array.from(
        { length: 500 },
        (_, i) => `.cache-live-util-${i} { background-color: rgb(${i % 255}, 0, 0); }`
      ).join('\n') +
        '\n.cache-live-entry:has(.cache-live-flag) .knob { outline-color: red; }' +
        '\n@media (min-width: 10px) { .cache-live-util-1 { color: red; } }'
    );
    document.adoptedStyleSheets = [sheet];
    const { knob, button } = entryFixture((target) => {
      target.classList.add('cache-live-entry');
      const knob = document.createElement('div');
      knob.className = 'knob';
      knob.setAttribute('role', 'slider');
      return knob;
    });
    await settle();
    // Happy DOM's own getComputedStyle cascade also reads sheet.cssRules; count
    // only rule walks initiated from focus-entry-selector.
    let current = sheet.cssRules;
    const observerReads = vi.fn();
    const computedStyleSpy = vi.spyOn(window, 'getComputedStyle');
    Object.defineProperty(sheet, 'cssRules', {
      configurable: true,
      get() {
        if ((new Error().stack ?? '').includes('focus-entry-selector')) observerReads();
        return current;
      },
      set: (next: CSSRuleList) => {
        current = next;
      },
    });
    // Warm one live rebuild while cache is already populated.
    knob.setAttribute('data-drag-frame', '-1');
    await settle();
    observerReads.mockClear();
    computedStyleSpy.mockClear();

    for (let frame = 0; frame < 20; frame += 1) {
      knob.style.left = `${frame}px`;
      knob.style.setProperty('--knob-progress', `${frame * 5}%`);
      knob.setAttribute('aria-valuenow', String(frame));
      knob.setAttribute('data-drag-frame', String(frame));
      knob.className = `knob cache-drag-step-${frame % 3}`;
      button.style.opacity = String(frame / 20);
      await settle();
    }
    expect(computedStyleSpy).toHaveBeenCalled();
    expect(observerReads).not.toHaveBeenCalled();

    // Positive control: a real CSSOM rule insertion invalidates and forces the
    // observer to walk sheet.cssRules again on the next live rebuild.
    sheet.insertRule('.cache-live-forced { visibility: visible; }', 0);
    await settle();
    expect(observerReads.mock.calls.length).toBeGreaterThan(0);
  });

  it('never reads or writes the cache while unwatched and refreshes after remount across an unwatched CSSOM gap', () => {
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync('.cache-gap-base { color: black; }');
    const target = document.createElement('div');
    target.className = 'cache-gap-base';
    const button = document.createElement('button');
    target.append(button);
    document.body.append(target);
    const fakeRoot = { styleSheets: [sheet], adoptedStyleSheets: [] } as unknown as Document;
    const scan = () =>
      collectEntryStyleDependencies(window, [fakeRoot], target, [], false, new Set([target]), true);

    const firstWatch = watchEntryStyleInvalidation(window, () => {});
    const reads = countCssRulesReads(sheet);
    expect(scan()[1]).toBe(0);
    expect(reads).toHaveBeenCalledTimes(1);

    // Last subscriber disposes: prototype patches and document observer detach.
    firstWatch?.dispose();
    reads.mockClear();
    sheet.insertRule('body:has(.cache-gap-flag) .cache-gap-base button { visibility: hidden; }', 0);
    sheet.insertRule('@media (min-width: 2727px) { .cache-gap-media { color: red; } }', 1);
    const unwatchedReadsAfterMutations = reads.mock.calls.length;

    // Unwatched scans read cssRules live on every call and never touch cache.
    const duringGap = scan();
    expect(reads.mock.calls.length).toBeGreaterThan(unwatchedReadsAfterMutations);
    expect(duringGap[1]).toBeGreaterThan(0);
    expect(duringGap[0].some((list) => list.media.includes('2727px'))).toBe(true);
    reads.mockClear();
    scan();
    expect(reads).toHaveBeenCalled();

    // Remount a new watch, then mutate while watched again: cache starts clean.
    const secondWatch = watchEntryStyleInvalidation(window, () => {});
    disposals.push(() => secondWatch?.dispose());
    reads.mockClear();
    const remounted = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(remounted[1]).toBeGreaterThan(0);
    expect(remounted[0].some((list) => list.media.includes('2727px'))).toBe(true);

    reads.mockClear();
    scan();
    expect(reads).not.toHaveBeenCalled();

    // A second dispose/replaceSync/remount cycle also invalidates fresh.
    secondWatch?.dispose();
    sheet.replaceSync('.cache-gap-base { color: blue; }');
    const thirdWatch = watchEntryStyleInvalidation(window, () => {});
    disposals.push(() => thirdWatch?.dispose());
    reads.mockClear();
    const afterReplace = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(afterReplace[1]).toBe(0);
  });

  it('serves repeat scans from cache and synchronously invalidates on CSSOM rule edits', () => {
    const watch = watchEntryStyleInvalidation(window, () => {});
    disposals.push(() => watch?.dispose());
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync('.cache-unit { color: black; }');
    const target = document.createElement('div');
    target.className = 'cache-unit';
    const button = document.createElement('button');
    target.append(button);
    document.body.append(target);
    const fakeRoot = {
      styleSheets: [sheet],
      adoptedStyleSheets: [],
    } as unknown as Document;
    const scan = () =>
      collectEntryStyleDependencies(
        window,
        [fakeRoot],
        target,
        [document.body, document.documentElement],
        false,
        new Set([target]),
        true
      );

    const reads = countCssRulesReads(sheet);
    const initial = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(initial[1]).toBe(0);

    // Repeat scans with no CSSOM change read zero cssRules.
    reads.mockClear();
    scan();
    scan();
    expect(reads).not.toHaveBeenCalled();

    // Synchronous insertRule invalidates immediately (1 re-read for our scan).
    sheet.insertRule('body:has(.cache-flag) .cache-unit button { visibility: hidden; }', 0);
    reads.mockClear();
    const afterInsert = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(afterInsert[1]).toBeGreaterThan(0);

    // selectorText edit on an existing rule refreshes its cached syntax.
    const inserted = sheet.cssRules[0] as CSSStyleRule;
    inserted.selectorText = '.cache-unrelated:has(.cache-other-flag) .cache-unit button';
    reads.mockClear();
    const afterSelector = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(afterSelector[1]).toBe(0);

    // Media rule insertion refreshes the media dependency list.
    sheet.insertRule('@media (min-width: 3210px) { .cache-m { color: red; } }', 0);
    reads.mockClear();
    const afterMedia = scan();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(afterMedia[0].length).toBeGreaterThan(afterSelector[0].length);

    // deleteRule and replaceSync both refresh the plan.
    sheet.deleteRule(0);
    reads.mockClear();
    scan();
    expect(reads).toHaveBeenCalledTimes(1);

    sheet.replaceSync('.cache-unit { visibility: hidden; }');
    reads.mockClear();
    scan();
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('updates live focus-entry visibility and media dependencies after <style>, CSSOM and adoptedStyleSheets changes', async () => {
    const mediaSpy = vi.spyOn(window, 'matchMedia');
    const style = document.createElement('style');
    style.textContent = '.cache-style-owner .knob button { visibility: visible; }';
    document.body.append(style);
    const { target, button } = entryFixture((target) => {
      target.classList.add('cache-style-owner');
      const knob = document.createElement('div');
      knob.className = 'knob';
      return knob;
    });
    await settle();
    expect(target.hasAttribute('tabindex')).toBe(false);
    mediaSpy.mockClear();

    // <style> textContent change refreshes cached rules and media queries.
    style.textContent = '@media (min-width: 2461px) { .cache-mutated { color: red; } }';
    await settle();
    expect(mediaSpy.mock.calls.some(([query]) => String(query).includes('min-width: 2461px'))).toBe(
      true
    );
    mediaSpy.mockClear();

    // Reassigning document.adoptedStyleSheets visits the new sheets immediately.
    const adopted = new window.CSSStyleSheet();
    adopted.replaceSync('@media (min-width: 2582px) { .cache-adopted { color: blue; } }');
    document.adoptedStyleSheets = [adopted];
    await settle();
    expect(mediaSpy.mock.calls.some(([query]) => String(query).includes('min-width: 2582px'))).toBe(
      true
    );

    // Inline visibility writes during drag frames keep projecting through
    // unchanged cached stylesheets.
    button.style.visibility = 'hidden';
    await settle();
    expect(target.tabIndex).toBe(0);
    button.style.visibility = 'visible';
    await settle();
    expect(target.hasAttribute('tabindex')).toBe(false);
  });

  it('invalidates cached summaries when rules are inserted into a ShadowRoot adopted sheet', async () => {
    const mediaSpy = vi.spyOn(window, 'matchMedia');
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowTarget = document.createElement('div');
    const shadowButton = document.createElement('button');
    shadowTarget.append(shadowButton);
    shadow.append(shadowTarget);
    document.body.append(host);
    const shadowSheet = new window.CSSStyleSheet();
    shadowSheet.replaceSync('.cache-shadow-initial { color: gray; }');
    shadow.adoptedStyleSheets = [shadowSheet];

    const modules = createWebComponentModules({
      el: host,
      rootSurface: host,
      surfaceProjection: createHostSurfaceProjection(host),
      instanceToken: {} as never,
      router: { rootTarget: host, globalTarget: window },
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
    const set = modules.focus!({ prototypeName: 'cache-shadow-entry' }).find(
      ([key]) => key === FOCUS_SET_ENTRY_FOCUSABLE_CAP
    )![1] as (
      target: HTMLElement,
      config: { strategy: 'descendant-first'; fallback: 'self' },
      enabled: boolean
    ) => void;
    set(shadowTarget, { strategy: 'descendant-first', fallback: 'self' }, true);
    disposals.push(() =>
      set(shadowTarget, { strategy: 'descendant-first', fallback: 'self' }, false)
    );
    await settle();
    mediaSpy.mockClear();

    shadowSheet.insertRule(
      '@media (min-width: 2693px) { .cache-shadow-inserted { color: pink; } }',
      0
    );
    await settle();
    expect(mediaSpy.mock.calls.some(([query]) => String(query).includes('min-width: 2693px'))).toBe(
      true
    );
  });

  it('leaves opaque cross-origin sheets uncached and conservative on every scan', () => {
    const target = document.createElement('div');
    const button = document.createElement('button');
    target.append(button);
    document.body.append(target);
    const readSpy = vi.fn();
    const opaque = {
      media: { mediaText: '(min-width: 11px)' },
    } as unknown as CSSStyleSheet;
    Object.defineProperty(opaque, 'cssRules', {
      configurable: true,
      get() {
        readSpy();
        throw new DOMException('SecurityError', 'SecurityError');
      },
    });
    const fakeRoot = { styleSheets: [opaque], adoptedStyleSheets: [] } as unknown as Document;
    const roots = [fakeRoot];
    const first = collectEntryStyleDependencies(
      window,
      roots,
      target,
      [],
      false,
      new Set([target]),
      true
    );
    const second = collectEntryStyleDependencies(
      window,
      roots,
      target,
      [],
      false,
      new Set([target]),
      true
    );
    expect(readSpy).toHaveBeenCalledTimes(2);
    expect(first[1]).toBe(1);
    expect(second[1]).toBe(1);
    expect(second[6]).toBe(true);
  });
});
