import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { BaseTabsRoot } from '../../generated/compiled/wc/base-tabs-root';
import { BaseTabsContent } from 'virtual:proto-ui/wc/base-tabs-content';
import { BaseTabsIndicator } from '../../generated/compiled/wc/base-tabs-indicator';
import { BrutalistTabsRoot } from '../../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTabsContent } from 'virtual:proto-ui/wc/brutalist-tabs-content';
import { DuostrapTabsRoot } from '../../generated/compiled/wc/duostrap-tabs-root';
import { DuostrapTabsContent } from 'virtual:proto-ui/wc/duostrap-tabs-content';
import { DuostrapTabsIndicator } from '../../generated/compiled/wc/duostrap-tabs-indicator';
import { LiquidGlassTabsRoot } from '../../generated/compiled/wc/liquid-glass-tabs-root';
import { LiquidGlassTabsList } from '../../generated/compiled/wc/liquid-glass-tabs-list';
import { LiquidGlassTabsContent } from 'virtual:proto-ui/wc/liquid-glass-tabs-content';
import { LiquidGlassTabsIndicator } from '../../generated/compiled/wc/liquid-glass-tabs-indicator';
import { loadDemo } from './demo-modules';
import { renderDemo } from './demo-renderer';
import { loadPrototype, loadPrototypes } from './prototype-modules';
import { getPrototype } from './registry';
import { assertDemoSpec, type DemoChild, type DemoSpec } from './demo-types';
import { PROJECTION_FAMILY_MANIFESTS, resolveProjectionRecipe } from './projection-families';
import { getCompiledPreviewWcCtor, previewPrototypeIds } from './wc-registry';

function prototypes(node: DemoChild): string[] {
  if (typeof node === 'string' || node.kind === 'text') return [];
  return [
    ...(node.kind === 'proto' ? [node.prototypeId] : []),
    ...(node.children ?? []).flatMap(prototypes),
  ];
}

// Tabs is published for base, shadcn, brutalist, duostrap, and
// liquid-glass. All declare initialRuntime="wc". base exposes a three-runtime
// selector (no vue2); bootstrap and liquid-glass expose a four-runtime selector
// (including vue2); shadcn also exposes the four-runtime selector; brutalist declares only initialRuntime.
// base/shadcn/bootstrap/liquid-glass use `tabs.mdx`; brutalist publishes at
// `components/tabs.mdx`. base has no manifest entry, so its id set is asserted
// exactly against the published atom roles; the other four are manifest-bound.
//
// `sidebarSlug` is null for the families the docs navigation does not link
// (duostrap, liquid-glass): a published page is not required to appear
// in the sidebar — the merged accordion registration test asserts no sidebar
// entry for any of its five published families either. Their MDX scope is still
// asserted, so the page and its demo wiring stay covered.
const TABS_FAMILIES = [
  {
    family: 'base',
    mdxPath: 'tabs.mdx',
    runtimes: ["runtimes={['wc', 'react', 'vue']}"],
    sidebarSlug: 'ui-libraries/base/tabs',
    manifestBound: false,
    expectedIds: [
      'base-tabs-content',
      'base-tabs-indicator',
      'base-tabs-list',
      'base-tabs-root',
      'base-tabs-trigger',
    ],
  },
  {
    family: 'shadcn',
    mdxPath: 'tabs.mdx',
    runtimes: ["runtimes={['wc', 'react', 'vue', 'vue2']}"],
    sidebarSlug: 'ui-libraries/shadcn/tabs',
    manifestBound: true,
    expectedIds: null,
  },
  {
    family: 'brutalist',
    mdxPath: 'components/tabs.mdx',
    runtimes: [],
    sidebarSlug: 'ui-libraries/brutalist/components/tabs',
    manifestBound: true,
    expectedIds: null,
  },
  {
    family: 'duostrap',
    mdxPath: 'tabs.mdx',
    runtimes: ["runtimes={['wc', 'react', 'vue', 'vue2']}"],
    sidebarSlug: null,
    manifestBound: true,
    expectedIds: null,
  },
  {
    family: 'liquid-glass',
    mdxPath: 'tabs.mdx',
    runtimes: ["runtimes={['wc', 'react', 'vue', 'vue2']}"],
    sidebarSlug: null,
    manifestBound: true,
    expectedIds: null,
  },
] as const;

