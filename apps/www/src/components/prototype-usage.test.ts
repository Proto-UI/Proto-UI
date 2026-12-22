import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addComponentToConfig,
  createDefaultConfig,
  resolveConfigPaths,
} from '../../../../packages/cli/src/config/project-config';
import { getAdapter, normalizeHost } from '../../../../packages/cli/src/registry/adapters';
import { getComponentEntry } from '../../../../packages/cli/src/registry/components';
import {
  renderHostIndex,
  writeGeneratedIndexes,
} from '../../../../packages/cli/src/services/codegen';
import { getConcept } from '../data/concepts';
import { PREFERRED_ADAPTER_EVENT } from './adapter-preference';
import { initCodeExamples } from './code-example-client';
import type { CodeExampleProps } from './code-example-types';
import { buildPrototypeUsage } from './prototype-usage-model';
import {
  baseButtonPrototypeUsage,
  brutalistButtonPrototypeUsage,
  shadcnButtonPrototypeUsage,
} from '../content/docs/demo_components/button/buttonPrototypeUsage';

vi.mock('./code-example-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./code-example-tabs')>()),
  enhanceCodeExampleTabs: vi.fn(() => ({ select() {}, destroy() {} })),
}));

vi.mock('./code-example-tree', () => ({
  enhanceCodeExampleTree: vi.fn(() => ({ select() {}, destroy() {} })),
}));

const HOSTS = ['wc', 'react', 'vue', 'vue2'] as const;
const definitions = [
  ['shadcn', shadcnButtonPrototypeUsage],
  ['base', baseButtonPrototypeUsage],
  ['brutalist', brutalistButtonPrototypeUsage],
] as const;

