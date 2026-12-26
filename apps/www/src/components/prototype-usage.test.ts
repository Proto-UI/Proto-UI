import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as vueAdapter from '@proto.ui/adapter-vue';
import * as vue2Adapter from '@proto.ui/adapter-vue2';
import * as baseButton from '@proto.ui/prototypes-base/button';
import * as baseInput from '@proto.ui/prototypes-base/input';
import { compileScript, parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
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
import { PREFERRED_ADAPTER_EVENT } from './adapter-preference';
import { initCodeExamples } from './code-example-client';
import { inlineCodeSegments } from './inline-code-segments';
import type {
  CodeExampleHostId,
  CodeExampleProps,
  PrototypeUsagePageSpec,
} from './code-example-types';
import {
  buildPagePrototypeUsage,
  buildPrototypeUsage,
  renderPageAppFiles,
} from './prototype-usage-model';
import {
  getPrototypeUsage,
  listPrototypeUsagePageKeys,
  PROTOTYPE_USAGE_NON_USAGE_FILES,
  PROTOTYPE_USAGE_PAGE_DATA,
} from './prototype-usage-catalog';

vi.mock('./code-example-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./code-example-tabs')>()),
  enhanceCodeExampleTabs: vi.fn(() => ({ select() {}, destroy() {} })),
}));

vi.mock('./code-example-tree', () => ({
  enhanceCodeExampleTree: vi.fn(() => ({ select() {}, destroy() {} })),
}));

const HOSTS = ['wc', 'react', 'vue', 'vue2'] as const;
const LOCALES = ['zh-cn', 'en'] as const;
const requireVue2 = createRequire(path.resolve('packages/adapters/vue2/package.json'));

const cleanupDirs: string[] = [];
afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  for (const dir of cleanupDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function walkFiles(dir: string, pred: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'demo_components') continue;
      out.push(...walkFiles(full, pred));
    } else if (pred(entry.name)) out.push(full);
  }
  return out.sort();
}

function findUsageSectionRange(
  text: string
): { start: number; end: number; heading: string } | null {
  const lines = text.split('\n');
  const headings: { index: number; level: number; title: string }[] = [];
  let inFence = false;
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m)
      headings.push({
        index,
        level: m[1].length,
        title: m[2].replace(/<[^>]+>/g, '').trim(),
      });
    const x = /^<h([2-6])[^>]*>(.*?)<\/h\1>\s*$/.exec(line.trim());
    if (x) headings.push({ index, level: Number(x[1]), title: x[2].trim() });
  });
  const uh = headings.find(
    (h) =>
      h.level <= 2 &&
      (/^(用法|Usage)/.test(h.title) || /^(工作区源码|Workspace source)$/.test(h.title))
  );
  if (!uh) return null;
  const nextSame = headings.find((h) => h.index > uh.index && h.level <= uh.level);
  return {
    start: uh.index,
    end: nextSame ? nextSame.index : lines.length,
    heading: uh.title,
  };
}

function extractUsageSection(text: string): string {
  const range = findUsageSectionRange(text);
  if (!range) throw new Error('Expected Usage section');
  const lines = text.split('\n');
  return lines.slice(range.start, range.end).join('\n');
}

function exportedNamesOfFacade(facadeCode: string): Set<string> {
  const names = new Set<string>();
  for (const m of facadeCode.matchAll(/export\s+(?:const|class|function)\s+([A-Za-z0-9_$]+)/g)) {
    names.add(m[1]);
  }
  return names;
}

function namedImportsFrom(code: string, moduleSpecifier: string): string[] {
  const names: string[] = [];
  const escaped = moduleSpecifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*['"]${escaped}['"]`, 'g');
  for (const m of code.matchAll(re)) {
    for (const part of m[1].split(',')) {
      const trimmed = part.trim().replace(/^type\s+/, '');
      if (!trimmed || part.trim().startsWith('type ')) continue;
      names.push(trimmed.split(/\s+as\s+/)[0]!.trim());
    }
  }
  return names;
}

describe('complete Usage page inventory (both locales, all libraries, filesystem-derived)', () => {
  it('discovers and wires every component Usage page and explicitly classifies non-Usage ui-library files', () => {
    const contentRoot = 'apps/www/src/content/docs';
    const expectedPerLocaleByFamily: Record<string, number> = {
      base: 56,
      shadcn: 57,
      brutalist: 58,
      duostrap: 54,
      'liquid-glass': 54,
      lucide: 2,
    };

    expect(listPrototypeUsagePageKeys()).toEqual(Object.keys(PROTOTYPE_USAGE_PAGE_DATA).sort());
    expect(Object.keys(PROTOTYPE_USAGE_PAGE_DATA)).toHaveLength(281);

    const catalogKeysOnDisk = new Map<string, Set<string>>();
    const nonUsageKeysOnDisk = new Map<string, Set<string>>();
    let filesOutsideUiLibrariesWithUsage = 0;

    for (const locale of LOCALES) {
      const localeDir = path.join(contentRoot, locale);
      const allDocs = walkFiles(localeDir, (n) => n.endsWith('.mdx') || n.endsWith('.md'));
      const diskUsageKeys = new Set<string>();
      const diskNonUsage = new Set<string>();
      const perFamily: Record<string, number> = {};
      let totalUnderUiLibraries = 0;

      for (const file of allDocs) {
        const rel = path.relative(contentRoot, file).split(path.sep).join('/');
        const text = readFileSync(file, 'utf8');
        const usageRange = findUsageSectionRange(text);
        if (!rel.startsWith(`${locale}/ui-libraries/`)) {
          if (usageRange) filesOutsideUiLibrariesWithUsage += 1;
          continue;
        }
        totalUnderUiLibraries += 1;
        const underLib = rel.slice(`${locale}/ui-libraries/`.length);
        if (PROTOTYPE_USAGE_NON_USAGE_FILES[underLib]) {
          expect(
            usageRange,
            `Non-Usage exception ${underLib} must not have a Usage section`
          ).toBeNull();
          expect(PROTOTYPE_USAGE_PAGE_DATA[underLib.replace(/\.(mdx|md)$/, '')]).toBeUndefined();
          diskNonUsage.add(underLib);
          continue;
        }
        expect(underLib.endsWith('.mdx'), `Usage page should be MDX: ${rel}`).toBe(true);
        expect(usageRange, `Expected Usage section in ${rel}`).not.toBeNull();

        const key = underLib.replace(/\.mdx$/, '');
        const family = key.split('/')[0]!;
        perFamily[family] = (perFamily[family] || 0) + 1;
        const spec = PROTOTYPE_USAGE_PAGE_DATA[key];
        expect(spec, `Catalog entry missing for ${rel}`).toBeDefined();
        expect(spec.family).toBe(family);

        const section = extractUsageSection(text);
        const ceBlocks = [...section.matchAll(/<CodeExample\b[\s\S]*?\/>/g)].map((m) => m[0]);
        expect(
          ceBlocks.length,
          `${rel} must expose a CodeExample in its Usage section`
        ).toBeGreaterThan(0);
        for (const block of ceBlocks) {
          expect(block.includes('files={'), `${rel} Usage has bare static files= CodeExample`).toBe(
            false
          );
          expect(block.includes('code={'), `${rel} Usage has bare static code= CodeExample`).toBe(
            false
          );
        }
        expect(
          ceBlocks.some(
            (block) =>
              usageBindsCatalogKey(text, block, key) &&
              block.includes('layout="browser"') &&
              block.includes('initialHost="wc"') &&
              /label="[^"]+"/.test(block) &&
              !block.includes('files={')
          ),
          `${rel} Usage CodeExample must use getPrototypeUsage('${key}') with browser layout and label`
        ).toBe(true);

        // Mapping is the primary Usage presentation: it precedes any retained specialized snippet.
        const firstCe = section.indexOf('<CodeExample');
        const staticReactImport = section.indexOf("from '../proto-ui/components/react'");
        if (staticReactImport !== -1) expect(firstCe).toBeLessThan(staticReactImport);
        expect(text).toContain("from '@/components/prototype-usage-catalog'");
        expect(text).not.toContain('buttonPrototypeUsage');

        diskUsageKeys.add(key);
      }

      expect(totalUnderUiLibraries).toBe(286);
      expect(perFamily).toEqual(expectedPerLocaleByFamily);
      expect(diskNonUsage).toEqual(new Set(Object.keys(PROTOTYPE_USAGE_NON_USAGE_FILES)));
      catalogKeysOnDisk.set(locale, diskUsageKeys);
      nonUsageKeysOnDisk.set(locale, diskNonUsage);
    }

    expect(filesOutsideUiLibrariesWithUsage).toBe(0);
    const sortedZh = [...catalogKeysOnDisk.get('zh-cn')!].sort();
    const sortedEn = [...catalogKeysOnDisk.get('en')!].sort();
    expect(sortedZh).toEqual(Object.keys(PROTOTYPE_USAGE_PAGE_DATA).sort());
    expect(sortedEn).toEqual(sortedZh);
    expect(nonUsageKeysOnDisk.get('zh-cn')).toEqual(nonUsageKeysOnDisk.get('en'));

    // Mode counts derived from the real CLI registry: published vs workspace-source-only.
    const modeCounts: Record<string, number> = {};
    for (const [key, spec] of Object.entries(PROTOTYPE_USAGE_PAGE_DATA)) {
      expect(getPrototypeUsage(key).mode).toBe(spec.mode);
      if (spec.mode === 'cli') {
        expect(spec.cliComponent).toBeTruthy();
        expect(getComponentEntry(spec.cliComponent!)?.sourceOnly).toBeFalsy();
      } else if (spec.mode === 'workspace-source') {
        expect(getComponentEntry(spec.cliComponent!)?.sourceOnly).toBe(true);
      } else {
        expect(spec.cliComponent).toBeUndefined();
      }
      modeCounts[spec.mode] = (modeCounts[spec.mode] || 0) + 1;
    }
    expect(modeCounts).toEqual({ cli: 69, 'workspace-source': 201, package: 11 });
  });

  it('connects quick-start Button walkthrough to the shared mapped browser with Vue 2 ready', () => {
    for (const locale of LOCALES) {
      const text = readFileSync(
        `${contentRootPath()}/${locale}/start-here/quick-start.mdx`,
        'utf8'
      );
      expect(text).toContain("getPrototypeUsage('shadcn/button')");
      expect(text).toContain('usage={quickStartUsage}');
      expect(text).toContain('layout="browser"');
      expect(text).toContain('vue2:');
      expect(text).toContain('add vue2 shadcn-button');
      expect(text).not.toContain('files={buttonHostFiles}');
      expect(text).not.toContain('pendingHosts={pendingButtonHosts}');
    }
  });
});

