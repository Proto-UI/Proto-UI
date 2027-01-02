import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
import { createSiteSearchComposition } from '../site-search-composition';
import { createSiteSearchOwner } from '../site-search-owner';
import { getPrototype } from './registry';
import { registerPreviewMaterialProvider } from './preview-material-provider';
import rowDemo from '../../content/docs/demo-base-selectable-row.demo';
import resizableDemo from '../../content/docs/demo_components/resizable/demo-liquid-glass-resizable-handle.demo';
import surfaceDemo from '../../content/docs/demo_components/surface/demo-liquid-glass-surface-material.demo';
import {
  PREVIEW_LAYOUT_ENTRIES,
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
  GLASS_RESIZABLE_WC_ONLY_IDS,
  VIRTUAL_PREVIEW_ENTRIES,
  LIVE_NUMBER_FIELD_VIRTUAL_IDS,
  REQUIRED_WC_LINKS,
  isPreviewEntry,
  isLiveVirtualPreviewWc,
  previewId,
} from '../../../scripts/compiled-components-manifest.mjs';
import {
  compiledPreviewWc,
  deferredPreviewWc,
} from '../../generated/compiled/wc/previewer-registry.generated';
import { getPreviewWcName } from './wc-name';
import {
  getCompiledPreviewWcExposes,
  applyCompiledPreviewWcProps,
  ensurePreviewWcRegistered,
  getCompiledPreviewWcCtor,
  isCompiledPreviewWc,
  prepareCompiledPreviewWc,
  isShadcnPreviewProvider,
  previewPrototypeIds,
  planPreviewWc,
  usesCompiledWc,
  wcChildComposition,
} from './wc-registry';
import { loadPrototype } from './prototype-modules';
import { renderDemo } from './demo-renderer';
import type { DemoChild, DemoNode, DemoRuntimeApi, DemoSpec } from './demo-types';
import { styleTokens } from '../../../test/helpers/style-tokens';

afterEach(() => document.body.replaceChildren());

