import { afterEach, describe, expect, it, vi } from 'vitest';
import { tw, type ShaderPresentationDeclaration } from '@proto.ui/core';
import { createWebShaderPresentationSink } from '../src/material/shader-webgl2';
import { createWebShaderPresenter } from '../src/material/shader-webgl2-host';
import * as shaderHost from '../src/material/shader-webgl2-host';
import {
  createWebShaderScenePresenter,
  type WebShaderCanvasSceneLease,
  type WebShaderScenePublication,
} from '../src/material/shader-scene-host';

const disposers: Array<() => void> = [];

afterEach(() => {
  while (disposers.length) disposers.pop()!();
  vi.restoreAllMocks();
});

const pixelsDeclaration = (): ShaderPresentationDeclaration => ({
  version: 1,
  source: {
    kind: 'owned-pixels',
    width: 1,
    height: 1,
    pixels: [255, 0, 0, 255],
    colorSpace: 'linear-srgb',
    alpha: 'premultiplied',
    origin: 'top-left',
  },
  passes: [{ id: 'copy', kernel: 'copy-rgba8-v1', input: '$source' }],
  output: 'copy',
  fallback: [0.2, 0.4, 0.6, 1],
});

const sceneDeclaration = (): ShaderPresentationDeclaration => ({
  version: 1,
  source: { kind: 'owned-scene', slot: 'scene' },
  passes: [{ id: 'copy', kernel: 'copy-rgba8-v1', input: '$source' }],
  output: 'copy',
  fallback: [0.2, 0.4, 0.6, 1],
});