describe('Tabs actual DemoSpec registration', () => {
  for (const [family, Root, Content, Indicator] of [
    ['base', BaseTabsRoot, BaseTabsContent, BaseTabsIndicator],
    ['brutalist', BrutalistTabsRoot, BrutalistTabsContent, null],
    ['duostrap', DuostrapTabsRoot, DuostrapTabsContent, DuostrapTabsIndicator],
    ['liquid-glass', LiquidGlassTabsRoot, LiquidGlassTabsContent, LiquidGlassTabsIndicator],
  ] as const) {
    it(`${family} shares selection and panel ownership across the compiled demo parts`, async () => {
      const demo: DemoSpec = await loadDemo(`demo-${family}-tabs`);
      const host = document.createElement('div');
      document.body.append(host);
      const view = await renderDemo({ runtime: 'wc', demo, host, automaticMaterialScene: false });
      try {
        const root = await vi.waitFor(() => {
          const owner = host.querySelector<InstanceType<typeof Root>>('[role=group]')!;
          expect(owner.querySelector('[role=tab]')?.getAttribute('aria-selected')).toBe('true');
          return owner;
        });
        expect(root).toBeInstanceOf(Root);
        const tabs = root.querySelectorAll<HTMLElement>('[role=tab]');
        expect(root.querySelector('[role=tablist]')).toBeInstanceOf(
          getCompiledPreviewWcCtor(`${family}-tabs-list`)!
        );
        expect(tabs[0]).toBeInstanceOf(getCompiledPreviewWcCtor(`${family}-tabs-trigger`)!);
        const indicator = root.querySelector<InstanceType<NonNullable<typeof Indicator>>>(
          `wc-${family}-tabs-indicator`
        );
        if (Indicator) expect(indicator).toBeInstanceOf(Indicator);
        const initial = root.value;
        tabs[1]!.click();
        await vi.waitFor(() => {
          expect(root.value).not.toBe(initial);
          expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
          // Inactive content detaches its view until its trigger is selected.
          const panel = root.querySelector<HTMLElement>('[role=tabpanel]:not([hidden])')!;
          const content = panel.closest<InstanceType<typeof Content>>(`wc-${family}-tabs-content`)!;
          expect(content).toBeInstanceOf(Content);
          expect(content.value).toBe(root.value);
          expect(tabs[1]!.getAttribute('aria-controls')).toBe(panel.id);
          expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1]!.id);
          if (indicator) {
            expect(indicator.value).toBe(root.value);
            expect(indicator.activeValue).toBe(root.activeValue);
            expect(indicator.orientation).toBe(root.orientation);
          }
        });
      } finally {
        await view.destroy();
        host.remove();
      }
    });
  }

  it('keeps a glass bar on the scene sink beside an independently compiled opaque group', async () => {
    const demo: DemoSpec = await loadDemo('demo-liquid-glass-tabs-prominence');
    await loadPrototypes([...previewPrototypeIds(demo.root, 'wc')]);
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({ runtime: 'wc', demo, host });
    try {
      const [glass, opaque] = await vi.waitFor(() => {
        const groups = host.querySelectorAll<HTMLElement>('[role=group]');
        expect(groups[0]?.querySelector('[role=tab]')?.getAttribute('aria-selected')).toBe('true');
        expect(groups[1]?.querySelector('[role=tab]')?.getAttribute('aria-selected')).toBe('true');
        return groups;
      });
      expect(glass).not.toBeInstanceOf(LiquidGlassTabsRoot);
      expect(glass!.querySelector('[role=tablist]')).not.toBeInstanceOf(LiquidGlassTabsList);
      expect(opaque).toBeInstanceOf(LiquidGlassTabsRoot);
      const list = opaque!.querySelector<LiquidGlassTabsList>('[role=tablist]')!;
      expect(list).toBeInstanceOf(LiquidGlassTabsList);
      expect(list.material).toBe('opaque');
      const indicator = opaque!.querySelector<LiquidGlassTabsIndicator>(
        'wc-liquid-glass-tabs-indicator'
      )!;
      expect(indicator).toBeInstanceOf(LiquidGlassTabsIndicator);
      const tabs = glass!.querySelectorAll<HTMLElement>('[role=tab]');
      tabs[1]!.click();
      await vi.waitFor(() => expect(tabs[1]!.getAttribute('aria-selected')).toBe('true'));
      const opaqueTabs = list.querySelectorAll<HTMLElement>('[role=tab]');
      expect(opaqueTabs[0]!.getAttribute('aria-selected')).toBe('true');
      expect(indicator.value).toBe('overview');
      opaqueTabs[2]!.click();
      await vi.waitFor(() => {
        expect(opaqueTabs[2]!.getAttribute('aria-selected')).toBe('true');
        expect(indicator.value).toBe('reports');
        expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
      });
    } finally {
      await view.destroy();
      host.remove();
    }
  });

  it('keeps a mixed Tabs anatomy on one Adapter even beside a compiled group', async () => {
    const example: DemoSpec = await loadDemo('demo-duostrap-tabs');
    if (example.root.kind !== 'proto') throw new Error('Expected a Tabs root');
    const demo: DemoSpec = {
      type: 'demo',
      root: {
        kind: 'box',
        children: [example.root, { ...example.root, prototypeId: 'brutalist-tabs-root' }],
      },
    };
    await loadPrototypes([...previewPrototypeIds(demo.root, 'wc')]);
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({ runtime: 'wc', demo, host });
    try {
      const [standalone, mixed] = await vi.waitFor(() => {
        const groups = host.querySelectorAll<HTMLElement>('[role=group]');
        expect(groups[1]?.querySelector('[role=tab]')?.getAttribute('aria-selected')).toBe('true');
        return groups;
      });
      expect(standalone).toBeInstanceOf(DuostrapTabsRoot);
      expect(mixed).not.toBeInstanceOf(BrutalistTabsRoot);
      const tabs = mixed!.querySelectorAll<HTMLElement>('[role=tab]');
      tabs[1]!.click();
      await vi.waitFor(() => expect(tabs[1]!.getAttribute('aria-selected')).toBe('true'));
      expect(standalone!.querySelector('[role=tab]')!.getAttribute('aria-selected')).toBe('true');
    } finally {
      await view.destroy();
      host.remove();
    }
  });

  for (const {
    family,
    mdxPath,
    runtimes,
    sidebarSlug,
    manifestBound,
    expectedIds,
  } of TABS_FAMILIES) {
    it(`${family} loads only real family tabs atoms`, async () => {
      const recipeId = `demo-${family}-tabs`;
      const demo = await loadDemo(recipeId);
      expect(() => assertDemoSpec(demo)).not.toThrow();
      const ids = [...new Set(prototypes(demo.root))].sort();
      if (manifestBound) {
        expect(resolveProjectionRecipe(recipeId)).toEqual({
          projectionFamilyId: family,
          familyId: 'tabs',
        });
        expect(
          [...PROJECTION_FAMILY_MANIFESTS[family].families.tabs.recipePrototypeIds].sort()
        ).toEqual(ids);
      } else {
        expect(ids).toEqual([...expectedIds].sort());
      }
      for (const id of ids) {
        await loadPrototype(id);
        expect(getPrototype(id)?.name).toBe(id);
      }
    }, 30000);

    for (const locale of ['en', 'zh-cn'] as const) {
      it(`${locale}/${family} exposes the tabs demo with its declared runtime`, () => {
        const source = readFileSync(
          `apps/www/src/content/docs/${locale}/ui-libraries/${family}/${mdxPath}`,
          'utf8'
        );
        expect(source).toContain(`demoId="demo-${family}-tabs"`);
        expect(source).toContain('initialRuntime="wc"');
        for (const runtime of runtimes) {
          expect(source).toContain(runtime);
        }
      });
    }

    if (sidebarSlug) {
      it(`lists ${family} tabs in the sidebar`, () => {
        const config = readFileSync('apps/www/astro.config.mjs', 'utf8');
        expect(config).toContain(`slug: '${sidebarSlug}'`);
      });
    }
  }

  const SHADCN_PRESET_DEMOS = [
    { id: 'demo-shadcn-tabs-preset-nova', styleProfile: 'nova' },
    { id: 'demo-shadcn-tabs-preset-rhea', styleProfile: 'rhea' },
    { id: 'demo-shadcn-tabs-preset-new-york-v4', styleProfile: 'new-york-v4' },
  ] as const;

  for (const { id, styleProfile } of SHADCN_PRESET_DEMOS) {
    it(`${id} loads only real shadcn tabs atoms with style scope`, async () => {
      const demo = await loadDemo(id);
      expect(() => assertDemoSpec(demo)).not.toThrow();
      const ids = [...new Set(prototypes(demo.root))].sort();
      expect(ids).toEqual([
        'shadcn-style-scope',
        'shadcn-tabs-content',
        'shadcn-tabs-indicator',
        'shadcn-tabs-list',
        'shadcn-tabs-root',
        'shadcn-tabs-trigger',
      ]);
      for (const atomId of ids) {
        await loadPrototype(atomId);
        expect(getPrototype(atomId)?.name).toBe(atomId);
      }
    }, 30000);

    for (const locale of ['en', 'zh-cn'] as const) {
      it(`${locale}/shadcn exposes ${id} with declared runtime`, () => {
        const source = readFileSync(
          `apps/www/src/content/docs/${locale}/ui-libraries/shadcn/tabs.mdx`,
          'utf8'
        );
        expect(source).toContain(`demoId="${id}"`);
        expect(source).toContain('initialRuntime="wc"');
        expect(source).toContain("runtimes={['wc', 'react', 'vue', 'vue2']}");
      });
    }
  }
});