const cleanupDirs: string[] = [];
afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  for (const dir of cleanupDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('prototype Usage mapping model (backed by real CLI output and proto.ts source)', () => {
  it.each(definitions)(
    '%s maps one identical proto.ts source to four real target facades and app files',
    (name, def) => {
      expect(def.cliVersion).toBe('0.3.0');
      const diskSource = readFileSync(path.join(process.cwd(), def.prototypeSourcePath), 'utf8');
      expect(def.prototypeCode).toBe(diskSource);
      expect(def.prototypeCode).toContain('export default');

      for (const locale of ['zh-cn', 'en'] as const) {
        const built = buildPrototypeUsage(def, locale);
        expect(built.layout).toBe('browser');
        const commands = new Set<string>();

        for (const host of HOSTS) {
          const files = built.files[host] ?? [];
          const names = files.map((file) => file.name);
          expect(new Set(names).size).toBe(names.length);
          expect(names).toContain(def.prototypeFileName);
          const facadeName = `proto-ui/components/${host}/index.ts`;
          expect(names).toContain(facadeName);

          // The exact source file is shared verbatim across every target tab.
          const sourceFile = files.find((file) => file.name === def.prototypeFileName)!;
          expect(sourceFile.code).toBe(def.prototypeCode);

          // Every displayed file explains its role, in the page locale.
          for (const file of files) {
            expect(file.hint?.trim()).toBeTruthy();
            expect(/[\u4e00-\u9fff]/.test(file.hint!)).toBe(locale === 'zh-cn');
          }

          // Facade text comes from the real CLI codegen, not a hand-invented snippet.
          expect(built.commands[host]?.code).toBe(
            `npx @proto.ui/cli@0.3.0 add ${host} ${def.cliComponent}`
          );
          commands.add(built.commands[host]!.code);

          const mapping = built.mappings[host]!;
          expect(mapping.steps.map((step) => step.label).length).toBe(4);
          const fileSteps = mapping.steps.filter((step) => step.fileName);
          expect(fileSteps.map((step) => step.fileName)).toEqual([
            def.prototypeFileName,
            facadeName,
            files[0]!.name,
          ]);
          for (const step of fileSteps) expect(names).toContain(step.fileName);
          expect(mapping.summary).toContain(def.packageImport);
          expect(mapping.summary).toContain(def.prototypeExport);
          expect(mapping.summary).toContain(facadeName);
          for (const term of mapping.concepts ?? []) expect(getConcept(term.slug)).toBeDefined();
          expect(mapping.sourceHref).toContain(def.prototypeSourcePath);
          expect(built.guidance[host]?.trim()).toBeTruthy();
        }

        // A reader choosing between targets gets a distinct command per target.
        expect(commands.size).toBe(4);

        // Unsupported compile targets are explicit WIP entries with zero invented code or CLI commands.
        for (const id of ['gpui', 'qt', 'flutter']) {
          const pending = built.pendingHosts.find((entry) => entry.id === id);
          expect(pending?.message).toBeTruthy();
          expect(id in built.files).toBe(false);
          expect(id in built.commands).toBe(false);
          expect(id in built.mappings).toBe(false);
        }
      }

      expect(buildPrototypeUsage(def, 'zh-cn')).toEqual(buildPrototypeUsage(def, 'zh-cn'));
      expect(def.packageImport).toContain(name);
    }
  );

  it.each(definitions)(
    '%s: documented add commands generate the exact displayed facade on disk',
    async (_name, def) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'pui-usage-cli-'));
      cleanupDirs.push(dir);
      writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'probe', version: '1.0.0' })
      );
      writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
      // Host admission in `proto-ui add` resolves through normalizeHost before touching files.
      for (const id of ['gpui', 'qt', 'flutter']) expect(normalizeHost(id)).toBeNull();
      const entry = getComponentEntry(def.cliComponent);
      expect(entry).toBeTruthy();
      expect(entry?.sourceOnly).not.toBe(true);

      let config = createDefaultConfig();
      config.styles.preset = def.stylePreset ?? 'shadcn';
      for (const host of HOSTS) {
        expect(normalizeHost(host)).toBe(host);
        config = addComponentToConfig(
          config,
          host,
          def.cliComponent,
          getAdapter(host)!.packageName
        );
      }
      const paths = resolveConfigPaths(dir);
      await writeGeneratedIndexes(paths, config, 'ts');

      for (const host of HOSTS) {
        const onDisk = readFileSync(
          path.join(dir, 'proto-ui', 'components', host, 'index.ts'),
          'utf8'
        );
        expect(onDisk).toBe(renderHostIndex(host, [def.cliComponent], 'ts'));
        const built = buildPrototypeUsage(def, 'zh-cn');
        const facadeFile = (built.files[host] ?? []).find((file) =>
          file.name.startsWith(`proto-ui/components/${host}/`)
        )!;
        expect(facadeFile.code).toBe(onDisk);

        // App snippets import the facade path that CLI actually wrote for this host.
        const appSources = (built.files[host] ?? [])
          .filter((file) => file.name !== facadeFile.name && file.name !== def.prototypeFileName)
          .map((file) => file.code)
          .join('\n');
        expect(appSources).toContain(`../proto-ui/components/${host}`);
      }
    }
  );
});