function contentRootPath(): string {
  return 'apps/www/src/content/docs';
}

/** Accepts `getPrototypeUsage('<key>')` directly or a named local definition spreading its binding. */
function usageBindsCatalogKey(text: string, block: string, key: string): boolean {
  const expr = /usage=\{([^}]+)\}/.exec(block)?.[1]?.trim();
  if (!expr) return false;
  if (expr === `getPrototypeUsage('${key}')`) return true;
  if (!/^[A-Za-z_$][\w$]*$/.test(expr)) return false;
  const endFrontmatter = text.indexOf('\n---', 3);
  const frontmatter =
    text.startsWith('---') && endFrontmatter > 0 ? text.slice(endFrontmatter + 4) : text;
  const defBody =
    new RegExp(`(?:const|let)\\s+${expr}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(frontmatter)?.[1] ??
    '';
  const baseName = /\.\.\.([A-Za-z_$][\w$]*)/.exec(defBody)?.[1];
  if (!baseName) return false;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:const|let)\\s+${baseName}\\s*=\\s*getPrototypeUsage\\('${escapedKey}'\\)`
  ).test(frontmatter);
}

describe('buildPrototypeUsage across all 281 pages and both locales', () => {
  it('produces real source bytes, real CLI facades, repository source links, and concise localized guidance without legacy mapping cards', () => {
    for (const [key, spec] of Object.entries(PROTOTYPE_USAGE_PAGE_DATA)) {
      const def = getPrototypeUsage(key);
      expect(def.mode).toBe(spec.mode);
      expect(def.packageImport).toBe(spec.packageImport);
      expect(def.prototypeCode).toBe(
        readFileSync(path.join(process.cwd(), def.prototypeSourcePath), 'utf8')
      );
      for (const extra of def.prototypeSources ?? []) {
        expect(extra.code).toBe(readFileSync(path.join(process.cwd(), extra.sourcePath), 'utf8'));
      }

      for (const locale of LOCALES) {
        const zh = locale === 'zh-cn';
        const built = buildPrototypeUsage(def, locale);
        expect(built.layout).toBe('browser');
        expect('mappings' in built).toBe(false);
        expect(Object.keys(built.files).sort()).toEqual([...HOSTS, 'gpui', 'flutter'].sort());

        for (const host of HOSTS) {
          const files = built.files[host]!;
          const names = files.map((f) => f.name);
          expect(new Set(names).size, `duplicate filenames ${key} ${locale} ${host}`).toBe(
            names.length
          );

          const sourceFile = files.find((f) => f.name === def.prototypeFileName)!;
          expect(sourceFile).toBeDefined();
          expect(sourceFile.code).toBe(def.prototypeCode);
          expect(sourceFile.code).toBe(
            readFileSync(path.join(process.cwd(), def.prototypeSourcePath), 'utf8')
          );
          expect(sourceFile.sourceHref).toBe(
            `https://github.com/Proto-UI/Proto-UI/blob/main/${def.prototypeSourcePath}`
          );

          for (const extra of def.prototypeSources ?? []) {
            const partFile = files.find((f) => f.name === extra.fileName)!;
            expect(partFile, `missing part source ${extra.fileName} in ${key}`).toBeDefined();
            expect(partFile.code).toBe(extra.code);
            expect(partFile.sourceHref).toBe(
              `https://github.com/Proto-UI/Proto-UI/blob/main/${extra.sourcePath}`
            );
          }

          const appFiles = files.filter(
            (f) =>
              f.name !== def.prototypeFileName &&
              !(def.prototypeSources ?? []).some((s) => s.fileName === f.name) &&
              f.name !== `proto-ui/components/${host}/index.ts`
          );
          expect(appFiles.length).toBeGreaterThan(0);
          for (const file of files) {
            expect('hint' in file).toBe(false);
          }

          const guidanceText = built.guidance[host]!;
          expect(guidanceText.trim()).toBeTruthy();
          expect(/[\u4e00-\u9fff]/.test(guidanceText)).toBe(zh);
          const segments = inlineCodeSegments(guidanceText);
          expect(segments.some((s) => s.code)).toBe(true);
          expect(segments.map((s) => s.text).join('')).toBe(guidanceText.replace(/`/g, ''));

          if (spec.mode === 'cli') {
            const facadeName = `proto-ui/components/${host}/index.ts`;
            const facadeFile = files.find((f) => f.name === facadeName)!;
            expect(facadeFile.code).toBe(renderHostIndex(host, [def.cliComponent!], 'ts'));
            const exportsSet = exportedNamesOfFacade(facadeFile.code);
            const appCode = appFiles.map((f) => f.code).join('\n');
            expect(appCode).toContain(`../proto-ui/components/${host}`);
            for (const imp of namedImportsFrom(appCode, `../proto-ui/components/${host}`)) {
              expect(exportsSet.has(imp), `${imp} missing in facade of ${key} ${host}`).toBe(true);
            }
            expect(built.commands[host]).toEqual({
              label: zh ? '终端' : 'Terminal',
              code: `npx @proto.ui/cli@0.3.0 add ${host} ${def.cliComponent}`,
            });
          } else if (spec.mode === 'workspace-source') {
            const facadeName = `proto-ui/components/${host}/index.ts`;
            const facadeFile = files.find((f) => f.name === facadeName)!;
            expect(facadeFile.code).toBe(
              renderHostIndex(host, [def.cliComponent!], {
                language: 'ts',
                sourceMode: 'workspace',
              })
            );
            expect(built.commands[host]).toBeUndefined();
          } else {
            expect(files.some((f) => f.name.startsWith('proto-ui/components/'))).toBe(false);
            expect(built.commands[host]).toBeUndefined();
          }
        }

        expect(Object.keys(built.commands).length).toBe(spec.mode === 'cli' ? 6 : 2);
        expect(built.pendingHosts).toEqual([]);
        expect('qt' in built.files).toBe(false);
        expect('qt' in built.commands).toBe(false);

        for (const id of ['gpui', 'flutter'] as const) {
          const targetFiles = built.files[id]!;
          expect(targetFiles.length).toBe(1 + (def.prototypeSources?.length ?? 0));
          expect(targetFiles[0]!.name).toBe(def.prototypeFileName);
          expect(targetFiles[0]!.code).toBe(def.prototypeCode);
          expect(targetFiles[0]!.sourceHref).toBe(
            `https://github.com/Proto-UI/Proto-UI/blob/main/${def.prototypeSourcePath}`
          );
          const cmd = built.commands[id]!;
          expect(cmd.label).toBe(zh ? '终端' : 'Terminal');
          expect(cmd.heading).toBe(zh ? '编译' : 'Compile');
          expect(cmd.code).toContain(
            `node packages/compiler/src/cli-entry.mjs compile ${def.prototypeSourcePath} --target ${id} --name `
          );
          expect(cmd.code).toMatch(
            id === 'gpui' ? /--out [a-z0-9_]+\.rs$/ : /--out [a-z0-9_]+\.dart$/
          );
          expect(built.guidance[id]?.trim()).toBeTruthy();
          expect(/[\u4e00-\u9fff]/.test(built.guidance[id]!)).toBe(zh);
        }

        for (const [labelKey, value] of Object.entries(built.labels)) {
          expect(value?.trim()).toBeTruthy();
          if (labelKey === 'sourceLink') expect(value).toBe('GitHub');
          else expect(/[\u4e00-\u9fff]/.test(value!)).toBe(zh);
        }
      }

      expect(getPrototypeUsage(key)).toBe(def); // memoized, never mutates shared source
    }
  });

  it('documents workspace-source pages whose installed codegen refuses sourceOnly components', async () => {
    const workspaceOnly = Object.values(PROTOTYPE_USAGE_PAGE_DATA)
      .filter((spec) => spec.mode === 'workspace-source')
      .slice(0, 8);
    expect(workspaceOnly.length).toBeGreaterThan(0);
    for (const spec of workspaceOnly) {
      for (const host of HOSTS) {
        expect(normalizeHost(host)).toBe(host);
        expect(() => renderHostIndex(host, [spec.cliComponent!], 'ts')).toThrow(
          /workspace-source-only/
        );
      }
    }
    // Compiled native targets are not Web runtime adapter hosts.
    for (const target of ['gpui', 'flutter']) expect(normalizeHost(target)).toBeNull();
  });

  it('CLI-installed add pages write the exact displayed facade through writeGeneratedIndexes', async () => {
    const sampleIds = [
      'shadcn/button',
      'base/select',
      'shadcn/select',
      'shadcn/tooltip',
      'shadcn/card',
      'brutalist/components/button',
      'brutalist/components/card',
    ];
    for (const pageKey of sampleIds) {
      const def = getPrototypeUsage(pageKey);
      const built = buildPrototypeUsage(def, 'zh-cn');
      const dir = mkdtempSync(path.join(tmpdir(), 'pui-usage-cli-'));
      cleanupDirs.push(dir);
      writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'probe', version: '1.0.0' })
      );
      writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
      let config = createDefaultConfig();
      config.styles.preset = def.stylePreset ?? 'shadcn';
      for (const host of HOSTS) {
        config = addComponentToConfig(
          config,
          host,
          def.cliComponent!,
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
        const facadeFile = (built.files[host] ?? []).find(
          (file) => file.name === `proto-ui/components/${host}/index.ts`
        )!;
        expect(facadeFile.code, `facade drift for ${pageKey} ${host}`).toBe(onDisk);
        expect(built.commands[host]!.code).toBe(
          `npx @proto.ui/cli@0.3.0 add ${host} ${def.cliComponent}`
        );
      }
    }
  });
});

