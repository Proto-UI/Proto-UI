import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VisualFeedbackFrame, VisualFeedbackSink } from '@proto.ui/module-feedback';
import { LiquidGlassButton } from '../../generated/compiled/wc/liquid-glass-button';
import { renderDemo } from './demo-renderer';
import type { DemoSpec } from './demo-types';
import { loadPrototypes } from './prototype-modules';
import {
  findPreviewMaterialProvider,
  registerPreviewMaterialProvider,
} from './preview-material-provider';
import { releaseHostMount } from './runtimes/host-mount';

// Only framework acquisition changes. The formal Previewer, installed Vue2,
// Adapter, Liquid Button, provider ancestry lookup and view leases are real.
// The recording sink establishes lifecycle wiring, never optical paint.
vi.mock('./runtimes/vue2-runtime', async (original) => {
  const actual = await original<typeof import('./runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/packages/adapters/vue2/package.json');
  return { ...actual, loadVue2: async () => require('vue') };
});
const cleanups: Array<() => void | Promise<void>> = [];
beforeAll(() =>
  loadPrototypes(['liquid-glass-button', 'liquid-glass-toggle', 'liquid-glass-input-root'])
);
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  document.body.replaceChildren();
});
function scope() {
  const scope = document.createElement('section');
  const host = document.createElement('div');
  scope.append(host);
  document.body.append(scope);
  const allocations: Array<{
    host: HTMLElement;
    frames: VisualFeedbackFrame[];
    release: ReturnType<typeof vi.fn>;
  }> = [];
  const allocate = vi.fn((element: HTMLElement): VisualFeedbackSink => {
    expect(element.isConnected).toBe(true);
    expect(scope.contains(element)).toBe(true);
    const allocation = { host: element, frames: [] as VisualFeedbackFrame[], release: vi.fn() };
    allocations.push(allocation);
    return { commit: (frame) => allocation.frames.push(frame), release: allocation.release };
  });
  cleanups.push(registerPreviewMaterialProvider(scope, allocate));
  return { scope, host, allocate, allocations };
}
function demo(boxed = true): DemoSpec {
  const button = (ref: string) => ({
    kind: 'proto' as const,
    prototypeId: 'liquid-glass-button',
    ref,
    children: [ref],
  });
  return {
    type: 'demo',
    root: boxed ? { kind: 'box', children: [button('one'), button('two')] } : button('one'),
  };
}
it.each([false, true])(
  'a compiled WC Button takes its glass from the scene that it is in (scene first=%s)',
  async (sceneFirst) => {
    const scene = scope();
    const plain = document.createElement('div');
    document.body.append(plain);
    for (const host of sceneFirst ? [scene.host, plain] : [plain, scene.host]) {
      const result = await renderDemo({
        runtime: 'wc',
        automaticMaterialScene: false,
        host,
        demo: demo(false),
      });
      cleanups.push(result.destroy);
    }
    const native = plain.querySelector<HTMLElement>('[data-demo-ref="one"]')!;
    const material = scene.host.querySelector<HTMLElement>('[data-demo-ref="one"]')!;
    expect(native).toBeInstanceOf(LiquidGlassButton);
    expect(native.getAttribute('role')).toBe('button');
    expect(material).toBeInstanceOf(LiquidGlassButton);
    await vi.waitFor(() => expect(scene.allocations).toHaveLength(1));
    const allocation = scene.allocations[0]!;
    expect(allocation.host).toBe(material);
    await vi.waitFor(() => expect(allocation.frames[0]?.material.slot?.version).toBe(2));
    releaseHostMount(scene.host);
    await vi.waitFor(() => expect(allocation.release).toHaveBeenCalledTimes(1));
    expect(allocation.release).toHaveBeenCalledWith(allocation.frames[0]!.view);
    expect(native.isConnected).toBe(true);
  }
);

it('uses the inherited provider when a host moves during the automatic scene import', async () => {
  const scene = scope();
  document.body.append(scene.host);
  const pending = renderDemo({ runtime: 'wc', host: scene.host, demo: demo(false) });
  // The import yields even when the scene module is cached.
  scene.scope.append(scene.host);
  const result = await pending;
  cleanups.push(result.destroy);
  expect(scene.host.querySelector('[data-material-scene]')).toBeNull();
  await vi.waitFor(() => expect(scene.allocations[0]?.frames[0]?.material.slot?.version).toBe(2));
  expect(scene.allocations[0]!.host).toBe(scene.host.querySelector('[data-demo-ref="one"]'));
  await result.destroy();
  await vi.waitFor(() => expect(scene.allocations[0]!.release).toHaveBeenCalledTimes(1));
});

it.each([true, false])(
  'WC reselects the backdrop when an inherited provider is lost during loading (automatic=%s)',
  async (automatic) => {
    const scene = scope();
    const pending = renderDemo({
      runtime: 'wc',
      host: scene.host,
      demo: demo(false),
      ...(automatic ? {} : { automaticMaterialScene: false }),
    });
    document.body.append(scene.host);
    const result = await pending;
    cleanups.push(result.destroy);
    const backdrop = scene.host.querySelector<HTMLElement>('[data-material-scene]');
    const button = scene.host.querySelector<HTMLElement>('[data-demo-ref="one"]')!;
    expect(scene.allocate).not.toHaveBeenCalled();
    if (automatic) {
      expect(backdrop?.contains(button)).toBe(true);
      expect(findPreviewMaterialProvider(button)).toBeTypeOf('function');
    } else expect(backdrop).toBeNull();
    expect(button).toBeInstanceOf(LiquidGlassButton);
    await result.destroy();
    expect(scene.host.childNodes).toHaveLength(0);
    if (backdrop) expect(findPreviewMaterialProvider(backdrop)).toBeNull();
  }
);