// Render DOM with the same data hooks emitted by CodeExample.astro, CodeFileBrowser.astro and CodePanel.astro.
const esc = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function usageMarkup(usage: CodeExampleProps['usage'], idPrefix = 'u'): string {
  const built = buildPrototypeUsage(usage!, 'zh-cn');
  const hosts = [...HOSTS, 'gpui'] as const;
  const labelFor: Record<string, string> = {
    wc: 'Web Components',
    react: 'React',
    vue: 'Vue',
    vue2: 'Vue 2',
    gpui: 'GPUI',
  };
  const panelId = (h: string) => `${idPrefix}-${h}-panel`;
  const filePanelId = (h: string, i: number) => `${idPrefix}-${h}-file-${i}`;
  return `
  <section data-code-example data-initial-host="wc" aria-label="usage">
    <div class="code-example__strip">
      <nav data-code-host-tabs aria-label="Host">
        ${hosts
          .map((h, i) => {
            const active = h === 'wc';
            const wip = h === 'gpui';
            return `<a id="${idPrefix}-host-tab-${i}" href="#${panelId(h)}" role="tab" data-code-host-tab data-code-host="${h}" aria-controls="${panelId(h)}" aria-selected="${active}" tabindex="${active ? 0 : -1}">${labelFor[h]}${wip ? `<span data-code-host-status> · 开发中</span>` : ''}</a>`;
          })
          .join('')}
      </nav>
    </div>
    ${hosts
      .map((h) => {
        const active = h === 'wc';
        if (h === 'gpui') {
          const wip = built.pendingHosts.find((p) => p.id === 'gpui')!;
          return `<section id="${panelId(h)}" data-code-host-panel data-code-host="${h}" role="tabpanel" aria-labelledby="${idPrefix}-host-tab-4" hidden>
            <div data-code-example-wip><strong>WIP · GPUI</strong><p>${esc(wip.message)}</p></div>
          </section>`;
        }
        const files = built.files[h]!;
        const mapping = built.mappings[h]!;
        return `<section id="${panelId(h)}" class="code-example__host-panel" data-code-host-panel data-code-host="${h}" role="tabpanel" aria-labelledby="${idPrefix}-host-tab-${hosts.indexOf(h)}" ${active ? '' : 'hidden'}>
          <div class="code-example__usage-label">${esc(built.labels.usage)}</div>
          <section class="code-example__mapping" data-code-example-mapping data-mapping-host="${h}" aria-label="${esc(`${built.labels.mapping}: ${mapping.title}`)}">
            <p class="code-example__mapping-title">${esc(mapping.title)}</p>
            <ol class="code-example__mapping-steps">
              ${mapping.steps
                .map((step, i) => {
                  const idx = files.findIndex((f) => f.name === step.fileName);
                  const inner = `<span class="code-example__mapping-step-label">${esc(step.label)}</span><code>${esc(step.value)}</code>`;
                  return `<li data-code-mapping-step="${i}">${step.fileName ? `<a class="code-example__mapping-link" href="#${filePanelId(h, idx)}" aria-controls="${filePanelId(h, idx)}" data-code-mapping-jump="${step.fileName}">${inner}</a>` : `<div class="code-example__mapping-static">${inner}</div>`}</li>`;
                })
                .join('')}
            </ol>
            <p data-code-mapping-summary>${esc(mapping.summary)}</p>
            <div data-code-mapping-concepts>${(mapping.concepts ?? [])
              .map((t) => `<proto-concept slug="${t.slug}">${esc(t.label)}</proto-concept>`)
              .join('')}</div>
          </section>
          <p data-code-example-guidance>${esc(built.guidance[h]!)}</p>
          <div class="code-file-browser">
            <aside data-code-files><div data-code-tree-scroll><nav data-code-file-tabs data-empty-directory-label="empty" aria-label="相关文件">
              <span data-code-directory-path="src">src/</span>
              ${files
                .map(
                  (file, i) =>
                    `<a id="${idPrefix}-${h}-file-tab-${i}" href="#${filePanelId(h, i)}" data-code-file-tab data-code-file-index="${i}" data-code-file-path="${file.name}" aria-controls="${filePanelId(h, i)}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(file.name)}</a>`
                )
                .join('')}
            </nav></div></aside>
            <div data-code-file-source>
              ${files
                .map(
                  (file, i) =>
                    `<figure id="${filePanelId(h, i)}" role="region" data-code-file-panel data-code-file-index="${i}" data-code-shell data-code-collapsible="false" data-code-expanded="true" aria-labelledby="${idPrefix}-${h}-file-tab-${i}" ${i === 0 ? '' : 'hidden'}>
                      <figcaption data-code-file-header>${esc(file.name)}</figcaption>
                      <p data-code-panel-hint>${esc(file.hint ?? '')}</p>
                      <div data-code-inner data-code-expanded="true"><div data-code-content><pre><code>${esc(file.code)}</code></pre></div></div>
                    </figure>`
                )
                .join('')}
            </div>
          </div>
        </section>`;
      })
      .join('')}
  </section>`;
}

function visiblePanels(root: ParentNode, selector: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hidden);
}

