import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
import { createSiteSearchComposition } from '../site-search-composition';
import { createSiteSearchOwner } from '../site-search-owner';
import { getPrototype } from './registry';
import { registerPreviewMaterialProvider } from './preview-material-provider';
import rowDemo from '../../content/docs/demo-base-selectable-row.demo';
import surfaceDemo from '../../content/docs/demo_components/surface/demo-liquid-glass-surface-material.demo';
import {
  PREVIEW_LAYOUT_ENTRIES,
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
  EMIT_ONLY_PROTOTYPE_ENTRIES,
  LINKED_WC_ENTRIES,
  isPreviewEntry,
  previewId,
} from '../../../scripts/compiled-components-manifest.mjs';
import { compiledPreviewWc } from '../../generated/compiled/wc/previewer-registry.generated';
import { getPreviewWcName } from './wc-name';
import {
  getCompiledPreviewWcExposes,
  applyCompiledPreviewWcProps,
  ensurePreviewWcRegistered,
  getCompiledPreviewWcCtor,
  isCompiledPreviewWc,
  isShadcnPreviewProvider,
  previewPrototypeIds,
  usesCompiledWc,
  wcChildComposition,
} from './wc-registry';
import { loadPrototype } from './prototype-modules';
import { renderDemo } from './demo-renderer';
import type { DemoNode, DemoRuntimeApi, DemoSpec } from './demo-types';

afterEach(() => document.body.replaceChildren());