// DOM markup matching CodeExample.astro + CodeFileBrowser.astro + CodePanel.astro contracts.
const esc = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const inlineHtml = (value: string) =>
  inlineCodeSegments(value)
    .map((s) => (s.code ? `<code>${esc(s.text)}</code>` : esc(s.text)))
    .join('');

function usageMarkup(usage: CodeExampleProps['usage'], idPrefix = 'u'): string {
  const built = buildPrototypeUsage(usage!, 'zh-cn');
  const hostOrder: CodeExampleHostId[] = [...HOSTS, 'gpui', 'flutter'];
  const labelFor: Record<CodeExampleHostId, string> = {
    wc: 'Web Components',
    react: 'React',
    vue: 'Vue',
    vue2: 'Vue 2',
    gpui: 'GPUI',
    flutter: 'Flutter',
  };
  const panelId = (h: string) => `${idPrefix}-${h}-panel`;
  const filePanelId = (h: string, i: number) => `${idPrefix}-${h}-file-panel-${i}`;
  return `
  <section data-code-example data-usage-mode="${usage?.mode ?? 'cli'}" data-initial-host="wc" aria-label="usage">
    <div class="code-example__strip">
      <nav data-code-host-tabs aria-label="Host">
        ${hostOrder
          .map((h, i) => {
            const active = h === 'wc';
            return `<a id="${idPrefix}-host-tab-${i}" href="#${panelId(h)}" data-code-host-tab data-code-host="${h}" aria-controls="${panelId(h)}" aria-selected="${active}" tabindex="${active ? 0 : -1}">${labelFor[h]}</a>`;
          })
          .join('')}
      </nav>
    </div>
    ${hostOrder
      .map((h) => {
        const active = h === 'wc';
        const files = built.files[h]!;
        const singleFile = files.length === 1;
        const command = built.commands[h];
        const commandHeading =
          command?.heading ??
          (h === 'gpui' || h === 'flutter' ? built.labels.compile : built.labels.install);
        return `<section id="${panelId(h)}" class="code-example__host-panel" data-code-host-panel data-code-host="${h}" role="tabpanel" aria-labelledby="${idPrefix}-host-tab-${hostOrder.indexOf(h)}" ${active ? '' : 'hidden'}>
          ${command ? `<section id="${idPrefix}-${h}-command" tabindex="-1" data-code-example-command aria-label="${esc(commandHeading ?? '')}"><figure data-code-shell data-code-collapsible="false" data-code-expanded="true"><div data-code-inner data-code-expanded="true"><div data-code-content><pre class="proto-previewer__code"><code>${esc(command.code)}</code></pre></div></div></figure></section>` : ''}
          <div class="code-file-browser" data-code-file-browser ${singleFile ? 'data-single-file' : ''}>
            ${
              singleFile
                ? ''
                : `<aside data-code-files><div data-code-tree-scroll data-code-scroll-root tabindex="0" role="region"><div data-code-content><nav class="code-file-browser__fallback" data-code-file-tabs data-empty-directory-label="empty" aria-label="文件">
              ${files
                .map(
                  (file, i) =>
                    `<a id="${idPrefix}-${h}-file-tab-${i}" href="#${filePanelId(h, i)}" data-code-file-tab data-code-file-index="${i}" data-code-file-path="${esc(file.name)}" aria-controls="${filePanelId(h, i)}" ${i === 0 ? 'aria-selected="true"' : ''}>${esc(file.name)}</a>`
                )
                .join('')}
            </nav></div></div></aside>`
            }
            <div data-code-file-source>
              ${files
                .map(
                  (file, i) =>
                    `<figure id="${filePanelId(h, i)}" role="region" data-code-file-panel data-code-file-index="${i}" data-code-shell data-code-collapsible="false" data-code-expanded="true" ${singleFile ? '' : `aria-labelledby="${idPrefix}-${h}-file-tab-${i}"`} ${i === 0 ? '' : 'hidden'}>
                      <figcaption data-code-file-header>${esc(file.name)}${file.sourceHref ? `<a href="${esc(file.sourceHref)}" data-code-source-link>GitHub</a>` : ''}</figcaption>
                      <div data-code-inner data-code-expanded="true"><div data-code-content><pre class="proto-previewer__code"><code>${esc(file.code)}</code></pre></div></div>
                    </figure>`
                )
                .join('')}
            </div>
          </div>
          <p data-code-example-guidance>${inlineHtml(built.guidance[h]!)}</p>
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

describe('CodeExample consumer-visible file browsing and host switching', () => {
  it('lets a reader pick targets, browse files with GitHub source links, omit single-file sidebars, and keep keyboard isolation', () => {
    const usage = getPrototypeUsage('shadcn/select');
    document.body.innerHTML = usageMarkup(usage);
    const root = document.querySelector<HTMLElement>('[data-code-example]')!;
    expect(root.dataset.usageMode).toBe('cli');
    expect(root.querySelector('[data-code-example-mapping]')).toBeNull();
    expect(root.querySelector('[data-code-panel-hint]')).toBeNull();
    initCodeExamples(document);

    // Initially WC is shown; React is hidden.
    expect(visiblePanels(root, '[data-code-host-panel]').map((p) => p.dataset.codeHost)).toEqual([
      'wc',
    ]);

    const hostTab = (host: string) =>
      root.querySelector<HTMLElement>(`[data-code-host-tab][data-code-host="${host}"]`)!;

    // Host tab order is wc, react, vue, vue2, gpui, flutter (no qt).
    hostTab('wc').focus();
    hostTab('wc').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    );
    expect(hostTab('react').getAttribute('aria-selected')).toBe('true');
    const reactPanel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="react"]'
    )!;
    expect(reactPanel.hidden).toBe(false);

    // Rendered guidance shows <code> nodes, never raw Markdown backticks.
    const guidanceEl = reactPanel.querySelector<HTMLElement>('[data-code-example-guidance]')!;
    expect(guidanceEl.textContent).not.toContain('`');
    expect(guidanceEl.querySelector('code')).not.toBeNull();

    const commandSection = reactPanel.querySelector<HTMLElement>('[data-code-example-command]')!;
    expect(commandSection.querySelector('pre')!.textContent).toBe(
      'npx @proto.ui/cli@0.3.0 add react shadcn-select'
    );

    // Select shared prototype source file tab -> exact source bytes & GitHub header link.
    const sourceTab = reactPanel.querySelector<HTMLAnchorElement>(
      `[data-code-file-tab][data-code-file-path="${usage.prototypeFileName}"]`
    )!;
    sourceTab.click();
    expect(selectedFileName(root, 'react')).toBe(usage.prototypeFileName);
    const sourcePanel = visiblePanels(reactPanel, '[data-code-file-panel]')[0]!;
    expect(sourcePanel.querySelector('pre')!.textContent).toBe(usage.prototypeCode);
    expect(sourcePanel.querySelector<HTMLAnchorElement>('[data-code-source-link]')?.href).toBe(
      usage.prototypeSourceHref
    );

    // Select part source file tab -> trigger.proto.ts with exact bytes & GitHub header link.
    reactPanel
      .querySelector<HTMLAnchorElement>(
        '[data-code-file-tab][data-code-file-path="trigger.proto.ts"]'
      )!
      .click();
    expect(selectedFileName(root, 'react')).toBe('trigger.proto.ts');
    const triggerSource = readFileSync(
      'packages/prototypes/shadcn/src/select/trigger.proto.ts',
      'utf8'
    );
    expect(
      visiblePanels(reactPanel, '[data-code-file-panel]')[0]!.querySelector('pre')!.textContent
    ).toBe(triggerSource);

    // Select facade file tab -> real generated facade content appears.
    reactPanel
      .querySelector<HTMLAnchorElement>(
        '[data-code-file-tab][data-code-file-path="proto-ui/components/react/index.ts"]'
      )!
      .click();
    expect(selectedFileName(root, 'react')).toBe('proto-ui/components/react/index.ts');
    const facadePanel = visiblePanels(reactPanel, '[data-code-file-panel]')[0]!;
    expect(facadePanel.querySelector('pre')!.textContent).toContain('createReactAdapter');
    expect(facadePanel.querySelector('pre')!.textContent).toContain('shadcnSelectRoot');

    // Per-host file memory survives switching away and back.
    hostTab('vue2').click();
    const vue2Panel = root.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="vue2"]'
    )!;
    expect(vue2Panel.hidden).toBe(false);
    vue2Panel
      .querySelector<HTMLAnchorElement>(
        '[data-code-file-tab][data-code-file-path="trigger.proto.ts"]'
      )!
      .click();
    expect(selectedFileName(root, 'vue2')).toBe('trigger.proto.ts');
    hostTab('react').click();
    expect(selectedFileName(root, 'react')).toBe('proto-ui/components/react/index.ts');
    hostTab('vue2').click();
    expect(selectedFileName(root, 'vue2')).toBe('trigger.proto.ts');

    // GPUI and Flutter show real compiler commands and prototype source (no WIP, no Qt).
    expect(root.querySelector('[data-code-host="qt"]')).toBeNull();
    for (const id of ['gpui', 'flutter'] as const) {
      hostTab(id).click();
      const targetPanel = root.querySelector<HTMLElement>(
        `[data-code-host-panel][data-code-host="${id}"]`
      )!;
      expect(targetPanel.hidden).toBe(false);
      expect(targetPanel.querySelector('[data-code-example-wip]')).toBeNull();
      const cmdPre = targetPanel.querySelector('[data-code-example-command] pre');
      expect(cmdPre?.textContent).toContain(`--target ${id}`);
      expect(cmdPre?.textContent).toContain(usage.prototypeSourcePath);
      const visibleSource = visiblePanels(targetPanel, '[data-code-file-panel]');
      expect(visibleSource).toHaveLength(1);
      expect(visibleSource[0]!.querySelector('pre')!.textContent).toBe(usage.prototypeCode);
    }

    // Keyboard navigation inside nested file tablist stays inside that host.
    hostTab('react').click();
    const reactFileTabs = [...reactPanel.querySelectorAll<HTMLElement>('[data-code-file-tab]')];
    reactFileTabs[0]!.focus();
    reactFileTabs[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );
    expect(document.activeElement).toBe(reactFileTabs[1]);
    expect(selectedHost(root)).toBe('react');
    expect(selectedFileName(root, 'react')).toBe(reactFileTabs[1]!.dataset.codeFilePath);
  });

  it('omits the file sidebar completely for single-file hosts like GPUI/Flutter on Button', () => {
    const buttonUsage = getPrototypeUsage('shadcn/button');
    document.body.innerHTML = usageMarkup(buttonUsage, 'btn');
    initCodeExamples(document);
    const root = document.querySelector<HTMLElement>('[data-code-example]')!;
    for (const target of ['gpui', 'flutter'] as const) {
      root.querySelector<HTMLElement>(`[data-code-host-tab][data-code-host="${target}"]`)!.click();
      const panel = root.querySelector<HTMLElement>(
        `[data-code-host-panel][data-code-host="${target}"]`
      )!;
      const browser = panel.querySelector<HTMLElement>('[data-code-file-browser]')!;
      expect(browser.hasAttribute('data-single-file')).toBe(true);
      expect(browser.querySelector('[data-code-files]')).toBeNull();
      expect(browser.querySelector<HTMLAnchorElement>('[data-code-source-link]')?.href).toBe(
        buttonUsage.prototypeSourceHref
      );
    }
  });

  it('keeps workspace-source and package-mode pages honest in the DOM (no Web add commands, real compiler commands for GPUI/Flutter)', () => {
    const wsUsage = getPrototypeUsage('duostrap/select');
    document.body.innerHTML = usageMarkup(wsUsage, 'ws');
    initCodeExamples(document);
    const wsRoot = document.querySelector<HTMLElement>('[data-code-example]')!;
    expect(wsRoot.dataset.usageMode).toBe('workspace-source');
    for (const h of HOSTS) {
      expect(
        wsRoot.querySelectorAll(
          `[data-code-host-panel][data-code-host="${h}"] [data-code-example-command]`
        ).length
      ).toBe(0);
    }
    expect(wsRoot.querySelectorAll('[data-code-example-command]').length).toBe(2);
    wsRoot
      .querySelector<HTMLAnchorElement>(
        '[data-code-host-panel][data-code-host="react"] [data-code-file-tab][data-code-file-path="proto-ui/components/react/index.ts"]'
      )!
      .click();
    expect(selectedFileName(wsRoot, 'react')).toBe('proto-ui/components/react/index.ts');
    const wsReactPanel = wsRoot.querySelector<HTMLElement>(
      '[data-code-host-panel][data-code-host="react"]'
    )!;
    const wsVisible = visiblePanels(wsReactPanel, '[data-code-file-panel]');
    expect(wsVisible.length).toBe(1);
    expect(wsVisible[0]!.querySelector('pre')!.textContent).toBe(
      wsUsage.hosts.find((h) => h.host === 'react')!.facadeCode
    );

    document.dispatchEvent(new Event('astro:before-swap'));

    const pkgUsage = getPrototypeUsage('lucide/index');
    document.body.innerHTML = usageMarkup(pkgUsage, 'pkg');
    initCodeExamples(document);
    const pkgRoot = document.querySelector<HTMLElement>('[data-code-example]')!;
    expect(pkgRoot.dataset.usageMode).toBe('package');
    for (const h of HOSTS) {
      expect(
        pkgRoot.querySelectorAll(
          `[data-code-host-panel][data-code-host="${h}"] [data-code-example-command]`
        ).length
      ).toBe(0);
    }
    expect(pkgRoot.querySelectorAll('[data-code-example-command]').length).toBe(2);
    expect(
      pkgRoot.querySelectorAll(
        '[data-code-file-tab][data-code-file-path="proto-ui/components/react/index.ts"]'
      ).length
    ).toBe(0);
    pkgRoot
      .querySelector<HTMLAnchorElement>(
        `[data-code-host-panel][data-code-host="react"] [data-code-file-tab][data-code-file-path="${pkgUsage.prototypeFileName}"]`
      )!
      .click();
    expect(selectedFileName(pkgRoot, 'react')).toBe(pkgUsage.prototypeFileName);
  });

  it('follows global adapter preference until local override and cleans up listeners on teardown', () => {
    document.body.innerHTML = usageMarkup(getPrototypeUsage('shadcn/select'), 'g');
    const root = document.querySelector<HTMLElement>('[data-code-example]')!;
    initCodeExamples(document);
    const currentHost = () =>
      root.querySelector<HTMLElement>('[data-code-host-tab][aria-selected="true"]')?.dataset
        .codeHost;

    document.dispatchEvent(
      new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'vue' } })
    );
    expect(currentHost()).toBe('vue');
    root
      .querySelector<HTMLAnchorElement>(
        '[data-code-host-panel][data-code-host="vue"] [data-code-file-tab][data-code-file-path="proto-ui/components/vue/index.ts"]'
      )!
      .click();
    expect(selectedFileName(root, 'vue')).toBe('proto-ui/components/vue/index.ts');

    root.querySelector<HTMLElement>('[data-code-host-tab][data-code-host="react"]')!.click();
    document.dispatchEvent(new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'wc' } }));
    expect(currentHost()).toBe('react');

    const reactFileBefore = selectedFileName(root, 'react');
    document.dispatchEvent(new Event('astro:before-swap'));
    root
      .querySelector<HTMLAnchorElement>(
        '[data-code-host-panel][data-code-host="react"] [data-code-file-tab][data-code-file-path="trigger.proto.ts"]'
      )!
      .click();
    root.querySelector<HTMLElement>('[data-code-host-tab][data-code-host="wc"]')!.click();
    expect(currentHost()).toBe('react');
    expect(selectedFileName(root, 'react')).toBe(reactFileBefore);
  });
});

