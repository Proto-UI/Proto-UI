import { SHADCN_THEME_CSS } from '../../../../../packages/cli/src/legacy/type';
import { renderPrefixedThemeCss } from '../../../../../packages/cli/src/services/proto-style-css';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initPreviewer } from './previewer-client';
import { previewerFixture, currentRuntime } from './previewer-test-fixture';
import type { DemoSetupContext } from './demo-types';

const cleanup = vi.hoisted(() => vi.fn());
vi.mock('./demo-modules', async (original) => {
  const registry = await original<typeof import('./demo-modules')>();
  return {
    ...registry,
    async loadDemo(id: string) {
      const demo = await registry.loadDemo(id);
      if (id !== 'demo-liquid-glass-text') return demo;
      return {
        ...demo,
        setup(context: DemoSetupContext) {
          const release = demo.setup?.(context);
          return () => {
            release?.();
            cleanup();
          };
        },
      };
    },
  };
});

// Exercise the real adapters with the repository's installed framework versions.
// Only the CDN loader is replaced; hosted-browser coverage exercises the website URLs.
vi.mock('./runtimes/react-runtime', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/packages/adapters/react/package.json');
  return {
    loadReact: async () => ({
      React: require('react'),
      ReactDOM: { ...require('react-dom'), ...require('react-dom/client') },
    }),
  };
});
vi.mock('./runtimes/vue-runtime', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/apps/www/package.json');
  return { loadVue: async () => require('vue') };
});
vi.mock('./runtimes/vue2-runtime', async (original) => {
  const current = await original<typeof import('./runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/packages/adapters/vue2/package.json');
  return { ...current, loadVue2: async () => require('vue') };
});

beforeEach(() => {
  const style = document.createElement('style');
  style.id = 'real-website-theme';
  style.textContent = renderPrefixedThemeCss(SHADCN_THEME_CSS);
  document.head.append(style);
});
const roots: HTMLElement[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await (root as any).__previewer__?.destroy();
  document.body.replaceChildren();
  document.querySelector('#real-website-theme')?.remove();
  localStorage.clear();
});
for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const)
  for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const)
    it(`${family}/${runtime}: toolbarless demo commits independent content and matching ready public shell`, async () => {
      const root = previewerFixture(family, false);
      root.dataset.previewerId = `real-${family}-${runtime}`;
      // HappyDOM does not inherit custom properties through this fixture tree.
      // Supply the actual website-generated root declarations to the theme input.
      for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
        .split('}')[0]!
        .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
        root.style.setProperty(match[1]!, match[2]!);
        root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
      }
      document.body.append(root);
      roots.push(root);
      const mounted = new Promise<void>((resolve) => {
        root.addEventListener('previewer:mounted', () => resolve(), { once: true });
      });
      initPreviewer({
        root,
        initialRuntime: runtime,
        runtimeList: ['wc', 'react', 'vue', 'vue2'],
        demoProps: {},
        demoId: `demo-${family}-button`,
      });
      await mounted;
      expect(currentRuntime(root), root.textContent ?? '').toBe(runtime);
      expect(root.querySelector('[data-runtime-tabs-mount], [role=tab]')).toBeNull();
      const shell = root.querySelector<HTMLElement>('.pui-runtime-preview-surface')!;
      expect(shell).not.toBeNull();
      expect(shell.dataset.projectionRuntime).toBe(runtime);
      expect(shell.dataset.projectionPrototype).toBe(`${family}-surface-root`);
      const slot = shell.querySelector('[data-passive-shell-slot]')!;
      expect(slot.querySelector('[role="button"]')).not.toBeNull();
      if (runtime === 'wc') expect(shell.tagName.startsWith('WC-')).toBe(true);
      else expect(shell.tagName.startsWith('WC-')).toBe(false);
      await (root as any).__previewer__.destroy();
      expect(root.querySelector('.host')!.childNodes).toHaveLength(0);
    });