describe('generated Previewer WC registry', () => {
  it('admits only preview-safe tags and IR inputs and keeps site definitions independent', () => {
    const ids = COMPILED_WC_ENTRIES.filter(isPreviewEntry).map(previewId);
    expect(Object.keys(compiledPreviewWc).sort()).toEqual(ids.sort());
    const guarded = [...IR_ONLY_PROTOTYPE_ENTRIES, ...EMIT_ONLY_PROTOTYPE_ENTRIES];
    const catalog = [...COMPILED_WC_ENTRIES, ...guarded];
    expect(new Set(catalog.map((entry) => entry.source)).size).toBe(catalog.length);
    expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
    for (const [id, { tagName, ctor, propKeys }] of Object.entries(compiledPreviewWc)) {
      expect(tagName).toBe(getPreviewWcName(isShadcnPreviewProvider(id) ? `compiled-${id}` : id));
      expect(tagName.startsWith('wc-site-')).toBe(false);
      expect(getCompiledPreviewWcCtor(id)).toBe(ctor);
      expect(new Set<string>(propKeys).size).toBe(propKeys.length);
      for (const key of propKeys) {
        expect(
          Object.getOwnPropertyDescriptor(ctor.prototype, key)?.set,
          `${id}.${key}`
        ).toBeTypeOf('function');
      }
    }
    const virtual = new Set([
      ...LINKED_WC_ENTRIES.map(({ id }) => id).filter((id) => id.endsWith('-tabs-content')),
      'liquid-glass-surface-root',
    ]);
    for (const { id } of guarded) expect(isCompiledPreviewWc(id), id).toBe(virtual.has(id));
    for (const id of [
      'liquid-glass-fieldset-rows',
      'base-select-group',
      'base-progress-track',
      'shadcn-tabs-root',
      'shadcn-tabs-trigger',
    ]) {
      expect(isCompiledPreviewWc(id), id).toBe(false);
      expect(getCompiledPreviewWcCtor(id)).toBeUndefined();
    }
  });

  it.each(['shadcn', 'brutalist', 'duostrap'] as const)(
    'loads future %s Search rows without fetching compiled actions or result icons',
    (family) => {
      const root = document.createElement('div');
      root.dataset.pagefindBundle = '/pagefind/';
      root.dataset.searchCopy = JSON.stringify({
        title: 'Search',
        description: 'Find a page',
        placeholder: 'Query',
        hint: 'Type to search',
        loading: 'Loading',
        empty: 'No results',
        error: 'Unavailable',
        retry: 'Retry',
        more: 'More',
        close: 'Close',
        count: '{count} results',
      });
      const owner = createSiteSearchOwner(root);
      try {
        const { demo } = createSiteSearchComposition({
          family,
          shadcnStyle: 'rhea',
          session: owner.session,
          copy: owner.copy,
          isCurrent: () => true,
          onFailure: owner.fail,
          takeFocusRestore: () => null,
          focusEpoch: () => 0,
        });
        const sources = previewPrototypeIds(demo.root, 'wc');
        const authored = previewPrototypeIds(demo.root, 'vue');
        for (const id of [`${family}-button`, 'lucide-arrow-right-icon']) {
          expect(authored.has(id), id).toBe(true);
          expect(sources.has(id), id).toBe(false);
        }
        expect(sources.has(`${family}-command-item`)).toBe(true);
        expect(sources.has(`${family}-command-empty`)).toBe(true);
        if (family === 'shadcn') expect(sources.has('shadcn-input-shell')).toBe(true);
      } finally {
        owner.dispose();
      }
    }
  );

  it('keeps possible Adapter owners and their descendants ready in either slot order', () => {
    const grouped = [
      'shadcn-button',
      'base-checkbox-indicator',
      'shadcn-input-shell',
      'shadcn-style-scope',
      'liquid-glass-toggle',
      'base-field-checkbox',
      'shadcn-command-input-wrapper',
      'base-dialog-close',
    ];
    const slot = (prototypeIds: string[]): DemoNode => ({
      kind: 'box',
      ref: 'actions',
      dynamicChildren: { prototypeIds },
    });
    for (const order of [grouped, [...grouped].reverse()]) {
      expect(previewPrototypeIds(slot([...order, 'lucide-search-icon']), 'wc')).toEqual(
        new Set(grouped)
      );
    }
    const nested: DemoNode = {
      kind: 'proto',
      prototypeId: 'shadcn-dialog-trigger',
      children: [slot(['shadcn-button'])],
    };
    expect(previewPrototypeIds(nested, 'wc')).toEqual(
      new Set(['shadcn-dialog-trigger', 'shadcn-button'])
    );
    expect(previewPrototypeIds(slot(['liquid-glass-toggle']), 'wc')).toEqual(
      new Set(['liquid-glass-toggle'])
    );
  });

  it('acquires the entire owner for open Tabs slots and mutable material Lists', () => {
    const list = 'liquid-glass-tabs-list';
    const root = (child: DemoNode): Extract<DemoNode, { kind: 'proto' }> => ({
      kind: 'proto',
      prototypeId: 'liquid-glass-tabs-root',
      children: [child, { kind: 'proto', prototypeId: 'liquid-glass-tabs-content' }],
    });
    const line = { kind: 'proto', prototypeId: list, props: { variant: 'line' } } as const;
    const all = new Set(['liquid-glass-tabs-root', list, 'liquid-glass-tabs-content']);
    expect(previewPrototypeIds(root(line), 'wc')).toEqual(new Set());
    expect(previewPrototypeIds(root(line), 'react')).toEqual(all);
    expect(previewPrototypeIds(root({ ...line, ref: 'list' }), 'wc')).toEqual(all);
    const keyed = wcChildComposition(
      { kind: 'box', ref: 'groups', dynamicChildren: { prototypeIds: [...all] } },
      { material: true },
      false
    );
    expect(usesCompiledWc(root(line), keyed)).toBe(false);
    expect(
      previewPrototypeIds(
        root({ kind: 'box', ref: 'slot', dynamicChildren: { prototypeIds: [list] } }),
        'wc'
      )
    ).toEqual(all);
    const staged = root({
      kind: 'box',
      ref: 'scene',
      materialStage: { mountRef: 'flow', overlayRef: 'overlay' },
      children: [
        { kind: 'box', ref: 'flow', children: [{ kind: 'proto', prototypeId: list }] },
        { kind: 'box', ref: 'overlay' },
      ],
    });
    expect(usesCompiledWc(staged, { material: false })).toBe(false);
  });

  it('keeps the Surface adapter available for refs, keyed updates and ID-only requests', () => {
    const id = 'liquid-glass-surface-root';
    const leaf = { kind: 'proto', prototypeId: id } as const;
    const opaque = { ...leaf, props: { material: 'opaque' } };
    const mutable = { ...opaque, ref: 'card' };
    const slot = { kind: 'box', ref: 'cards', dynamicChildren: { prototypeIds: [id] } } as const;
    expect(previewPrototypeIds(opaque, 'wc').has(id)).toBe(false);
    expect(previewPrototypeIds(opaque, 'vue').has(id)).toBe(true);
    expect(previewPrototypeIds(mutable, 'wc').has(id)).toBe(true);
    expect(previewPrototypeIds(slot, 'wc').has(id)).toBe(true);
    for (const material of [false, true]) {
      expect(usesCompiledWc(leaf, { material })).toBe(false);
      expect(usesCompiledWc(mutable, { material })).toBe(false);
      const keyed = wcChildComposition(slot, { material }, false);
      expect(usesCompiledWc(opaque, keyed)).toBe(false);
    }
  });

  it('renders opaque Surfaces inside and beside optical hosts in the material demo', async () => {
    const id = 'liquid-glass-surface-root';
    expect(previewPrototypeIds(surfaceDemo.root, 'wc')).toEqual(new Set([id]));
    await loadPrototype(id);
    const host = document.createElement('div');
    document.body.append(host);
    const optical = new Set<HTMLElement>();
    const unregister = registerPreviewMaterialProvider(host, (element) => ({
      commit(frame) {
        if (frame.material.candidates.length) optical.add(element);
        else optical.delete(element);
      },
      release() {
        optical.delete(element);
      },
    }));
    try {
      const view = await renderDemo({ host, runtime: 'wc', demo: surfaceDemo });
      try {
        await vi.waitFor(() => expect(optical.size).toBe(3));
        const opaque = host.querySelectorAll(getPreviewWcName(id));
        expect(opaque).toHaveLength(2);
        for (const node of opaque) {
          expect(node).toBeInstanceOf(LiquidGlassSurfaceRoot);
          expect(node).toHaveProperty('material', 'opaque');
        }
        const inner = opaque[0]!;
        expect([...optical].some((surface) => surface.contains(inner))).toBe(true);
        expect(inner.textContent).toContain('Keep inner content opaque');
        expect(inner.classList.contains('rounded-lg')).toBe(true);
        expect(inner.classList.contains('border-0')).toBe(true);
        expect(opaque[1]!.classList.contains('bg-background')).toBe(true);
      } finally {
        await view.destroy();
      }
      await vi.waitFor(() => expect(optical.size).toBe(0));
    } finally {
      unregister();
    }
  });

  it('forwards and clears the authored Liquid Glass separator material', async () => {
    const id = 'liquid-glass-separator-root';
    const host = document.createElement(ensurePreviewWcRegistered(id));
    applyCompiledPreviewWcProps(
      host,
      id,
      { material: 'opaque', decorative: false, orientation: 'vertical' },
      {}
    );
    document.body.append(host);
    await Promise.resolve();
    expect(host).toHaveProperty('material', 'opaque');
    expect(host.classList.contains('bg-foreground/20')).toBe(false);
    expect(host.getAttribute('role')).toBe('separator');
    expect(host.getAttribute('aria-orientation')).toBe('vertical');
    applyCompiledPreviewWcProps(host, id, { decorative: true }, {});
    await Promise.resolve();
    expect(host).toHaveProperty('material', undefined);
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.hasAttribute('aria-orientation')).toBe(false);
  });

  it('follows linked style scope changes and releases an explicit override', async () => {
    await loadPrototype('shadcn-style-scope');
    const host = document.createElement('div');
    document.body.append(host);
    let api!: DemoRuntimeApi;
    const view = await renderDemo({
      runtime: 'wc',
      host,
      demo: {
        type: 'demo',
        root: {
          kind: 'proto',
          prototypeId: 'shadcn-style-scope',
          ref: 'scope',
          props: { styleProfile: 'lyra' },
          children: [
            {
              kind: 'proto',
              prototypeId: 'shadcn-dialog-header',
              ref: 'header',
              children: ['Title'],
            },
          ],
        },
        setup(ctx) {
          api = ctx.api;
        },
      },
    });
    try {
      const header = host.querySelector<HTMLElement>('wc-shadcn-dialog-header')!;
      expect(header.textContent).toBe('Title');
      expect(header.classList.contains('gap-1')).toBe(true);
      api.setProps('scope', { styleProfile: 'vega' });
      await Promise.resolve();
      expect(header.classList.contains('gap-2')).toBe(true);
      api.setProps('header', { styleProfile: 'rhea' });
      await Promise.resolve();
      expect(header.classList.contains('gap-1.5')).toBe(true);
      api.removeProps!('header', ['styleProfile']);
      await Promise.resolve();
      expect(header.classList.contains('gap-2')).toBe(true);
    } finally {
      await view.destroy();
    }
  });

  it.each(PREVIEW_LAYOUT_ENTRIES.map((entry) => entry.id))(
    'matches the adapter slot, style rules and accessibility for %s',
    async (id) => {
      await loadPrototype(id);
      const adapterTag = `test-adapter-${id}`;
      const adapter = AdaptToWebComponent(getPrototype(id), {
        register: false,
        registerAs: adapterTag,
      });
      customElements.define(adapterTag, adapter);
      const ref = document.createElement(adapterTag);
      const live = document.createElement(ensurePreviewWcRegistered(id));
      expect(live).toBeInstanceOf(getCompiledPreviewWcCtor(id)!);
      const child = document.createElement('span');
      child.textContent = 'Example';
      live.append(child);
      ref.append(child.cloneNode(true));
      const patch = async (props: Record<string, unknown>) => {
        setElementProps(ref, props);
        applyCompiledPreviewWcProps(live, id, props, {});
        if (!live.isConnected) document.body.append(ref, live);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        expect(live.contains(child)).toBe(true);
        expect(live.textContent).toBe(ref.textContent);
        // The adapter publishes authored classes via data-pui-style, the compiler via class.
        const tokens = (ref.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
        expect([...live.classList].sort()).toEqual([...ref.classList, ...tokens].sort());
        for (const attr of [
          'aria-hidden',
          'role',
          'aria-disabled',
          'aria-labelledby',
          'aria-describedby',
        ]) {
          expect(live.getAttribute(attr), attr).toBe(ref.getAttribute(attr));
        }
      };
      await patch({});
      if (id.startsWith('shadcn-')) {
        await patch({ styleProfile: 'lyra' });
        await patch({});
      }
      applyCompiledPreviewWcProps(
        live,
        id,
        {},
        { surfaceClassName: 'test-layout', surfaceStyle: { '--test-color': 'red' } }
      );
      expect(live.classList.contains('test-layout')).toBe(true);
      expect(live.style.getPropertyValue('--test-color')).toBe('red');
      await patch({});
      expect(live.style.getPropertyValue('--test-color')).toBe('');
    }
  );
  it('runs controlled selection, disabled state and activation in the actual selectable row demo', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({ host, runtime: 'wc', demo: rowDemo as DemoSpec });
    try {
      const ref = (name: string) => host.querySelector<HTMLElement>(`[data-demo-ref="${name}"]`)!;
      const assets = ref('assets');
      expect(assets).toBeInstanceOf(getCompiledPreviewWcCtor('base-selectable-row')!);
      expect(assets.getAttribute('role')).toBe('row');
      expect(assets.querySelectorAll('[role="gridcell"]')).toHaveLength(2);
      const exposes = getCompiledPreviewWcExposes(assets, 'base-selectable-row')!;
      expect(exposes.focusSelf).toBeTypeOf('function');
      (exposes.focusSelf as () => void)();
      expect(document.activeElement).toBe(assets);
      assets.click();
      await Promise.resolve();
      expect(ref('status').textContent).toBe('Selected: Assets');
      expect(assets.getAttribute('aria-selected')).toBe('true');
      expect(ref('notes').getAttribute('aria-selected')).toBe('false');
      ref('locked').click();
      await Promise.resolve();
      expect(ref('status').textContent).toBe('Selected: Assets');
      assets.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await Promise.resolve();
      expect(ref('status').textContent).toContain('Open requested: Assets');
    } finally {
      await view.destroy();
    }
  });
  it('retains the native image, accessible text and surface overrides for Brutalist Card media', async () => {
    const id = 'brutalist-image-root';
    const host = document.createElement(ensurePreviewWcRegistered(id));
    const props = {
      source: '/images/base-image/landscape.svg',
      a11yMode: 'informative',
      alternativeText: 'Mountain ridge',
      fit: 'cover',
    };
    applyCompiledPreviewWcProps(host, id, props, {
      surfaceStyle: { display: 'block', height: '180px' },
    });
    document.body.append(host);
    await Promise.resolve();
    const img = host.querySelector('img')!;
    expect(img.alt).toBe('Mountain ridge');
    expect(img.getAttribute('src')).toBe(props.source);
    expect(img.style.objectFit).toBe('cover');
    expect(img.classList.contains('border-black')).toBe(true);
    expect(host.style.display).toBe('block');
    applyCompiledPreviewWcProps(
      host,
      id,
      { ...props, fit: 'contain', alternativeText: 'Valley' },
      {}
    );
    await Promise.resolve();
    expect(host.querySelector('img')).toBe(img);
    expect(img.alt).toBe('Valley');
    expect(img.style.objectFit).toBe('contain');
    expect(host.style.display).toBe('inline-block');
    expect(host.style.height).toBe('');
    const exposed = getCompiledPreviewWcExposes(host, id)!;
    expect((exposed.fit as { get(): string }).get()).toBe('contain');
  });
});