function selectedFileName(root: HTMLElement, host: string): string | undefined {
  return root.querySelector<HTMLElement>(
    `[data-code-host-panel][data-code-host="${host}"] [data-code-file-tab][aria-selected="true"]`
  )?.dataset.codeFilePath;
}
function selectedHost(root: HTMLElement): string | undefined {
  return root.querySelector<HTMLElement>('[data-code-host-tab][aria-selected="true"]')?.dataset
    .codeHost;
}

describe('CodeExample consumer-visible source-to-target mapping and selection', () => {
  it('lets a reader pick targets, jump from the mapping chain to files, and read matching hints', () => {
    document.body.innerHTML = usageMarkup(shadcnButtonPrototypeUsage);
    const root = document.querySelector<HTMLElement>('[data-code-example]')!;
    initCodeExamples(document);

    // Initially WC is shown with its mapping chain and app entry file; React is hidden.
    expect(visiblePanels(root, '[data-code-host-panel]').map((p) => p.dataset.codeHost)).toEqual([
      'wc',
    ]);
    const initialMapping = root.querySelector<HTMLElement>(
      '[data-code-host-panel]:not([hidden]) [data-code-example-mapping]'
    )!;
    expect(initialMapping.dataset.mappingHost).toBe('wc');

    const hostTab = (host: string) =>
      root.querySelector<HTMLElement>(`[data-code-host-tab][data-code-host="${host}"]`)!;

    // Switch to React via keyboard ArrowRight from wc? Host tab order is wc, react, vue, vue2, gpui.
    hostTab('wc').focus();
    hostTab('wc').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    );
    expect(hostTab('react').getAttribute('aria-selected')).toBe('true');
    const reactPanel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="react"]'
    )!;
    expect(reactPanel.hidden).toBe(false);
    expect(reactPanel.querySelector('[data-code-mapping-summary]')!.textContent).toContain(
      'proto-ui/components/react/index.ts'
    );
    expect(reactPanel.querySelector('[data-code-mapping-summary]')!.textContent).toContain(
      '@proto.ui/adapter-react'
    );

    // Default file shows app usage and marks the app step current in the mapping chain.
    const currentLink = () =>
      reactPanel.querySelector<HTMLElement>('[data-code-mapping-jump][aria-current="true"]');
    expect(currentLink()?.dataset.codeMappingJump).toBe('src/App.tsx');

    // Click the prototype source step in the mapping chain -> source tab and its hint become visible.
    const sourceJump = reactPanel.querySelector<HTMLAnchorElement>(
      '[data-code-mapping-jump="button.proto.ts"]'
    )!;
    const clickResult = sourceJump.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(clickResult).toBe(false); // preventDefault: client owns selection
    expect(selectedFileName(root, 'react')).toBe('button.proto.ts');
    expect(currentLink()).toBe(sourceJump);
    expect(sourceJump.dataset.mappingCurrent).toBe('true');
    expect(visiblePanels(reactPanel, '[data-code-file-panel]').length).toBe(1);
    const sourcePanel = visiblePanels(reactPanel, '[data-code-file-panel]')[0]!;
    expect(
      sourcePanel.querySelector('[data-code-file-title], [data-code-file-header]')!.textContent
    ).toContain('button.proto.ts');
    expect(sourcePanel.querySelector<HTMLElement>('[data-code-panel-hint]')!.hidden).toBe(false);
    expect(sourcePanel.querySelector('[data-code-panel-hint]')!.textContent).toContain(
      'packages/prototypes/shadcn/src/button/button.proto.ts'
    );
    expect(sourcePanel.querySelector('pre')!.textContent).toContain('definePrototype');
    // Focus moves to the now-selected native file tab for keyboard continuation.
    expect(document.activeElement).toBe(
      reactPanel.querySelector('[data-code-file-tab][data-code-file-path="button.proto.ts"]')
    );

    // Click facade jump -> real generated facade content and facade hint appear.
    reactPanel
      .querySelector<HTMLAnchorElement>(
        '[data-code-mapping-jump="proto-ui/components/react/index.ts"]'
      )!
      .click();
    expect(selectedFileName(root, 'react')).toBe('proto-ui/components/react/index.ts');
    const facadePanel = visiblePanels(reactPanel, '[data-code-file-panel]')[0]!;
    expect(facadePanel.querySelector('pre')!.textContent).toContain('createReactAdapter');
    expect(facadePanel.querySelector('pre')!.textContent).toContain('adapt(shadcnButton)');
    expect(facadePanel.querySelector('[data-code-panel-hint]')!.textContent).toContain('CLI');
    expect(currentLink()?.dataset.codeMappingJump).toBe('proto-ui/components/react/index.ts');

    // Clicking a file tab directly also updates which mapping step is marked current.
    reactPanel
      .querySelector<HTMLAnchorElement>('[data-code-file-tab][data-code-file-path="src/App.tsx"]')!
      .click();
    expect(selectedFileName(root, 'react')).toBe('src/App.tsx');
    expect(currentLink()?.dataset.codeMappingJump).toBe('src/App.tsx');

    // Per-host file memory survives switching away and back; each host keeps its own mapping chain.
    hostTab('vue2').click();
    const vue2Panel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="vue2"]'
    )!;
    expect(vue2Panel.hidden).toBe(false);
    expect(
      vue2Panel.querySelector('[data-code-example-mapping]')!.getAttribute('data-mapping-host')
    ).toBe('vue2');
    expect(vue2Panel.querySelector('[data-code-mapping-summary]')!.textContent).toContain(
      'proto-ui/components/vue2/index.ts'
    );
    vue2Panel
      .querySelector<HTMLAnchorElement>('[data-code-mapping-jump="button.proto.ts"]')!
      .click();
    expect(selectedFileName(root, 'vue2')).toBe('button.proto.ts');
    hostTab('react').click();
    expect(selectedFileName(root, 'react')).toBe('src/App.tsx');
    hostTab('vue2').click();
    expect(selectedFileName(root, 'vue2')).toBe('button.proto.ts');

    // WIP GPUI target stays honest: selectable explanation, no fabricated mapping, code, or file tabs.
    hostTab('gpui').click();
    const gpuiPanel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="gpui"]'
    )!;
    expect(gpuiPanel.hidden).toBe(false);
    expect(gpuiPanel.querySelector('[data-code-example-wip]')).not.toBeNull();
    expect(
      gpuiPanel.querySelectorAll('[data-code-file-panel], [data-code-mapping-jump], pre').length
    ).toBe(0);

    // Keyboard navigation inside a nested file tablist never leaves its host or mapping chain.
    hostTab('react').click();
    const reactFileTabs = [...reactPanel.querySelectorAll<HTMLElement>('[data-code-file-tab]')];
    reactFileTabs[0]!.focus();
    reactFileTabs[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );
    expect(document.activeElement).toBe(reactFileTabs[1]);
    expect(selectedFileName(root, 'react')).toBe('proto-ui/components/react/index.ts');
    expect(selectedHost(root)).toBe('react');
    expect(currentLink()).toBe(
      reactPanel.querySelector('[data-code-mapping-jump="proto-ui/components/react/index.ts"]')
    );
  });

  it('follows global adapter preference until local override and cleans up listeners on teardown', () => {
    document.body.innerHTML = usageMarkup(baseButtonPrototypeUsage, 'a');
    const root = document.querySelector<HTMLElement>('[data-code-example]')!;
    initCodeExamples(document);
    const selectedHost = () =>
      root.querySelector<HTMLElement>('[data-code-host-tab][aria-selected="true"]')?.dataset
        .codeHost;

    document.dispatchEvent(
      new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'vue' } })
    );
    expect(selectedHost()).toBe('vue');
    const vuePanel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="vue"]'
    )!;
    expect(vuePanel.hidden).toBe(false);
    expect(
      vuePanel.querySelector('[data-code-example-mapping]')!.getAttribute('data-mapping-host')
    ).toBe('vue');

    vuePanel
      .querySelector<HTMLAnchorElement>('[data-code-mapping-jump="button.proto.ts"]')!
      .click();
    expect(selectedFileName(root, 'vue')).toBe('button.proto.ts');

    // Local tab click opts out of later global switches (existing CodeExample contract).
    root.querySelector<HTMLElement>('[data-code-host-tab][data-code-host="react"]')!.click();
    document.dispatchEvent(new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'wc' } }));
    expect(selectedHost()).toBe('react');

    // Teardown releases jump and tab listeners.
    const reactFileBeforeTeardown = selectedFileName(root, 'react');
    document.dispatchEvent(new Event('astro:before-swap'));
    root
      .querySelector<HTMLAnchorElement>(
        '[data-code-mapping-jump="proto-ui/components/react/index.ts"]'
      )!
      .click();
    root.querySelector<HTMLElement>('[data-code-host-tab][data-code-host="wc"]')!.click();
    expect(selectedHost()).toBe('react');
    expect(selectedFileName(root, 'react')).toBe(reactFileBeforeTeardown);
  });

  it('ships SSR hooks and keeps Usage pages wired to the multi-target mapping component', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    const codeExample = read('apps/www/src/components/CodeExample.astro');
    expect(codeExample).toContain('data-code-example-mapping');
    expect(codeExample).toContain('data-code-mapping-jump');
    expect(codeExample).toContain('<proto-concept');
    expect(codeExample).toContain('hint={file.hint}');
    expect(codeExample).toContain('buildPrototypeUsage');
    expect(codeExample).toContain(
      '[data-code-example] [data-code-host-panel][hidden], [data-code-example] [data-code-file-panel][hidden] { display:block!important; }'
    );

    const codePanel = read('apps/www/src/components/PrototypePreviewer/CodePanel.astro');
    const figureOpen = codePanel.indexOf('<figure');
    const figureClose = codePanel.indexOf('</figure>', figureOpen);
    const hintIndex = codePanel.indexOf('data-code-panel-hint');
    expect(hintIndex).toBeGreaterThan(figureOpen);
    expect(hintIndex).toBeLessThan(figureClose);
    expect(read('apps/www/src/components/CodeFileBrowser.astro')).toContain('hint={file.hint}');

    for (const [locale, heading] of [
      ['zh-cn', '## 用法'],
      ['en', '## Usage'],
    ] as const) {
      for (const [family, rel, prop, sourcePath] of [
        [
          'shadcn',
          'ui-libraries/shadcn/button.mdx',
          'shadcnButtonPrototypeUsage',
          'packages/prototypes/shadcn/src/button/button.proto.ts',
        ],
        [
          'base',
          'ui-libraries/base/button.mdx',
          'baseButtonPrototypeUsage',
          'packages/prototypes/base/src/button/button.proto.ts',
        ],
        [
          'brutalist',
          'ui-libraries/brutalist/components/button.mdx',
          'brutalistButtonPrototypeUsage',
          'packages/prototypes/brutalist/src/button/button.proto.ts',
        ],
      ] as const) {
        const text = read(`apps/www/src/content/docs/${locale}/${rel}`);
        const section = text.split(heading)[1]!.split(/^## /m)[0]!;
        expect(section).toContain('<CodeExample');
        expect(section).toContain(`usage={${prop}}`);
        expect(section).toContain('layout="browser"');
        expect(section).not.toContain("from '../proto-ui/components/react';");
        expect(text).toContain('<PrototypePreviewer');
        expect(text).toContain('<InstallCommandCard');
        expect(text).toContain(
          `import { ${prop} } from '@/content/docs/demo_components/button/buttonPrototypeUsage';`
        );
        const built = buildPrototypeUsage(
          family === 'shadcn'
            ? shadcnButtonPrototypeUsage
            : family === 'base'
              ? baseButtonPrototypeUsage
              : brutalistButtonPrototypeUsage,
          locale
        );
        expect(built.mappings.react?.sourceHref).toContain(sourcePath);
      }
    }
  });
});