for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const)
  it(`${runtime}: prototype caller publishes runtime-ready only after its real shell exists`, async () => {
    const root = document.createElement('section');
    root.dataset.previewerId = `generic-${runtime}`;
    root.innerHTML = '<select></select><div class="host"></div>';
    for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
      .split('}')[0]!
      .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
      root.style.setProperty(match[1]!, match[2]!);
      root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
    }
    document.body.append(root);
    roots.push(root);
    const publications: Array<{ present: boolean; runtime: string | undefined }> = [];
    root.addEventListener('runtime:changed', () => {
      const shell = root.querySelector<HTMLElement>('.pui-runtime-preview-surface');
      publications.push({
        present: !!shell?.querySelector('[data-passive-shell-slot] [role=button]'),
        runtime: shell?.dataset.projectionRuntime,
      });
    });
    initPreviewer({
      root,
      prototypeId: 'shadcn-button',
      initialRuntime: runtime,
      runtimeList: ['wc', 'react', 'vue', 'vue2'],
      demoProps: {},
    });
    await vi.waitFor(() => expect(publications).toEqual([{ present: true, runtime }]));
    expect((root as any).__previewer__.getCurrentRuntime()).toBe(runtime);
    expect(root.querySelectorAll('.pui-runtime-preview-surface')).toHaveLength(1);
    await (root as any).__previewer__.destroy();
    expect(root.querySelector('.host')!.childNodes).toHaveLength(0);
  });

for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const)
  for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const)
    it(`${family}/${runtime}: Runtime Tabs activate the next real generation exactly once`, async () => {
      const root = previewerFixture(family);
      root.dataset.previewerId = `tabs-${family}-${runtime}`;
      for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
        .split('}')[0]!
        .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
        root.style.setProperty(match[1]!, match[2]!);
        root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
      }
      document.body.append(root);
      roots.push(root);
      const publications: string[] = [];
      root.addEventListener('runtime:changed', () => publications.push(currentRuntime(root)!));
      initPreviewer({
        root,
        initialRuntime: runtime,
        runtimeList: ['wc', 'react', 'vue', 'vue2'],
        demoProps: {},
        demoId: `demo-${family}-button`,
      });
      await vi.waitFor(() => expect(currentRuntime(root), root.textContent ?? '').toBe(runtime));
      const tabs = [...root.querySelectorAll<HTMLElement>('[role="tab"]')];
      expect(tabs.map((tab) => tab.textContent)).toEqual([
        'Web Components',
        'React',
        'Vue',
        'Vue 2',
      ]);
      expect(root.querySelector('[role=combobox]')).toBeNull();
      expect(
        tabs
          .filter((tab) => tab.getAttribute('aria-selected') === 'true')
          .map((tab) => tab.textContent)
      ).toEqual([{ wc: 'Web Components', react: 'React', vue: 'Vue', vue2: 'Vue 2' }[runtime]]);
      for (const tab of tabs)
        expect(
          document
            .getElementById(tab.getAttribute('aria-controls')!)
            ?.getAttribute('aria-labelledby')
        ).toBe(tab.id);
      const next = runtime === 'react' ? 'vue' : 'react';
      const nextTab = tabs.find((tab) => tab.textContent === (next === 'vue' ? 'Vue' : 'React'))!;
      nextTab.click();
      await vi.waitFor(() => expect(currentRuntime(root)).toBe(next));
      await vi.waitFor(() => expect(currentRuntime(root)).not.toBeNull());
      expect(publications).toEqual([runtime, next]);
      expect(
        root.querySelector('[data-projection-scope], [data-projection-generation-state]')
      ).toBeNull();
      expect(root.querySelector('[role=tab][aria-selected=true]')).toBe(nextTab);
      expect(root.querySelectorAll('[role=tab][aria-selected=true]')).toHaveLength(1);
      expect(root.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe(
        next === 'vue' ? 'Vue' : 'React'
      );
      expect(
        root.querySelector('.pui-runtime-preview-surface')?.getAttribute('data-projection-runtime')
      ).toBe(next);
      await (root as any).__previewer__.destroy();
      // Retained controls lose their listener on disposal.
      tabs.find((tab) => tab.textContent === 'Vue 2')!.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(publications).toEqual([runtime, next]);
      expect(root.querySelectorAll('[role=tab]')).toHaveLength(0);
    });

