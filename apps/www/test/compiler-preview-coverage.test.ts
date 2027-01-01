import { missingSources, missingCatalogOnly } from './compiler-preview-gaps';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createHomepageShowcase } from '../src/components/Homepage/homepage-showcase';
import { createSiteSearchComposition } from '../src/components/site-search-composition';
import { createSiteSearchSession } from '../src/components/site-search-session';
import { surfacePrototypeId, transitionPrototypeId } from '../src/components/surface-recipes';
import { getAvailableDemos, loadDemo } from '../src/components/PrototypePreviewer/demo-modules';
import { getAvailablePrototypes } from '../src/components/PrototypePreviewer/prototype-modules';
import {
  collectPrototypeIds,
  type DemoChild,
} from '../src/components/PrototypePreviewer/demo-types';
import { createProjectionComposition } from '../src/components/PrototypePreviewer/projection-composition';
import {
  PROJECTION_FAMILY_MANIFESTS,
  type ProjectionFamilyId,
  type ProjectionComponentId,
} from '../src/components/PrototypePreviewer/projection-families';
import {
  groupedTriggerIds,
  planCompiledHosts,
} from '../src/components/PrototypePreviewer/renderers/compiled-framework';
import {
  isCompiledPreviewWc,
  planPreviewWc,
} from '../src/components/PrototypePreviewer/wc-registry';
import { compilerPreviewWc } from '../src/generated/compiled/wc/compiler-registry.generated';
import { hosts, mixed } from './compiler-preview-registries';

const ordered = (ids: Iterable<string>) => [...new Set(ids)].sort();
const nodes = (ids: readonly string[]): DemoChild => ({
  kind: 'box',
  children: ids.map((prototypeId) => ({ kind: 'proto', prototypeId })),
});

async function consumers() {
  const trees = new Map<string, DemoChild>();
  const demos = new Set(getAvailableDemos().sort());
  for (const id of demos) trees.set(id, (await loadDemo(id)).root);
  const embedded: Record<string, string[]> = {};
  const pages: Record<string, string[]> = {};
  for (const file of globSync('apps/www/src/content/**/*.mdx').sort()) {
    const text = readFileSync(file, 'utf8');
    for (const [, name] of text.matchAll(/<(HomeDemoPreviewer|DemoMatrix)\b/g))
      (embedded[file] ??= []).push(name!);
    for (const [tag] of text.matchAll(/<PrototypePreviewer\b[^>]*>/g)) {
      const match = /\b(demoId|prototypeId)\s*=\s*["\x27]([^"\x27]+)["\x27]/.exec(tag);
      if (!match) throw new Error(`Unresolved preview in ${file}: ${tag}`);
      const [, kind, id] = match;
      if (kind === 'prototypeId') trees.set(`prototype/${id}`, nodes([id!]));
      if (kind === 'demoId' && !demos.has(id!)) throw new Error(`Unknown preview ${id} in ${file}`);
      (pages[file] ??= []).push(id!);
    }
  }
  // 直接装配的入口只检查依赖闭包，避免把并列 ID 当作实际的父子组合。
  const dependencies = new Map<string, DemoChild>();
  for (const file of globSync('apps/www/src/pages/**/*.astro').sort()) {
    const ids = Array.from(
      readFileSync(file, 'utf8').matchAll(/\bprototypeId:\s*['"]([^'"]+)['"]/g),
      (m) => m[1]!
    );
    if (ids.length) dependencies.set(file, nodes(ids));
  }
  const control = <T extends string>(value: T) => ({
    label: value,
    options: [{ value, label: value }],
    onValueChange() {},
  });
  const toolbar = new Map<string, DemoChild>();
  for (const manifest of Object.values(PROJECTION_FAMILY_MANIFESTS)) {
    const family = manifest.projectionFamilyId as ProjectionFamilyId;
    for (const [name, recipe] of Object.entries(manifest.families)) {
      const componentId = name as ProjectionComponentId;
      const root = trees.get(recipe.recipeId);
      if (!root) throw new Error(`Unknown projection ${recipe.recipeId}`);
      const ids = new Set<string>();
      collectPrototypeIds(root, ids);
      expect(ordered(ids), recipe.recipeId).toEqual(ordered(recipe.recipePrototypeIds));
      const childDemo = await loadDemo(recipe.recipeId);
      for (const presentation of ['tabs', 'select'] as const) {
        const key = `projection/${family}/${componentId}/${presentation}`;
        trees.set(
          key,
          createProjectionComposition({
            ownerId: key,
            generation: 1,
            projectionFamilyId: family,
            componentId,
            runtimeId: 'wc',
            childDemo,
            controls: {
              runtime: { ...control('wc'), ...(presentation === 'tabs' ? { presentation } : {}) },
              family: control(family),
              component: control(componentId),
            },
          }).demo.root
        );
      }
    }
    dependencies.set(`canvas/${family}`, nodes([surfacePrototypeId(family)]));
    dependencies.set(`typography/${family}`, nodes([`${family}-text-root`]));
    toolbar.set(
      `runtime-tabs/${family}`,
      nodes(['root', 'list', 'trigger', 'content'].map((part) => `${family}-tabs-${part}`))
    );
    toolbar.set(
      `loading/${family}`,
      nodes([surfacePrototypeId(family), `${family}-text-root`, `${family}-button`])
    );
    dependencies.set(
      `copy/${family}`,
      nodes([
        `${family}-button`,
        'base-live-region-root',
        ...['copy', 'loader-circle', 'check', 'circle-alert'].map((icon) => `lucide-${icon}-icon`),
      ])
    );
    if (family === 'liquid-glass') continue;
    dependencies.set(
      `header/${family}`,
      nodes([surfacePrototypeId(family), transitionPrototypeId(family)])
    );
    dependencies.set(
      `contents/${family}`,
      nodes([
        `${family}-button`,
        'lucide-list-icon',
        ...['root', 'trigger', 'content', 'title'].map((part) => `${family}-popover-${part}`),
      ])
    );
    for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const)
      for (const locale of ['en', 'zh-cn'])
        trees.set(
          `homepage/${family}/${runtime}/${locale}`,
          createHomepageShowcase(family, runtime, locale, () => true).demo.root
        );
    const session = createSiteSearchSession({
      origin: 'https://docs.test',
      navigate() {},
      async load() {
        throw Error('unexpected search');
      },
    });
    trees.set(
      `search/${family}`,
      createSiteSearchComposition({
        family,
        shadcnStyle: 'rhea',
        session,
        isCurrent: () => true,
        onFailure(error) {
          throw error;
        },
        takeFocusRestore: () => null,
        focusEpoch: () => 0,
        copy: {
          title: '',
          description: '',
          placeholder: '',
          hint: '',
          loading: '',
          empty: '',
          error: '',
          retry: '',
          more: '',
          close: '',
          count: String,
        },
      }).demo.root
    );
  }
  toolbar.set(
    'code-scroll',
    nodes(['root', 'viewport', 'scrollbar', 'thumb'].map((part) => `shadcn-scroll-area-${part}`))
  );
  return { trees, toolbar, dependencies, pages, embedded, demos };
}

