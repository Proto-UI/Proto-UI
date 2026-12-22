import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMPILED_WC_DIR,
  COMPILED_WC_ENTRIES,
} from '../../scripts/compiled-components-manifest.mjs';
import { LucideChevronDownIcon } from '../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideFileCodeIcon } from '../generated/compiled/wc/lucide-file-code-icon';
import { LucideFolderIcon } from '../generated/compiled/wc/lucide-folder-icon';
import { LucideCopyIcon } from '../generated/compiled/wc/lucide-copy-icon';
import { LucideSearchIcon } from '../generated/compiled/wc/lucide-search-icon';
import { enhanceCodeExampleTree } from './code-example-tree';
import { renderDemoWc } from './PrototypePreviewer/renderers/wc';
import { claimHostMount } from './PrototypePreviewer/runtimes/host-mount';
import { getCompiledPreviewWcCtor, isCompiledPreviewWc } from './PrototypePreviewer/wc-registry';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  document.body.replaceChildren();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

describe('apps/www compiler dogfood Slice 1', () => {
  it('keeps checked-in compiled Web Components byte-for-byte fresh with @proto.ui/compiler', () => {
    const stdout = execFileSync(
      process.execPath,
      [path.resolve('apps/www/scripts/generate-compiled-components.mjs'), '--check'],
      { encoding: 'utf8' }
    );
    expect(stdout).toContain(`OK: ${COMPILED_WC_ENTRIES.length} compiled Web Components`);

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
});