for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const)
  it(`${runtime}: Runtime Tabs keep a single real demo host across teardown and switch`, async () => {
    const root = document.createElement('section');
    root.dataset.previewerId = `generic-tabs-${runtime}`;
    root.innerHTML =
      '<div data-runtime-tabs-mount></div><div data-panel="preview"><div class="host"></div></div>';
    for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
      .split('}')[0]!
      .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
      root.style.setProperty(match[1]!, match[2]!);
      root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
    }
    document.body.append(root);
    roots.push(root);
    const publications: string[] = [];
    root.addEventListener('runtime:changed', (event) =>
      publications.push((event as CustomEvent<{ id: string }>).detail.id)
    );
    initPreviewer({
      root,
      prototypeId: 'shadcn-button',
      initialRuntime: runtime,
      runtimeList: ['wc', 'react', 'vue', 'vue2'],
      demoProps: {},
    });
    await vi.waitFor(() => expect((root as any).__previewer__.getCurrentRuntime()).toBe(runtime));
    const next = runtime === 'react' ? 'vue' : 'react';
    const tab = [...root.querySelectorAll<HTMLElement>('[role=tab]')].find(
      (tab) => tab.textContent === (next === 'vue' ? 'Vue' : 'React')
    )!;
    tab.click();
    await vi.waitFor(() => expect((root as any).__previewer__.getCurrentRuntime()).toBe(next));
    expect(publications).toEqual([runtime, next]);
    expect(root.querySelectorAll('.host')).toHaveLength(1);
    expect(root.querySelectorAll('.pui-runtime-preview-surface')).toHaveLength(1);
    expect(root.querySelector('[role=tab][aria-selected=true]')).toBe(tab);
    expect(
      root.querySelector('.host')!.closest('[role=tabpanel]')?.getAttribute('aria-labelledby')
    ).toBe(tab.id);
    await (root as any).__previewer__.destroy();
    expect(root.querySelector('[role=tab]')).toBeNull();
    expect(root.querySelector('.host')!.childNodes).toHaveLength(0);
  });

