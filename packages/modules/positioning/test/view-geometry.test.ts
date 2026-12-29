import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import { CapsVault, SYS_CAP, type SystemCaps } from '@proto.ui/module-base';
import type { GeometrySample } from '@proto.ui/core/authoring';
import { GeometryAuthoringModuleImpl } from '../src/geometry-authoring';

function styleOf(patch: Record<string, string>): CSSStyleDeclaration {
  return patch as unknown as CSSStyleDeclaration;
}

describe('GeometryAuthoringModuleImpl on real DOM elements', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  function fixture(
    withHostCap: boolean,
    options?: { tag?: string; offsetWidth?: number; offsetHeight?: number }
  ) {
    const element = document.createElement(options?.tag ?? 'div');
    if (options?.offsetWidth !== undefined)
      Object.defineProperty(element, 'offsetWidth', {
        configurable: true,
        get: () => options.offsetWidth,
      });
    if (options?.offsetHeight !== undefined)
      Object.defineProperty(element, 'offsetHeight', {
        configurable: true,
        get: () => options.offsetHeight,
      });
    document.body.append(element);
    const observers: Array<{ disconnect: ReturnType<typeof vi.fn>; fire: () => void }> = [];
    const originalObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      readonly disconnect = vi.fn();
      constructor(private readonly callback: ResizeObserverCallback) {
        observers.push({
          disconnect: this.disconnect,
          fire: () => this.callback([], this as never),
        });
      }
      observe() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
    cleanups.push(() => {
      if (originalObserver) globalThis.ResizeObserver = originalObserver;
      else Reflect.deleteProperty(globalThis, 'ResizeObserver');
    });

    let computed = styleOf({
      display: 'block',
      boxSizing: 'border-box',
      width: '80px',
      height: '20px',
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => computed);
    vi.spyOn(element, 'getClientRects').mockImplementation(
      () => (computed.display === 'none' ? [] : [{}]) as unknown as DOMRectList
    );
    // A transform scales the painted rect; layout size must stay untransformed.
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 160,
          bottom: 40,
          width: 160,
          height: 40,
          toJSON() {},
        }) as DOMRect
    );

    const caps = new CapsVault();
    const sys = {
      ensureSetup() {},
      ensureCallback() {},
      isDisposed: () => false,
      getCallbackCtx: () => undefined,
      deferAfterCallback: (callback: () => void) => callback(),
    } as unknown as SystemCaps;
    caps.attachBase([[SYS_CAP, sys]]);
    if (withHostCap) caps.attach([[HOST_ELEMENT_CAP, element]]);
    const module = new GeometryAuthoringModuleImpl(caps);
    module.setCallbackDispatcher((callback) => callback());
    const samples: GeometrySample[] = [];
    const handle = module.declare({ mode: 'exact', report: (sample) => samples.push(sample) });
    return {
      element,
      module,
      handle,
      samples,
      observers,
      setComputed(next: Record<string, string>) {
        computed = styleOf(next);
      },
    };
  }

  it('measures untransformed border-box, treats display:none as unmeasurable, and handles superseded/unmount', () => {
    const f = fixture(true);
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      requested: 1,
      revision: 1,
      status: 'acknowledged',
      measurable: true,
      width: 80,
      height: 20,
    });

    f.setComputed({
      display: 'none',
      boxSizing: 'border-box',
      width: '80px',
      height: '20px',
    });
    f.handle.sync({ revision: 2, request: 2 });
    f.handle.sync({ revision: 3, request: 3 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-2)).toMatchObject({
      requested: 2,
      revision: 3,
      status: 'superseded',
      measurable: false,
      width: 0,
      height: 0,
    });
    expect(f.samples.at(-1)).toMatchObject({
      requested: 3,
      revision: 3,
      status: 'acknowledged',
      measurable: false,
      width: 0,
      height: 0,
    });

    f.setComputed({
      display: 'block',
      boxSizing: 'content-box',
      width: '60px',
      height: '10px',
      paddingLeft: '5px',
      paddingRight: '5px',
      paddingTop: '2px',
      paddingBottom: '2px',
      borderLeftWidth: '1px',
      borderRightWidth: '1px',
      borderTopWidth: '1px',
      borderBottomWidth: '1px',
    });
    f.handle.sync({ revision: 4, request: 4 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({ width: 72, height: 16 });

    const observer = f.observers.at(-1)!;
    f.module.onMountPhase('detached', 1);
    expect(observer.disconnect).toHaveBeenCalled();
    f.module.dispose();
  });

  it('replays the latest revision and request after detach and reattach', () => {
    const f = fixture(true);
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      requested: 1,
      revision: 1,
      status: 'acknowledged',
      measurable: true,
      width: 80,
      height: 20,
    });

    f.module.onMountPhase('detached', 1);
    f.handle.sync({ revision: 2, request: 2 });
    expect(f.samples).toHaveLength(1);
    f.module.onMountPhase('mounting', 2);
    f.module.onMountPhase('mounted', 2);
    expect(f.samples.at(-1)).toMatchObject({
      requested: 2,
      revision: 2,
      status: 'acknowledged',
      measurable: true,
      width: 80,
      height: 20,
    });
    f.module.dispose();
  });

  it('uses untransformed layout size for non-replaced inline roots instead of ignored CSS dimensions', () => {
    const f = fixture(true, { tag: 'span', offsetWidth: 50, offsetHeight: 18 });
    f.setComputed({
      display: 'inline',
      boxSizing: 'content-box',
      width: '200px',
      height: '100px',
    });
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      requested: 1,
      revision: 1,
      status: 'acknowledged',
      measurable: true,
      width: 50,
      height: 18,
    });
    f.module.dispose();
  });

  it('commits the revision captured for each render instead of a later published revision', () => {
    const f = fixture(true);
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    f.handle.beginRender();
    f.handle.sync({ revision: 2, request: 2 });
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      requested: 1,
      revision: 1,
      status: 'acknowledged',
      measurable: true,
      width: 80,
      height: 20,
    });
    expect(f.samples.some((sample) => sample.requested === 2)).toBe(false);

    f.setComputed({
      display: 'block',
      boxSizing: 'border-box',
      width: '90px',
      height: '30px',
    });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      requested: 2,
      revision: 2,
      status: 'acknowledged',
      measurable: true,
      width: 90,
      height: 30,
    });
    f.module.dispose();
  });

  it('keeps computed sizing for replaced inline roots', () => {
    const f = fixture(true, { tag: 'img', offsetWidth: 50, offsetHeight: 18 });
    f.setComputed({
      display: 'inline',
      boxSizing: 'border-box',
      width: '200px',
      height: '100px',
    });
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    f.handle.beginRender();
    f.module.afterRenderCommit();
    expect(f.samples.at(-1)).toMatchObject({
      status: 'acknowledged',
      measurable: true,
      width: 200,
      height: 100,
    });
    f.module.dispose();
  });

  it('reports host-unavailable when the host has no element capability', () => {
    const f = fixture(false);
    f.module.onMountPhase('mounting', 1);
    f.module.onMountPhase('mounted', 1);
    f.handle.sync({ revision: 1, request: 1 });
    expect(f.samples.at(-1)).toMatchObject({
      requested: 1,
      status: 'host-unavailable',
      measurable: false,
      width: 0,
      height: 0,
    });
    f.module.dispose();
  });
});
