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
import { BaseCollapsibleRoot } from '../generated/compiled/wc/base-collapsible-root';
import { BaseCollapsibleTrigger } from '../generated/compiled/wc/base-collapsible-trigger';
import { BaseImageRoot } from '../generated/compiled/wc/base-image-root';
import { BaseLabelRoot } from '../generated/compiled/wc/base-label-root';
import { BaseLiveRegionRoot } from '../generated/compiled/wc/base-live-region-root';
import { BaseMeterIndicator } from '../generated/compiled/wc/base-meter-indicator';
import { BaseProgressIndicator } from '../generated/compiled/wc/base-progress-indicator';
import { BaseScrollAreaRoot } from '../generated/compiled/wc/base-scroll-area-root';
import { BaseScrollAreaScrollbar } from '../generated/compiled/wc/base-scroll-area-scrollbar';
import { BaseScrollAreaThumb } from '../generated/compiled/wc/base-scroll-area-thumb';
import { BaseSeparatorRoot } from '../generated/compiled/wc/base-separator-root';
import { BaseSurfaceRoot } from '../generated/compiled/wc/base-surface-root';
import { BaseSwitchThumb } from '../generated/compiled/wc/base-switch-thumb';
import { BaseTabsIndicator } from '../generated/compiled/wc/base-tabs-indicator';
import { BaseTabsList } from '../generated/compiled/wc/base-tabs-list';
import { BaseTabsRoot } from '../generated/compiled/wc/base-tabs-root';
import { BaseTabsTrigger } from '../generated/compiled/wc/base-tabs-trigger';
import { BaseTextRoot } from '../generated/compiled/wc/base-text-root';
import { BaseToggle } from '../generated/compiled/wc/base-toggle';
import { BrutalistAsyncRegionRoot } from '../generated/compiled/wc/brutalist-async-region-root';
import { BrutalistBadgeRoot } from '../generated/compiled/wc/brutalist-badge-root';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { BrutalistCardContent } from '../generated/compiled/wc/brutalist-card-content';
import { BrutalistCardFooter } from '../generated/compiled/wc/brutalist-card-footer';
import { BrutalistCardHeader } from '../generated/compiled/wc/brutalist-card-header';
import { BrutalistCardRoot } from '../generated/compiled/wc/brutalist-card-root';
import { BrutalistCheckboxIndicator } from '../generated/compiled/wc/brutalist-checkbox-indicator';
import { BrutalistCollapsibleRoot } from '../generated/compiled/wc/brutalist-collapsible-root';
import { BrutalistCollapsibleTrigger } from '../generated/compiled/wc/brutalist-collapsible-trigger';
import { BrutalistFieldsetDescription } from '../generated/compiled/wc/brutalist-fieldset-description';
import { BrutalistFieldsetLegend } from '../generated/compiled/wc/brutalist-fieldset-legend';
import { BrutalistLabelRoot } from '../generated/compiled/wc/brutalist-label-root';
import { BrutalistLiveRegionRoot } from '../generated/compiled/wc/brutalist-live-region-root';
import { BrutalistMeterIndicator } from '../generated/compiled/wc/brutalist-meter-indicator';
import { BrutalistProgressTrack } from '../generated/compiled/wc/brutalist-progress-track';
import { BrutalistScrollAreaRoot } from '../generated/compiled/wc/brutalist-scroll-area-root';
import { BrutalistScrollAreaScrollbar } from '../generated/compiled/wc/brutalist-scroll-area-scrollbar';
import { BrutalistScrollAreaThumb } from '../generated/compiled/wc/brutalist-scroll-area-thumb';
import { BrutalistSkeletonRoot } from '../generated/compiled/wc/brutalist-skeleton-root';
import { BrutalistSpinnerRoot } from '../generated/compiled/wc/brutalist-spinner-root';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTabsRoot } from '../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTextRoot } from '../generated/compiled/wc/brutalist-text-root';
import { BrutalistToggle } from '../generated/compiled/wc/brutalist-toggle';
import { DuostrapAsyncRegionRoot } from '../generated/compiled/wc/duostrap-async-region-root';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { DuostrapCheckboxIndicator } from '../generated/compiled/wc/duostrap-checkbox-indicator';
import { DuostrapCollapsibleRoot } from '../generated/compiled/wc/duostrap-collapsible-root';
import { DuostrapCollapsibleTrigger } from '../generated/compiled/wc/duostrap-collapsible-trigger';
import { DuostrapFieldsetDescription } from '../generated/compiled/wc/duostrap-fieldset-description';
import { DuostrapFieldsetLegend } from '../generated/compiled/wc/duostrap-fieldset-legend';
import { DuostrapLabelRoot } from '../generated/compiled/wc/duostrap-label-root';
import { DuostrapMeterIndicator } from '../generated/compiled/wc/duostrap-meter-indicator';
import { DuostrapProgressTrack } from '../generated/compiled/wc/duostrap-progress-track';
import { DuostrapScrollAreaRoot } from '../generated/compiled/wc/duostrap-scroll-area-root';
import { DuostrapScrollAreaScrollbar } from '../generated/compiled/wc/duostrap-scroll-area-scrollbar';
import { DuostrapScrollAreaThumb } from '../generated/compiled/wc/duostrap-scroll-area-thumb';
import { DuostrapSurfaceRoot } from '../generated/compiled/wc/duostrap-surface-root';
import { DuostrapTextRoot } from '../generated/compiled/wc/duostrap-text-root';
import { DuostrapSwitchThumb } from '../generated/compiled/wc/duostrap-switch-thumb';
import { DuostrapTabsIndicator } from '../generated/compiled/wc/duostrap-tabs-indicator';
import { DuostrapTabsRoot } from '../generated/compiled/wc/duostrap-tabs-root';
import { DuostrapToggle } from '../generated/compiled/wc/duostrap-toggle';
import { LiquidGlassAsyncRegionRoot } from '../generated/compiled/wc/liquid-glass-async-region-root';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';
import { LiquidGlassCheckboxIndicator } from '../generated/compiled/wc/liquid-glass-checkbox-indicator';
import { LiquidGlassCollapsibleRoot } from '../generated/compiled/wc/liquid-glass-collapsible-root';
import { LiquidGlassCollapsibleTrigger } from '../generated/compiled/wc/liquid-glass-collapsible-trigger';
import { LiquidGlassFieldsetDescription } from '../generated/compiled/wc/liquid-glass-fieldset-description';
import { LiquidGlassFieldsetLegend } from '../generated/compiled/wc/liquid-glass-fieldset-legend';
import { LiquidGlassLabelRoot } from '../generated/compiled/wc/liquid-glass-label-root';
import { LiquidGlassLiveRegionRoot } from '../generated/compiled/wc/liquid-glass-live-region-root';
import { LiquidGlassMeterIndicator } from '../generated/compiled/wc/liquid-glass-meter-indicator';
import { LiquidGlassProgressTrack } from '../generated/compiled/wc/liquid-glass-progress-track';
import { LiquidGlassScrollAreaRoot } from '../generated/compiled/wc/liquid-glass-scroll-area-root';
import { LiquidGlassScrollAreaScrollbar } from '../generated/compiled/wc/liquid-glass-scroll-area-scrollbar';
import { LiquidGlassScrollAreaThumb } from '../generated/compiled/wc/liquid-glass-scroll-area-thumb';
import { LiquidGlassSwitchThumb } from '../generated/compiled/wc/liquid-glass-switch-thumb';
import { LiquidGlassTabsIndicator } from '../generated/compiled/wc/liquid-glass-tabs-indicator';
import { LiquidGlassTabsList } from '../generated/compiled/wc/liquid-glass-tabs-list';
import { LiquidGlassTabsRoot } from '../generated/compiled/wc/liquid-glass-tabs-root';
import { LiquidGlassTabsTrigger } from '../generated/compiled/wc/liquid-glass-tabs-trigger';
import { LiquidGlassTextRoot } from '../generated/compiled/wc/liquid-glass-text-root';
import { LiquidGlassToggle } from '../generated/compiled/wc/liquid-glass-toggle';
import { LucideArchiveIcon } from '../generated/compiled/wc/lucide-archive-icon';
import { LucideArrowDownIcon } from '../generated/compiled/wc/lucide-arrow-down-icon';
import { LucideArrowLeftIcon } from '../generated/compiled/wc/lucide-arrow-left-icon';
import { LucideArrowUpIcon } from '../generated/compiled/wc/lucide-arrow-up-icon';
import { LucideBoldIcon } from '../generated/compiled/wc/lucide-bold-icon';
import { LucideCalendarIcon } from '../generated/compiled/wc/lucide-calendar-icon';
import { LucideChartBarIcon } from '../generated/compiled/wc/lucide-chart-bar-icon';
import { LucideChevronDownIcon } from '../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideChevronLeftIcon } from '../generated/compiled/wc/lucide-chevron-left-icon';
import { LucideChevronUpIcon } from '../generated/compiled/wc/lucide-chevron-up-icon';
import { LucideCircleCheckIcon } from '../generated/compiled/wc/lucide-circle-check-icon';
import { LucideCircleDotIcon } from '../generated/compiled/wc/lucide-circle-dot-icon';
import { LucideCircleIcon } from '../generated/compiled/wc/lucide-circle-icon';
import { LucideCopyIcon } from '../generated/compiled/wc/lucide-copy-icon';
import { LucideEllipsisIcon } from '../generated/compiled/wc/lucide-ellipsis-icon';
import { LucideExternalLinkIcon } from '../generated/compiled/wc/lucide-external-link-icon';
import { LucideFileCodeIcon } from '../generated/compiled/wc/lucide-file-code-icon';
import { LucideFolderIcon } from '../generated/compiled/wc/lucide-folder-icon';
import { LucideLayoutGridIcon } from '../generated/compiled/wc/lucide-layout-grid-icon';
import { LucidePencilIcon } from '../generated/compiled/wc/lucide-pencil-icon';
import { LucideScissorsIcon } from '../generated/compiled/wc/lucide-scissors-icon';
import { LucideSearchIcon } from '../generated/compiled/wc/lucide-search-icon';
import { LucideShareIcon } from '../generated/compiled/wc/lucide-share-icon';
import { LucideStarIcon } from '../generated/compiled/wc/lucide-star-icon';
import { LucideTrashIcon } from '../generated/compiled/wc/lucide-trash-icon';
import { ShadcnAsyncRegionRoot } from '../generated/compiled/wc/shadcn-async-region-root';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { ShadcnCardContent } from '../generated/compiled/wc/shadcn-card-content';
import { ShadcnCardFooter } from '../generated/compiled/wc/shadcn-card-footer';
import { ShadcnCardHeader } from '../generated/compiled/wc/shadcn-card-header';
import { ShadcnCardRoot } from '../generated/compiled/wc/shadcn-card-root';
import { ShadcnCheckboxIndicator } from '../generated/compiled/wc/shadcn-checkbox-indicator';
import { ShadcnCollapsibleRoot } from '../generated/compiled/wc/shadcn-collapsible-root';
import { ShadcnCollapsibleTrigger } from '../generated/compiled/wc/shadcn-collapsible-trigger';
import { ShadcnFieldsetDescription } from '../generated/compiled/wc/shadcn-fieldset-description';
import { ShadcnFieldsetLegend } from '../generated/compiled/wc/shadcn-fieldset-legend';
import { ShadcnMeterIndicator } from '../generated/compiled/wc/shadcn-meter-indicator';
import { ShadcnProgressTrack } from '../generated/compiled/wc/shadcn-progress-track';
import { ShadcnScrollAreaRoot } from '../generated/compiled/wc/shadcn-scroll-area-root';
import { ShadcnScrollAreaScrollbar } from '../generated/compiled/wc/shadcn-scroll-area-scrollbar';
import { ShadcnScrollAreaThumb } from '../generated/compiled/wc/shadcn-scroll-area-thumb';
import { ShadcnSeparatorRoot } from '../generated/compiled/wc/shadcn-separator-root';
import { ShadcnStyleScope } from '../generated/compiled/wc/shadcn-style-scope';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../generated/compiled/wc/shadcn-text-root';
import { ShadcnTabsIndicator } from '../generated/compiled/wc/shadcn-tabs-indicator';
import { ShadcnTabsRoot } from '../generated/compiled/wc/shadcn-tabs-root';
import { ShadcnToggle } from '../generated/compiled/wc/shadcn-toggle';
import { enhanceCodeExampleTree } from './code-example-tree';
import { mountDocumentationImagePreview } from './documentation-image-preview';
import { initLibraryCards } from './library-card-client';
import { isSiteButtonActivation } from './site-button-activation';
import { isSiteButtonActivation as reexportedIsSiteButtonActivation } from './site-shadcn-controls';
import { WEBSITE_SHADCN_THEME_TOKENS } from './PrototypePreviewer/projection-theme';
import { initSiteNativeControls } from './site-native-controls';
import type { DemoRuntimeApi } from './PrototypePreviewer/demo-types';
import { loadPrototype } from './PrototypePreviewer/prototype-modules';
import { renderDemoWc } from './PrototypePreviewer/renderers/wc';
import { claimHostMount } from './PrototypePreviewer/runtimes/host-mount';
import {
  attachShadcnStyleScopeBridge,
  disposeShadcnStyleScopeBridge,
  updateShadcnStyleScopeBridge,
} from './PrototypePreviewer/shadcn-style-scope-bridge';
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
  it('tracks Slice 3B compiled, live, staged, and IR-guarded prototype inventory', () => {
    expect(COMPILED_WC_ENTRIES).toHaveLength(194);
    expect(IR_ONLY_PROTOTYPE_ENTRIES).toHaveLength(40);
    expect(
      COMPILED_WC_ENTRIES.filter((entry) => entry.surface !== 'compiled-interactive-ready')
    ).toHaveLength(89);
    expect(
      COMPILED_WC_ENTRIES.filter((entry) => entry.surface === 'compiled-interactive-ready')
    ).toHaveLength(105);
    for (const id of [
      'shadcn-card-root',
      'duostrap-image-root',
      'base-live-region-root',
      'base-checkbox-root',
      'shadcn-separator-root',
      'shadcn-scroll-area-scrollbar',
      'liquid-glass-tabs-list',
      'liquid-glass-tabs-trigger',
      'brutalist-checkbox-indicator',
      'duostrap-checkbox-indicator',
      'liquid-glass-checkbox-indicator',
      'shadcn-checkbox-indicator',
      'base-fieldset-legend',
      'base-fieldset-description',
      'brutalist-tabs-list',
      'brutalist-tabs-trigger',
      'duostrap-tabs-list',
      'duostrap-tabs-trigger',
      'shadcn-tabs-list',
      'shadcn-fieldset-legend',
      'shadcn-fieldset-description',
      'brutalist-fieldset-legend',
      'brutalist-fieldset-description',
      'duostrap-fieldset-legend',
      'duostrap-fieldset-description',
      'liquid-glass-fieldset-legend',
      'liquid-glass-fieldset-description',
      'base-progress-label',
      'base-progress-track',
      'base-progress-indicator',
      'base-progress-value',
      'shadcn-progress-label',
      'shadcn-progress-track',
      'shadcn-progress-value',
      'liquid-glass-progress-label',
      'liquid-glass-progress-track',
      'liquid-glass-progress-value',
      'brutalist-progress-label',
      'brutalist-progress-track',
      'brutalist-progress-value',
      'duostrap-progress-label',
      'duostrap-progress-track',
      'duostrap-progress-value',
      'base-meter-label',
      'base-meter-track',
      'base-meter-indicator',
      'base-meter-value',
      'shadcn-meter-label',
      'shadcn-meter-track',
      'shadcn-meter-indicator',
      'shadcn-meter-value',
      'liquid-glass-meter-label',
      'liquid-glass-meter-track',
      'liquid-glass-meter-indicator',
      'liquid-glass-meter-value',
      'brutalist-meter-label',
      'brutalist-meter-track',
      'brutalist-meter-indicator',
      'brutalist-meter-value',
      'duostrap-meter-label',
      'duostrap-meter-track',
      'duostrap-meter-indicator',
      'duostrap-meter-value',
      'lucide-archive-icon',
      'lucide-arrow-down-icon',
      'lucide-arrow-left-icon',
      'lucide-arrow-up-icon',
      'lucide-calendar-icon',
      'lucide-chart-bar-icon',
      'lucide-chevron-left-icon',
      'lucide-chevron-up-icon',
      'lucide-circle-check-icon',
      'lucide-circle-dot-icon',
      'lucide-circle-icon',
      'lucide-ellipsis-icon',
      'lucide-external-link-icon',
      'lucide-layout-grid-icon',
      'lucide-pencil-icon',
      'lucide-scissors-icon',
      'lucide-share-icon',
      'lucide-star-icon',
      'lucide-trash-icon',
    ])
      expect(
        COMPILED_WC_ENTRIES.some((entry) => entry.id === id),
        id
      ).toBe(true);
    for (const id of [
      'base-fieldset-root',
      'shadcn-fieldset-root',
      'brutalist-fieldset-root',
      'duostrap-fieldset-root',
      'liquid-glass-fieldset-root',
      'base-input-root',
      'brutalist-input-root',
      'duostrap-input-root',
      'liquid-glass-input-root',
      'base-textarea-root',
      'brutalist-textarea-root',
      'duostrap-textarea-root',
      'liquid-glass-textarea-root',
      'base-native-file-input',
      'shadcn-checkbox-root',
      'brutalist-checkbox-root',
      'duostrap-checkbox-root',
      'base-progress-root',
      'shadcn-progress-root',
      'liquid-glass-progress-root',
      'brutalist-progress-root',
      'duostrap-progress-root',
      'base-meter-root',
      'shadcn-meter-root',
      'liquid-glass-meter-root',
      'brutalist-meter-root',
      'duostrap-meter-root',
    ])
      expect(
        IR_ONLY_PROTOTYPE_ENTRIES.some((entry) => entry.id === id),
        id
      ).toBe(true);
    expect(isCompiledPreviewWc('duostrap-image-root')).toBe(true);
    expect(isCompiledPreviewWc('base-live-region-root')).toBe(true);
    expect(isCompiledPreviewWc('shadcn-separator-root')).toBe(true);
  });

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
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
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

  it('runs compiled Brutalist/LiquidGlass LiveRegion and Duostrap/LiquidGlass Label live in PrototypePreviewer WC with control-label interop', async () => {
    expect(isCompiledPreviewWc('brutalist-live-region-root')).toBe(true);
    expect(isCompiledPreviewWc('liquid-glass-live-region-root')).toBe(true);
    expect(isCompiledPreviewWc('duostrap-label-root')).toBe(true);
    expect(isCompiledPreviewWc('liquid-glass-label-root')).toBe(true);
    expect(getCompiledPreviewWcCtor('brutalist-live-region-root')).toBe(BrutalistLiveRegionRoot);
    expect(getCompiledPreviewWcCtor('liquid-glass-live-region-root')).toBe(
      LiquidGlassLiveRegionRoot
    );
    expect(getCompiledPreviewWcCtor('duostrap-label-root')).toBe(DuostrapLabelRoot);
    expect(getCompiledPreviewWcCtor('liquid-glass-label-root')).toBe(LiquidGlassLabelRoot);

    await loadPrototype('base-checkbox-root');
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
    const brutalLiveInner = brutalLive.querySelector<HTMLElement>('[aria-live]')!;
    const glassLiveInner = glassLive.querySelector<HTMLElement>('[aria-live]')!;
    expect(brutalLiveInner.getAttribute('role')).toBe('status');
    expect(brutalLiveInner.getAttribute('aria-live')).toBe('polite');
    expect(brutalLiveInner.getAttribute('aria-atomic')).toBe('true');
    expect(glassLiveInner.getAttribute('role')).toBe('alert');
    expect(glassLiveInner.getAttribute('aria-live')).toBe('assertive');
    expect(glassLiveInner.getAttribute('aria-atomic')).toBe('false');

    api.setProps('brutalLive', { politeness: 'assertive' });
    await settle();
    expect(brutalLiveInner.getAttribute('role')).toBe('alert');
    expect(brutalLiveInner.getAttribute('aria-live')).toBe('assertive');

    // 2. Live compiled Duostrap & LiquidGlass Labels interoperating with 0.3 base-checkbox-root
    const duoLabel = host.querySelector<HTMLElement>('[data-demo-ref="duoLabel"]')!;
    const duoCheckbox = host.querySelector<HTMLElement>('[data-demo-ref="duoCheckbox"]')!;
    const glassLabel = host.querySelector<HTMLElement>('[data-demo-ref="glassLabel"]')!;
    const glassCheckbox = host.querySelector<HTMLElement>('[data-demo-ref="glassCheckbox"]')!;
    expect(duoLabel).toBeInstanceOf(DuostrapLabelRoot);
    expect(glassLabel).toBeInstanceOf(LiquidGlassLabelRoot);
    expect(duoLabel.hasAttribute('data-pui-root')).toBe(false);
    expect(glassLabel.hasAttribute('data-pui-root')).toBe(false);

    const duoSpan = duoLabel.querySelector<HTMLElement>('span')!;
    const glassSpan = glassLabel.querySelector<HTMLElement>('span')!;
    expect(duoSpan.id).not.toBe('');
    expect(duoCheckbox.getAttribute('aria-labelledby')).toBe(duoSpan.id);
    expect(glassSpan.id).not.toBe('');
    expect(glassCheckbox.getAttribute('aria-labelledby')).toBe(glassSpan.id);
    expect(glassSpan.className).toContain('text-muted-foreground');
    expect(glassSpan.className).toContain('select-text');

    // Pointer activation on compiled Label toggles the associated 0.3 Checkbox
    for (const type of ['pointerdown', 'pointerup']) {
      duoSpan.dispatchEvent(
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
    duoSpan.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, button: 0 }));
    await settle();
    expect(duoCheckbox.getAttribute('aria-checked')).toBe('true');

    // Updating label props via DemoRuntimeApi retains instanceAssociations
    api.setProps('glassLabel', { tone: 'primary' });
    await settle();
    expect(glassSpan.className).toContain('text-foreground');
    expect(glassCheckbox.getAttribute('aria-labelledby')).toBe(glassSpan.id);
  });

  it('bridges shadcn-style-scope context-request to compiled ShadcnButton and ShadcnToggle natively', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    defineOnce('pui-dogfood-shadcn-style-scope-04', ShadcnStyleScope);
    defineOnce('pui-dogfood-shadcn-button', ShadcnButton);
    defineOnce('pui-dogfood-shadcn-toggle', ShadcnToggle);

    // 1. Standalone compiled ShadcnStyleScope mounts and updates styleProfile cleanly
    const pureScope = document.createElement('pui-dogfood-shadcn-style-scope-04') as InstanceType<
      typeof ShadcnStyleScope
    >;
    pureScope.setProps({ styleProfile: 'vega' });
    document.body.append(pureScope);
    await settle();
    expect(pureScope.styleProfile).toBe('vega');

    // 2. DOM context-request bridge delivers SHADCN_STYLE_SCOPE_04 to compiled ShadcnButton/Toggle
    //    across nested scopes and live updates (including new-york -> new-york-v4 alias)
    const outerScope = document.createElement('div');
    const innerScope = document.createElement('div');
    attachShadcnStyleScopeBridge(outerScope, { styleProfile: 'nova' });
    attachShadcnStyleScopeBridge(innerScope, { styleProfile: 'inherit' });
    cleanups.push(() => {
      disposeShadcnStyleScopeBridge(innerScope);
      disposeShadcnStyleScopeBridge(outerScope);
    });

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

    const btnRoot = scopedBtn.querySelector<HTMLElement>('[role="button"]')!;
    const toggleRoot = scopedToggle.querySelector<HTMLElement>('[role="button"]')!;
    // Nova uses rounded-lg on button and rounded-lg on toggle (vs rhea rounded-2xl)
    expect(btnRoot.className).toContain('rounded-lg');
    expect(toggleRoot.className).toContain('rounded-lg');

    // Updating outer scope to rhea propagates through inheriting inner scope
    updateShadcnStyleScopeBridge(outerScope, { styleProfile: 'rhea' });
    await settle();
    expect(toggleRoot.className).toContain('rounded-[var(--pui-radius-2xl)]');

    // Inner scope explicit override wins over outer scope; reverting to inherit restores outer
    updateShadcnStyleScopeBridge(innerScope, { styleProfile: 'new-york' });
    await settle();
    expect(btnRoot.className).toContain('rounded-md');
    expect(toggleRoot.className).not.toContain('rounded-[var(--pui-radius-2xl)]');

    updateShadcnStyleScopeBridge(innerScope, { styleProfile: 'inherit' });
    await settle();
    expect(toggleRoot.className).toContain('rounded-[var(--pui-radius-2xl)]');
  });

  it('executes newly compiled Slice 1d Wave 3A/4A/Slice2/ScrollArea/LiquidGlassToggle WCs natively', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    defineOnce('pui-dogfood-liquid-glass-toggle', LiquidGlassToggle);
    defineOnce('pui-dogfood-brutalist-badge', BrutalistBadgeRoot);
    defineOnce('pui-dogfood-brutalist-card-root', BrutalistCardRoot);
    defineOnce('pui-dogfood-brutalist-card-header', BrutalistCardHeader);
    defineOnce('pui-dogfood-brutalist-card-content', BrutalistCardContent);
    defineOnce('pui-dogfood-brutalist-card-footer', BrutalistCardFooter);
    defineOnce('pui-dogfood-shadcn-card-header', ShadcnCardHeader);
    defineOnce('pui-dogfood-shadcn-card-content', ShadcnCardContent);
    defineOnce('pui-dogfood-shadcn-card-footer', ShadcnCardFooter);
    defineOnce('pui-dogfood-base-text', BaseTextRoot);
    defineOnce('pui-dogfood-brutalist-text', BrutalistTextRoot);
    defineOnce('pui-dogfood-base-live-region', BaseLiveRegionRoot);
    defineOnce('pui-dogfood-base-label', BaseLabelRoot);
    defineOnce('pui-dogfood-brutalist-label', BrutalistLabelRoot);
    defineOnce('pui-dogfood-base-switch-thumb', BaseSwitchThumb);
    defineOnce('pui-dogfood-base-tabs-root', BaseTabsRoot);
    defineOnce('pui-dogfood-base-tabs-list', BaseTabsList);
    defineOnce('pui-dogfood-base-tabs-trigger', BaseTabsTrigger);
    defineOnce('pui-dogfood-base-tabs-indicator', BaseTabsIndicator);
    defineOnce('pui-dogfood-base-scroll-area-root', BaseScrollAreaRoot);
    defineOnce('pui-dogfood-base-scroll-area-scrollbar', BaseScrollAreaScrollbar);
    defineOnce('pui-dogfood-base-scroll-area-thumb', BaseScrollAreaThumb);

    // 1. LiquidGlassToggle: interactive toggle + variant/size/active classes
    const glassToggle = document.createElement('pui-dogfood-liquid-glass-toggle') as InstanceType<
      typeof LiquidGlassToggle
    >;
    glassToggle.textContent = 'Glass Toggle';
    document.body.append(glassToggle);
    await settle();
    const glassToggleRoot = glassToggle.querySelector<HTMLElement>('[role="button"]')!;
    expect(glassToggleRoot.getAttribute('aria-pressed')).toBe('false');
    glassToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(glassToggleRoot.getAttribute('aria-pressed')).toBe('true');

    // 2. BrutalistBadgeRoot + BrutalistCard parts
    const badge = document.createElement('pui-dogfood-brutalist-badge') as InstanceType<
      typeof BrutalistBadgeRoot
    >;
    badge.setProps({ tone: 'danger' });
    badge.textContent = 'Alert';
    const bCard = document.createElement('pui-dogfood-brutalist-card-root') as InstanceType<
      typeof BrutalistCardRoot
    >;
    const bHeader = document.createElement('pui-dogfood-brutalist-card-header') as InstanceType<
      typeof BrutalistCardHeader
    >;
    const bContent = document.createElement('pui-dogfood-brutalist-card-content') as InstanceType<
      typeof BrutalistCardContent
    >;
    const bFooter = document.createElement('pui-dogfood-brutalist-card-footer') as InstanceType<
      typeof BrutalistCardFooter
    >;
    bHeader.setProps({ divider: true });
    bCard.append(bHeader, bContent, bFooter);
    document.body.append(badge, bCard);
    await settle();
    expect(badge.querySelector('div')!.className).toContain('bg-coral');
    expect(bHeader.querySelector('div')!.className).toContain('border-b-2');
    expect(bContent.querySelector('div')!.className).toContain('px-6');
    expect(bFooter.querySelector('div')!.className).toContain('px-6');

    // 3. ShadcnCard bare-slot parts apply style-rule directly onto custom element host
    const sHeader = document.createElement('pui-dogfood-shadcn-card-header') as InstanceType<
      typeof ShadcnCardHeader
    >;
    const sContent = document.createElement('pui-dogfood-shadcn-card-content') as InstanceType<
      typeof ShadcnCardContent
    >;
    const sFooter = document.createElement('pui-dogfood-shadcn-card-footer') as InstanceType<
      typeof ShadcnCardFooter
    >;
    sHeader.innerHTML = '<h3>Title</h3>';
    sContent.innerHTML = '<p>Body</p>';
    sFooter.innerHTML = '<span>Action</span>';
    document.body.append(sHeader, sContent, sFooter);
    await settle();
    expect(sHeader.firstElementChild?.tagName).toBe('H3');
    expect(sHeader.className.length).toBeGreaterThan(0);
    expect(sContent.firstElementChild?.tagName).toBe('P');
    expect(sContent.className.length).toBeGreaterThan(0);
    expect(sFooter.firstElementChild?.tagName).toBe('SPAN');
    expect(sFooter.className.length).toBeGreaterThan(0);

    // 4. Base/Brutalist Text, Base LiveRegion, Base/Brutalist Label
    const baseText = document.createElement('pui-dogfood-base-text') as InstanceType<
      typeof BaseTextRoot
    >;
    baseText.textContent = 'Plain';
    const brutalText = document.createElement('pui-dogfood-brutalist-text') as InstanceType<
      typeof BrutalistTextRoot
    >;
    brutalText.setProps({ font: 'mono' });
    brutalText.textContent = 'npx';
    const baseLive = document.createElement('pui-dogfood-base-live-region') as InstanceType<
      typeof BaseLiveRegionRoot
    >;
    baseLive.setProps({ politeness: 'assertive' });
    baseLive.textContent = 'Ready';
    const baseLabel = document.createElement('pui-dogfood-base-label') as InstanceType<
      typeof BaseLabelRoot
    >;
    const brutalLabel = document.createElement('pui-dogfood-brutalist-label') as InstanceType<
      typeof BrutalistLabelRoot
    >;
    document.body.append(baseText, brutalText, baseLive, baseLabel, brutalLabel);
    await settle();
    expect(baseText.textContent).toBe('Plain');
    expect(brutalText.querySelector('span')!.className).toContain('font-mono');
    expect(baseLive.querySelector('[role="alert"]')!.getAttribute('aria-live')).toBe('assertive');
    expect(baseLabel.querySelector('span')!.className).toContain('select-none');
    expect(brutalLabel.querySelector('span')!.className).toContain('font-sans');

    // 5. Base SwitchThumb enforces required context fail-closed; Tabs and ScrollArea parts compile & instantiate
    const switchThumb = document.createElement('pui-dogfood-base-switch-thumb');
    expect(() => document.body.append(switchThumb)).toThrow(/base-switch/);
    switchThumb.remove();

    const tabsRoot = document.createElement('pui-dogfood-base-tabs-root');
    const tabsList = document.createElement('pui-dogfood-base-tabs-list');
    const tabsTrigger = document.createElement('pui-dogfood-base-tabs-trigger') as InstanceType<
      typeof BaseTabsTrigger
    >;
    tabsTrigger.setProps({ value: 'one' });
    const tabsIndicator = document.createElement('pui-dogfood-base-tabs-indicator');
    const scrollRoot = document.createElement('pui-dogfood-base-scroll-area-root');
    const scrollbar = document.createElement('pui-dogfood-base-scroll-area-scrollbar');
    const scrollThumb = document.createElement('pui-dogfood-base-scroll-area-thumb');
    expect(tabsRoot).toBeInstanceOf(BaseTabsRoot);
    expect(tabsList).toBeInstanceOf(BaseTabsList);
    expect(tabsTrigger).toBeInstanceOf(BaseTabsTrigger);
    expect(tabsIndicator).toBeInstanceOf(BaseTabsIndicator);
    expect(scrollRoot).toBeInstanceOf(BaseScrollAreaRoot);
    expect(scrollbar).toBeInstanceOf(BaseScrollAreaScrollbar);
    expect(scrollThumb).toBeInstanceOf(BaseScrollAreaThumb);
    document.body.append(tabsRoot, scrollRoot);
    await settle();
    expect(tabsRoot.isConnected).toBe(true);
    expect(scrollRoot.isConnected).toBe(true);
  });

  it('runs newly live Slice 2A compiled WCs in PrototypePreviewer WC (Wave 4C atoms, styled Surfaces/AsyncRegions/Cards/Toggles/Labels)', async () => {
    const expectedLive = [
      ['base-separator-root', BaseSeparatorRoot],
      ['base-image-root', BaseImageRoot],
      ['brutalist-skeleton-root', BrutalistSkeletonRoot],
      ['brutalist-spinner-root', BrutalistSpinnerRoot],
      ['shadcn-async-region-root', ShadcnAsyncRegionRoot],
      ['brutalist-async-region-root', BrutalistAsyncRegionRoot],
      ['duostrap-async-region-root', DuostrapAsyncRegionRoot],
      ['liquid-glass-async-region-root', LiquidGlassAsyncRegionRoot],
      ['shadcn-surface-root', ShadcnSurfaceRoot],
      ['brutalist-surface-root', BrutalistSurfaceRoot],
      ['duostrap-surface-root', DuostrapSurfaceRoot],
      ['base-text-root', BaseTextRoot],
      ['brutalist-text-root', BrutalistTextRoot],
      ['base-label-root', BaseLabelRoot],
      ['brutalist-label-root', BrutalistLabelRoot],
      ['brutalist-badge-root', BrutalistBadgeRoot],
      ['brutalist-card-root', BrutalistCardRoot],
      ['brutalist-card-header', BrutalistCardHeader],
      ['brutalist-card-content', BrutalistCardContent],
      ['brutalist-card-footer', BrutalistCardFooter],
      ['shadcn-card-header', ShadcnCardHeader],
      ['shadcn-card-content', ShadcnCardContent],
      ['shadcn-card-footer', ShadcnCardFooter],
      ['shadcn-toggle', ShadcnToggle],
      ['duostrap-toggle', DuostrapToggle],
    ] as const;
    for (const [id, ctor] of expectedLive) {
      expect(isCompiledPreviewWc(id), id).toBe(true);
      expect(getCompiledPreviewWcCtor(id), id).toBe(ctor);
    }

    await Promise.all([
      loadPrototype('shadcn-style-scope'),
      loadPrototype('shadcn-card-root'),
      loadPrototype('base-checkbox-root'),
    ]);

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
                prototypeId: 'base-separator-root',
                ref: 'sep',
                props: { orientation: 'vertical', decorative: false },
              },
              {
                kind: 'proto',
                prototypeId: 'base-image-root',
                ref: 'img',
                props: {
                  source: 'https://example.com/a.png',
                  alternativeText: 'Diagram',
                  fit: 'cover',
                },
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-skeleton-root',
                ref: 'skeleton',
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-spinner-root',
                ref: 'spinner',
                props: { size: 'lg' },
              },
              {
                kind: 'proto',
                prototypeId: 'shadcn-async-region-root',
                ref: 'sAsync',
                props: { busy: true },
                children: ['Shadcn busy'],
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-async-region-root',
                ref: 'bAsync',
                props: { busy: false },
                children: ['Brutalist idle'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-async-region-root',
                ref: 'dAsync',
                props: { busy: true },
                children: ['Duostrap busy'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-async-region-root',
                ref: 'gAsync',
                props: { busy: false },
                children: ['Glass idle'],
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-card-root',
                ref: 'bCard',
                props: { size: 'default' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'brutalist-card-header',
                    ref: 'bCardHeader',
                    props: { divider: true },
                    children: ['Brutalist Title'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'brutalist-card-content',
                    ref: 'bCardContent',
                    children: ['Body'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'brutalist-card-footer',
                    ref: 'bCardFooter',
                    children: ['Footer'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'shadcn-style-scope',
                ref: 'sScope',
                props: { styleProfile: 'rhea' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'shadcn-card-root',
                    ref: 'sCard',
                    props: { size: 'default' },
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'shadcn-card-header',
                        ref: 'sCardHeader',
                        props: { divider: true },
                        children: ['Shadcn Title'],
                      },
                      {
                        kind: 'proto',
                        prototypeId: 'shadcn-card-content',
                        ref: 'sCardContent',
                        children: ['Shadcn Body'],
                      },
                      {
                        kind: 'proto',
                        prototypeId: 'shadcn-card-footer',
                        ref: 'sCardFooter',
                        children: ['Shadcn Footer'],
                      },
                    ],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'shadcn-toggle',
                    ref: 'sToggle',
                    children: ['Shadcn Toggle'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-toggle',
                ref: 'dToggle',
                children: ['Duostrap Toggle'],
              },
              {
                kind: 'proto',
                prototypeId: 'brutalist-badge-root',
                ref: 'bBadge',
                props: { tone: 'info' },
                children: ['Info'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-label-root',
                ref: 'baseLabel',
                associations: { controlLabel: 'slice2a-check' },
                children: ['Base choice'],
              },
              {
                kind: 'proto',
                prototypeId: 'base-checkbox-root',
                ref: 'baseCheck',
                associations: { controlLabel: 'slice2a-check' },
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

    // 1. BaseSeparatorRoot: orientation + decorative ARIA semantics
    const sep = host.querySelector<HTMLElement>('[data-demo-ref="sep"]')!;
    expect(sep).toBeInstanceOf(BaseSeparatorRoot);
    const sepInner = sep.querySelector<HTMLElement>('[role="separator"]')!;
    expect(sepInner.getAttribute('aria-orientation')).toBe('vertical');
    api.setProps('sep', { orientation: 'horizontal', decorative: true });
    await settle();
    expect(sepInner.getAttribute('role')).toBeNull();
    expect(sepInner.getAttribute('aria-hidden')).toBe('true');
    expect(sepInner.hasAttribute('aria-orientation')).toBe(false);

    // 2. BaseImageRoot, BrutalistSkeletonRoot, BrutalistSpinnerRoot
    const img = host.querySelector<HTMLElement>('[data-demo-ref="img"]')!;
    expect(img).toBeInstanceOf(BaseImageRoot);
    expect(img.querySelector('img')?.getAttribute('alt')).toBe('Diagram');
    const skeleton = host.querySelector<HTMLElement>('[data-demo-ref="skeleton"]')!;
    expect(skeleton).toBeInstanceOf(BrutalistSkeletonRoot);
    expect(skeleton.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    const spinner = host.querySelector<HTMLElement>('[data-demo-ref="spinner"]')!;
    expect(spinner).toBeInstanceOf(BrutalistSpinnerRoot);
    expect(spinner.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(spinner.firstElementChild?.className).toContain('animate-spin');
    expect(spinner.firstElementChild?.className).toContain('h-8');

    // 3. All 4 styled AsyncRegion roots live (slot-root: aria-busy directly on host!)
    expect(host.querySelector('[data-demo-ref="sAsync"]')?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[data-demo-ref="bAsync"]')?.getAttribute('aria-busy')).toBe('false');
    expect(host.querySelector('[data-demo-ref="dAsync"]')?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[data-demo-ref="gAsync"]')?.getAttribute('aria-busy')).toBe('false');
    api.setProps('bAsync', { busy: true });
    await settle();
    expect(host.querySelector('[data-demo-ref="bAsync"]')?.getAttribute('aria-busy')).toBe('true');

    // 4. BrutalistCard native ElementProvider density propagation (default px-6 -> sm px-4)
    const bCardHeader = host.querySelector<HTMLElement>('[data-demo-ref="bCardHeader"]')!;
    expect(bCardHeader.firstElementChild?.className).toContain('px-6');
    api.setProps('bCard', { size: 'sm' });
    await settle();
    expect(bCardHeader.firstElementChild?.className).toContain('px-4');

    // 5. ShadcnCard compiled parts inside 0.3 ShadcnCardRoot + ShadcnStyleScope bridges
    const sCardHeader = host.querySelector<HTMLElement>('[data-demo-ref="sCardHeader"]')!;
    expect(sCardHeader).toBeInstanceOf(ShadcnCardHeader);
    expect(sCardHeader.className).toContain('px-5'); // rhea + default density
    api.setProps('sCard', { size: 'sm' });
    await settle();
    expect(sCardHeader.className).toContain('px-4'); // rhea + sm density via bridge
    api.setProps('sScope', { styleProfile: 'luma' });
    api.setProps('sCard', { size: 'default' });
    await settle();
    expect(sCardHeader.className).toContain('px-6'); // luma + default density via both bridges

    // 6. Live compiled ShadcnToggle + DuostrapToggle + BrutalistBadge + BaseLabel
    const sToggleRoot = host.querySelector<HTMLElement>(
      '[data-demo-ref="sToggle"] [role="button"]'
    )!;
    const dToggleRoot = host.querySelector<HTMLElement>(
      '[data-demo-ref="dToggle"] [role="button"]'
    )!;
    sToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    dToggleRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(sToggleRoot.getAttribute('aria-pressed')).toBe('true');
    expect(dToggleRoot.getAttribute('aria-pressed')).toBe('true');
    expect(api.call('sToggle', 'active.get')).toBe(true);
    expect(api.call('dToggle', 'active.get')).toBe(true);

    const bBadge = host.querySelector<HTMLElement>('[data-demo-ref="bBadge"]')!;
    expect(bBadge.firstElementChild?.className).toContain('bg-sky');

    const baseLabelSpan = host.querySelector<HTMLElement>('[data-demo-ref="baseLabel"] span')!;
    const baseCheck = host.querySelector<HTMLElement>('[data-demo-ref="baseCheck"]')!;
    expect(baseLabelSpan.id).not.toBe('');
    expect(baseCheck.getAttribute('aria-labelledby')).toBe(baseLabelSpan.id);
  });

  it('instantiates newly staged Slice 2A Collapsible, Styled Tabs, Styled ScrollArea, and SwitchThumb WCs cleanly with zero live-registry leak', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    const stagedRoots = [
      ['base-collapsible-root', BaseCollapsibleRoot],
      ['base-collapsible-trigger', BaseCollapsibleTrigger],
      ['shadcn-collapsible-root', ShadcnCollapsibleRoot],
      ['shadcn-collapsible-trigger', ShadcnCollapsibleTrigger],
      ['brutalist-collapsible-root', BrutalistCollapsibleRoot],
      ['brutalist-collapsible-trigger', BrutalistCollapsibleTrigger],
      ['duostrap-collapsible-root', DuostrapCollapsibleRoot],
      ['duostrap-collapsible-trigger', DuostrapCollapsibleTrigger],
      ['liquid-glass-collapsible-root', LiquidGlassCollapsibleRoot],
      ['liquid-glass-collapsible-trigger', LiquidGlassCollapsibleTrigger],
      ['shadcn-tabs-root', ShadcnTabsRoot],
      ['shadcn-tabs-indicator', ShadcnTabsIndicator],
      ['brutalist-tabs-root', BrutalistTabsRoot],
      ['duostrap-tabs-root', DuostrapTabsRoot],
      ['duostrap-tabs-indicator', DuostrapTabsIndicator],
      ['liquid-glass-tabs-root', LiquidGlassTabsRoot],
      ['liquid-glass-tabs-indicator', LiquidGlassTabsIndicator],
      ['shadcn-scroll-area-root', ShadcnScrollAreaRoot],
      ['shadcn-scroll-area-thumb', ShadcnScrollAreaThumb],
      ['brutalist-scroll-area-root', BrutalistScrollAreaRoot],
      ['brutalist-scroll-area-scrollbar', BrutalistScrollAreaScrollbar],
      ['brutalist-scroll-area-thumb', BrutalistScrollAreaThumb],
      ['duostrap-scroll-area-root', DuostrapScrollAreaRoot],
      ['duostrap-scroll-area-scrollbar', DuostrapScrollAreaScrollbar],
      ['duostrap-scroll-area-thumb', DuostrapScrollAreaThumb],
      ['liquid-glass-scroll-area-root', LiquidGlassScrollAreaRoot],
      ['liquid-glass-scroll-area-scrollbar', LiquidGlassScrollAreaScrollbar],
      ['liquid-glass-scroll-area-thumb', LiquidGlassScrollAreaThumb],
      ['duostrap-switch-thumb', DuostrapSwitchThumb],
      ['liquid-glass-switch-thumb', LiquidGlassSwitchThumb],
      ['liquid-glass-toggle', LiquidGlassToggle],
    ] as const;

    for (const [id, ctor] of stagedRoots) {
      expect(isCompiledPreviewWc(id), `${id} must stay staged`).toBe(false);
      const tag = `pui-dogfood-s2a-${id}`;
      defineOnce(tag, ctor);
      expect(document.createElement(tag)).toBeInstanceOf(ctor);
    }

    // Live collapsible root mounts cleanly and trigger enforces anatomy root domain
    const sCollapsible = document.createElement('pui-dogfood-s2a-shadcn-collapsible-root');
    document.body.append(sCollapsible);
    await settle();
    expect(sCollapsible.isConnected).toBe(true);
    const sTrigger = document.createElement('pui-dogfood-s2a-shadcn-collapsible-trigger');
    sTrigger.textContent = 'Expand';
    expect(() => document.body.append(sTrigger)).toThrow(/Missing anatomy root/);
    sTrigger.remove();

    // Styled SwitchThumb components fail closed without a SwitchRoot provider
    for (const tag of [
      'pui-dogfood-s2a-duostrap-switch-thumb',
      'pui-dogfood-s2a-liquid-glass-switch-thumb',
    ]) {
      const thumb = document.createElement(tag);
      expect(() => document.body.append(thumb)).toThrow(/switch/i);
      thumb.remove();
    }
  });

  it('runs all 19 newly live Slice 2C PrototypePreviewer Lucide icons and stages 8 Styled Fieldset WCs cleanly', async () => {
    const slice2cLiveIcons = [
      ['lucide-archive-icon', LucideArchiveIcon],
      ['lucide-arrow-down-icon', LucideArrowDownIcon],
      ['lucide-arrow-left-icon', LucideArrowLeftIcon],
      ['lucide-arrow-up-icon', LucideArrowUpIcon],
      ['lucide-calendar-icon', LucideCalendarIcon],
      ['lucide-chart-bar-icon', LucideChartBarIcon],
      ['lucide-chevron-left-icon', LucideChevronLeftIcon],
      ['lucide-chevron-up-icon', LucideChevronUpIcon],
      ['lucide-circle-check-icon', LucideCircleCheckIcon],
      ['lucide-circle-dot-icon', LucideCircleDotIcon],
      ['lucide-circle-icon', LucideCircleIcon],
      ['lucide-ellipsis-icon', LucideEllipsisIcon],
      ['lucide-external-link-icon', LucideExternalLinkIcon],
      ['lucide-layout-grid-icon', LucideLayoutGridIcon],
      ['lucide-pencil-icon', LucidePencilIcon],
      ['lucide-scissors-icon', LucideScissorsIcon],
      ['lucide-share-icon', LucideShareIcon],
      ['lucide-star-icon', LucideStarIcon],
      ['lucide-trash-icon', LucideTrashIcon],
    ] as const;

    for (const [id, ctor] of slice2cLiveIcons) {
      expect(isCompiledPreviewWc(id), id).toBe(true);
      expect(getCompiledPreviewWcCtor(id), id).toBe(ctor);
    }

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
            children: slice2cLiveIcons.map(([id]) => ({
              kind: 'proto' as const,
              prototypeId: id,
              ref: id,
              props: { size: 16 },
            })),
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

    for (const [id, ctor] of slice2cLiveIcons) {
      const el = host.querySelector<HTMLElement>(`[data-demo-ref="${id}"]`)!;
      expect(el, id).toBeInstanceOf(ctor);
      expect(el.hasAttribute('data-pui-root'), id).toBe(false);
      const svg = el.querySelector('svg');
      expect(svg, id).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('width')).toBe('16');
    }

    api.setProps('lucide-star-icon', { size: 20, strokeWidth: 1.5 });
    await settle();
    const starSvg = host.querySelector('[data-demo-ref="lucide-star-icon"] svg')!;
    expect(starSvg.getAttribute('width')).toBe('20');
    expect(starSvg.getAttribute('stroke-width')).toBe('1.5');

    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    const stagedFieldsetParts = [
      ['shadcn-fieldset-legend', ShadcnFieldsetLegend],
      ['shadcn-fieldset-description', ShadcnFieldsetDescription],
      ['brutalist-fieldset-legend', BrutalistFieldsetLegend],
      ['brutalist-fieldset-description', BrutalistFieldsetDescription],
      ['duostrap-fieldset-legend', DuostrapFieldsetLegend],
      ['duostrap-fieldset-description', DuostrapFieldsetDescription],
      ['liquid-glass-fieldset-legend', LiquidGlassFieldsetLegend],
      ['liquid-glass-fieldset-description', LiquidGlassFieldsetDescription],
    ] as const;

    for (const [id, ctor] of stagedFieldsetParts) {
      expect(isCompiledPreviewWc(id), `${id} must stay staged`).toBe(false);
      const tag = `pui-dogfood-s2c-${id}`;
      defineOnce(tag, ctor);
      const part = document.createElement(tag);
      expect(part).toBeInstanceOf(ctor);
      expect(() => document.body.append(part)).toThrow(/base-fieldset/i);
      part.remove();
    }
  });

  it('runs compiled ShadcnSeparatorRoot live in PrototypePreviewer WC and stages 4 Styled Checkbox Indicator WCs cleanly', async () => {
    expect(isCompiledPreviewWc('shadcn-separator-root')).toBe(true);
    expect(getCompiledPreviewWcCtor('shadcn-separator-root')).toBe(ShadcnSeparatorRoot);

    await loadPrototype('shadcn-style-scope');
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
                prototypeId: 'shadcn-separator-root',
                ref: 'standaloneSep',
              },
              {
                kind: 'proto',
                prototypeId: 'shadcn-style-scope',
                ref: 'sepScope',
                props: { styleProfile: 'rhea' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'shadcn-separator-root',
                    ref: 'scopedSep',
                    props: { orientation: 'vertical', decorative: false },
                  },
                ],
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

    // 1. Standalone compiled ShadcnSeparatorRoot: default horizontal -> vertical (new-york-v4) -> vertical (vega) -> horizontal
    const sep = host.querySelector<HTMLElement>('[data-demo-ref="standaloneSep"]')!;
    expect(sep).toBeInstanceOf(ShadcnSeparatorRoot);
    expect(sep.hasAttribute('data-pui-root')).toBe(false);
    const sepInner = sep.firstElementChild as HTMLElement;
    expect(sepInner.className).toContain('bg-border');
    expect(sepInner.className).toContain('h-px');
    expect(sepInner.className).toContain('w-full');
    expect(api.call('standaloneSep', 'orientation.get')).toBe('horizontal');

    api.setProps('standaloneSep', { orientation: 'vertical' });
    await settle();
    expect(sepInner.className).toContain('h-full');
    expect(sepInner.className).toContain('w-px');
    expect(sepInner.className).not.toContain('self-stretch');
    expect(api.call('standaloneSep', 'orientation.get')).toBe('vertical');

    api.setProps('standaloneSep', { orientation: 'vertical', styleProfile: 'vega' });
    await settle();
    expect(sepInner.className).toContain('w-px');
    expect(sepInner.className).toContain('self-stretch');
    expect(sepInner.className).not.toContain('h-full');

    api.setProps('standaloneSep', { orientation: 'horizontal', styleProfile: 'vega' });
    await settle();
    expect(sepInner.className).toContain('h-px');
    expect(sepInner.className).toContain('w-full');
    expect(sepInner.className).not.toContain('self-stretch');

    // 2. Scoped compiled ShadcnSeparatorRoot receives live SHADCN_STYLE_SCOPE_04 updates via bridge
    const scopedSep = host.querySelector<HTMLElement>('[data-demo-ref="scopedSep"]')!;
    expect(scopedSep).toBeInstanceOf(ShadcnSeparatorRoot);
    const scopedInner = scopedSep.querySelector<HTMLElement>('[role="separator"]')!;
    expect(scopedInner.getAttribute('aria-orientation')).toBe('vertical');
    expect(scopedInner.className).toContain('w-px');
    expect(scopedInner.className).toContain('self-stretch');

    api.setProps('sepScope', { styleProfile: 'new-york-v4' });
    await settle();
    expect(scopedInner.className).toContain('h-full');
    expect(scopedInner.className).toContain('w-px');
    expect(scopedInner.className).not.toContain('self-stretch');

    // 3. All 4 newly compiled Wave 2H Styled Checkbox Indicator WCs stay staged and fail closed without a Checkbox Root
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };
    const stagedCheckboxIndicators = [
      ['brutalist-checkbox-indicator', BrutalistCheckboxIndicator],
      ['duostrap-checkbox-indicator', DuostrapCheckboxIndicator],
      ['liquid-glass-checkbox-indicator', LiquidGlassCheckboxIndicator],
      ['shadcn-checkbox-indicator', ShadcnCheckboxIndicator],
    ] as const;

    for (const [id, ctor] of stagedCheckboxIndicators) {
      expect(isCompiledPreviewWc(id), `${id} must stay staged`).toBe(false);
      const tag = `pui-dogfood-s2d-${id}`;
      defineOnce(tag, ctor);
      const indicator = document.createElement(tag);
      expect(indicator).toBeInstanceOf(ctor);
      expect(() => document.body.append(indicator)).toThrow(/base-checkbox/i);
      indicator.remove();
    }
  });

  it('stages Wave 2I ShadcnScrollAreaScrollbar and Wave 2J LiquidGlassTabs List/Trigger WCs cleanly with live styling and fail-closed contracts', async () => {
    const defineOnce = (tag: string, ctor: CustomElementConstructor) => {
      if (!customElements.get(tag)) customElements.define(tag, class extends ctor {});
    };

    for (const id of [
      'shadcn-scroll-area-scrollbar',
      'liquid-glass-tabs-list',
      'liquid-glass-tabs-trigger',
    ]) {
      expect(isCompiledPreviewWc(id), `${id} must stay staged`).toBe(false);
    }

    defineOnce('pui-dogfood-s2e-shadcn-scroll-area-scrollbar', ShadcnScrollAreaScrollbar);
    defineOnce('pui-dogfood-s2e-lg-tabs-list', LiquidGlassTabsList);
    defineOnce('pui-dogfood-s2e-lg-tabs-trigger', LiquidGlassTabsTrigger);

    // 1. ShadcnScrollAreaScrollbar: mounts cleanly and swaps vertical/horizontal geometry tokens
    const scrollbar = document.createElement(
      'pui-dogfood-s2e-shadcn-scroll-area-scrollbar'
    ) as InstanceType<typeof ShadcnScrollAreaScrollbar>;
    document.body.append(scrollbar);
    await settle();

    expect(scrollbar).toBeInstanceOf(ShadcnScrollAreaScrollbar);
    expect(scrollbar.orientation).toBe('vertical');
    const scrollbarInner = scrollbar.firstElementChild as HTMLElement;
    expect(scrollbarInner.className).toContain('touch-none');
    expect(scrollbarInner.className).toContain('w-2.5');
    expect(scrollbarInner.className).toContain('border-l');
    expect(scrollbarInner.className).not.toContain('flex-col');

    scrollbar.setProps({ orientation: 'horizontal' });
    await settle();
    expect(scrollbar.orientation).toBe('horizontal');
    expect(scrollbarInner.className).toContain('h-2.5');
    expect(scrollbarInner.className).toContain('flex-col');
    expect(scrollbarInner.className).toContain('border-t');
    expect(scrollbarInner.className).not.toContain('border-l');

    // 2. LiquidGlassTabsList: mounts cleanly and updates pill, line, prominent, and vertical styles
    const tabsList = document.createElement('pui-dogfood-s2e-lg-tabs-list') as InstanceType<
      typeof LiquidGlassTabsList
    >;
    document.body.append(tabsList);
    await settle();

    expect(tabsList).toBeInstanceOf(LiquidGlassTabsList);
    const listInner = tabsList.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(listInner.getAttribute('aria-orientation')).toBe('horizontal');
    expect(listInner.className).toContain('rounded-full');
    expect(listInner.className).toContain('bg-secondary');

    tabsList.setProps({ prominence: 'prominent' });
    await settle();
    expect(listInner.className).toContain('border-primary/40');

    tabsList.setProps({ variant: 'line' });
    await settle();
    expect(listInner.className).toContain('bg-transparent');
    expect(listInner.className).toContain('rounded-none');
    expect(listInner.className).not.toContain('rounded-full');

    tabsList.setProps({ orientation: 'vertical', variant: 'default' });
    await settle();
    expect(listInner.getAttribute('aria-orientation')).toBe('vertical');
    expect(listInner.className).toContain('flex-col');
    expect(listInner.className).toContain('rounded-2xl');

    // 3. LiquidGlassTabsTrigger: fails closed without a base-tabs provider, and renders tab semantics when provided
    const orphanTrigger = document.createElement('pui-dogfood-s2e-lg-tabs-trigger') as InstanceType<
      typeof LiquidGlassTabsTrigger
    >;
    expect(orphanTrigger).toBeInstanceOf(LiquidGlassTabsTrigger);
    expect(() => document.body.append(orphanTrigger)).toThrow(/base-tabs/i);
    orphanTrigger.remove();

    let tabsSnapshot = {
      value: 'overview',
      activeValue: 'overview',
      orientation: 'horizontal',
      activationMode: 'manual',
      controlled: false,
    };
    let variantSnapshot = { variant: 'default' };
    const tabsSubs = new Set<() => void>();
    const variantSubs = new Set<() => void>();

    const host = document.createElement('div');
    host.addEventListener('context-request', (event) => {
      const req = event as Event & {
        context?: { debugName?: string };
        callback?: (read: () => unknown, unsub?: () => void) => void;
        subscribe?: boolean;
      };
      if (typeof req.callback !== 'function') return;
      if (req.context?.debugName === 'base-tabs') {
        event.stopPropagation();
        const cb = req.callback;
        const notify = () => cb(() => tabsSnapshot, release);
        const release = () => void tabsSubs.delete(notify);
        if (req.subscribe) tabsSubs.add(notify);
        notify();
      } else if (req.context?.debugName === 'liquid-glass-tabs-list-variant') {
        event.stopPropagation();
        const cb = req.callback;
        const notify = () => cb(() => variantSnapshot, release);
        const release = () => void variantSubs.delete(notify);
        if (req.subscribe) variantSubs.add(notify);
        notify();
      }
    });

    const trigger = document.createElement('pui-dogfood-s2e-lg-tabs-trigger') as InstanceType<
      typeof LiquidGlassTabsTrigger
    >;
    trigger.setProps({ value: 'overview' });
    trigger.textContent = 'Overview';
    host.append(trigger);
    document.body.append(host);
    await settle();

    const tabInner = trigger.querySelector<HTMLElement>('[role="tab"]')!;
    expect(tabInner.getAttribute('aria-selected')).toBe('true');
    expect(tabInner.className).toContain('rounded-full');
    expect(tabInner.className).toContain('bg-background');

    variantSnapshot = { variant: 'line' };
    for (const notify of variantSubs) notify();
    await settle();
    expect(tabInner.className).toContain('border-b-2');
    expect(tabInner.className).toContain('border-primary');

    tabsSnapshot = { ...tabsSnapshot, orientation: 'vertical' };
    for (const notify of tabsSubs) notify();
    await settle();
    expect(tabInner.className).toContain('border-l-2');
  });

  it('Slice 3A: cuts over site-native-controls (6/6) and library-card-client (17/18) to compiled WCs', async () => {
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
    // library-card-client.ts retains only the single blocked liquid-glass-surface
    // prototype (ir-shape: presentation capability on slot root, proto-compiler/slim-90).
    const librarySource = readFileSync(
      path.resolve('apps/www/src/components/library-card-client.ts'),
      'utf8'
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
      const textClasses =
        family === 'brutalist' ? text.firstElementChild!.className : text.className;
      expect(textClasses.length).toBeGreaterThan(0);
      release();
      nav.remove();
    }
    delete document.documentElement.dataset.siteLibraryFamily;

    // 2. library-card-client: 17 of 18 library card parts (including shadcn-card)
    // mount as compiled WCs with zero runtime adapter host markers.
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
      ['liquid-glass-text', LiquidGlassTextRoot],
    ] as const;
    for (const [part] of checks) {
      const el = document.createElement(`wc-library-${part}`);
      el.dataset.libraryPart = part;
      el.dataset.libraryProps = JSON.stringify({});
      const child = document.createElement('span');
      child.textContent = part;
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
    }
  });

  it('Slice 3B: cuts over documentation-image Surface/Text, decouples site-button-activation, and stages Wave 2K/2M Progress & Meter WCs', async () => {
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

    // 3. Wave 2K, 2M-A & 2M-B Progress & Meter WCs across all 5 libraries stay staged,
    // fail closed without context, and reflect live context updates when provided.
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
      expect(isCompiledPreviewWc(id), `${id} must stay staged`).toBe(false);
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

    const indicatorInner = meterIndicator.firstElementChild as HTMLElement;
    expect(indicatorInner.style.getPropertyValue('--pui-percentage')).toBe('82');
    expect(indicatorInner.className).toContain('bg-primary');

    meterSnapshot = { ...meterSnapshot, value: 96, percentage: 96, status: 'critical' };
    for (const notify of meterSubs) notify();
    await settle();
    expect(indicatorInner.style.getPropertyValue('--pui-percentage')).toBe('96');
    expect(indicatorInner.className).toContain('bg-destructive');
    expect(indicatorInner.className).not.toContain('bg-primary');
  });
});
