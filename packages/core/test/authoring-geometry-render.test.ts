import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import { definePrototype, type GeometrySample } from '@proto.ui/core/authoring';
import { CapsVault, SYS_CAP, type SystemCaps } from '@proto.ui/module-base';
import { GeometryAuthoringModuleImpl } from '../../modules/positioning/src/geometry-authoring';
import { createTestHarness } from './helpers/authoring-harness';

describe('0.4 view.geometry render scheduling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('requests one host render for geometry-only changes and merges it with renderer updates', () => {
    const syncs: Array<{ revision: number; request: number }> = [];
    const declareGeometry = vi.fn(() => ({
      sync: (request: { revision: number; request: number }) => {
        syncs.push(request);
      },
    }));
    const harness = createTestHarness({
      facades: { positioning: { declareGeometry } },
    });
    const proto = definePrototype({
      name: 'geometry-render',
      setup(def) {
        const revision = def.state.define<number>('revision', { initialize: () => 1 });
        const noise = def.state.define<number>('noise', { initialize: () => 0 });
        const bumpGeometry = def.action('bumpGeometry', (run) => {
          run.set(revision, 2);
        });
        const bumpBoth = def.action('bumpBoth', (run) => {
          run.set(revision, 3);
          run.set(noise, 2);
        });
        const bumpRender = def.action('bumpRender', (run) => {
          run.set(noise, 1);
        });
        def.view.geometry({ revision });
        def.expose.action('bumpGeometry', bumpGeometry);
        def.expose.action('bumpBoth', bumpBoth);
        def.expose.action('bumpRender', bumpRender);
        return (r) => r.el('div', {}, [String(r.get(noise))]);
      },
    });
    const mounted = harness.mount(proto);
    mounted.render();
    expect(syncs).toEqual([{ revision: 1, request: 1 }]);
    expect(harness.updates).toBe(0);

    (harness.exposes.get('bumpGeometry') as () => void)();
    expect(syncs.at(-1)).toEqual({ revision: 2, request: 2 });
    expect(harness.updates).toBe(1);

    // The same revision and request do not schedule another host render.
    (harness.exposes.get('bumpGeometry') as () => void)();
    expect(harness.updates).toBe(1);

    (harness.exposes.get('bumpRender') as () => void)();
    expect(harness.updates).toBe(2);

    (harness.exposes.get('bumpBoth') as () => void)();
    expect(syncs.at(-1)).toEqual({ revision: 3, request: 3 });
    expect(harness.updates).toBe(3);
    mounted.dispose();
  });

  it('receives a geometry ack after committing the render requested by a geometry-only change', () => {
    const element = document.createElement('div');
    document.body.append(element);
    const originalObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      vi.spyOn(window, 'getComputedStyle').mockImplementation(
        () =>
          ({
            display: 'block',
            boxSizing: 'border-box',
            width: '80px',
            height: '20px',
          }) as unknown as CSSStyleDeclaration
      );
      vi.spyOn(element, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList);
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
      caps.attach([[HOST_ELEMENT_CAP, element]]);
      const module = new GeometryAuthoringModuleImpl(caps);
      module.setCallbackDispatcher((callback) => callback());

      const samples: GeometrySample[] = [];
      const harness = createTestHarness({
        facades: {
          positioning: {
            declareGeometry: (options: {
              mode?: 'exact' | 'at-least';
              report?: (sample: GeometrySample) => void;
            }) => module.declare(options),
          },
        },
      });
      const proto = definePrototype({
        name: 'geometry-render-commit',
        setup(def) {
          const revision = def.state.define<number>('revision', { initialize: () => 1 });
          const noise = def.state.define<number>('noise', { initialize: () => 0 });
          const onSample = def.action<[GeometrySample], void>('onSample', (_run, sample) => {
            samples.push(sample);
          });
          const bumpGeometry = def.action('bumpGeometry', (run) => {
            run.set(revision, 2);
          });
          def.view.geometry({ revision, onSample });
          def.expose.action('bumpGeometry', bumpGeometry);
          return (r) => r.el('div', {}, [String(r.get(noise))]);
        },
      });
      const mounted = harness.mount(proto);
      module.onMountPhase('mounting', 1);
      module.onMountPhase('mounted', 1);
      mounted.render();
      expect(samples.at(-1)).toMatchObject({
        requested: 1,
        revision: 1,
        status: 'acknowledged',
        measurable: true,
        width: 80,
        height: 20,
      });
      const updates = harness.updates;

      (harness.exposes.get('bumpGeometry') as () => void)();
      expect(harness.updates).toBe(updates + 1);
      expect(samples).toHaveLength(1);
      mounted.render();
      module.afterRenderCommit();
      expect(samples.at(-1)).toMatchObject({
        requested: 2,
        revision: 2,
        status: 'acknowledged',
        measurable: true,
        width: 80,
        height: 20,
      });
      module.dispose();
      mounted.dispose();
    } finally {
      if (originalObserver) globalThis.ResizeObserver = originalObserver;
      else Reflect.deleteProperty(globalThis, 'ResizeObserver');
    }
  });
});
