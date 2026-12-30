import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMPILED_WC_DIR,
  PREVIEW_REGISTRY_FILE,
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
} from '../../scripts/compiled-components-manifest.mjs';
import { BaseButton } from '../generated/compiled/wc/base-button';
import { BaseCheckboxIndicator } from '../generated/compiled/wc/base-checkbox-indicator';
import { BaseCheckboxRoot } from '../generated/compiled/wc/base-checkbox-root';
import { BaseMeterIndicator } from '../generated/compiled/wc/base-meter-indicator';
import { BaseProgressIndicator } from '../generated/compiled/wc/base-progress-indicator';
import { BaseSurfaceRoot } from '../generated/compiled/wc/base-surface-root';
import { BaseTextRoot } from '../generated/compiled/wc/base-text-root';
import { BaseToggle } from '../generated/compiled/wc/base-toggle';
import { BrutalistCardContent } from '../generated/compiled/wc/brutalist-card-content';
import { BrutalistCardFooter } from '../generated/compiled/wc/brutalist-card-footer';
import { BrutalistCardHeader } from '../generated/compiled/wc/brutalist-card-header';
import { BrutalistCardRoot } from '../generated/compiled/wc/brutalist-card-root';
import { BrutalistLiveRegionRoot } from '../generated/compiled/wc/brutalist-live-region-root';
import { BrutalistMeterIndicator } from '../generated/compiled/wc/brutalist-meter-indicator';
import { BrutalistProgressTrack } from '../generated/compiled/wc/brutalist-progress-track';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTextRoot } from '../generated/compiled/wc/brutalist-text-root';
import { DuostrapLabelRoot } from '../generated/compiled/wc/duostrap-label-root';
import { DuostrapMeterIndicator } from '../generated/compiled/wc/duostrap-meter-indicator';
import { DuostrapProgressTrack } from '../generated/compiled/wc/duostrap-progress-track';
import { DuostrapSurfaceRoot } from '../generated/compiled/wc/duostrap-surface-root';
import { DuostrapTextRoot } from '../generated/compiled/wc/duostrap-text-root';
import { LiquidGlassLabelRoot } from '../generated/compiled/wc/liquid-glass-label-root';
import { LiquidGlassLiveRegionRoot } from '../generated/compiled/wc/liquid-glass-live-region-root';
import { LiquidGlassMeterIndicator } from '../generated/compiled/wc/liquid-glass-meter-indicator';
import { LiquidGlassProgressTrack } from '../generated/compiled/wc/liquid-glass-progress-track';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
import { LiquidGlassTextRoot } from '../generated/compiled/wc/liquid-glass-text-root';
import { LucideBoldIcon } from '../generated/compiled/wc/lucide-bold-icon';
import { LucideChevronDownIcon } from '../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideCopyIcon } from '../generated/compiled/wc/lucide-copy-icon';
import { LucideFileCodeIcon } from '../generated/compiled/wc/lucide-file-code-icon';
import { LucideFolderIcon } from '../generated/compiled/wc/lucide-folder-icon';
import { LucideSearchIcon } from '../generated/compiled/wc/lucide-search-icon';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { ShadcnCardContent } from '../generated/compiled/wc/shadcn-card-content';
import { ShadcnCardFooter } from '../generated/compiled/wc/shadcn-card-footer';
import { ShadcnCardHeader } from '../generated/compiled/wc/shadcn-card-header';
import { ShadcnCardRoot } from '../generated/compiled/wc/shadcn-card-root';
import { ShadcnMeterIndicator } from '../generated/compiled/wc/shadcn-meter-indicator';
import { ShadcnProgressTrack } from '../generated/compiled/wc/shadcn-progress-track';
import { ShadcnStyleScope } from '../generated/compiled/wc/shadcn-style-scope';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../generated/compiled/wc/shadcn-text-root';
import { ShadcnToggle } from '../generated/compiled/wc/shadcn-toggle';
import { enhanceCodeExampleTree } from './code-example-tree';
import { mountDocumentationImagePreview } from './documentation-image-preview';
import { initLibraryCards } from './library-card-client';
import { isSiteButtonActivation } from './site-button-activation';
import { isSiteButtonActivation as reexportedIsSiteButtonActivation } from './site-shadcn-controls';
import { WEBSITE_SHADCN_THEME_TOKENS } from './PrototypePreviewer/projection-theme';
import { initSiteNativeControls } from './site-native-controls';
import type { DemoRuntimeApi } from './PrototypePreviewer/demo-types';
import { renderDemoWc } from './PrototypePreviewer/renderers/wc';
import { claimHostMount } from './PrototypePreviewer/runtimes/host-mount';
import {
  attachShadcnStyleScopeBridge,
  disposeShadcnStyleScopeBridge,
  updateShadcnStyleScopeBridge,
} from './PrototypePreviewer/shadcn-style-scope-bridge';
import {
  getCompiledPreviewWcCtor,
  isCompiledPreviewWc,
  prepareCompiledPreviewWc,
} from './PrototypePreviewer/wc-registry';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  document.body.replaceChildren();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

