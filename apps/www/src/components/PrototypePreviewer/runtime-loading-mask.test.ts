import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeLoadingMask } from './runtime-loading-mask';
import { WEBSITE_SHADCN_THEME_TOKENS } from './projection-theme';
import { BRUTALIST_THEME } from '../../../../../packages/prototypes/brutalist/src/theme';
import { renderDemo } from './demo-renderer';

vi.mock('./demo-renderer', async (original) => {
  const current = await original<typeof import('./demo-renderer')>();
  return { ...current, renderDemo: vi.fn(current.renderDemo) };
});

afterEach(() => document.body.replaceChildren());
function fixture(family: 'shadcn' | 'brutalist' = 'shadcn') {
  const root = document.createElement('section');
  root.dataset.locale = 'en';
  for (const key of WEBSITE_SHADCN_THEME_TOKENS)
    root.style.setProperty(`--pui-${key}`, key.includes('radius') ? '0.5rem' : '#ffffff');
  const content = document.createElement('div');
  const status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  root.append(content, status);
  document.body.append(root);
  const retry = vi.fn(),
    cancel = vi.fn(),
    restoreFocus = vi.fn();
  const mask = createRuntimeLoadingMask({
    root,
    content,
    status,
    family: () => family,
    retry,
    cancel,
    restoreFocus,
  });
  return {
    root,
    content,
    status,
    mask,
    retry,
    cancel,
    restoreFocus,
    setFamily(next: typeof family) {
      family = next;
    },
  };
}
for (const family of ['shadcn', 'brutalist'] as const) {
  describe(`${family} stable public-atom loading mask`, () => {
    it('uses real WC Surface/Text/Button atoms across target runtimes and does not lock the page', async () => {
      const f = fixture(family);
      await f.mask.ready;
      const original = f.root.querySelector('[data-runtime-loading-mask]')!;
      for (const runtime of ['react', 'vue', 'vue2', 'wc'] as const) {
        f.mask.setState('loading', runtime, true);
        expect(f.content.getAttribute('aria-busy')).toBe('true');
        expect(document.body.inert).not.toBe(true);
        expect(f.root.querySelector('[data-runtime-loading-mask]')).toBe(original);
        expect((original as HTMLElement).hidden).toBe(false);
        const protos = Array.from(original.querySelectorAll('*')).filter(
          (p) => p.hasAttribute('data-pui-root') || p.tagName.startsWith('WC-')
        );
        expect(protos).toHaveLength(6);
        expect(protos.every((p) => p.tagName.startsWith('WC-'))).toBe(true);
        const panel = original.querySelector('[data-demo-ref="panel"]');
        expect(panel?.hasAttribute('data-pui-root') || panel?.tagName.startsWith('WC-')).toBe(true);
        expect(original.querySelector('[data-demo-ref="title"]')?.textContent).toContain(
          runtime === 'vue2'
            ? 'Vue 2'
            : runtime === 'wc'
              ? 'Web Components'
              : runtime === 'react'
                ? 'React'
                : 'Vue'
        );
        f.mask.setState('ready', runtime);
        expect((original as HTMLElement).hidden).toBe(true);
        expect(f.content.getAttribute('aria-busy')).toBe('false');
      }
      await f.mask.destroy();
      expect(f.root.querySelector('[data-runtime-loading-mask]')).toBeNull();
    });
    it('keeps failure actions outside busy content and delivers each public activation once', async () => {
      const f = fixture(family);
      await f.mask.ready;
      f.mask.setState('error', 'react', true);
      const retry = f.root.querySelector<HTMLElement>('[data-demo-ref="retry"]')!;
      const cancel = f.root.querySelector<HTMLElement>('[data-demo-ref="cancel"]')!;
      expect(f.content.contains(retry)).toBe(false);
      expect(f.content.getAttribute('aria-busy')).toBe('false');
      retry.dispatchEvent(new MouseEvent('click'));
      expect(f.retry).toHaveBeenCalledTimes(1);
      retry.dispatchEvent(new MouseEvent('click'));
      expect(f.retry).toHaveBeenCalledTimes(2);
      cancel.dispatchEvent(new CustomEvent('click'));
      expect(f.cancel).toHaveBeenCalledTimes(1);
      f.mask.setState('loading', 'vue', false);
      expect(f.root.querySelector<HTMLElement>('[data-demo-ref="retryBox"]')!.hidden).toBe(true);
      expect(f.root.querySelector<HTMLElement>('[data-demo-ref="cancelBox"]')!.hidden).toBe(true);
      await f.mask.destroy();
    });
    it('restores focus only when the disappearing mask owns it and stays inert after disposal', async () => {
      const f = fixture(family);
      await f.mask.ready;
      f.mask.setState('loading', 'react', true);
      const cancel = f.root.querySelector<HTMLElement>('[data-demo-ref="cancel"]')!;
      cancel.focus();
      f.mask.setState('ready', 'wc');
      expect(f.restoreFocus).toHaveBeenCalledWith(cancel);
      f.restoreFocus.mockClear();
      const outside = document.createElement('button');
      document.body.append(outside);
      outside.focus();
      f.mask.setState('loading', 'vue', true);
      f.mask.setState('ready', 'vue');
      expect(f.restoreFocus).not.toHaveBeenCalled();
      await f.mask.destroy();
      f.mask.setState('loading', 'react', true);
      expect(f.root.querySelector('[data-runtime-loading-mask]')).toBeNull();
    });
  });
}

