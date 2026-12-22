import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMPILED_WC_DIR,
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
} from '../../scripts/compiled-components-manifest.mjs';
import { BaseAsyncRegionRoot } from '../generated/compiled/wc/base-async-region-root';
import { BaseButton } from '../generated/compiled/wc/base-button';
import { BaseSurfaceRoot } from '../generated/compiled/wc/base-surface-root';
import { BaseToggle } from '../generated/compiled/wc/base-toggle';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistToggle } from '../generated/compiled/wc/brutalist-toggle';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { DuostrapSurfaceRoot } from '../generated/compiled/wc/duostrap-surface-root';
import { DuostrapToggle } from '../generated/compiled/wc/duostrap-toggle';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';
import { LucideBoldIcon } from '../generated/compiled/wc/lucide-bold-icon';
import { LucideChevronDownIcon } from '../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideCopyIcon } from '../generated/compiled/wc/lucide-copy-icon';
import { LucideFileCodeIcon } from '../generated/compiled/wc/lucide-file-code-icon';
import { LucideFolderIcon } from '../generated/compiled/wc/lucide-folder-icon';
import { LucideSearchIcon } from '../generated/compiled/wc/lucide-search-icon';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnToggle } from '../generated/compiled/wc/shadcn-toggle';
import { enhanceCodeExampleTree } from './code-example-tree';
import type { DemoRuntimeApi } from './PrototypePreviewer/demo-types';
import { renderDemoWc } from './PrototypePreviewer/renderers/wc';
import { claimHostMount } from './PrototypePreviewer/runtimes/host-mount';
import { createSurfaceAtomDemo } from './PrototypePreviewer/surface-atom-demo';
import { getCompiledPreviewWcCtor, isCompiledPreviewWc } from './PrototypePreviewer/wc-registry';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  document.body.replaceChildren();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