for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const) {
  it(`${runtime}: manual Runtime Tabs navigate without remount and restore the new selected tab after Enter and Space`, async () => {
    const root = previewerFixture('shadcn');
    root.dataset.previewerId = `keyboard-tabs-${runtime}`;
    for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
      .split('}')[0]!
      .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
      root.style.setProperty(match[1]!, match[2]!);
      root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
    }
    document.body.append(root);
    roots.push(root);
    const changed = vi.fn();
    root.addEventListener('runtime:changed', changed);
    initPreviewer({
      root,
      initialRuntime: runtime,
      runtimeList: ['wc', 'react', 'vue', 'vue2'],
      demoProps: {},
      demoId: 'demo-shadcn-button',
    });
    await vi.waitFor(() => expect(currentRuntime(root)).not.toBeNull());
    const key = (target: HTMLElement, key: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    let tabs = [...root.querySelectorAll<HTMLElement>('[role=tab]')];
    tabs.find((t) => t.getAttribute('aria-selected') === 'true')!.focus();
    key(document.activeElement as HTMLElement, 'Home');
    await vi.waitFor(() => expect(document.activeElement).toBe(tabs[0]));
    key(tabs[0]!, 'End');
    await vi.waitFor(() => expect(document.activeElement).toBe(tabs[3]));
    key(tabs[3]!, 'ArrowLeft');
    await vi.waitFor(() => expect(document.activeElement).toBe(tabs[2]));
    key(tabs[2]!, 'Home');
    key(tabs[0]!, 'ArrowRight');
    const next = runtime === 'react' ? 'vue' : 'react';
    if (next === 'vue') key(tabs[1]!, 'ArrowRight');
    await vi.waitFor(() => expect(document.activeElement).toBe(tabs[next === 'vue' ? 2 : 1]));
    expect(currentRuntime(root)).toBe(runtime);
    expect(changed).toHaveBeenCalledTimes(1);
    const activated = document.activeElement as HTMLElement;
    key(activated, 'Enter');
    await vi.waitFor(() => expect(currentRuntime(root)).toBe(next));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(root.querySelector('[role=tab][aria-selected=true]'))
    );
    expect(changed).toHaveBeenCalledTimes(2);
    activated.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    activated.click();
    expect(changed).toHaveBeenCalledTimes(2);
    tabs = [...root.querySelectorAll<HTMLElement>('[role=tab]')];
    key(document.activeElement as HTMLElement, 'Home');
    await vi.waitFor(() => expect(document.activeElement).toBe(tabs[0]));
    key(tabs[0]!, ' ');
    tabs[0]!.dispatchEvent(
      new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true })
    );
    await vi.waitFor(() => expect(currentRuntime(root)).toBe('wc'));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(root.querySelector('[role=tab][aria-selected=true]'))
    );
    expect(changed).toHaveBeenCalledTimes(3);
  });
  it(`${runtime}: newer external focus survives pending and superseded generations, old callbacks and destroy`, async () => {
    const root = previewerFixture('shadcn');
    root.dataset.previewerId = `focus-guards-${runtime}`;
    for (const match of renderPrefixedThemeCss(SHADCN_THEME_CSS)
      .split('}')[0]!
      .matchAll(/(--pui-[\w-]+):\s*([^;]+);/g)) {
      root.style.setProperty(match[1]!, match[2]!);
      root.querySelector<HTMLElement>('.host')!.style.setProperty(match[1]!, match[2]!);
    }
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.append(root, outside);
    roots.push(root);
    initPreviewer({
      root,
      initialRuntime: runtime,
      runtimeList: ['wc', 'react', 'vue', 'vue2'],
      demoProps: {},
      demoId: 'demo-shadcn-button',
    });
    await vi.waitFor(() => expect(currentRuntime(root)).not.toBeNull());
    const target = [...root.querySelectorAll<HTMLElement>('[role=tab]')].find(
      (t) => t.textContent === (runtime === 'react' ? 'Vue' : 'React')
    )!;
    target.focus();
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
    outside.focus();
    await vi.waitFor(() =>
      expect(currentRuntime(root)).toBe(runtime === 'react' ? 'vue' : 'react')
    );
    await vi.waitFor(() => expect(currentRuntime(root)).not.toBeNull());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(document.activeElement).toBe(outside);
    const pending = (root as any).__previewer__.switchRuntime('vue');
    const latest = (root as any).__previewer__.switchRuntime('vue2');
    await Promise.all([pending, latest]);
    expect(currentRuntime(root)).toBe('vue2');
    expect(document.activeElement).toBe(outside);
    expect(target.isConnected).toBe(true);
    expect(currentRuntime(root)).toBe('vue2');
    expect(document.activeElement).toBe(outside);
    const finalTab = [...root.querySelectorAll<HTMLElement>('[role=tab]')].find(
      (t) => t.textContent === 'React'
    )!;
    finalTab.focus();
    finalTab.click();
    outside.focus();
    await (root as any).__previewer__.destroy();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(root.querySelector('[role=tab]')).toBeNull();
    expect(document.activeElement).toBe(outside);
  });
}