describe('generated Previewer WC registry', () => {
  it('admits only preview-safe tags and IR inputs and keeps site definitions independent', async () => {
    const explicitVirtual = new Set(
      VIRTUAL_PREVIEW_ENTRIES.filter(isLiveVirtualPreviewWc).map(previewId)
    );
    const ids = [
      ...COMPILED_WC_ENTRIES.filter(isPreviewEntry).map(previewId),
      ...GLASS_RESIZABLE_WC_ONLY_IDS,
      ...LIVE_NUMBER_FIELD_VIRTUAL_IDS,
      ...explicitVirtual,
    ];
    const entries = { ...compiledPreviewWc, ...deferredPreviewWc };
    expect(Object.keys(entries).sort()).toEqual(ids.sort());
    const guarded = [...IR_ONLY_PROTOTYPE_ENTRIES, ...VIRTUAL_PREVIEW_ENTRIES];
    const catalog = [...COMPILED_WC_ENTRIES, ...guarded];
    expect(new Set(catalog.map((entry) => entry.source)).size).toBe(catalog.length);
    expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
    for (const [id, entry] of Object.entries(entries)) {
      const { tagName, propKeys } = entry;
      await prepareCompiledPreviewWc(id);
      const ctor = 'load' in entry ? await entry.load() : entry.ctor;
      expect(tagName).toBe(
        getPreviewWcName(
          isShadcnPreviewProvider(id) || explicitVirtual.has(id) ? `compiled-${id}` : id
        )
      );
      expect(tagName.startsWith('wc-site-')).toBe(false);
      expect(getCompiledPreviewWcCtor(id)).toBe(ctor);
      expect(new Set<string>(propKeys).size).toBe(propKeys.length);
      for (const key of propKeys) {
        // 与 HTMLElement 重名的原生字段只通过 setProps 传入，下面验证实际编辑器。
        if (['inputMode', 'enterKeyHint', 'ariaLabel', 'dir'].includes(key)) continue;
        expect(
          Object.getOwnPropertyDescriptor(ctor.prototype, key)?.set,
          `${id}.${key}`
        ).toBeTypeOf('function');
      }
    }
    const virtual = new Set([
      ...GLASS_RESIZABLE_WC_ONLY_IDS,
      ...explicitVirtual,
      ...[...REQUIRED_WC_LINKS].map(({ id }) => id).filter((id) => id.endsWith('-tabs-content')),
      'liquid-glass-surface-root',
      ...LIVE_NUMBER_FIELD_VIRTUAL_IDS,
    ]);
    for (const { id } of guarded) expect(isCompiledPreviewWc(id), id).toBe(virtual.has(id));
    for (const id of [
      'liquid-glass-fieldset-rows',
      'base-select-group',
      'liquid-glass-progress-track',
      'shadcn-tabs-root',
      'shadcn-tabs-trigger',
    ]) {
      expect(isCompiledPreviewWc(id), id).toBe(false);
      expect(getCompiledPreviewWcCtor(id)).toBeUndefined();
    }
  });

  it('keeps each compiled Resizable group with its nearest same-family owner', () => {
    const part = (family: string, kind: string, children: DemoNode[] = []) => ({
      kind: 'proto' as const,
      prototypeId: family + '-resizable-' + kind,
      children,
    });
    const scene = { material: true };
    const handle = part('liquid-glass', 'handle'),
      panel = part('liquid-glass', 'panel');
    const glass = part('liquid-glass', 'root', [panel, handle]);
    const duostrap = part('duostrap', 'root', [part('duostrap', 'panel')]);
    expect(usesCompiledWc(glass, scene)).toBe(true);
    expect(usesCompiledWc(handle, scene)).toBe(false);
    expect(usesCompiledWc(handle, wcChildComposition(glass, scene, true))).toBe(true);
    expect(usesCompiledWc(handle, wcChildComposition(glass, scene, false))).toBe(false);
    expect(usesCompiledWc(handle, wcChildComposition(duostrap, scene, true))).toBe(false);
    // A nested complete group captures its own scope; a loose foreign child does not.
    expect(usesCompiledWc(part('liquid-glass', 'root', [panel, duostrap, handle]), scene)).toBe(
      true
    );
    expect(
      usesCompiledWc(part('liquid-glass', 'root', [panel, part('duostrap', 'handle')]), scene)
    ).toBe(false);
    expect(usesCompiledWc(part('duostrap', 'root', [handle]), scene)).toBe(false);
    expect(usesCompiledWc(glass, { ...scene, adapter: true })).toBe(false);
  });

  it('renders both authored Glass resize groups in the WC Previewer without an Adapter', async () => {
    const ids = ['root', 'panel', 'handle'].map((part) => 'liquid-glass-resizable-' + part);
    expect(previewPrototypeIds(resizableDemo.root, 'wc')).toEqual(new Set());
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({ host, runtime: 'wc', demo: resizableDemo });
    try {
      const values = () =>
        [...host.querySelectorAll('[role="separator"]')].map((el) =>
          el.getAttribute('aria-valuenow')
        );
      await vi.waitFor(() => expect(values()).toEqual(['25', '50', '50']));
      for (const id of ids) {
        expect(host.querySelector(getPreviewWcName(id))?.constructor).toBe(
          getCompiledPreviewWcCtor(id)
        );
      }
      expect(host.textContent).toContain('Sidebar');
      const first = host.querySelector<HTMLElement>('[role="separator"]')!;
      first.focus();
      first.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true })
      );
      await vi.waitFor(() => expect(values()).toEqual(['26', '49', '50']));
    } finally {
      await view.destroy();
    }
  });

  it('loads Liquid Glass preview parts in on-demand chunks', async () => {
    const ids = COMPILED_WC_ENTRIES.filter(isPreviewEntry)
      .map(previewId)
      .filter((id) => id.startsWith('liquid-glass-'));
    expect(ids.length).toBeGreaterThan(0);
    const source = readFileSync(
      'apps/www/src/generated/compiled/wc/previewer-registry.generated.ts',
      'utf8'
    );
    for (const id of ids) {
      expect(Object.hasOwn(deferredPreviewWc, id), id).toBe(true);
      expect(Object.hasOwn(compiledPreviewWc, id), id).toBe(false);
      expect(source, id).not.toContain(`from './${id}'`);
    }
    await prepareCompiledPreviewWc('liquid-glass-button');
    expect(getCompiledPreviewWcCtor('liquid-glass-button')).toBeTypeOf('function');
  });

  it('keeps a Number Field on one engine, including wrapped and nested editors', () => {
    const root = 'liquid-glass-number-field-root';
    const input = 'liquid-glass-number-field-input';
    const control = 'liquid-glass-number-field-control';
    const part = (prototypeId: string, children: DemoChild[] = []): DemoNode => ({
      kind: 'proto',
      prototypeId,
      children,
    });
    const linked = planPreviewWc(part(root, [part(input)]), false);
    expect([...linked.deferred].sort()).toEqual([root, input].sort());
    expect(linked.ids.size).toBe(0);
    // The legacy form-control bridge cannot communicate with a compiled owner.
    const mixed = planPreviewWc(
      part(root, [{ kind: 'box', children: [part(input), part(control)] }]),
      false
    );
    expect([...mixed.ids].sort()).toEqual([root, input, control].sort());
    expect(mixed.deferred.size).toBe(0);
    const nested = planPreviewWc(part(root, [part(control), part(root, [part(input)])]), false);
    expect([...nested.deferred].sort()).toEqual([root, input].sort());
    expect(planPreviewWc(part(input), false).ids.has(input)).toBe(true);
    // Parent Field policy and row paint must not vanish across an engine boundary.
    for (const provider of [
      'base-field-root',
      'liquid-glass-form-field',
      'liquid-glass-fieldset-rows',
    ]) {
      const wrapped = planPreviewWc(part(provider, [part(root, [part(input)])]), false);
      expect(wrapped.deferred.size).toBe(0);
      expect([...wrapped.ids].sort()).toEqual([provider, root, input].sort());
    }
  });

  it('通过 setProps 传入与 HTMLElement 重名的原生编辑器属性并暴露 resetValue', async () => {
    const id = 'base-input-root';
    await prepareCompiledPreviewWc(id);
    const host = document.createElement(ensurePreviewWcRegistered(id));
    applyCompiledPreviewWcProps(
      host,
      id,
      { inputMode: 'numeric', enterKeyHint: 'done', ariaLabel: '金额' },
      {}
    );
    document.body.append(host);
    await Promise.resolve();
    const input = host.querySelector('input')!;
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.enterKeyHint).toBe('done');
    expect(input.getAttribute('aria-label')).toBe('金额');
    const reset = getCompiledPreviewWcExposes(host, id)!.resetValue as (value: string) => void;
    reset('42');
    await Promise.resolve();
    expect(input.value).toBe('42');
  });

  it.each(['brutalist-progress', 'base-meter'])('%s 的联编指示器跟随 Root 更新', async (prefix) => {
    const id = `${prefix}-root`;
    const indicatorId = `${prefix}-indicator`;
    await Promise.all([id, indicatorId].map(prepareCompiledPreviewWc));
    const root = document.createElement(ensurePreviewWcRegistered(id));
    const indicator = document.createElement(ensurePreviewWcRegistered(indicatorId));
    root.append(indicator);
    applyCompiledPreviewWcProps(
      root,
      id,
      { value: 42, min: 0, max: 100, dir: 'rtl', ariaLabel: '进度' },
      {}
    );
    document.body.append(root);
    await Promise.resolve();
    expect(root.getAttribute('aria-label')).toBe('进度');
    if (prefix === 'brutalist-progress')
      expect(styleTokens(root).includes('direction-rtl')).toBe(true);
    expect(indicator).toHaveProperty('value', 42);
    applyCompiledPreviewWcProps(root, id, { value: 59, min: 0, max: 100 }, {});
    await Promise.resolve();
    expect(root.getAttribute('aria-valuenow')).toBe('59');
    expect(indicator).toHaveProperty('value', 59);
  });

  it('Duostrap Progress 随范围值更新宽度变量，并在不确定状态切换宽度规则', async () => {
    const rootId = 'duostrap-progress-root';
    const trackId = 'duostrap-progress-track';
    const indicatorId = 'duostrap-progress-indicator';
    await Promise.all([rootId, trackId, indicatorId].map(prepareCompiledPreviewWc));
    const root = document.createElement(ensurePreviewWcRegistered(rootId));
    const track = document.createElement(ensurePreviewWcRegistered(trackId));
    const indicator = document.createElement(ensurePreviewWcRegistered(indicatorId));
    track.append(indicator);
    root.append(track);
    const range = { min: 10, max: 50 };
    const width = 'w-[calc(var(--pui-percentage)*1%)]';
    applyCompiledPreviewWcProps(root, rootId, { ...range, value: 20 }, {});
    document.body.append(root);
    await Promise.resolve();
    expect(indicator.style.getPropertyValue('--pui-percentage')).toBe('25');
    expect(styleTokens(indicator).includes(width)).toBe(true);

    applyCompiledPreviewWcProps(root, rootId, { ...range, value: 40 }, {});
    await Promise.resolve();
    expect(root.getAttribute('aria-valuenow')).toBe('40');
    expect(indicator.style.getPropertyValue('--pui-percentage')).toBe('75');
    expect(indicator.style.width).toBe('');

    applyCompiledPreviewWcProps(root, rootId, { ...range, value: 40, indeterminate: true }, {});
    await Promise.resolve();
    expect(root.hasAttribute('aria-valuenow')).toBe(false);
    expect(styleTokens(indicator).includes(width)).toBe(false);
    expect(styleTokens(indicator).includes('w-1/3')).toBe(true);

    applyCompiledPreviewWcProps(root, rootId, { ...range, value: 60 }, {});
    await Promise.resolve();
    expect(styleTokens(indicator).includes('w-1/3')).toBe(false);
    expect(styleTokens(indicator).includes(width)).toBe(true);
    expect(indicator.style.getPropertyValue('--pui-percentage')).toBe('100');
  });

  it('Brutalist Checkbox 半选优先于选中，取消后清除旧图形', async () => {
    const rootId = 'brutalist-checkbox-root';
    const indicatorId = 'brutalist-checkbox-indicator';
    await Promise.all([rootId, indicatorId].map(prepareCompiledPreviewWc));
    const root = document.createElement(ensurePreviewWcRegistered(rootId));
    const indicator = document.createElement(ensurePreviewWcRegistered(indicatorId));
    const paths = () =>
      Array.from(indicator.querySelectorAll('svg path'), (path) => path.getAttribute('d'));
    root.append(indicator);
    applyCompiledPreviewWcProps(root, rootId, { checked: true, indeterminate: false }, {});
    document.body.append(root);
    await Promise.resolve();
    expect(root.getAttribute('aria-checked')).toBe('true');
    expect(indicator.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(paths()).toEqual(['m20 6-11 11-5-5']);

    applyCompiledPreviewWcProps(root, rootId, { checked: true, indeterminate: true }, {});
    await Promise.resolve();
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    expect(paths()).toEqual(['M5 12h14']);

    applyCompiledPreviewWcProps(root, rootId, { checked: false, indeterminate: false }, {});
    await Promise.resolve();
    expect(root.getAttribute('aria-checked')).toBe('false');
    expect(paths()).toEqual([]);
  });

  it('Liquid Glass Checkbox 在同一声明图中向 Indicator 发布状态', async () => {
    const rootId = 'liquid-glass-checkbox-root';
    const indicatorId = 'liquid-glass-checkbox-indicator';
    await Promise.all([rootId, indicatorId].map(prepareCompiledPreviewWc));
    const root = document.createElement(ensurePreviewWcRegistered(rootId));
    const indicator = document.createElement(ensurePreviewWcRegistered(indicatorId));
    root.append(indicator);
    document.body.append(root);
    await Promise.resolve();
    expect(indicator).toHaveProperty('checked', false);
    applyCompiledPreviewWcProps(root, rootId, { checked: true }, {});
    await Promise.resolve();
    expect(indicator).toHaveProperty('checked', true);
    expect(root.getAttribute('aria-checked')).toBe('true');
  });

  it('仅连续的激活命令共享 Adapter，普通原型隔开命令，布局盒透明', () => {
    const wrap = (prototypeId: string, ...children: DemoNode[]): DemoNode => ({
      kind: 'proto',
      prototypeId,
      children,
    });
    const button = wrap('base-button');
    for (const id of ['base-dialog-trigger', 'base-drawer-trigger', 'base-select-trigger']) {
      expect(previewPrototypeIds(wrap(id, { kind: 'box', children: [button] }), 'wc')).toEqual(
        new Set([id, 'base-button'])
      );
      expect(previewPrototypeIds(wrap(id, wrap('base-tooltip-trigger', button)), 'wc')).toEqual(
        new Set([id, 'base-tooltip-trigger'])
      );
    }
    for (const id of ['base-tooltip-trigger', 'base-hover-card-trigger'])
      expect(previewPrototypeIds(wrap(id, button), 'wc')).toEqual(new Set([id]));
    const indicator = wrap('liquid-glass-checkbox-indicator');
    const item = 'liquid-glass-checkbox-group-item';
    expect(previewPrototypeIds(wrap(item, indicator), 'wc')).toEqual(
      new Set([item, 'liquid-glass-checkbox-indicator'])
    );
    expect(previewPrototypeIds(wrap('liquid-glass-checkbox-root', indicator), 'wc')).toEqual(
      new Set()
    );
    const shell = wrap('shadcn-input-shell');
    expect(previewPrototypeIds(shell, 'wc')).toEqual(new Set());
    expect(previewPrototypeIds(wrap('shadcn-command-input-wrapper', shell), 'wc')).toEqual(
      new Set(['shadcn-command-input-wrapper', 'shadcn-input-shell'])
    );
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
      'liquid-glass-input-root',
      'base-field-checkbox',
      'shadcn-command-input-wrapper',
      'base-dialog-close',
    ];
    const slot = (prototypeIds: string[]): DemoNode => ({
      kind: 'box',
      ref: 'actions',
      dynamicChildren: { prototypeIds },
    });
    const action = ['lucide-search-icon', 'shadcn-button'];
    expect(previewPrototypeIds(slot(action), 'wc')).toEqual(new Set());
    expect(previewPrototypeIds(slot([...action, 'base-toggle']), 'wc')).toEqual(
      new Set(['shadcn-button', 'base-toggle'])
    );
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
    expect(previewPrototypeIds(slot(['liquid-glass-toggle']), 'wc')).toEqual(new Set());
  });

  it('开放插槽只预取可能需要 Adapter 的源码，编辑器构造器按需准备', () => {
    const slot = (...prototypeIds: string[]): DemoNode => ({
      kind: 'box',
      ref: 'items',
      dynamicChildren: { prototypeIds },
    });
    const input = 'shadcn-input-root';
    expect(previewPrototypeIds(slot(input, 'lucide-file-icon'), 'wc')).toEqual(new Set());
    for (const ids of [
      [input, 'shadcn-input-shell-control'],
      ['shadcn-input-shell-control', input],
    ])
      expect(previewPrototypeIds(slot(...ids), 'wc')).toEqual(new Set(ids));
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
        expect(styleTokens(inner).includes('rounded-lg')).toBe(true);
        expect(styleTokens(inner).includes('border-0')).toBe(true);
        expect(styleTokens(opaque[1]).includes('bg-background')).toBe(true);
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
    expect(styleTokens(host).includes('bg-foreground/20')).toBe(false);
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
      expect(styleTokens(header).includes('gap-1')).toBe(true);
      api.setProps('scope', { styleProfile: 'vega' });
      await Promise.resolve();
      expect(styleTokens(header).includes('gap-2')).toBe(true);
      api.setProps('header', { styleProfile: 'rhea' });
      await Promise.resolve();
      expect(styleTokens(header).includes('gap-1.5')).toBe(true);
      api.removeProps!('header', ['styleProfile']);
      await Promise.resolve();
      expect(styleTokens(header).includes('gap-2')).toBe(true);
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
        expect(styleTokens(live).sort()).toEqual(styleTokens(ref).sort());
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
      expect(styleTokens(live).includes('test-layout')).toBe(true);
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
    expect(styleTokens(img).includes('border-black')).toBe(true);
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