describe('Usage app-file AST emission and adapter consumer bindings', () => {
  const EXPECTED_FACTORY: Record<(typeof HOSTS)[number], string> = {
    react: 'createReactAdapter',
    vue: 'createVueAdapter',
    vue2: 'createVue2Adapter',
    wc: 'AdaptToWebComponent',
  };

  function scriptOf(file: { code: string; lang: string }): string {
    if (file.lang !== 'vue') return file.code;
    const match = /<script[^>]*>\n([\s\S]*?)\n<\/script>/.exec(file.code);
    expect(match, 'SFC app file has a script block').not.toBeNull();
    return match![1];
  }

  function expectCleanModuleSource(
    code: string,
    fileName: string,
    scriptKind: ts.ScriptKind
  ): void {
    const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ES2022, true, scriptKind);
    const diagnostics = ((sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] })
      .parseDiagnostics ?? []) as readonly ts.Diagnostic[];
    expect(
      diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
      `${fileName} must parse cleanly as TypeScript`
    ).toEqual([]);
  }

  function namedImportsFromModule(
    code: string,
    modulePath: string,
    fileName = 'app.ts'
  ): { names: string[]; declarationCount: number } {
    const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const names: string[] = [];
    let declarationCount = 0;
    for (const stmt of sf.statements) {
      if (
        !ts.isImportDeclaration(stmt) ||
        !ts.isStringLiteral(stmt.moduleSpecifier) ||
        stmt.moduleSpecifier.text !== modulePath
      ) {
        continue;
      }
      declarationCount += 1;
      const bindings = stmt.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          names.push(el.propertyName ? el.propertyName.text : el.name.text);
        }
      }
    }
    return { names, declarationCount };
  }

  function executeTsModule(
    source: string,
    fileName: string,
    modules: Record<string, unknown>,
    globals: Record<string, unknown> = {}
  ): { exports: Record<string, unknown>; requiredIds: string[] } {
    const result = ts.transpileModule(source, {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      reportDiagnostics: true,
    });
    expect(
      (result.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
    ).toEqual([]);
    const module = { exports: {} as Record<string, unknown> };
    const requiredIds: string[] = [];
    const requireStub = (id: string): unknown => {
      requiredIds.push(id);
      if (Object.hasOwn(modules, id)) return modules[id];
      if (id.endsWith('.css')) return {};
      throw new Error(`Unexpected module import: ${id}`);
    };
    const keys = Object.keys(globals);
    const fn = new Function('require', 'module', 'exports', ...keys, result.outputText);
    fn(requireStub, module, module.exports, ...keys.map((k) => globals[k]));
    return { exports: module.exports, requiredIds };
  }

  it('reports adapterFactory and adapterPackage that match real facade and app-file imports on every catalog page', () => {
    for (const key of listPrototypeUsagePageKeys()) {
      const def = getPrototypeUsage(key);
      for (const h of def.hosts) {
        expect(h.adapterFactory, `${key} ${h.host} adapterFactory`).toBe(EXPECTED_FACTORY[h.host]);
        expect(h.adapterPackage).toBe(getAdapter(h.host)!.packageName);

        if (h.facadeCode !== undefined) {
          const imports = namedImportsFromModule(h.facadeCode, h.adapterPackage);
          expect(imports.names, `${key} ${h.host} facade imports factory`).toContain(
            h.adapterFactory
          );
          expectCleanModuleSource(h.facadeCode, h.facadePath!, ts.ScriptKind.TS);
        }

        if (def.mode === 'package') {
          for (const file of h.appFiles) {
            if (file.lang === 'html') continue;
            const script = scriptOf(file);
            const scriptName = file.lang === 'vue' ? 'script.ts' : file.name;
            expectCleanModuleSource(
              script,
              scriptName,
              file.lang === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
            );
            const imports = namedImportsFromModule(script, h.adapterPackage);
            expect(imports.names, `${key} ${h.host} app imports factory`).toContain(
              h.adapterFactory
            );
          }
        }
      }
    }
  });

  it('executes package-mode app scripts against real prototype bindings and adapter runtimes', () => {
    const reactDomPortal = () => 'portal';
    const fakeReact = { marker: 'react-namespace' };
    const fakeVue = { marker: 'vue-namespace' };
    const fakeVue2 = { marker: 'vue2-default' };

    for (const pageKey of [
      'base/checkbox',
      'base/native-file-input',
      'brutalist/components/tooltip',
      'lucide/index',
    ]) {
      const spec = PROTOTYPE_USAGE_PAGE_DATA[pageKey];
      expect(spec.mode).toBe('package');
      const app = renderPageAppFiles(spec);
      const sentinelProtos: Record<string, object> = {};
      for (const item of spec.items) {
        sentinelProtos[item.prototypeImport] = { __prototype: item.prototypeImport };
      }
      const protoModule = { ...sentinelProtos };
      const usedIndices = new Set<number>();
      const collect = (nodes: typeof spec.tree) => {
        for (const n of nodes) {
          if (n.kind === 'element') {
            if (n.isProto && n.itemIdx >= 0) usedIndices.add(n.itemIdx);
            collect(n.children);
          }
        }
      };
      collect(spec.tree);
      const usedItems = spec.items.filter((_, i) => usedIndices.has(i));
      const hasProps = (() => {
        let found = false;
        const walk = (nodes: typeof spec.tree) => {
          for (const n of nodes) {
            if (n.kind === 'element') {
              if (n.isProto && Object.values(n.props).some((v) => v !== undefined && v !== null)) {
                found = true;
              }
              walk(n.children);
            }
          }
        };
        walk(spec.tree);
        return found;
      })();

      // React: App() must render the adapted local bindings and pass React + createPortal to factory.
      {
        let adapterRuntime: Record<string, unknown> | undefined;
        const adapted = new Map<unknown, object>();
        const createReactAdapter = (runtime: Record<string, unknown>) => {
          adapterRuntime = runtime;
          return (proto: unknown) => {
            if (!proto || !Object.values(sentinelProtos).includes(proto as object)) {
              throw new Error('adapt received a non-prototype value');
            }
            const component = { __adaptedComponent: proto };
            adapted.set(proto, component);
            return component;
          };
        };
        const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
        const { exports: appExports } = executeTsModule(app.react[0].code, 'src/App.tsx', {
          '@proto.ui/adapter-react': { createReactAdapter },
          react: fakeReact,
          'react-dom': { createPortal: reactDomPortal },
          'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
          [spec.packageImport]: protoModule,
        });
        expect(adapterRuntime).toMatchObject({ marker: 'react-namespace' });
        expect(adapterRuntime!.createPortal).toBe(reactDomPortal);
        const rendered = (
          appExports.default as () => { type: unknown; props?: { children?: unknown } }
        )();
        const renderedTypes = new Set<unknown>();
        const visit = (node: unknown): void => {
          if (!node || typeof node !== 'object') return;
          if ('type' in node) renderedTypes.add((node as { type: unknown }).type);
          const children = (node as { props?: { children?: unknown } }).props?.children;
          if (Array.isArray(children)) children.forEach(visit);
          else visit(children);
        };
        visit(rendered);
        for (const item of usedItems) {
          const expectedComponent = adapted.get(sentinelProtos[item.prototypeImport]!)!;
          expect(
            renderedTypes.has(expectedComponent),
            `${pageKey} react renders ${item.reactExport}`
          ).toBe(true);
        }
      }

      // Vue 3: <script setup> imports Vue namespace, builds adapt, and adapts each prototype import.
      {
        const adaptedInputs: unknown[] = [];
        let vueAdapterRuntime: unknown;
        const createVueAdapter = (runtime: unknown) => {
          vueAdapterRuntime = runtime;
          return (proto: unknown) => {
            adaptedInputs.push(proto);
            return { __vueAdapted: proto };
          };
        };
        executeTsModule(scriptOf(app.vue[0]), 'vue-script.ts', {
          '@proto.ui/adapter-vue': { createVueAdapter },
          vue: fakeVue,
          [spec.packageImport]: protoModule,
        });
        expect(vueAdapterRuntime).toMatchObject({ marker: 'vue-namespace' });
        expect(adaptedInputs).toEqual(
          usedItems.map((item) => sentinelProtos[item.prototypeImport])
        );
      }

      // Vue 2: components option registers adapted prototypes and passes the Vue default export at runtime.
      {
        let vue2Runtime: unknown;
        const createVue2Adapter = (runtime: unknown) => {
          vue2Runtime = runtime;
          return (proto: unknown) => ({ __vue2Adapted: proto });
        };
        const { exports: vue2Exports } = executeTsModule(scriptOf(app.vue2[0]), 'vue2-script.ts', {
          '@proto.ui/adapter-vue2': { createVue2Adapter },
          vue: fakeVue2,
          [spec.packageImport]: protoModule,
        });
        expect(vue2Runtime).toBe(fakeVue2);
        const options = vue2Exports.default as {
          components: Record<string, { __vue2Adapted: unknown }>;
        };
        for (const item of usedItems) {
          expect(options.components[item.vueExport]?.['__vue2Adapted']).toBe(
            sentinelProtos[item.prototypeImport]
          );
        }
      }

      // WC: registers custom elements under their exact tags and applies props via setElementProps.
      {
        const registrations: Array<{ proto: unknown; tag: string }> = [];
        const setPropsCalls: Array<{ element: unknown; props: Record<string, unknown> }> = [];
        const elementsById = new Map<string, object>();
        let counter = 0;
        const adapterModule: Record<string, unknown> = {
          AdaptToWebComponent: (proto: unknown, opts: { registerAs: string }) => {
            registrations.push({ proto, tag: opts.registerAs });
            return class {};
          },
        };
        if (hasProps) {
          adapterModule.setElementProps = (element: unknown, props: Record<string, unknown>) => {
            setPropsCalls.push({ element, props });
          };
        }
        const fakeDocument = {
          getElementById: (id: string) => {
            if (!elementsById.has(id)) {
              counter += 1;
              elementsById.set(id, { __elementId: id, seq: counter });
            }
            return elementsById.get(id)!;
          },
        };
        const { requiredIds } = executeTsModule(
          app.wc[0].code,
          'main.ts',
          {
            '@proto.ui/adapter-web-component': adapterModule,
            [spec.packageImport]: protoModule,
          },
          { document: fakeDocument }
        );
        expect(registrations).toEqual(
          usedItems.map((item) => ({
            proto: sentinelProtos[item.prototypeImport],
            tag: item.elementName,
          }))
        );
        if (hasProps) {
          expect(setPropsCalls.length).toBeGreaterThan(0);
          for (const call of setPropsCalls) {
            expect(call.element).toBeDefined();
            expect(call.props).toBeTypeOf('object');
          }
          const wcImports = namedImportsFromModule(
            app.wc[0].code,
            '@proto.ui/adapter-web-component'
          );
          expect(wcImports.declarationCount).toBe(1);
          expect(wcImports.names).toEqual(
            expect.arrayContaining(['AdaptToWebComponent', 'setElementProps'])
          );
        } else {
          expect(setPropsCalls).toEqual([]);
          expect(
            namedImportsFromModule(app.wc[0].code, '@proto.ui/adapter-web-component').names
          ).not.toContain('setElementProps');
        }
        expect(requiredIds.includes('./styles/proto-ui-style.css')).toBe(spec.family !== 'lucide');
      }
    }
  });

  const mixedLabelChildren: PrototypeUsagePageSpec['tree'] = [
    { kind: 'text', text: 'value: ' },
    {
      kind: 'element',
      tag: 'span',
      isProto: false,
      itemIdx: -1,
      props: {},
      children: [{ kind: 'text', text: 'none ' }],
    },
    { kind: 'text', text: ' State: ' },
    { kind: 'text', text: 'still' },
    { kind: 'text', text: 'active' },
  ];
  const mixedLabelText = 'value: none  State: still active';

  it('renders generic package-mode specs without component-name special cases and escapes props via AST', () => {
    const customSpec: PrototypeUsagePageSpec = {
      key: 'custom/widget',
      title: 'Custom Widget',
      family: 'custom-family',
      mode: 'package',
      packageImport: '@example/protos-widget',
      prototypeExport: 'widgetProtoExport',
      stylePreset: null,
      primarySource: { fileName: 'widget.proto.ts', sourcePath: 'custom/widget.proto.ts' },
      extraSources: [],
      items: [
        {
          prototypeImport: 'widgetProtoExport',
          reactExport: 'CustomWidgetComponent',
          vueExport: 'CustomWidgetComponent',
          wcExport: 'CustomWidgetElement',
          elementName: 'x-custom-widget',
          prototypeId: 'custom-widget',
        },
      ],
      tree: [
        {
          kind: 'element',
          tag: '',
          isProto: true,
          itemIdx: 0,
          props: { label: 'Say "hi" & bye', enabled: true, count: 3 },
          children: [
            { kind: 'text', text: 'Label' },
            { kind: 'text', text: '{{ 2 + 3 }} &lt; <em>' },
          ],
        },
      ],
    };

    const app = renderPageAppFiles(customSpec);
    const proto = { __customProto: true };
    const setPropsCalls: Array<{ element: unknown; props: Record<string, unknown> }> = [];
    const element = { tag: 'x-custom-widget' };

    const wcRun = executeTsModule(
      app.wc[0].code,
      'main.ts',
      {
        '@proto.ui/adapter-web-component': {
          AdaptToWebComponent: (p: unknown, opts: { registerAs: string }) => {
            expect(p).toBe(proto);
            expect(opts).toEqual({ registerAs: 'x-custom-widget' });
            return class {};
          },
          setElementProps: (el: unknown, props: Record<string, unknown>) => {
            setPropsCalls.push({ element: el, props });
          },
        },
        '@example/protos-widget': { widgetProtoExport: proto },
      },
      { document: { getElementById: (id: string) => (id === 'example-node-1' ? element : null) } }
    );
    expect(wcRun.requiredIds).toContain('./styles/proto-ui-style.css');
    expect(setPropsCalls).toEqual([
      { element, props: { label: 'Say "hi" & bye', enabled: true, count: 3 } },
    ]);

    const reactModules = {
      '@proto.ui/adapter-react': {
        createReactAdapter: () => (p: unknown) => {
          expect(p).toBe(proto);
          return 'AdaptedCustomWidget';
        },
      },
      react: {},
      'react-dom': { createPortal: () => null },
      'react/jsx-runtime': {
        jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        Fragment: 'Fragment',
      },
      '@example/protos-widget': { widgetProtoExport: proto },
    };
    const { exports: reactExports } = executeTsModule(
      app.react[0].code,
      'src/App.tsx',
      reactModules
    );
    const rendered = (
      reactExports.default as () => { type: unknown; props: { children: string } }
    )();
    expect(rendered.type).toBe('AdaptedCustomWidget');
    expect(rendered.props).toMatchObject({ label: 'Say "hi" & bye', enabled: true, count: 3 });
    expect(rendered.props.children).toBe('Label {{ 2 + 3 }} &lt; <em>');
    // Parse the full example without loading its /src/main.ts in happy-dom.
    function parseExample(code: string) {
      const template = document.createElement('template');
      template.innerHTML = code;
      return template.content;
    }
    const html = parseExample(app.wc[1].code);
    expect(html.querySelector('x-custom-widget')?.textContent).toBe(rendered.props.children);

    const literal = '"{value}" &amp; </section>\nnext';
    const data = { ['__proto__']: 'own data', 'field-name': [-2.5, null, false, literal] };
    const nested = renderPageAppFiles({
      ...customSpec,
      tree: [
        {
          kind: 'element',
          tag: 'section',
          isProto: false,
          itemIdx: -1,
          className: 'one &amp; two',
          props: { tabindex: 0, title: literal },
          children: [
            { kind: 'text', text: literal },
            { kind: 'element', tag: '', isProto: true, itemIdx: 0, props: { data }, children: [] },
            ...mixedLabelChildren,
          ],
        },
        { kind: 'text', text: 'tail' },
      ],
    });
    const fragment = executeTsModule(nested.react[0].code, 'src/App.tsx', reactModules);
    expect((fragment.exports.default as () => unknown)()).toStrictEqual({
      type: 'Fragment',
      props: {
        children: [
          {
            type: 'section',
            props: {
              className: 'one &amp; two',
              tabIndex: '0',
              title: literal,
              children: [
                literal,
                { type: 'AdaptedCustomWidget', props: { data } },
                'value: ',
                { type: 'span', props: { children: 'none ' } },
                ' State: still active',
              ],
            },
          },
          'tail',
        ],
      },
    });
    const nestedDoc = parseExample(nested.wc[1].code);
    const section = nestedDoc.querySelector('section')!;
    expect(section.title).toBe(literal);
    expect(section.textContent).toBe(literal + mixedLabelText);
    expect(section.querySelector('span')?.textContent).toBe('none ');
    expect(section.querySelector('x-custom-widget')?.nextSibling?.textContent).toBe('value: ');
  });

  it('mounts both Button instances through the generated Vue 2 facade registration', async () => {
    const usage = getPrototypeUsage('base/button');
    const host = usage.hosts.find((h) => h.host === 'vue2')!;
    const Vue2 = requireVue2('vue/dist/vue.common.js');
    const facade = executeTsModule(host.facadeCode!, host.facadePath!, {
      vue: Vue2,
      '@proto.ui/adapter-vue2': vue2Adapter,
      [usage.packageImport]: baseButton,
    });
    const file = host.appFiles[0];
    const { descriptor, errors } = parse(file.code, { filename: 'App.vue' });
    expect(errors).toEqual([]);
    const { exports } = executeTsModule(scriptOf(file), 'App.vue.ts', {
      [host.facadeImport!]: facade.exports,
    });
    const app = new Vue2({
      ...(exports.default as object),
      ...Vue2.compile(descriptor.template!.content),
    });
    const container = document.body.appendChild(document.createElement('div'));
    app.$mount(container.appendChild(document.createElement('div')));
    try {
      await vi.waitFor(() => {
        const buttons = container.querySelectorAll('button, [role="button"]');
        expect(Array.from(buttons, (button) => button.textContent?.trim())).toEqual([
          'Run action',
          'Disabled',
        ]);
        expect(buttons[1].getAttribute('aria-disabled')).toBe('true');
      });
    } finally {
      app.$destroy();
    }
  });

  it.each(['vue', 'vue2'] as const)('renders %s package bindings and literals', async (host) => {
    const spec = PROTOTYPE_USAGE_PAGE_DATA['base/input'];
    const mixed = 'Total {{ 2 + 3 }} &amp; <em>';
    const label = '{{ "quoted" }} &lt; &#123;&#123;';
    const placeholder = 'Type &lt; &amp; &quot; here';
    const usage = buildPagePrototypeUsage(
      {
        ...spec,
        items: [{ ...spec.items[0]!, reactExport: 'ReactUsageInput', vueExport: 'VueUsageInput' }],
        tree: [
          {
            kind: 'element',
            tag: 'section',
            isProto: false,
            itemIdx: -1,
            props: { title: label, 'aria-label': 'Search area' },
            children: [
              { kind: 'text', text: mixed },
              {
                kind: 'element',
                tag: 'span',
                isProto: false,
                itemIdx: -1,
                props: {},
                children: [
                  { kind: 'text', text: 'value: ' },
                  { kind: 'text', text: label },
                  { kind: 'text', text: ' end ' },
                ],
              },
              {
                kind: 'element',
                tag: '',
                isProto: true,
                itemIdx: 0,
                props: {
                  placeholder,
                  ariaLabel: 'Search',
                  defaultValue: 'Read-only value',
                  readOnly: true,
                  maxLength: 120,
                },
                children: [],
              },
              ...mixedLabelChildren,
            ],
          },
        ],
      },
      { [spec.primarySource.sourcePath]: getPrototypeUsage(spec.key).prototypeCode }
    );
    expect(Object.fromEntries(usage.hosts.map((h) => [h.host, h.targetExport]))).toEqual({
      react: 'ReactUsageInput',
      vue: 'VueUsageInput',
      vue2: 'VueUsageInput',
      wc: 'inputRoot',
    });
    const file = usage.hosts.find((h) => h.host === host)!.appFiles[0];
    const { descriptor, errors } = parse(file.code, { filename: 'App.vue' });
    expect(errors).toEqual([]);
    const container = document.createElement('div');
    document.body.append(container);
    let unmount: () => void;
    if (host === 'vue') {
      const script = compileScript(descriptor, { id: 'usage-input', inlineTemplate: true });
      expect(script.bindings).toHaveProperty('VueUsageInput');
      const { exports } = executeTsModule(script.content, 'App.vue.ts', {
        vue: Vue,
        '@proto.ui/adapter-vue': vueAdapter,
        [spec.packageImport]: baseInput,
      });
      const app = Vue.createApp(exports.default as Vue.Component);
      app.mount(container);
      unmount = () => app.unmount();
    } else {
      const Vue2 = requireVue2('vue/dist/vue.common.js');
      const { exports } = executeTsModule(scriptOf(file), 'App.vue.ts', {
        vue: Vue2,
        '@proto.ui/adapter-vue2': vue2Adapter,
        [spec.packageImport]: baseInput,
      });
      const options = exports.default as { components: Record<string, unknown> };
      expect(options.components).toHaveProperty('VueUsageInput');
      const app = new Vue2({ ...options, ...Vue2.compile(descriptor.template!.content) });
      app.$mount(container.appendChild(document.createElement('div')));
      unmount = () => app.$destroy();
    }
    try {
      const section = container.querySelector('section')!;
      const labelText = 'value: ' + label + ' end ';
      expect(section.title).toBe(label);
      expect(section.getAttribute('aria-label')).toBe('Search area');
      expect(section.querySelector('span')?.textContent).toBe(labelText);
      await vi.waitFor(() => {
        const input = container.querySelector('input')!;
        expect(input.placeholder).toBe(placeholder);
        expect(input.getAttribute('aria-label')).toBe('Search');
        expect(input.value).toBe('Read-only value');
        expect(input.readOnly).toBe(true);
        expect(input.maxLength).toBe(120);
      });
      // Vue 2 在挂载后才提交 Input，届时再检查包含它的整段文本。
      expect(section.textContent).toBe(mixed + labelText + mixedLabelText);
    } finally {
      unmount();
    }
  });

  it('keeps non-package WC main.ts setElementProps imports working alongside side-effect facade imports', () => {
    const spec = PROTOTYPE_USAGE_PAGE_DATA['base/button'];
    const app = renderPageAppFiles(spec);
    const main = app.wc[0].code;
    expectCleanModuleSource(main, 'src/main.ts', ts.ScriptKind.TS);
    const adapterImports = namedImportsFromModule(main, '@proto.ui/adapter-web-component');
    expect(adapterImports.names).toContain('setElementProps');

    const setPropsCalls: unknown[] = [];
    const { requiredIds } = executeTsModule(
      main,
      'src/main.ts',
      {
        '@proto.ui/adapter-web-component': {
          setElementProps: (...args: unknown[]) => setPropsCalls.push(args),
        },
        '../proto-ui/components/wc': {},
      },
      { document: { getElementById: () => ({}) } }
    );
    expect(setPropsCalls.length).toBeGreaterThan(0);
    expect(requiredIds).toContain('../proto-ui/components/wc');
    expect(requiredIds).toContain('@proto.ui/adapter-web-component');
  });

  it('builds page usage metadata from the AST contract without mutating shared specs', () => {
    const spec = PROTOTYPE_USAGE_PAGE_DATA['base/checkbox'];
    const sources = Object.fromEntries(
      [spec.primarySource, ...spec.extraSources].map((r) => [
        r.sourcePath,
        `definePrototype('${r.fileName}')`,
      ])
    );
    const def = buildPagePrototypeUsage(spec, sources);
    expect(def.mode).toBe('package');
    expect(def.cliVersion).toBe('0.3.0');
    for (const h of def.hosts) {
      expect(h.adapterFactory).toBe(EXPECTED_FACTORY[h.host]);
      expect(h.appFiles[0].code).toContain(h.adapterPackage);
    }
  });
});
