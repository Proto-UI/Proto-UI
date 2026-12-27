import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core';
import { createHostSurfaceProjection } from '@proto.ui/adapter-base';
import { FOCUS_SET_ENTRY_FOCUSABLE_CAP } from '@proto.ui/module-focus';
import { OVERLAY_GLOBAL_MOUNT_CAP } from '@proto.ui/module-overlay';
import {
  PRESENCE_PRESENTATION_SINK_CAP,
  RESIDENT_MOTION_SINK_CAP,
  type PresencePresentationSink,
  type ResidentMotionSink,
} from '@proto.ui/module-feedback';
import { AdaptToWebComponent } from '../src/adapt';
import {
  adoptWebComponentPortalProjections,
  createWebComponentPortalMount,
} from '../src/portal-mount';
import { createWebComponentModules } from '../src/runtime/modules';
import { collectEntryStyleDependencies } from '../src/runtime/focus-entry-selector';

let tagSeq = 0;
const nextTag = (name: string) => `pui-w7d-${name}-${++tagSeq}`;

const disposals: Array<() => void> = [];
const settle = async () => {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  await (
    window as unknown as { happyDOM?: { waitUntilComplete(): Promise<void> } }
  ).happyDOM?.waitUntilComplete();
};

afterEach(async () => {
  for (const dispose of disposals.splice(0).reverse()) {
    try {
      dispose();
    } catch {}
  }
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  await settle();
  vi.restoreAllMocks();
});