it('keeps the Text tab strip and updates the highlighted source through repeated framework switches', async () => {
  const root = previewerFixture('liquid-glass');
  root.dataset.previewerId = 'text-roundtrip';
  const runtimes = ['wc', 'react', 'vue', 'vue2'] as const;
  const code = {
    wc: '<proto-ui-text>',
    react: 'import { Text } from "./react"',
    vue: '<script setup>',
    vue2: 'Vue.component("Text")',
  };
  const highlight = (id: (typeof runtimes)[number]) =>
    `<pre><code>${code[id].replaceAll('<', '&lt;')}</code></pre>`;
  root.dataset.codeSources = JSON.stringify({ react: 'react', vue: 'vue', vue2: 'vue2' });
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) => Response.json(highlight(url as (typeof runtimes)[number])));
  root.insertAdjacentHTML(
    'beforeend',
    `<figure data-code-shell data-code-expanded="false"><div data-code-inner><div data-code-content>${highlight('wc')}</div><button data-code-toggle></button></div></figure>`
  );
  document.body.append(root);
  roots.push(root);
  const shell = root.querySelector<HTMLElement>('[data-code-shell]')!;
  const host = root.querySelector<HTMLElement>('.host')!;
  const mount = root.querySelector<HTMLElement>('[data-runtime-tabs-mount]')!;
  expect(host.contains(mount)).toBe(false);
  expect(root.hasAttribute('data-projection-mode')).toBe(false);
  const changed = vi.fn();
  root.addEventListener('runtime:changed', changed);
  initPreviewer({
    root,
    demoId: 'demo-liquid-glass-text',
    initialRuntime: 'wc',
    runtimeList: [...runtimes],
    demoProps: {},
  });
  const check = async (id: (typeof runtimes)[number]) => {
    await vi.waitFor(() => expect(currentRuntime(root), host.textContent ?? '').toBe(id), {
      timeout: 8000,
    });
    expect(host.textContent).toContain('Spatial Clarity on Content Canvas');
    expect(
      host.querySelector(
        '[role=tab], [data-previewer-startup-tabs], .proto-previewer__runtime-fallback'
      )
    ).toBeNull();
    expect(
      root.querySelector('[data-projection-generation-state], [data-projection-scope]')
    ).toBeNull();
    const selected = mount.querySelector<HTMLElement>('[aria-selected=true][role=tab]')!;
    expect(selected.dataset.runtimeTab).toBe(id);
    expect(selected.classList.contains('border-primary')).toBe(true);
    expect(selected.classList.contains('border-b-2')).toBe(true);
    expect(host.closest('[role=tabpanel]')?.id).toBe(selected.getAttribute('aria-controls'));
    expect(shell.querySelector('code')?.textContent).toBe(code[id]);
    expect(shell.dataset.codeExpanded).toBe('false');
    expect(shell.querySelector('[data-code-toggle]')?.hasAttribute('hidden')).toBe(false);
  };
  await check('wc');
  const list = mount.querySelector('pui-runtime-liquid-glass-tabs-list[role=tablist]')!;
  expect(list.classList.contains('gap-6')).toBe(true);
  for (let round = 0; round < 3; round++) {
    for (const id of ['react', 'vue', 'vue2', 'wc'] as const) {
      shell.dataset.codeExpanded = 'true';
      list.querySelector<HTMLElement>(`[data-runtime-tab=${id}]`)!.click();
      await check(id);
      expect(mount.querySelector('[role=tablist]')).toBe(list);
    }
  }
  expect(request).toHaveBeenCalledTimes(3);
  request.mockRestore();
  expect(changed).toHaveBeenCalledTimes(13);
  expect(cleanup).toHaveBeenCalledTimes(12);
  const api = (root as any).__previewer__;
  const destroy = api.destroy();
  expect(api.destroy()).toBe(destroy);
  await destroy;
  expect(cleanup).toHaveBeenCalledTimes(13);
  expect(host.childElementCount).toBe(0);
  expect(list.isConnected).toBe(false);
}, 30000);