describe('compiled Web Components on the website', () => {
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
    expect(onDisk).toEqual(
      [
        PREVIEW_REGISTRY_FILE,
        'compiler-registry.generated.ts',
        'previewer-virtual.generated.d.ts',
        ...COMPILED_WC_ENTRIES.map((entry) => `${entry.id}.ts`),
      ].sort()
    );

    for (const entry of COMPILED_WC_ENTRIES) {
      const diskPath = path.resolve(COMPILED_WC_DIR, `${entry.id}.ts`);
      const text = readFileSync(diskPath, 'utf8');
      expect(text).toContain(`class ${entry.componentName} extends HTMLElement`);
      expect(text).toContain('@proto.ui/compiler/support/');
      expect(text).not.toContain('@proto.ui/runtime');
      expect(text).not.toContain('@proto.ui/adapter-');
    }
  }, 120_000);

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
      expect(svg?.getAttribute('width')).toBe('14');
      expect(svg?.getAttribute('height')).toBe('14');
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
    expect(uncontrolled.style.display).toBe('');

    expect(uncontrolled.textContent).toBe('Pin');
    expect(uncontrolled.getAttribute('role')).toBe('button');
    expect(uncontrolled.getAttribute('aria-pressed')).toBe('false');
    expect(uncontrolled.getAttribute('tabindex')).toBe('0');
    expect((api.getExposes('uncontrolled')?.active as { get(): boolean }).get()).toBe(false);

    // Click toggles uncontrolled state and updates live expose + aria-pressed
    uncontrolled.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(uncontrolled.getAttribute('aria-pressed')).toBe('true');
    expect(api.call('uncontrolled', 'active.get')).toBe(true);

    // Keyboard Enter activation flips back to false
    uncontrolled.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
    uncontrolled.dispatchEvent(
      new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true })
    );
    await settle();
    expect(uncontrolled.getAttribute('aria-pressed')).toBe('false');

    // Controlled toggle emits activeChange CustomEvent -> DemoRuntimeApi onActiveChange
    expect(controlled.getAttribute('aria-pressed')).toBe('true');
    controlled.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(controlledEvents).toEqual([{ active: false }]);
    expect(controlled.getAttribute('aria-pressed')).toBe('false');

    // Disabled toggle suppresses activation and rejects tabindex
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    expect(disabled.getAttribute('aria-pressed')).toBe('true');
    expect(disabled.getAttribute('tabindex')).toBe('-1');
    disabled.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(disabled.getAttribute('aria-pressed')).toBe('true');
  });

  it('executes compiled BaseButton, ShadcnButton, and ShadcnToggle natively with real interaction and Tailwind rules', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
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
    expect(baseBtn.getAttribute('role')).toBe('button');
    expect(baseBtn.textContent).toBe('Run action');
    expect(baseBtn.getAttribute('aria-disabled')).toBe('false');
    expect(baseBtn.getAttribute('tabindex')).toBe('0');

    baseBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(baseClicks).toBe(1);

    baseBtn.disabled = true;
    await settle();
    expect(baseBtn.getAttribute('aria-disabled')).toBe('true');
    expect(baseBtn.getAttribute('tabindex')).toBe('-1');
    baseBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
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
    expect(shadcnBtn.getAttribute('role')).toBe('button');
    expect(shadcnBtn.textContent).toBe('Delete');
    expect(shadcnBtn.className).toContain('bg-destructive/10');
    expect(shadcnBtn.className).toContain('text-destructive');
    expect(shadcnBtn.className).toContain('inline-flex');

    shadcnBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(shadcnClicks).toBe(1);

    shadcnBtn.disabled = true;
    await settle();
    expect(shadcnBtn.className).toContain('pointer-events-none');
    expect(shadcnBtn.className).toContain('opacity-50');
    shadcnBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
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
    expect(shadcnToggle.getAttribute('role')).toBe('button');
    expect(shadcnToggle.textContent).toBe('Outline');
    expect(shadcnToggle.getAttribute('aria-pressed')).toBe('false');
    expect(shadcnToggle.className).toContain('border-input');
    expect(shadcnToggle.className).toContain('h-9');

    shadcnToggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(shadcnToggle.getAttribute('aria-pressed')).toBe('true');
    expect(shadcnToggle.className).toContain('bg-muted');
    expect(toggleEvents).toEqual([{ active: true }]);

    shadcnToggle.disabled = true;
    await settle();
    expect(shadcnToggle.getAttribute('aria-disabled')).toBe('true');
    expect(shadcnToggle.className).toContain('opacity-50');
    shadcnToggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(toggleEvents).toEqual([{ active: true }]);
  });

  it('runs compiled Brutalist/LiquidGlass LiveRegion and Duostrap/LiquidGlass Label live in PrototypePreviewer WC with control-label interop', async () => {
    expect(isCompiledPreviewWc('brutalist-live-region-root')).toBe(true);
    expect(isCompiledPreviewWc('liquid-glass-live-region-root')).toBe(true);
    expect(isCompiledPreviewWc('duostrap-label-root')).toBe(true);
    expect(isCompiledPreviewWc('liquid-glass-label-root')).toBe(true);
    await prepareCompiledPreviewWc('liquid-glass-live-region-root');
    await prepareCompiledPreviewWc('liquid-glass-label-root');
    expect(getCompiledPreviewWcCtor('brutalist-live-region-root')).toBe(BrutalistLiveRegionRoot);
    expect(getCompiledPreviewWcCtor('liquid-glass-live-region-root')).toBe(
      LiquidGlassLiveRegionRoot
    );
    expect(getCompiledPreviewWcCtor('duostrap-label-root')).toBe(DuostrapLabelRoot);
    expect(getCompiledPreviewWcCtor('liquid-glass-label-root')).toBe(LiquidGlassLabelRoot);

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
                prototypeId: 'brutalist-live-region-root',
                ref: 'brutalLive',
                props: { politeness: 'polite', atomic: true },
                children: ['Queued'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-live-region-root',
                ref: 'glassLive',
                props: { politeness: 'assertive', atomic: false },
                children: ['Alert'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-label-root',
                ref: 'duoLabel',
                associations: { controlLabel: 'duo-check' },
                children: ['Duostrap choice'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-checkbox-root',
                ref: 'duoCheckbox',
                associations: { controlLabel: 'duo-check' },
                props: { defaultChecked: false },
                children: [
                  { kind: 'proto', prototypeId: 'base-checkbox-indicator', ref: 'duoIndicator' },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-label-root',
                ref: 'glassLabel',
                props: { tone: 'secondary', selection: 'text' },
                associations: { controlLabel: 'glass-check' },
                children: ['Glass choice'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-checkbox-root',
                ref: 'glassCheckbox',
                associations: { controlLabel: 'glass-check' },
                props: { defaultChecked: false },
              },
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

    // 1. Live compiled Brutalist & Liquid Glass LiveRegion roots
    const brutalLive = host.querySelector<HTMLElement>('[data-demo-ref="brutalLive"]')!;
    const glassLive = host.querySelector<HTMLElement>('[data-demo-ref="glassLive"]')!;
    expect(brutalLive).toBeInstanceOf(BrutalistLiveRegionRoot);
    expect(glassLive).toBeInstanceOf(LiquidGlassLiveRegionRoot);
    expect(brutalLive.hasAttribute('data-pui-root')).toBe(false);
    expect(glassLive.hasAttribute('data-pui-root')).toBe(false);
    expect(brutalLive.getAttribute('role')).toBe('status');
    expect(brutalLive.getAttribute('aria-live')).toBe('polite');
    expect(brutalLive.getAttribute('aria-atomic')).toBe('true');
    expect(glassLive.getAttribute('role')).toBe('alert');
    expect(glassLive.getAttribute('aria-live')).toBe('assertive');
    expect(glassLive.getAttribute('aria-atomic')).toBe('false');

    api.setProps('brutalLive', { politeness: 'assertive' });
    await settle();
    expect(brutalLive.getAttribute('role')).toBe('alert');
    expect(brutalLive.getAttribute('aria-live')).toBe('assertive');

    // A label activates its own checkbox. Its child reads the same Context as its parent.
    const duoLabel = host.querySelector<HTMLElement>('[data-demo-ref="duoLabel"]')!;
    const duoCheckbox = host.querySelector<HTMLElement>('[data-demo-ref="duoCheckbox"]')!;
    const indicator = host.querySelector<BaseCheckboxIndicator>('[data-demo-ref="duoIndicator"]')!;
    const glassLabel = host.querySelector<HTMLElement>('[data-demo-ref="glassLabel"]')!;
    const glassCheckbox = host.querySelector<HTMLElement>('[data-demo-ref="glassCheckbox"]')!;
    expect(duoLabel).toBeInstanceOf(DuostrapLabelRoot);
    expect(glassLabel).toBeInstanceOf(LiquidGlassLabelRoot);
    expect(duoCheckbox).toBeInstanceOf(BaseCheckboxRoot);
    expect(glassCheckbox).toBeInstanceOf(BaseCheckboxRoot);
    expect(indicator).toBeInstanceOf(BaseCheckboxIndicator);
    expect(indicator.checked).toBe(false);
    expect(duoLabel.hasAttribute('data-pui-root')).toBe(false);
    expect(glassLabel.hasAttribute('data-pui-root')).toBe(false);

    expect(duoLabel.id).not.toBe('');
    expect(duoCheckbox.getAttribute('aria-labelledby')).toBe(duoLabel.id);
    expect(glassLabel.id).not.toBe('');
    expect(glassCheckbox.getAttribute('aria-labelledby')).toBe(glassLabel.id);
    expect(glassLabel.className).toContain('text-muted-foreground');
    expect(glassLabel.className).toContain('select-text');

    const changes: unknown[] = [];
    duoCheckbox.addEventListener('checkedChange', (event) => {
      changes.push((event as CustomEvent).detail);
    });
    for (const type of ['pointerdown', 'pointerup']) {
      duoLabel.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerdown' ? 1 : 0,
        })
      );
    }
    duoLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, button: 0 }));
    await settle();
    expect(duoCheckbox.getAttribute('aria-checked')).toBe('true');
    expect(indicator.checked).toBe(true);
    expect(changes).toEqual([{ checked: true, indeterminate: false }]);
    expect(glassCheckbox.getAttribute('aria-checked')).toBe('false');

    api.setProps('duoCheckbox', { checked: false, indeterminate: true });
    await settle();
    expect(duoCheckbox.getAttribute('aria-checked')).toBe('mixed');
    expect(indicator.indeterminate).toBe(true);
    expect(indicator.checked).toBe(false);
    expect(changes).toHaveLength(1);

    // Updating label props via DemoRuntimeApi retains instanceAssociations
    api.setProps('glassLabel', { tone: 'primary' });
    await settle();
    expect(glassLabel.className).toContain('text-foreground');
    expect(glassCheckbox.getAttribute('aria-labelledby')).toBe(glassLabel.id);
  });

  it.each(['compiled', 'adapter'])(
    'inherits and overrides a %s style scope across compiled controls',
    async (owner) => {
      const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
        if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
      };
      defineOnce('pui-dogfood-shadcn-style-scope-04', ShadcnStyleScope);
      defineOnce('pui-dogfood-shadcn-button', ShadcnButton);
      defineOnce('pui-dogfood-shadcn-toggle', ShadcnToggle);

      const createScope = (styleProfile: 'nova' | 'inherit') => {
        if (owner === 'compiled') {
          const scope = document.createElement(
            'pui-dogfood-shadcn-style-scope-04'
          ) as ShadcnStyleScope;
          scope.setProps({ styleProfile });
          return scope;
        }
        const scope = document.createElement('div');
        attachShadcnStyleScopeBridge(scope, { styleProfile });
        cleanups.push(() => disposeShadcnStyleScopeBridge(scope));
        return scope;
      };
      const setProfile = (scope: HTMLElement, styleProfile: 'inherit' | 'new-york' | 'rhea') => {
        if (scope instanceof ShadcnStyleScope) scope.setProps({ styleProfile });
        else updateShadcnStyleScopeBridge(scope, { styleProfile });
      };
      const outerScope = createScope('nova');
      const innerScope = createScope('inherit');

      const scopedBtn = document.createElement('pui-dogfood-shadcn-button') as InstanceType<
        typeof ShadcnButton
      >;
      scopedBtn.textContent = 'Scoped button';
      const scopedToggle = document.createElement('pui-dogfood-shadcn-toggle') as InstanceType<
        typeof ShadcnToggle
      >;
      scopedToggle.textContent = 'Scoped toggle';

      innerScope.append(scopedBtn, scopedToggle);
      outerScope.append(innerScope);
      document.body.append(outerScope);
      await settle();

      // Nova uses rounded-lg on button and rounded-lg on toggle (vs rhea rounded-2xl)
      expect(scopedBtn.getAttribute('role')).toBe('button');
      expect(scopedBtn.className).toContain('rounded-lg');
      expect(scopedToggle.getAttribute('role')).toBe('button');
      expect(scopedToggle.className).toContain('rounded-lg');

      // Updating outer scope to rhea propagates through inheriting inner scope
      setProfile(outerScope, 'rhea');
      await settle();
      expect(scopedToggle.className).toContain('rounded-[var(--pui-radius-2xl)]');

      // Inner scope explicit override wins over outer scope; reverting to inherit restores outer
      setProfile(innerScope, 'new-york');
      await settle();
      expect(scopedBtn.className).toContain('rounded-md');
      expect(scopedToggle.className).not.toContain('rounded-[var(--pui-radius-2xl)]');

      setProfile(innerScope, 'inherit');
      await settle();
      expect(scopedToggle.className).toContain('rounded-[var(--pui-radius-2xl)]');
    }
  );

  it('mounts compiled site-native controls and all ordinary library card parts', async () => {
    // Static source invariants: site-native-controls.ts and library-style-seed.ts
    // must have zero @proto.ui/adapter-* or @proto.ui/prototypes-* imports.
    for (const file of [
      'apps/www/src/components/site-native-controls.ts',
      'apps/www/src/components/library-style-seed.ts',
    ]) {
      const source = readFileSync(path.resolve(file), 'utf8');
      expect(source, file).not.toContain('@proto.ui/adapter-');
      expect(source, file).not.toContain('@proto.ui/prototypes-');
      expect(source, file).not.toContain('AdaptToWebComponent');
    }
    // The library retains its scoped optical provider for the Liquid Glass surface.
    // LibraryPart is a type. Check only the imports shipped to the browser.
    const librarySource = stripTypeScriptTypes(
      readFileSync(path.resolve('apps/www/src/components/library-card-client.ts'), 'utf8')
    );
    expect(librarySource).not.toContain('@proto.ui/prototypes-base');
    expect(librarySource).not.toContain('@proto.ui/prototypes-shadcn');
    expect(librarySource).not.toContain('@proto.ui/prototypes-brutalist');
    expect(librarySource).not.toContain('@proto.ui/prototypes-duostrap');
    expect(librarySource).not.toContain('./library-card-prototypes');

    // 1. site-native-controls: all 3 families (shadcn, brutalist, duostrap) mount compiled WCs.
    for (const token of WEBSITE_SHADCN_THEME_TOKENS) {
      document.documentElement.style.setProperty(`--pui-${token}`, '#222222');
    }
    cleanups.push(() => {
      document.documentElement.removeAttribute('style');
      delete document.documentElement.dataset.siteLibraryFamily;
    });
    for (const [family, SurfaceCtor, TextCtor] of [
      ['shadcn', ShadcnSurfaceRoot, ShadcnTextRoot],
      ['brutalist', BrutalistSurfaceRoot, BrutalistTextRoot],
      ['duostrap', DuostrapSurfaceRoot, DuostrapTextRoot],
    ] as const) {
      document.documentElement.dataset.siteLibraryFamily = family;
      const nav = document.createElement('nav');
      nav.innerHTML = '<a data-site-native-link href="/docs/"><span>Docs</span></a>';
      document.body.append(nav);
      const release = initSiteNativeControls(nav);
      cleanups.push(release);
      await settle();

      const surface = nav.querySelector<HTMLElement>(`wc-site-${family}-surface`)!;
      const text = nav.querySelector<HTMLElement>(`wc-site-${family}-text`)!;
      expect(surface).toBeInstanceOf(SurfaceCtor);
      expect(text).toBeInstanceOf(TextCtor);
      expect(surface.hasAttribute('data-pui-root')).toBe(false);
      expect(text.hasAttribute('data-pui-root')).toBe(false);
      expect(surface.className.length).toBeGreaterThan(0);
      expect(text.className.length).toBeGreaterThan(0);
      release();
      nav.remove();
    }
    delete document.documentElement.dataset.siteLibraryFamily;

    // 2. Every ordinary library part retains its native children on upgrade.
    // Register custom elements first so Happy DOM 15 upgrades elem-root slots
    // with intact child parentNode pointers (real browsers upgrade in-place).
    initLibraryCards(document.createElement('div'))();
    const gallery = document.createElement('section');
    const checks = [
      ['base-surface', BaseSurfaceRoot],
      ['base-text', BaseTextRoot],
      ['shadcn-card', ShadcnCardRoot],
      ['shadcn-header', ShadcnCardHeader],
      ['shadcn-content', ShadcnCardContent],
      ['shadcn-footer', ShadcnCardFooter],
      ['shadcn-surface', ShadcnSurfaceRoot],
      ['shadcn-text', ShadcnTextRoot],
      ['brutalist-card', BrutalistCardRoot],
      ['brutalist-header', BrutalistCardHeader],
      ['brutalist-content', BrutalistCardContent],
      ['brutalist-footer', BrutalistCardFooter],
      ['brutalist-surface', BrutalistSurfaceRoot],
      ['brutalist-text', BrutalistTextRoot],
      ['duostrap-surface', DuostrapSurfaceRoot],
      ['duostrap-text', DuostrapTextRoot],
      ['liquid-glass-surface', LiquidGlassSurfaceRoot],
      ['liquid-glass-text', LiquidGlassTextRoot],
    ] as const;
    const children = new Map<string, HTMLElement>();
    for (const [part] of checks) {
      const el = document.createElement(`wc-library-${part}`);
      el.dataset.libraryPart = part;
      el.dataset.libraryProps = JSON.stringify({});
      const child = document.createElement('span');
      child.textContent = part;
      children.set(part, child);
      el.append(child);
      gallery.append(el);
    }
    document.body.append(gallery);
    const releaseCards = initLibraryCards(gallery);
    cleanups.push(releaseCards);
    await settle();

    for (const [part, Ctor] of checks) {
      const el = gallery.querySelector<HTMLElement>(`wc-library-${part}`)!;
      expect(el, part).toBeInstanceOf(Ctor);
      expect(el.hasAttribute('data-pui-root'), part).toBe(false);
      expect(el.firstElementChild, part).toBe(children.get(part));
    }
  });

  it('cuts over documentation-image Surface/Text, decouples site-button-activation, and stages Progress & Meter WCs', async () => {
    // 1. Static source invariants for documentation-image-controls.ts and site-button-activation.ts
    const docControlsSource = readFileSync(
      path.resolve('apps/www/src/components/documentation-image-controls.ts'),
      'utf8'
    );
    expect(docControlsSource).not.toContain('@proto.ui/prototypes-shadcn/surface');
    expect(docControlsSource).not.toContain('@proto.ui/prototypes-brutalist/surface');
    expect(docControlsSource).not.toContain('@proto.ui/prototypes-shadcn/text');
    expect(docControlsSource).not.toContain('@proto.ui/prototypes-brutalist/text');

    const activationSource = readFileSync(
      path.resolve('apps/www/src/components/site-button-activation.ts'),
      'utf8'
    );
    expect(activationSource).not.toContain('@proto.ui/');
    expect(reexportedIsSiteButtonActivation).toBe(isSiteButtonActivation);

    for (const file of [
      'apps/www/src/components/PrototypePreviewer/code-panel-client.ts',
      'apps/www/src/components/install-command-card-client.ts',
    ]) {
      const source = readFileSync(path.resolve(file), 'utf8');
      expect(source, file).not.toContain('site-shadcn-controls');
      expect(source, file).toContain('site-button-activation');
      if (file.endsWith('install-command-card-client.ts'))
        expect(source, file).not.toContain('@proto.ui/adapter-');
    }

    // 2. documentation-image-controls: shadcn & brutalist surface/text mount as compiled WCs
    for (const [family, SurfaceCtor, TextCtor] of [
      ['shadcn', ShadcnSurfaceRoot, ShadcnTextRoot],
      ['brutalist', BrutalistSurfaceRoot, BrutalistTextRoot],
    ] as const) {
      document.documentElement.dataset.siteLibraryFamily = family;
      document.body.innerHTML =
        '<div data-doc-flow><figure><img src="https://example.com/diagram.svg" alt="Diagram"/></figure></div><div id="viewer"></div>';
      const dispose = mountDocumentationImagePreview(document.querySelector('#viewer')!);
      cleanups.push(dispose);
      await settle();

      const triggerSurface = document.querySelector<HTMLElement>(
        '[data-docs-image-trigger-surface]'
      )!;
      const canvas = document.querySelector<HTMLElement>('[data-docs-image-canvas]')!;
      const statusText = document.querySelector<HTMLElement>('[data-docs-image-status-text]')!;
      expect(triggerSurface).toBeInstanceOf(SurfaceCtor);
      expect(canvas).toBeInstanceOf(SurfaceCtor);
      expect(statusText).toBeInstanceOf(TextCtor);
      expect(triggerSurface.hasAttribute('data-pui-root')).toBe(false);
      expect(canvas.hasAttribute('data-pui-root')).toBe(false);
      expect(statusText.hasAttribute('data-pui-root')).toBe(false);
      expect(statusText.dataset.docsPreviewPrototype).toBe(`${family}-text-root`);
      dispose();
      document.body.replaceChildren();
    }
    delete document.documentElement.dataset.siteLibraryFamily;

    // 联编的 Progress 和 Meter 依赖所属 Root。Liquid Glass Progress Track 仍需要光学场景。
    for (const id of [
      'base-progress-label',
      'base-progress-track',
      'base-progress-indicator',
      'base-progress-value',
      'shadcn-progress-track',
      'liquid-glass-progress-track',
      'brutalist-progress-track',
      'duostrap-progress-track',
      'base-meter-indicator',
      'shadcn-meter-indicator',
      'liquid-glass-meter-indicator',
      'brutalist-meter-indicator',
      'duostrap-meter-indicator',
    ]) {
      expect(isCompiledPreviewWc(id), id).toBe(id !== 'liquid-glass-progress-track');
    }

    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    defineOnce('pui-dogfood-s3b-base-progress-indicator', BaseProgressIndicator);
    defineOnce('pui-dogfood-s3b-base-meter-indicator', BaseMeterIndicator);
    defineOnce('pui-dogfood-s3b-shadcn-progress-track', ShadcnProgressTrack);
    defineOnce('pui-dogfood-s3b-shadcn-meter-indicator', ShadcnMeterIndicator);
    defineOnce('pui-dogfood-s3b-lg-progress-track', LiquidGlassProgressTrack);
    defineOnce('pui-dogfood-s3b-lg-meter-indicator', LiquidGlassMeterIndicator);
    defineOnce('pui-dogfood-s3b-brutalist-progress-track', BrutalistProgressTrack);
    defineOnce('pui-dogfood-s3b-brutalist-meter-indicator', BrutalistMeterIndicator);
    defineOnce('pui-dogfood-s3b-duostrap-progress-track', DuostrapProgressTrack);
    defineOnce('pui-dogfood-s3b-duostrap-meter-indicator', DuostrapMeterIndicator);

    for (const [tag, expectedContext] of [
      ['pui-dogfood-s3b-base-progress-indicator', /base-progress/i],
      ['pui-dogfood-s3b-base-meter-indicator', /base-meter/i],
      ['pui-dogfood-s3b-shadcn-progress-track', /base-progress/i],
      ['pui-dogfood-s3b-shadcn-meter-indicator', /base-meter/i],
      ['pui-dogfood-s3b-lg-progress-track', /base-progress/i],
      ['pui-dogfood-s3b-lg-meter-indicator', /base-meter/i],
      ['pui-dogfood-s3b-brutalist-progress-track', /base-progress/i],
      ['pui-dogfood-s3b-brutalist-meter-indicator', /base-meter/i],
      ['pui-dogfood-s3b-duostrap-progress-track', /base-progress/i],
      ['pui-dogfood-s3b-duostrap-meter-indicator', /base-meter/i],
    ] as const) {
      const orphan = document.createElement(tag);
      expect(() => document.body.append(orphan), tag).toThrow(expectedContext);
      orphan.remove();
    }

    let meterSnapshot = {
      value: 82,
      percentage: 82,
      indeterminate: false,
      status: 'optimal',
      valueText: '82%',
    };
    const meterSubs = new Set<() => void>();
    const meterHost = document.createElement('div');
    meterHost.addEventListener('context-request', (event) => {
      const req = event as Event & {
        context?: { debugName?: string };
        callback?: (read: () => unknown, unsub?: () => void) => void;
        subscribe?: boolean;
      };
      if (typeof req.callback !== 'function' || req.context?.debugName !== 'base-meter') return;
      event.stopPropagation();
      const cb = req.callback;
      const notify = () => cb(() => meterSnapshot, release);
      const release = () => void meterSubs.delete(notify);
      if (req.subscribe) meterSubs.add(notify);
      notify();
    });

    const meterIndicator = document.createElement(
      'pui-dogfood-s3b-shadcn-meter-indicator'
    ) as InstanceType<typeof ShadcnMeterIndicator>;
    meterHost.append(meterIndicator);
    document.body.append(meterHost);
    await settle();

    expect(meterIndicator.style.getPropertyValue('--pui-percentage')).toBe('82');
    expect(meterIndicator.className).toContain('bg-primary');

    meterSnapshot = { ...meterSnapshot, value: 96, percentage: 96, status: 'critical' };
    for (const notify of meterSubs) notify();
    await settle();
    expect(meterIndicator.style.getPropertyValue('--pui-percentage')).toBe('96');
    expect(meterIndicator.className).toContain('bg-destructive');
    expect(meterIndicator.className).not.toContain('bg-primary');
  });
});