describe('adapter-base wave-6 shader teardown & shadow-observer regressions', () => {
  it('retires active lease and restores styles when a ShadowRoot-hosted root is removed', async () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const root = document.createElement('div');
    root.style.backgroundImage = 'linear-gradient(red, blue)';
    shadow.append(root);
    document.body.append(host);
    disposers.push(() => host.remove());

    const presenter = createWebShaderPresenter({
      root: () => root,
      prepare: () => {},
    });
    disposers.push(() => presenter.dispose());

    presenter.commit(
      { view: 1, revision: 1, key: 'shadow-test', fallback: [0.1, 0.2, 0.3, 1] },
      null,
      () => {},
      () => true,
      'shader-program-absent'
    );
    expect(root.style.backgroundImage).toBe('none');
    expect(presenter.diagnostics()).toEqual(['shader-program-absent']);

    // Removing the root inside the ShadowRoot must be observed and retire the lease.
    root.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(root.style.backgroundImage).toBe('linear-gradient(red, blue)');
    expect(presenter.diagnostics()).toContain('shader-root-unavailable');
  });

  it('preserves diagnostics emitted during presenter.dispose() across source switch and fallback retirement', () => {
    const root = document.createElement('div');
    document.body.append(root);
    disposers.push(() => root.remove());

    const effects = { queueStyle: vi.fn(), requestFlush: vi.fn() };
    let allowScene = false;
    const sceneDispose = vi.fn();
    const sink = createWebShaderPresentationSink(() => root, effects, {
      createScenePresenter: () => {
        if (!allowScene) throw new Error('scene host unavailable yet');
        return {
          commit: vi.fn(),
          release: vi.fn(),
          dispose: sceneDispose,
          diagnostics: () => ['scene-diag'],
        };
      },
    });

    // 1. Factory failure fallback acquires physical presenter on root.
    sink.commit({ view: 1, revision: 1, style: tw(''), declaration: sceneDeclaration() });
    expect(root.style.backgroundImage).toBe('none');

    // Mutate owned paint externally so fallback.dispose() emits shader-paint-ownership-lost during dispose.
    root.style.backgroundImage = 'url("external")';
    allowScene = true;
    sink.commit({ view: 1, revision: 2, style: tw(''), declaration: sceneDeclaration() });
    expect(sink.diagnostics?.()).toContain('shader-paint-ownership-lost');

    // 2. Switch from owned-scene to owned-pixels, then back to owned-scene while removeProperty throws on dispose.
    sink.commit({ view: 1, revision: 3, style: tw(''), declaration: pixelsDeclaration() });
    expect(sceneDispose).toHaveBeenCalledOnce();
    expect(sink.diagnostics?.()).toContain('scene-diag');

    const removeSpy = vi.spyOn(root.style, 'removeProperty').mockImplementation(() => {
      throw new Error('style removal rejected');
    });
    sink.commit({ view: 1, revision: 4, style: tw(''), declaration: sceneDeclaration() });
    removeSpy.mockRestore();
    expect(sink.diagnostics?.()).toContain('shader-paint-cleanup-failed');
  });

  it('preserves diagnostics in finally when presenter.dispose() or scene.dispose() throws', () => {
    const root = document.createElement('div');
    document.body.append(root);
    disposers.push(() => root.remove());

    const effects = { queueStyle: vi.fn(), requestFlush: vi.fn() };
    const sceneDispose = vi.fn(() => {
      throw new Error('scene dispose boom');
    });
    const sink = createWebShaderPresentationSink(() => root, effects, {
      createScenePresenter: () => ({
        commit: vi.fn(),
        release: vi.fn(),
        dispose: sceneDispose,
        diagnostics: () => ['scene-diag-before-throw'],
      }),
    });

    // 1. owned-scene -> owned-pixels where scene.dispose() throws must keep both scene diagnostics and cleanup-failed.
    sink.commit({ view: 1, revision: 1, style: tw(''), declaration: sceneDeclaration() });
    sink.commit({ view: 1, revision: 2, style: tw(''), declaration: pixelsDeclaration() });
    expect(sceneDispose).toHaveBeenCalledOnce();
    expect(sink.diagnostics?.()).toContain('scene-diag-before-throw');
    expect(sink.diagnostics?.()).toContain('shader-scene-cleanup-failed');

    // 2. owned-pixels -> owned-scene where previousPresenter.dispose() throws via observer.disconnect()
    // must still preserve diagnostics recorded by previousPresenter before/during disposal.
    const sink2 = createWebShaderPresentationSink(() => root, effects);
    sink2.commit({ view: 1, revision: 1, style: tw(''), declaration: pixelsDeclaration() });
    const prevDiags = [...(sink2.diagnostics?.() ?? [])];
    expect(prevDiags.length).toBeGreaterThan(0);

    const disconnectError = new Error('observer disconnect boom');
    const spy = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementationOnce(() => {
      throw disconnectError;
    });
    expect(() =>
      sink2.commit({ view: 1, revision: 2, style: tw(''), declaration: sceneDeclaration() })
    ).toThrow(disconnectError);
    spy.mockRestore();

    for (const diag of prevDiags) {
      expect(sink2.diagnostics?.()).toContain(diag);
    }
  });

  it('retires an acquired scene when fallback disposal throws and preserves the fallback error', () => {
    const root = document.createElement('div');
    document.body.append(root);
    disposers.push(() => root.remove());

    const effects = { queueStyle: vi.fn(), requestFlush: vi.fn() };
    let allowScene = false;
    const sceneDispose = vi.fn();
    const fallbackError = new Error('fallback dispose boom');
    const realCreate = shaderHost.createWebShaderPresenter;
    let fallback: ReturnType<typeof realCreate> | undefined;
    const createSpy = vi
      .spyOn(shaderHost, 'createWebShaderPresenter')
      .mockImplementation((...args) => {
        const presenter = realCreate(...args);
        fallback ??= presenter;
        return presenter;
      });
    const sink = createWebShaderPresentationSink(() => root, effects, {
      createScenePresenter: () => {
        if (!allowScene) throw new Error('scene host unavailable yet');
        return {
          commit: vi.fn(),
          release: vi.fn(),
          dispose: sceneDispose,
          diagnostics: () => [],
        };
      },
    });

    sink.commit({ view: 1, revision: 1, style: tw(''), declaration: sceneDeclaration() });
    expect(fallback).toBeDefined();
    const disposeSpy = vi.spyOn(fallback!, 'dispose').mockImplementation(() => {
      throw fallbackError;
    });
    allowScene = true;
    try {
      expect(() =>
        sink.commit({ view: 1, revision: 2, style: tw(''), declaration: sceneDeclaration() })
      ).toThrow(fallbackError);
      expect(sceneDispose).toHaveBeenCalledOnce();
    } finally {
      disposeSpy.mockRestore();
      createSpy.mockRestore();
    }
  });

  it('stops active scene subscription in finally when physical.release() or physical.dispose() throws', () => {
    const scope = document.createElement('section');
    const canvas = document.createElement('canvas');
    const root = document.createElement('div');
    canvas.width = canvas.height = 1;
    scope.append(canvas, root);
    document.body.append(scope);
    disposers.push(() => scope.remove());

    const unsubscribeRelease = vi.fn();
    const unsubscribeDispose = vi.fn();
    const frame: NonNullable<ReturnType<WebShaderCanvasSceneLease['current']>> = Object.freeze({
      revision: 1,
      width: 1,
      height: 1,
      pixels: new Uint8Array([255, 0, 0, 255]),
      canvas,
      scope,
    });
    const pub = (revision: number): WebShaderScenePublication => ({
      view: 1,
      revision,
      key: 'copy',
      fallback: [0.1, 0.2, 0.3, 1],
      slot: 'scene',
      resources: 2,
    });

    // 1. release() path
    const presenter1 = createWebShaderScenePresenter({
      root: () => root,
      prepare: () => {},
      host: {
        ownedScenes: {
          scene: {
            current: () => frame,
            subscribe: () => unsubscribeRelease,
          },
        },
      },
    });
    presenter1.commit(pub(1), (device, source) => device.copy(device.upload(source)));
    const releaseErr = new Error('physical release observer disconnect failed');
    const spy1 = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementationOnce(() => {
      throw releaseErr;
    });
    expect(() => presenter1.release(1)).toThrow(releaseErr);
    spy1.mockRestore();
    expect(unsubscribeRelease).toHaveBeenCalledOnce();

    // 2. dispose() path
    const presenter2 = createWebShaderScenePresenter({
      root: () => root,
      prepare: () => {},
      host: {
        ownedScenes: {
          scene: {
            current: () => frame,
            subscribe: () => unsubscribeDispose,
          },
        },
      },
    });
    presenter2.commit(pub(1), (device, source) => device.copy(device.upload(source)));
    const disposeErr = new Error('physical dispose observer disconnect failed');
    const spy2 = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementationOnce(() => {
      throw disposeErr;
    });
    expect(() => presenter2.dispose()).toThrow(disposeErr);
    spy2.mockRestore();
    expect(unsubscribeDispose).toHaveBeenCalledOnce();
  });
});