it('does not install a new theme watcher after disposal during old render cleanup', async () => {
  const render = vi.mocked(renderDemo);
  const original = render.getMockImplementation()!;
  let release!: () => void;
  const cleanupGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const oldCleanup = vi.fn();
  render.mockImplementationOnce(async (options) => {
    const result = await original(options);
    return {
      async destroy() {
        oldCleanup();
        await cleanupGate;
        await result.destroy();
      },
    };
  });
  const f = fixture();
  let retirement: Promise<void> | undefined;
  const observe = vi.spyOn(MutationObserver.prototype, 'observe');
  try {
    await f.mask.ready;
    f.setFamily('brutalist');
    f.mask.setState('loading', 'react', true);
    await vi.waitFor(() => expect(oldCleanup).toHaveBeenCalledTimes(1));
    retirement = f.mask.destroy();
    const ownerWatches = () =>
      observe.mock.calls.filter(
        ([node, options]) => node === f.root && options?.attributeFilter?.includes('data-theme')
      );
    const installs = ownerWatches().length;
    release();
    await retirement;

    expect(ownerWatches()).toHaveLength(installs);
    expect(f.root.querySelector('[data-runtime-loading-mask]')).toBeNull();
  } finally {
    release();
    await (retirement ?? f.mask.destroy());
    observe.mockRestore();
  }
});

it('reads the initial Shadcn source once and retains live theme changes', async () => {
  const read = vi.spyOn(window, 'getComputedStyle');
  const f = fixture();
  try {
    await f.mask.ready;
    f.mask.setState('loading', 'react', true);
    const mount = f.root.querySelector<HTMLElement>('[data-runtime-loading-mask]')!;
    expect(mount.hidden).toBe(false);
    expect(mount.style.getPropertyValue('--pui-background')).toBe('#ffffff');
    expect(read.mock.calls.filter(([element]) => element === f.root)).toHaveLength(1);

    f.root.style.setProperty('--pui-background', '#123456');
    await vi.waitFor(() =>
      expect(mount.style.getPropertyValue('--pui-background')).toBe('#123456')
    );
    expect(read.mock.calls.filter(([element]) => element === f.root)).toHaveLength(2);
  } finally {
    await f.mask.destroy();
    read.mockRestore();
  }
});

it('projects the independent Brutalist theme onto the stable lane and follows live color mode', async () => {
  const f = fixture('brutalist');
  await f.mask.ready;
  f.mask.setState('loading', 'react', true);
  const mount = f.root.querySelector<HTMLElement>('[data-runtime-loading-mask]')!;
  expect(mount.style.getPropertyValue('--pui-background')).toBe(BRUTALIST_THEME.light.background);
  expect(mount.style.getPropertyValue('--pui-radius')).toBe(BRUTALIST_THEME.light.radius);
  f.root.dataset.theme = 'dark';
  await vi.waitFor(() =>
    expect(mount.style.getPropertyValue('--pui-background')).toBe(BRUTALIST_THEME.dark.background)
  );
  expect(f.root.style.getPropertyValue('--pui-background')).toBe('#ffffff');
  await f.mask.destroy();
  f.root.dataset.theme = 'light';
  expect(f.root.querySelector('[data-runtime-loading-mask]')).toBeNull();
});

it('moves retry focus to a visible pending action and restores it only after the delayed switch settles', async () => {
  const f = fixture();
  await f.mask.ready;
  f.mask.setState('error', 'react', true);
  const retry = f.root.querySelector<HTMLElement>('[data-demo-ref="retry"]')!;
  const cancel = f.root.querySelector<HTMLElement>('[data-demo-ref="cancel"]')!;
  retry.focus();
  f.mask.setState('loading', 'react', true);
  expect(document.activeElement).toBe(cancel);
  expect(f.restoreFocus).not.toHaveBeenCalled();
  await Promise.resolve();
  f.mask.setState('ready', 'react');
  expect(f.restoreFocus).toHaveBeenCalledWith(cancel);
  await f.mask.destroy();
});

it('prepares the committed family while ready and never exposes atoms from an older family', async () => {
  const f = fixture();
  await f.mask.ready;
  f.setFamily('brutalist');
  f.mask.setState('ready', 'wc');
  expect(f.root.dataset.runtimeMaskReady).not.toBe('true');
  f.mask.setState('loading', 'react', true);
  const mount = f.root.querySelector<HTMLElement>('[data-runtime-loading-mask]')!;
  expect(mount.hidden).toBe(true);
  await f.mask.ready;
  expect(mount.hidden).toBe(false);
  expect(f.root.dataset.runtimeMaskFamily).toBe('brutalist');
  expect(
    [...mount.querySelectorAll('[data-pui-root]')].every((atom) =>
      atom.tagName.startsWith('WC-BRUTALIST-')
    )
  ).toBe(true);
  await f.mask.destroy();
});

it('catches up to the latest committed family when preparation is already pending', async () => {
  const f = fixture();
  f.setFamily('brutalist');
  f.mask.setState('loading', 'vue', true);
  await f.mask.ready;
  const mount = f.root.querySelector<HTMLElement>('[data-runtime-loading-mask]')!;
  expect(f.root.dataset.runtimeMaskFamily).toBe('brutalist');
  expect(
    [...mount.querySelectorAll('[data-pui-root]')].every((atom) =>
      atom.tagName.startsWith('WC-BRUTALIST-')
    )
  ).toBe(true);
  expect(mount.hidden).toBe(false);
  f.setFamily('shadcn');
  f.mask.setState('ready', 'wc');
  await f.mask.destroy();
  expect(f.root.dataset.runtimeMaskReady).toBeUndefined();
  expect(f.root.querySelector('[data-runtime-loading-mask]')).toBeNull();
});