describe('apps/www compiler dogfood Slice 1 & 1b', () => {
  it('keeps checked-in compiled Web Components byte-for-byte fresh with @proto.ui/compiler', () => {
    const stdout = execFileSync(
      process.execPath,
      [path.resolve('apps/www/scripts/generate-compiled-components.mjs'), '--check'],
      { encoding: 'utf8' }
    );
    expect(stdout).toContain(
      `OK: ${COMPILED_WC_ENTRIES.length} compiled Web Components match their prototype sources (${IR_ONLY_PROTOTYPE_ENTRIES.length} IR-guarded).`
    );

    const onDisk = readdirSync(path.resolve(COMPILED_WC_DIR))
      .filter((name) => name.endsWith('.ts'))
      .sort();
    expect(onDisk).toEqual(COMPILED_WC_ENTRIES.map((entry) => `${entry.id}.ts`).sort());

    for (const entry of COMPILED_WC_ENTRIES) {
      const diskPath = path.resolve(COMPILED_WC_DIR, `${entry.id}.ts`);
      const text = readFileSync(diskPath, 'utf8');
      expect(text).toContain(`class ${entry.componentName} extends HTMLElement`);
      expect(text).toContain('@proto.ui/compiler/support/');
      expect(text).not.toContain('@proto.ui/runtime');
      expect(text).not.toContain('@proto.ui/adapter-');
    }
  }, 30_000);

  it('renders compiled native Custom Elements for CodeExample file tree icons without runtime adapter', async () => {
    document.body.innerHTML = `<section data-code-example><nav aria-label="Files">
      <a id="main-file" aria-controls="main" aria-selected="true" data-code-file-path="src/main.ts">src/main.ts</a>
      <a id="html-file" aria-controls="html" aria-selected="false" data-code-file-path="index.html">index.html</a>
    </nav><figure id="main" role="region" aria-labelledby="main-file"><pre>main</pre></figure>
    <figure id="html" role="region" aria-labelledby="html-file"><pre>html</pre></figure></section>`;
    const list = document.querySelector<HTMLElement>('nav')!;
    const tabs = [...list.querySelectorAll<HTMLElement>('a')];
    const panels = [...document.querySelectorAll<HTMLElement>('figure')];

    const projection = enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} });
    cleanups.push(() => projection.destroy());
    await settle();

    const tree = document.querySelector('[data-code-example-tree]')!;
    const chevronDown = tree.querySelector<HTMLElement>('[data-code-tree-chevron="down"]')!;
    const folderIcon = tree.querySelector<HTMLElement>('[data-code-tree-icon="folder"]')!;
    const fileCodeIcon = tree.querySelector<HTMLElement>('[data-code-tree-icon="file-code"]')!;

    expect(chevronDown).toBeInstanceOf(LucideChevronDownIcon);
    expect(folderIcon).toBeInstanceOf(LucideFolderIcon);
    expect(fileCodeIcon).toBeInstanceOf(LucideFileCodeIcon);

    // Compiled Custom Elements execute directly without runtime adapter host markers.
    for (const el of [chevronDown, folderIcon, fileCodeIcon]) {
      expect(el.hasAttribute('data-pui-root')).toBe(false);
      expect(el.style.flex).toBe('0 0 auto');
      expect(el.style.pointerEvents).toBe('none');
      const svg = el.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('width')).toBe('16');
      expect(svg?.getAttribute('height')).toBe('16');
    }
  });

  it('mounts compiled native Web Components in PrototypePreviewer WC renderer and updates props/styles', async () => {
    expect(isCompiledPreviewWc('lucide-search-icon')).toBe(true);
    expect(isCompiledPreviewWc('lucide-copy-icon')).toBe(true);
    expect(getCompiledPreviewWcCtor('lucide-search-icon')).toBe(LucideSearchIcon);
    expect(getCompiledPreviewWcCtor('lucide-copy-icon')).toBe(LucideCopyIcon);

    const host = document.createElement('div');
    document.body.append(host);
    const lease = claimHostMount(host);
    let setProps!: (next: Record<string, unknown>) => void;
    let removeProps!: (names: readonly string[]) => void;
    let setSurfaceStyle!: (next: Record<string, string>) => void;

    const result = await renderDemoWc(
      {
        host,
        runtime: 'wc',
        demo: {
          type: 'demo',
          root: {
            kind: 'box',
            children: [
              {
                kind: 'proto',
                prototypeId: 'lucide-search-icon',
                ref: 'search',
                props: { size: 16 },
              },
              {
                kind: 'proto',
                prototypeId: 'lucide-copy-icon',
                ref: 'copy',
                props: { size: 18, stroke: '#123456' },
                className: 'inline-flex shrink-0',
                surfaceStyle: { pointerEvents: 'none' },
              },
            ],
          },
          setup(ctx) {
            setProps = (next) => ctx.api.setProps('copy', next);
            removeProps = (names) => ctx.api.removeProps?.('copy', names);
            setSurfaceStyle = (next) => ctx.api.setSurfaceStyle?.('copy', next);
          },
        },
      },
      lease
    );
    cleanups.push(() => result.destroy());
    await settle();

    const searchEl = host.querySelector<HTMLElement>('[data-demo-ref="search"]')!;
    const copyEl = host.querySelector<HTMLElement>('[data-demo-ref="copy"]')!;
    expect(searchEl).toBeInstanceOf(LucideSearchIcon);
    expect(copyEl).toBeInstanceOf(LucideCopyIcon);
    expect(searchEl.hasAttribute('data-pui-root')).toBe(false);
    expect(copyEl.hasAttribute('data-pui-root')).toBe(false);
    expect(searchEl.style.display).toBe('block');
    expect(copyEl.classList.contains('inline-flex')).toBe(true);
    expect(copyEl.style.display).toBe('');
    expect(copyEl.style.pointerEvents).toBe('none');

    const copySvg = copyEl.querySelector('svg')!;
    expect(copySvg.getAttribute('width')).toBe('18');
    expect(copySvg.getAttribute('stroke')).toBe('#123456');

    setProps({ size: 22, strokeWidth: 1.5 });
    await settle();
    expect(copySvg.getAttribute('width')).toBe('22');
    expect(copySvg.getAttribute('stroke-width')).toBe('1.5');

    removeProps(['stroke', 'size']);
    await settle();
    expect(copySvg.getAttribute('width')).toBe('24');
    expect(copySvg.getAttribute('stroke')).toBe('currentColor');

    setSurfaceStyle({ opacity: '0.5' });
    await settle();
    expect(copyEl.style.opacity).toBe('0.5');
    expect(copyEl.style.pointerEvents).toBe('');
  });

  it('runs compiled BaseToggle live in PrototypePreviewer WC (uncontrolled, controlled, keyboard, disabled, exposes)', async () => {
    expect(isCompiledPreviewWc('base-toggle')).toBe(true);
    expect(isCompiledPreviewWc('lucide-bold-icon')).toBe(true);
    expect(getCompiledPreviewWcCtor('base-toggle')).toBe(BaseToggle);
    expect(getCompiledPreviewWcCtor('lucide-bold-icon')).toBe(LucideBoldIcon);

    const host = document.createElement('div');
    document.body.append(host);
    const lease = claimHostMount(host);
    let api!: DemoRuntimeApi;
    const controlledEvents: Array<{ active: boolean }> = [];
    let controlledActive = true;

    const result = await renderDemoWc(
      {
        host,
        runtime: 'wc',
        demo: {
          type: 'demo',
          root: {
            kind: 'box',
            children: [
              {
                kind: 'proto',
                prototypeId: 'base-toggle',
                ref: 'uncontrolled',
                className: 'rounded border px-3 py-2 text-sm',
                children: ['Pin'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-toggle',
                ref: 'controlled',
                props: { active: true },
                children: ['Bold'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-toggle',
                ref: 'disabled',
                props: { disabled: true, defaultActive: true },
                children: ['Locked'],
              },
            ],
          },
          setup(ctx) {
            api = ctx.api;
            const syncControlled = () => {
              api.setProps('controlled', {
                active: controlledActive,
                onActiveChange: (detail: { active: boolean }) => {
                  controlledEvents.push(detail);
                  controlledActive = detail.active;
                  syncControlled();
                },
              });
            };
            syncControlled();
          },
        },
      },
      lease
    );
    cleanups.push(() => result.destroy());
    await settle();

    const uncontrolled = host.querySelector<HTMLElement>('[data-demo-ref="uncontrolled"]')!;
    const controlled = host.querySelector<HTMLElement>('[data-demo-ref="controlled"]')!;
    const disabled = host.querySelector<HTMLElement>('[data-demo-ref="disabled"]')!;

    expect(uncontrolled).toBeInstanceOf(BaseToggle);
    expect(controlled).toBeInstanceOf(BaseToggle);
    expect(disabled).toBeInstanceOf(BaseToggle);
    expect(uncontrolled.hasAttribute('data-pui-root')).toBe(false);
    expect(uncontrolled.style.display).toBe('inline-block');

    const uncontrolledRoot = uncontrolled.querySelector<HTMLElement>('[role="button"]')!;
    const controlledRoot = controlled.querySelector<HTMLElement>('[role="button"]')!;
    const disabledRoot = disabled.querySelector<HTMLElement>('[role="button"]')!;

    expect(uncontrolledRoot.textContent).toBe('Pin');
    expect(uncontrolledRoot.getAttribute('aria-pressed')).toBe('false');
    expect(uncontrolledRoot.getAttribute('tabindex')).toBe('0');
    expect((api.getExposes('uncontrolled')?.active as { get(): boolean }).get()).toBe(false);

    // Click toggles uncontrolled state and updates live expose + aria-pressed
    uncontrolledRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(uncontrolledRoot.getAttribute('aria-pressed')).toBe('true');
    expect(api.call('uncontrolled', 'active.get')).toBe(true);

    // Keyboard Enter activation flips back to false
    uncontrolledRoot.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
    uncontrolledRoot.dispatchEvent(
      new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true })
    );
    await settle();
    expect(uncontrolledRoot.getAttribute('aria-pressed')).toBe('false');

    // Controlled toggle emits activeChange CustomEvent -> DemoRuntimeApi onActiveChange
    expect(controlledRoot.getAttribute('aria-pressed')).toBe('true');
    controlledRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(controlledEvents).toEqual([{ active: false }]);
    expect(controlledRoot.getAttribute('aria-pressed')).toBe('false');

    // Disabled toggle suppresses activation and rejects tabindex
    expect(disabledRoot.getAttribute('aria-disabled')).toBe('true');
    expect(disabledRoot.getAttribute('aria-pressed')).toBe('true');
    expect(disabledRoot.getAttribute('tabindex')).toBe('-1');
    disabledRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(disabledRoot.getAttribute('aria-pressed')).toBe('true');
  });

  it('runs compiled BaseAsyncRegionRoot and BaseSurfaceRoot live in PrototypePreviewer WC', async () => {
    expect(isCompiledPreviewWc('base-async-region-root')).toBe(true);
    expect(isCompiledPreviewWc('base-surface-root')).toBe(true);
    expect(getCompiledPreviewWcCtor('base-async-region-root')).toBe(BaseAsyncRegionRoot);
    expect(getCompiledPreviewWcCtor('base-surface-root')).toBe(BaseSurfaceRoot);

    const host = document.createElement('div');
    document.body.append(host);
    const lease = claimHostMount(host);
    let api!: DemoRuntimeApi;

    const result = await renderDemoWc(
      {
        host,
        runtime: 'wc',
        demo: {
          type: 'demo',
          root: {
            kind: 'box',
            children: [
              {
                kind: 'proto',
                prototypeId: 'base-async-region-root',
                ref: 'region',
                className: 'flex items-center justify-between gap-4 rounded border px-4 py-3',
                props: { busy: true },
                children: ['Loading results…'],
              },
              createSurfaceAtomDemo('base').root,
            ],
          },
          setup(ctx) {
            api = ctx.api;
          },
        },
      },
      lease
    );
    cleanups.push(() => result.destroy());
    await settle();

    const region = host.querySelector<HTMLElement>('[data-demo-ref="region"]')!;
    expect(region).toBeInstanceOf(BaseAsyncRegionRoot);
    expect(region.hasAttribute('data-pui-root')).toBe(false);
    const innerRegion = region.querySelector<HTMLElement>('[aria-busy]')!;
    expect(innerRegion.getAttribute('aria-busy')).toBe('true');
    expect(innerRegion.textContent).toBe('Loading results…');
    expect(innerRegion.style.display).toBe('inherit');
    expect(api.call('region', 'busy.get')).toBe(true);

    api.setProps('region', { busy: false });
    await settle();
    expect(innerRegion.getAttribute('aria-busy')).toBe('false');
    expect(api.call('region', 'busy.get')).toBe(false);

    // Omitting busy via removeProps recovers the declared default (false) via compiled setProps (#2901)
    api.setProps('region', { busy: true });
    await settle();
    expect(innerRegion.getAttribute('aria-busy')).toBe('true');
    api.removeProps?.('region', ['busy']);
    await settle();
    expect(innerRegion.getAttribute('aria-busy')).toBe('false');
    expect(api.call('region', 'busy.get')).toBe(false);

    const surfaces = [...host.querySelectorAll('wc-base-surface-root')];
    expect(surfaces).toHaveLength(4);
    for (const surface of surfaces) {
      expect(surface).toBeInstanceOf(BaseSurfaceRoot);
      expect(surface.hasAttribute('data-pui-root')).toBe(false);
      expect(surface.children).toHaveLength(1);
    }
  });

  it('executes compiled BaseButton, ShadcnButton, and ShadcnToggle natively with real interaction and Tailwind rules', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, ctor);
    };
    defineOnce('pui-dogfood-base-button', BaseButton);
    defineOnce('pui-dogfood-shadcn-button', ShadcnButton);
    defineOnce('pui-dogfood-shadcn-toggle', ShadcnToggle);

    // 1. BaseButton: click, Enter/Space, disabled suppression
    const baseBtn = document.createElement('pui-dogfood-base-button') as InstanceType<
      typeof BaseButton
    >;
    baseBtn.textContent = 'Run action';
    document.body.append(baseBtn);
    await settle();

    let baseClicks = 0;
    baseBtn.addEventListener('click', (e) => {
      if (e instanceof CustomEvent) baseClicks += 1;
    });
    const baseRoot = baseBtn.querySelector<HTMLElement>('[role="button"]')!;
    expect(baseRoot.textContent).toBe('Run action');
    expect(baseRoot.getAttribute('aria-disabled')).toBe('false');
    expect(baseRoot.getAttribute('tabindex')).toBe('0');

    baseRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(baseClicks).toBe(1);

    baseBtn.disabled = true;
    await settle();
    expect(baseRoot.getAttribute('aria-disabled')).toBe('true');
    expect(baseRoot.getAttribute('tabindex')).toBe('-1');
    baseRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(baseClicks).toBe(1);

    // 2. ShadcnButton: real variant/size/styleProfile Tailwind classes + click + disabled
    const shadcnBtn = document.createElement('pui-dogfood-shadcn-button') as InstanceType<
      typeof ShadcnButton
    >;
    shadcnBtn.variant = 'destructive';
    shadcnBtn.size = 'sm';
    shadcnBtn.styleProfile = 'rhea';
    shadcnBtn.textContent = 'Delete';
    document.body.append(shadcnBtn);
    await settle();

    let shadcnClicks = 0;
    shadcnBtn.addEventListener('click', (e) => {
      if (e instanceof CustomEvent) shadcnClicks += 1;
    });
    const shadcnBtnRoot = shadcnBtn.querySelector<HTMLElement>('[role="button"]')!;
    expect(shadcnBtnRoot.textContent).toBe('Delete');
    expect(shadcnBtnRoot.className).toContain('bg-destructive/10');
    expect(shadcnBtnRoot.className).toContain('text-destructive');
    expect(shadcnBtnRoot.className).toContain('inline-flex');

    shadcnBtnRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(shadcnClicks).toBe(1);

    shadcnBtn.disabled = true;
    await settle();
    expect(shadcnBtnRoot.className).toContain('pointer-events-none');
    expect(shadcnBtnRoot.className).toContain('opacity-50');
    shadcnBtnRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(shadcnClicks).toBe(1);

    // 3. ShadcnToggle: real Tailwind tokens + uncontrolled click + controlled activeChange
    const shadcnToggle = document.createElement('pui-dogfood-shadcn-toggle') as InstanceType<
      typeof ShadcnToggle
    >;
    shadcnToggle.variant = 'outline';
    shadcnToggle.size = 'lg';
    shadcnToggle.styleProfile = 'rhea';
    shadcnToggle.defaultActive = false;
    shadcnToggle.textContent = 'Outline';
    document.body.append(shadcnToggle);
    await settle();

    const toggleEvents: Array<{ active: boolean }> = [];
    shadcnToggle.addEventListener('activeChange', (e) => {
      if (e instanceof CustomEvent) toggleEvents.push(e.detail as { active: boolean });
    });
    const shadcnToggleRoot = shadcnToggle.querySelector<HTMLElement>('[role="button"]')!;
    expect(shadcnToggleRoot.textContent).toBe('Outline');
    expect(shadcnToggleRoot.getAttribute('aria-pressed')).toBe('false');
    expect(shadcnToggleRoot.className).toContain('border-input');
    expect(shadcnToggleRoot.className).toContain('h-9');

    shadcnToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(shadcnToggleRoot.getAttribute('aria-pressed')).toBe('true');
    expect(shadcnToggleRoot.className).toContain('bg-muted');
    expect(toggleEvents).toEqual([{ active: true }]);

    shadcnToggle.disabled = true;
    await settle();
    expect(shadcnToggleRoot.getAttribute('aria-disabled')).toBe('true');
    expect(shadcnToggleRoot.className).toContain('opacity-50');
    shadcnToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(toggleEvents).toEqual([{ active: true }]);
  });

  it('runs compiled BrutalistToggle live in PrototypePreviewer WC', async () => {
    expect(isCompiledPreviewWc('brutalist-toggle')).toBe(true);
    expect(getCompiledPreviewWcCtor('brutalist-toggle')).toBe(BrutalistToggle);

    const host = document.createElement('div');
    document.body.append(host);
    const lease = claimHostMount(host);
    let api!: DemoRuntimeApi;
    const brutalistEvents: Array<{ active: boolean }> = [];

    const result = await renderDemoWc(
      {
        host,
        runtime: 'wc',
        demo: {
          type: 'demo',
          root: {
            kind: 'box',
            children: [
              {
                kind: 'proto',
                prototypeId: 'brutalist-toggle',
                ref: 'btoggle',
                props: { variant: 'outline', defaultActive: false },
                children: ['Outline'],
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-toggle',
                ref: 'btoggleDisabled',
                props: { disabled: true, defaultActive: true },
                children: ['Locked'],
              },
            ],
          },
          setup(ctx) {
            api = ctx.api;
            api.setProps('btoggle', {
              onActiveChange: (detail: { active: boolean }) => brutalistEvents.push(detail),
            });
          },
        },
      },
      lease
    );
    cleanups.push(() => result.destroy());
    await settle();

    const btoggle = host.querySelector<HTMLElement>('[data-demo-ref="btoggle"]')!;
    const btoggleDisabled = host.querySelector<HTMLElement>('[data-demo-ref="btoggleDisabled"]')!;
    expect(btoggle).toBeInstanceOf(BrutalistToggle);
    expect(btoggle.hasAttribute('data-pui-root')).toBe(false);

    const btoggleRoot = btoggle.querySelector<HTMLElement>('[role="button"]')!;
    const btoggleDisabledRoot = btoggleDisabled.querySelector<HTMLElement>('[role="button"]')!;
    expect(btoggleRoot.getAttribute('aria-pressed')).toBe('false');
    expect(btoggleRoot.className).toContain('border-2');
    expect(btoggleRoot.className).toContain('inline-flex');

    btoggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(btoggleRoot.getAttribute('aria-pressed')).toBe('true');
    expect(api.call('btoggle', 'active.get')).toBe(true);
    expect(brutalistEvents).toEqual([{ active: true }]);

    expect(btoggleDisabledRoot.getAttribute('aria-disabled')).toBe('true');
    expect(btoggleDisabledRoot.getAttribute('tabindex')).toBe('-1');
    btoggleDisabledRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(btoggleDisabledRoot.getAttribute('aria-pressed')).toBe('true');
  });

  it('executes compiled Shadcn/Brutalist/Duostrap slot-root surfaces and multi-family buttons/toggles natively', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, ctor);
    };
    defineOnce('pui-dogfood-shadcn-surface', ShadcnSurfaceRoot);
    defineOnce('pui-dogfood-brutalist-surface', BrutalistSurfaceRoot);
    defineOnce('pui-dogfood-duostrap-surface', DuostrapSurfaceRoot);
    defineOnce('pui-dogfood-brutalist-button', BrutalistButton);
    defineOnce('pui-dogfood-duostrap-button', DuostrapButton);
    defineOnce('pui-dogfood-duostrap-toggle', DuostrapToggle);
    defineOnce('pui-dogfood-liquid-glass-button', LiquidGlassButton);

    // 1. ShadcnSurfaceRoot (slot-root + style-rule + preferences)
    const shadcnSurf = document.createElement('pui-dogfood-shadcn-surface') as InstanceType<
      typeof ShadcnSurfaceRoot
    >;
    shadcnSurf.className = 'consumer-shadcn-shell';
    shadcnSurf.setProps({ variant: 'solid', radius: 'lg' });
    shadcnSurf.innerHTML = '<span>Shadcn slot</span>';
    document.body.append(shadcnSurf);
    await settle();
    expect(shadcnSurf.children).toHaveLength(1);
    expect(shadcnSurf.firstElementChild?.tagName).toBe('SPAN');
    expect(shadcnSurf.classList.contains('consumer-shadcn-shell')).toBe(true);
    expect(shadcnSurf.classList.contains('rounded-lg')).toBe(true);
    expect(shadcnSurf.classList.contains('bg-primary')).toBe(true);

    shadcnSurf.setProps({ variant: 'scrim' });
    await settle();
    expect(shadcnSurf.classList.contains('consumer-shadcn-shell')).toBe(true);
    expect(shadcnSurf.classList.contains('bg-black/80')).toBe(true);
    expect(shadcnSurf.classList.contains('bg-primary')).toBe(false);

    // 2. BrutalistSurfaceRoot (slot-root + style-rule + preferences)
    const brutalSurf = document.createElement('pui-dogfood-brutalist-surface') as InstanceType<
      typeof BrutalistSurfaceRoot
    >;
    brutalSurf.setProps({ variant: 'solid', elevation: 'raised' });
    brutalSurf.innerHTML = '<span>Brutalist slot</span>';
    document.body.append(brutalSurf);
    await settle();
    expect(brutalSurf.children).toHaveLength(1);
    expect(brutalSurf.className).toContain('rounded-base');

    // 3. DuostrapSurfaceRoot (slot-root + style-rule + preferences, preserving consumer host class)
    const duoSurf = document.createElement('pui-dogfood-duostrap-surface') as InstanceType<
      typeof DuostrapSurfaceRoot
    >;
    duoSurf.className = 'consumer-duostrap-shell';
    duoSurf.setProps({ variant: 'solid', radius: 'md', focusVisible: true });
    duoSurf.innerHTML = '<span>Duostrap slot</span>';
    document.body.append(duoSurf);
    await settle();
    expect(duoSurf.children).toHaveLength(1);
    expect(duoSurf.firstElementChild?.tagName).toBe('SPAN');
    expect(duoSurf.classList.contains('consumer-duostrap-shell')).toBe(true);
    expect(duoSurf.className).toContain('rounded-md');
    expect(duoSurf.className).toContain('forced-colors-focus-outline');
    expect(duoSurf.className).toContain('linear-gradient(#08c,#04c)');

    duoSurf.setProps({ variant: 'muted', border: 'none' });
    await settle();
    expect(duoSurf.classList.contains('consumer-duostrap-shell')).toBe(true);
    expect(duoSurf.className).not.toContain('linear-gradient(#08c,#04c)');
    expect(duoSurf.className).toContain('border-0');

    // 3. BrutalistButton, DuostrapButton, LiquidGlassButton, DuostrapToggle
    const brutalBtn = document.createElement('pui-dogfood-brutalist-button') as InstanceType<
      typeof BrutalistButton
    >;
    brutalBtn.textContent = 'Neo';
    document.body.append(brutalBtn);
    const duoBtn = document.createElement('pui-dogfood-duostrap-button') as InstanceType<
      typeof DuostrapButton
    >;
    duoBtn.variant = 'primary';
    duoBtn.textContent = 'Duo';
    document.body.append(duoBtn);
    const glassBtn = document.createElement('pui-dogfood-liquid-glass-button') as InstanceType<
      typeof LiquidGlassButton
    >;
    glassBtn.textContent = 'Glass';
    document.body.append(glassBtn);
    const duoToggle = document.createElement('pui-dogfood-duostrap-toggle') as InstanceType<
      typeof DuostrapToggle
    >;
    duoToggle.textContent = 'Italic';
    document.body.append(duoToggle);
    await settle();

    let clicks = 0;
    for (const btn of [brutalBtn, duoBtn, glassBtn]) {
      btn.addEventListener('click', (e) => {
        if (e instanceof CustomEvent) clicks += 1;
      });
      const root = btn.querySelector<HTMLElement>('[role="button"]')!;
      expect(root.className.length).toBeGreaterThan(0);
      root.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }
    const duoToggleRoot = duoToggle.querySelector<HTMLElement>('[role="button"]')!;
    duoToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(clicks).toBe(3);
    expect(duoToggleRoot.getAttribute('aria-pressed')).toBe('true');
  });
});