function dynamicIds(node: DemoChild, out = new Set<string>()) {
  if (typeof node !== 'string' && node.kind !== 'text') {
    if (node.kind === 'box') for (const id of node.dynamicChildren?.prototypeIds ?? []) out.add(id);
    for (const child of node.children ?? []) dynamicIds(child, out);
  }
  return out;
}

it('keeps the authored Glass Select on existing framework Adapters until their complete tree is admitted', async () => {
  const { root } = await loadDemo('demo-liquid-glass-select');
  const ids = new Set<string>();
  collectPrototypeIds(root, ids);
  const parts = [...ids].filter((id) => id.startsWith('liquid-glass-select-'));
  expect(parts).toContain('liquid-glass-select-root');
  expect(parts).toContain('liquid-glass-select-item');
  const wc = planPreviewWc(root, false);
  expect(parts.filter((id) => !wc.deferred.has(id) || wc.ids.has(id))).toEqual([]);
  for (const host of ['react', 'vue', 'vue2'] as const) {
    const plan = await planCompiledHosts(host, [...ids], root);
    expect(
      parts.filter((id) => !plan.adapterIds.has(id)),
      host
    ).toEqual([]);
  }
});

it('递归核对全站配方、投影、嵌套外壳、工具栏和动态子项的四宿主覆盖', async () => {
  const { trees, toolbar, dependencies, pages, embedded, demos } = await consumers();
  const catalog = getAvailablePrototypes();
  const demoIds = new Set<string>();
  for (const d of demos) collectPrototypeIds(trees.get(d)!, demoIds);
  const report: Record<string, unknown> = {};
  const wcTriggers = new Map<string, { trigger: boolean }>(
    Object.entries(compilerPreviewWc)
      .filter(([id]) => isCompiledPreviewWc(id))
      .map(([id, entry]) => [id, { trigger: 'trigger' in entry && entry.trigger === true }])
  );
  const regressions: Record<
    string,
    { added: string[]; resolved: string[]; unexpectedRefusals: string[]; catalogChanges: string[] }
  > = {};
  const expectedCatalog = new Set(missingCatalogOnly);
  for (const host of ['wc', 'react', 'vue', 'vue2'] as const) {
    // Four inputs are new on WC only; framework gaps remain real.
    const wcProgress = new Set(
      ['root', 'trigger', 'content', 'item'].map((p) => 'liquid-glass-select-' + p)
    );
    const expected = new Set(missingSources.filter((id) => host !== 'wc' || !wcProgress.has(id)));
    const has = (id: string) =>
      host === 'wc'
        ? Object.hasOwn(compilerPreviewWc, id) || isCompiledPreviewWc(id)
        : hosts[host].has(id);
    const all = new Set<string>();
    const rows: Record<string, unknown> = {};
    const refused = new Set<string>();
    const reasons = new Map<string, Set<string>>();
    for (const [key, root] of [...trees, ...dependencies, ...(host === 'wc' ? toolbar : [])]) {
      const ids = new Set<string>();
      collectPrototypeIds(root, ids);
      if (!trees.has(key)) {
        for (const id of ids) all.add(id);
        const missing = ordered([...ids].filter((id) => !has(id)));
        rows[key] = {
          ids: ordered(ids),
          scope: 'dependencies',
          gaps: missing.length ? { 'no-compiled-host': missing } : {},
        };
        continue;
      }
      const dynamic = dynamicIds(root);
      const grouped = groupedTriggerIds(root, host === 'wc' ? wcTriggers : mixed[host]);
      const active = host === 'wc' ? planPreviewWc(root, true).ids : undefined;
      const opaque = host === 'wc' ? planPreviewWc(root, false).ids : undefined;
      const material =
        host === 'wc' ? undefined : await planCompiledHosts(host, [...ids], root, true);
      const plain =
        host === 'wc' ? undefined : await planCompiledHosts(host, [...ids], root, false);
      const gaps: Record<string, string[]> = {};
      for (const id of ids) {
        all.add(id);
        const add = (reason: string) => {
          (gaps[reason] ??= []).push(id);
          if (!reasons.has(reason)) reasons.set(reason, new Set());
          reasons.get(reason)!.add(id);
        };
        if (!has(id)) {
          add('no-compiled-host');
          continue;
        }
        if (host === 'wc' ? !active!.has(id) : material!.isCompiled(id)) continue;
        if (host === 'wc' ? !isCompiledPreviewWc(id) : !mixed[host].has(id)) {
          add('compiler-only');
          continue;
        }
        // A Field-select trigger is owned by its Field Adapter. Its surrounding
        // Select must not split declarations across two runtimes. Scope this
        // exception to that actual composition, never to ordinary Select pages.
        if (
          host === 'wc' &&
          ids.has('liquid-glass-field-select-trigger') &&
          id.startsWith('liquid-glass-select-')
        ) {
          add('adapter-field-select');
          continue;
        }
        refused.add(id);
        if (dynamic.has(id)) add('dynamic-slot');
        else if (grouped.has(id)) add('grouped-trigger');
        else if (host === 'wc' ? !opaque!.has(id) : plain!.isCompiled(id)) add('material-scene');
        else add(host === 'wc' ? 'wc-composition' : 'framework-composition');
      }
      rows[key] = { ids: ordered(ids), scope: 'mixed', gaps };
    }
    const missing = ordered([...all].filter((id) => !has(id)));
    const catalogOnly = ordered(catalog.filter((id) => !all.has(id)));
    const knownRefusals = new Set([
      'brutalist-button',
      'duostrap-button',
      'liquid-glass-input-root',
      ...(host === 'wc'
        ? [
            'base-checkbox-indicator',
            'brutalist-checkbox-indicator',
            'liquid-glass-button',
            'liquid-glass-surface-root',
            'liquid-glass-toggle',
            ...['content', 'indicator', 'list', 'root', 'trigger'].map(
              (part) => `liquid-glass-tabs-${part}`
            ),
            'shadcn-button',
            'shadcn-card-root',
            'shadcn-checkbox-indicator',
            'shadcn-input-shell',
            'shadcn-style-scope',
          ]
        : []),
    ]);
    const added = missing.filter((id) => !expected.has(id));
    const resolved = ordered([...expected].filter((id) => !all.has(id) || has(id)));
    const unexpectedRefusals = ordered([...refused].filter((id) => !knownRefusals.has(id)));
    const catalogOnlyMissing = catalogOnly.filter((id) => !has(id));
    const absentCatalog = new Set(catalogOnlyMissing);
    const catalogChanges = ordered([
      ...catalogOnlyMissing.filter((id) => !expectedCatalog.has(id)),
      ...missingCatalogOnly.filter((id) => !absentCatalog.has(id)),
    ]);
    if (added.length || resolved.length || unexpectedRefusals.length || catalogChanges.length)
      regressions[host] = { added, resolved, unexpectedRefusals, catalogChanges };
    const counts = Object.fromEntries([...reasons].map(([key, set]) => [key, set.size]));
    counts['no-compiled-host'] = missing.length;
    report[host] = {
      consumed: all.size,
      missing,
      refused: ordered(refused),
      catalogOnly,
      catalogOnlyMissing,
      counts,
      rows,
    };
    console.log(host, all.size, missing.length, refused.size, catalogOnly.length, counts);
  }
  const file = process.env.PUI_PREVIEW_COVERAGE;
  if (file)
    writeFileSync(
      file,
      JSON.stringify(
        { pages, embedded, demos: demos.size, demoIds: ordered(demoIds), report },
        null,
        2
      )
    );
  expect(regressions).toEqual({});
  expect(Object.keys(pages).length).toBeGreaterThan(0);
}, 180000);