it.each(['liquid-glass-button', 'liquid-glass-toggle', 'liquid-glass-input-root'])(
  '%s asks the scene for its material',
  async (prototypeId) => {
    const scene = scope();
    const opaque = { kind: 'proto', prototypeId, props: { material: 'opaque' } } as const;
    const result = await renderDemo({
      runtime: 'wc',
      host: scene.host,
      demo: {
        type: 'demo',
        root: {
          kind: 'box',
          children: [opaque, { ...opaque, ref: 'mutable' }, { kind: 'proto', prototypeId }],
        },
      },
    });
    cleanups.push(result.destroy);
    // The glass of an editor is on its native control, which only the Adapter can reach so far.
    const editor = prototypeId === 'liquid-glass-input-root';
    expect(scene.host.querySelectorAll(`wc-${prototypeId}`)).toHaveLength(editor ? 1 : 3);
    expect(scene.host.querySelectorAll(`wc-adapter-${prototypeId}`)).toHaveLength(editor ? 2 : 0);
    if (editor) {
      const editors = scene.host.querySelectorAll(
        `wc-adapter-${prototypeId} > input[part="control"]`
      );
      expect(editors).toHaveLength(2);
      await vi.waitFor(() =>
        expect(scene.allocations.map(({ host }) => host)).toEqual(
          expect.arrayContaining([...editors])
        )
      );
    }
    await vi.waitFor(() =>
      expect(
        scene.allocations.some((a) => a.frames.some((frame) => frame.material.slot?.version === 2))
      ).toBe(true)
    );
  }
);

it.each(['react', 'vue', 'vue2'] as const)('%s 把输入框材质提交到实际编辑器', async (runtime) => {
  const scene = scope();
  const result = await renderDemo({
    runtime,
    host: scene.host,
    demo: {
      type: 'demo',
      root: {
        kind: 'proto',
        prototypeId: 'liquid-glass-input-root',
        props: { defaultValue: 'Ada' },
      },
    },
  });
  cleanups.push(result.destroy);
  await vi.waitFor(() => expect(scene.allocations).toHaveLength(1));
  const editor = scene.host.querySelector('input');
  expect(editor?.value).toBe('Ada');
  expect(scene.allocations[0]!.host).toBe(editor);
  expect(scene.allocations[0]!.frames.at(-1)?.material.candidates).toEqual([
    { intent: 'liquid-glass', variant: 'regular' },
  ]);
});

describe('Vue2 formal Previewer material mount ancestry', () => {
  it.each([false, true])(
    'acquires each real Button sink at its first connected commit (boxed=%s)',
    async (boxed) => {
      const f = scope();
      const result = await renderDemo({ runtime: 'vue2', host: f.host, demo: demo(boxed) });
      cleanups.push(result.destroy);
      expect(f.allocate).toHaveBeenCalledTimes(boxed ? 2 : 1);
      for (const allocation of f.allocations) {
        expect(allocation.frames.length).toBeGreaterThan(0);
        expect(allocation.frames[0]!.material.slot?.version).toBe(2);
        expect(
          allocation.frames.at(-1)!.material.candidates,
          JSON.stringify(allocation.frames)
        ).not.toHaveLength(0);
        expect(allocation.release).not.toHaveBeenCalled();
      }
      await result.destroy();
      expect(f.host.childNodes).toHaveLength(0);
      for (const allocation of f.allocations) {
        expect(allocation.release).toHaveBeenCalledTimes(1);
        expect(allocation.release).toHaveBeenCalledWith(allocation.frames[0]!.view);
      }
    }
  );
  it('releases old sinks and acquires the new provider after the same host is remounted', async () => {
    const first = scope(),
      next = scope();
    const old = await renderDemo({ runtime: 'vue2', host: first.host, demo: demo() });
    cleanups.push(old.destroy);
    expect(first.allocations).toHaveLength(2);
    await old.destroy();
    next.scope.append(first.host);
    const current = await renderDemo({ runtime: 'vue2', host: first.host, demo: demo() });
    cleanups.push(current.destroy);
    expect(next.allocations).toHaveLength(2);
    expect(first.allocate).toHaveBeenCalledTimes(2);
    await old.destroy();
    expect(first.host.querySelectorAll('[data-pui-root]')).toHaveLength(2);
    for (const allocation of first.allocations) expect(allocation.release).toHaveBeenCalledTimes(1);
    for (const allocation of next.allocations) expect(allocation.release).not.toHaveBeenCalled();
    await current.destroy();
    for (const allocation of next.allocations) expect(allocation.release).toHaveBeenCalledTimes(1);
  });
  it('releases connected sinks when demo setup rejects the mounted generation', async () => {
    const f = scope();
    const failed = demo();
    failed.setup = () => {
      throw new Error('author setup rejected');
    };
    await expect(renderDemo({ runtime: 'vue2', host: f.host, demo: failed })).rejects.toThrow(
      'author setup rejected'
    );
    expect(f.allocations).toHaveLength(2);
    expect(f.host.childNodes).toHaveLength(0);
    for (const allocation of f.allocations) expect(allocation.release).toHaveBeenCalledTimes(1);
  });
  it('does not append a retired root after a provider synchronously replaces the host lease', async () => {
    const f = scope();
    f.allocate.mockImplementationOnce((element) => {
      expect(element.isConnected).toBe(true);
      releaseHostMount(f.host);
      return { commit: vi.fn(), release: vi.fn() };
    });
    const result = await renderDemo({ runtime: 'vue2', host: f.host, demo: demo(false) });
    cleanups.push(result.destroy);
    expect(f.allocate).toHaveBeenCalledTimes(1);
    expect(f.host.childNodes).toHaveLength(0);
  });
});