describe('portal rebind, surface lifecycle, and focus selector behavior', () => {
  it('does not let a stale unbindAdoption from a moved portal wipe out a sibling portal on the same owner', async () => {
    const ownerTag = nextTag('portal-owner');
    AdaptToWebComponent(
      definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: ownerTag,
        setup() {
          return (r) => r.slot();
        },
      }),
      { shadow: false, schedule: (task) => task() }
    );

    const owner = document.createElement(ownerTag);
    const originA = document.createElement('div');
    const portalA = document.createElement('div');
    originA.append(portalA);
    owner.append(originA);
    document.body.append(owner);
    await settle();

    const mountA = createWebComponentPortalMount();
    const mountB = createWebComponentPortalMount();
    mountA.mount(portalA);
    disposals.push(() => mountA.unmount(portalA));

    // Move originA outside owner (still connected) so Portal A detaches from owner's adoption set.
    document.body.append(originA);
    await settle();

    // Mount Portal B under the same owner, creating a fresh adoption set for owner.
    const originB = document.createElement('div');
    const portalB = document.createElement('div');
    originB.append(portalB);
    owner.append(originB);
    mountB.mount(portalB);
    disposals.push(() => mountB.unmount(portalB));

    // Unmounting Portal A must NOT clear owner's active adoption entry for Portal B.
    mountA.unmount(portalA);

    const otherDoc = document.implementation.createHTMLDocument('adopted-portals');
    adoptWebComponentPortalProjections(owner, otherDoc);
    expect(portalB.ownerDocument).toBe(otherDoc);
  });

  it('does not leak releasePortalDirection when OVERLAY_GLOBAL_MOUNT_CAP.mount is called on a detached target', () => {
    const el = document.createElement('div');
    const modules = createWebComponentModules({
      el,
      rootSurface: el,
      surfaceProjection: createHostSurfaceProjection(el),
      instanceToken: {} as never,
      router: { rootTarget: el, globalTarget: window },
      rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
      effectsPort: { queueStyle: vi.fn(), requestFlush: vi.fn() } as never,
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
    const overlayMount = modules.overlay!({ prototypeName: 'overlay-dir-test' }).find(
      ([key]) => key === OVERLAY_GLOBAL_MOUNT_CAP
    )![1] as { mount(t: HTMLElement): void; unmount(t: HTMLElement): void };

    const target = document.createElement('div');
    // 1. Call mount while target is detached (parentNode === null).
    overlayMount.mount(target);

    // 2. Insert target inside an RTL container and mount again.
    const rtl = document.createElement('div');
    rtl.setAttribute('dir', 'rtl');
    rtl.style.direction = 'rtl';
    rtl.append(target);
    document.body.append(rtl);
    overlayMount.mount(target);
    disposals.push(() => overlayMount.unmount(target));

    expect(target.parentNode).toBe(document.body);
    expect(target.getAttribute('dir')).toBe('rtl');
  });

  it('releases active presence sink when feedbackSurfaceProjection becomes null and clears dead sink on throwing release', () => {
    const el = document.createElement('div');
    const surface1 = document.createElement('div');
    const surface2 = document.createElement('div');
    document.body.append(el, surface1, surface2);

    let currentSurface: HTMLElement | null = surface1;
    let reenterOnRelease = false;
    let sink!: PresencePresentationSink;
    const offDoc = vi.fn(() => {
      if (reenterOnRelease) {
        reenterOnRelease = false;
        // Reentering release() during sink teardown must not re-invoke the retiring sink.
        sink.release(2);
      }
    });
    const subscribeDocumentChange = vi.fn(() => offDoc);
    const effectsPort = { queueStyle: vi.fn(), requestFlush: vi.fn() };

    const modules = createWebComponentModules({
      el,
      rootSurface: el,
      surfaceProjection: createHostSurfaceProjection(el),
      feedbackSurfaceProjection: {
        boundaryTarget: el,
        getSurfaceTarget: () => currentSurface,
        setSurfaceTarget(next) {
          currentSurface = next;
        },
        subscribeSurfaceTarget: () => () => {},
      },
      subscribeDocumentChange,
      instanceToken: {} as never,
      router: { rootTarget: el, globalTarget: window },
      rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
      effectsPort: effectsPort as never,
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

    sink = modules.feedback!({ prototypeName: 'rebind-sink-test' }).find(
      ([key]) => key === PRESENCE_PRESENTATION_SINK_CAP
    )![1] as PresencePresentationSink;

    const owner = Object.freeze({}) as any;
    const frame = (view: number, revision: number) =>
      ({
        view,
        revision,
        targetRevision: revision,
        style: tw('opacity-100'),
        owner: {
          owner,
          revision,
          phase: 'entering',
          attempt: { ownerEpoch: view, phaseAttempt: revision },
          completion: 'presentation',
          durationMs: 120,
          timeoutMs: 500,
        },
        closed: { opacity: 0 },
        entered: { opacity: 1 },
        easing: [0.32, 0.72, 0, 1],
        bind: () => {},
        complete: () => {},
      }) as any;

    // Commit on surface1 -> creates sink and subscribes document change.
    sink.commit(frame(1, 1));
    expect(subscribeDocumentChange).toHaveBeenCalledTimes(1);
    expect(offDoc).toHaveBeenCalledTimes(0);

    // Surface withdraws (becomes null) -> previous sink must be released before fallback style flush.
    currentSurface = null;
    sink.commit(frame(1, 2));
    expect(offDoc).toHaveBeenCalledTimes(1);
    expect(effectsPort.queueStyle).toHaveBeenCalled();

    // Commit on surface2, then reenter sink.release(2) during release -> must not re-invoke the dead sink.
    currentSurface = surface2;
    sink.commit(frame(2, 1));
    expect(subscribeDocumentChange).toHaveBeenCalledTimes(2);
    reenterOnRelease = true;
    sink.release(2);
    expect(offDoc).toHaveBeenCalledTimes(2);

    sink.release(2);
    expect(offDoc).toHaveBeenCalledTimes(2);
  });

  it('ignores stale-epoch release/commit and recovers when sink creation throws in createSurfaceRebindSink', () => {
    const el = document.createElement('div');
    const surface1 = document.createElement('div');
    document.body.append(el, surface1);
    disposals.push(() => {
      el.remove();
      surface1.remove();
    });

    let currentSurface: HTMLElement | null = surface1;
    const offDoc = vi.fn();
    const subscribeDocumentChange = vi.fn(() => offDoc);
    const offPalette = vi.fn();
    let failPaletteFactory = true;
    const effectsPort = { queueStyle: vi.fn(), requestFlush: vi.fn() };

    const modules = createWebComponentModules({
      el,
      rootSurface: el,
      surfaceProjection: createHostSurfaceProjection(el),
      feedbackSurfaceProjection: {
        boundaryTarget: el,
        getSurfaceTarget: () => currentSurface,
        setSurfaceTarget(next) {
          currentSurface = next;
        },
        subscribeSurfaceTarget: () => () => {},
      },
      subscribeDocumentChange,
      residentMotion: {
        palette() {
          if (failPaletteFactory) {
            failPaletteFactory = false;
            throw new Error('transient palette factory error');
          }
          return {
            current: () => ({ revision: 1, colors: { primary: [0, 0, 0, 1] as const } }),
            subscribe: () => offPalette,
          };
        },
      },
      instanceToken: {} as never,
      router: { rootTarget: el, globalTarget: window },
      rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
      effectsPort: effectsPort as never,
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

    const feedbackCaps = modules.feedback!({ prototypeName: 'rebind-sink-stale-test' });
    const presenceSink = feedbackCaps.find(
      ([key]) => key === PRESENCE_PRESENTATION_SINK_CAP
    )![1] as PresencePresentationSink;
    const motionSink = feedbackCaps.find(
      ([key]) => key === RESIDENT_MOTION_SINK_CAP
    )![1] as ResidentMotionSink;

    const owner = Object.freeze({}) as any;
    const presenceFrame = (view: number, revision: number) =>
      ({
        view,
        revision,
        targetRevision: revision,
        style: tw('opacity-100'),
        owner: {
          owner,
          revision,
          phase: 'entering',
          attempt: { ownerEpoch: view, phaseAttempt: revision },
          completion: 'presentation',
          durationMs: 120,
          timeoutMs: 500,
        },
        closed: { opacity: 0 },
        entered: { opacity: 1 },
        easing: [0.32, 0.72, 0, 1],
        bind: () => {},
        complete: () => {},
      }) as any;

    // 1. Stale release(1) while active on view 2 must not orphan the live presence projector.
    presenceSink.commit(presenceFrame(2, 1));
    expect(subscribeDocumentChange).toHaveBeenCalledTimes(1);
    presenceSink.release(1);
    expect(offDoc).toHaveBeenCalledTimes(0);
    presenceSink.release(2);
    expect(offDoc).toHaveBeenCalledTimes(1);

    // 2. Throwing sink factory must not poison cached surface with sink=null.
    const motionFrame = (view: number, revision: number) =>
      ({
        view,
        revision,
        style: tw('bg-primary'),
        declarations: [
          {
            properties: ['background-color'],
            durationMs: 120,
            easing: [0.32, 0.72, 0, 1],
          },
        ],
      }) as any;

    expect(() => motionSink.commit(motionFrame(2, 1))).toThrow('transient palette factory error');
    expect(() => motionSink.commit(motionFrame(2, 1))).not.toThrow();
    expect(offPalette).toHaveBeenCalledTimes(0);

    // 3. Stale older-view commit(view=1) must not lower wrapper view to 1 and orphan the live view=2 projector.
    motionSink.commit(motionFrame(1, 2));
    currentSurface = null;
    motionSink.commit(motionFrame(2, 2));
    expect(offPalette).toHaveBeenCalledTimes(1);
  });

  it('expands multi-level and @media-grouped CSS nesting in focus-entry-selector analysis', () => {
    const card = document.createElement('div');
    card.className = 'card';
    const body = document.createElement('div');
    body.className = 'body';
    const target = document.createElement('div');
    const button = document.createElement('button');
    target.append(button);
    body.append(target);
    card.append(body);
    document.body.append(card);

    // 1. Two-level nesting: .card:has(.flag) { & .body { & button { visibility: hidden; } } }
    const outerRule = {
      type: 1,
      selectorText: '.card:has(.flag)',
      parentRule: null,
      style: { length: 0, getPropertyValue: () => '' },
      cssRules: [] as any[],
    };
    const midRule = {
      type: 1,
      selectorText: '& .body',
      parentRule: outerRule,
      style: { length: 0, getPropertyValue: () => '' },
      cssRules: [] as any[],
    };
    const innerRule = {
      type: 1,
      selectorText: '& button',
      parentRule: midRule,
      style: {
        length: 1,
        0: 'visibility',
        getPropertyValue: (p: string) => (p === 'visibility' ? 'hidden' : ''),
      },
      cssRules: [] as any[],
    };
    midRule.cssRules = [innerRule];
    outerRule.cssRules = [midRule];

    const fakeDoc1 = {
      styleSheets: [{ cssRules: [outerRule] }],
      adoptedStyleSheets: [],
    } as unknown as Document;

    const [, , , relationalSubjects1] = collectEntryStyleDependencies(
      window,
      [fakeDoc1],
      target,
      [body, card, document.body, document.documentElement],
      false,
      new Set([target]),
      true
    );
    expect(relationalSubjects1.has(card)).toBe(true);

    // 2. Nesting across @media grouping rule (type === 4)
    const mediaParent = {
      type: 1,
      selectorText: '.card:has(.flag)',
      parentRule: null,
      style: { length: 0, getPropertyValue: () => '' },
      cssRules: [] as any[],
    };
    const mediaRule = {
      type: 4,
      media: { mediaText: '(min-width: 1px)' },
      parentRule: mediaParent,
      cssRules: [] as any[],
    };
    const mediaInner = {
      type: 1,
      selectorText: '& button',
      parentRule: mediaRule,
      style: {
        length: 1,
        0: 'visibility',
        getPropertyValue: (p: string) => (p === 'visibility' ? 'hidden' : ''),
      },
      cssRules: [] as any[],
    };
    mediaRule.cssRules = [mediaInner];
    mediaParent.cssRules = [mediaRule];

    const fakeDoc2 = {
      styleSheets: [{ cssRules: [mediaParent] }],
      adoptedStyleSheets: [],
    } as unknown as Document;

    const [, , , relationalSubjects2] = collectEntryStyleDependencies(
      window,
      [fakeDoc2],
      target,
      [body, card, document.body, document.documentElement],
      false,
      new Set([target]),
      true
    );
    expect(relationalSubjects2.has(card)).toBe(true);
  });

  it('tracks arbitrary entry attributes for scoped non-root :has() rules when attribute is added later', async () => {
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(
      '.scope-owner:has([data-hide-region]) .scoped-entry button[data-region] { visibility: hidden; }'
    );
    document.adoptedStyleSheets = [sheet];

    const scopeOwner = document.createElement('section');
    scopeOwner.className = 'scope-owner';
    const flagHost = document.createElement('div');
    const target = document.createElement('div');
    target.className = 'scoped-entry';
    const button = document.createElement('button');
    target.append(button);
    scopeOwner.append(flagHost, target);
    document.body.append(scopeOwner);

    const nativeGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((node: Element) => {
      const style = nativeGetComputedStyle(node);
      if (node === button) {
        const hidden =
          button.hasAttribute('data-region') && flagHost.hasAttribute('data-hide-region');
        return new Proxy(style, {
          get(obj, prop, receiver) {
            if (prop === 'visibility') return hidden ? 'hidden' : 'visible';
            const value = Reflect.get(obj, prop, receiver);
            return typeof value === 'function' ? value.bind(obj) : value;
          },
        });
      }
      return style;
    });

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
    const setEntry = modules.focus!({ prototypeName: 'scoped-entry' }).find(
      ([key]) => key === FOCUS_SET_ENTRY_FOCUSABLE_CAP
    )![1] as (
      target: HTMLElement,
      config: { strategy: 'descendant-first'; fallback: 'self' },
      enabled: boolean
    ) => void;
    const config = { strategy: 'descendant-first', fallback: 'self' } as const;
    setEntry(target, config, true);
    disposals.push(() => setEntry(target, config, false));

    await settle();
    expect(target.hasAttribute('tabindex')).toBe(false);

    // Dynamically add data-region to button, then toggle [data-hide-region] inside .scope-owner.
    button.setAttribute('data-region', '');
    await settle();
    flagHost.setAttribute('data-hide-region', '');
    await settle();
    expect(target.tabIndex).toBe(0);

    flagHost.removeAttribute('data-hide-region');
    await settle();
    expect(target.hasAttribute('tabindex')).toBe(false);
  });
});
