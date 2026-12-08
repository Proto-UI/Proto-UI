// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:child_process', async () => {
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

import { spawnSync } from 'node:child_process';
import { getAdapter } from '../src/registry/adapters';
import { getComponentEntry } from '../src/registry/components';
import { detectPackageManager } from '../src/services/package-manager';
import {
  renderPrefixedThemeCss,
  renderProtoShadowSplitStyleArtifact,
  renderProtoShadowStyleArtifact,
  renderProtoStyleTokenCss,
} from '../src/services/proto-style-css';
import { collectSourceFiles } from '../src/services/prototype-style-tokens';
import { validateStyleOutputPaths } from '../src/services/style-output-set';

const tempDirs: string[] = [];

afterEach(async () => {
  vi.clearAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe('proto-style-css variant and shadow-split special blocks', () => {
  it('emits forced-colors focus outline rules for variant-prefixed tokens across document, shadow, and shadow-split', () => {
    const token = 'data-[focus-visible]:forced-colors-focus-outline';
    const docCss = renderProtoStyleTokenCss([token]);
    expect(docCss).toContain('@media (forced-colors: active)');
    expect(docCss).toContain(
      '[data-pui-style~="data-[focus-visible]:forced-colors-focus-outline"]'
    );
    expect(docCss).toContain('[data-focus-visible]');
    expect(docCss).toContain('outline-color: Highlight;');

    const shadowCss = renderProtoShadowStyleArtifact([token]).cssText;
    expect(shadowCss).toContain('@media (forced-colors: active)');
    expect(shadowCss).toContain('outline-color: Highlight;');

    const splitCss = renderProtoShadowSplitStyleArtifact([token], {
      rootTokens: [token],
      templateTokens: [],
    }).cssText;
    expect(splitCss).toContain('@media (forced-colors: active)');
    expect(splitCss).toContain('[data-pui-split-surface]');
    expect(splitCss).toContain('outline-color: Highlight;');
  });

  it('emits surface-fade reduced-motion and @starting-style rules for variant-prefixed and shadow-split tokens', () => {
    const token = 'data-[open]:surface-fade';
    const docCss = renderProtoStyleTokenCss([token]);
    expect(docCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(docCss).toContain('[data-pui-style~="data-[open]:surface-fade"]');
    expect(docCss).toContain('transition-duration: 0ms;');
    expect(docCss).toContain('@starting-style');
    expect(docCss).toContain(':where([data-pui-style~="opacity-100"])');

    const splitCss = renderProtoShadowSplitStyleArtifact(['surface-fade'], {
      rootTokens: ['surface-fade'],
      templateTokens: [],
    }).cssText;
    expect(splitCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(splitCss).toContain('[data-pui-split-surface][data-pui-style~="surface-fade"]');
    expect(splitCss).toContain('@starting-style');
    expect(splitCss).toContain(
      '[data-pui-split-surface][data-pui-style~="surface-fade"]:where([data-pui-style~="opacity-100"])'
    );
  });
});

describe('renderPrefixedThemeCss fallback and double-prefix safety', () => {
  it('rewrites var(--name, fallback) including nested fallbacks and avoids --pui-pui- double prefixing', () => {
    const input = [
      ':root {',
      '  --radius: 0.5rem;',
      '  --accent: var(--radius, 4px);',
      '  --nested: var(--accent, var(--radius, 2px));',
      '  --pui-existing: 1rem;',
      '  --uses-existing: var(--pui-existing, 0.5rem);',
      '  --external: var(--host-color, red);',
      '}',
    ].join('\n');

    const css = renderPrefixedThemeCss(input);
    expect(css).toContain('--pui-radius: 0.5rem;');
    expect(css).toContain('--pui-accent: var(--pui-radius, 4px);');
    expect(css).toContain('--pui-nested: var(--pui-accent, var(--pui-radius, 2px));');
    expect(css).toContain('--pui-existing: 1rem;');
    expect(css).toContain('--pui-uses-existing: var(--pui-existing, 0.5rem);');
    expect(css).toContain('--pui-external: var(--host-color, red);');
    expect(css).not.toContain('--pui-pui-');
  });
});

describe('style-output-set root ENOENT termination', () => {
  it('stops canonicalPath recursion at filesystem root instead of overflowing the stack', async () => {
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const io = {
      lstat: async () => {
        throw enoent;
      },
      realpath: async () => {
        throw enoent;
      },
    } as unknown as Pick<typeof fs, 'lstat' | 'realpath'>;

    await expect(
      validateStyleOutputPaths(
        ['/nonexistent-root-a/tokens.css', '/nonexistent-root-b/theme.css'],
        io
      )
    ).resolves.toBeUndefined();
  });
});

describe('package-manager Yarn workspace empty-line handling', () => {
  it('ignores blank lines and empty output from yarn workspaces list --json', async () => {
    const root = await makeTempDir('pui-yarn-ws-');
    const app = path.join(root, 'tools/independent');
    await fs.mkdir(app, { recursive: true });
    await fs.writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ packageManager: 'yarn@4.9.4', workspaces: ['apps/*'] })
    );
    await fs.writeFile(path.join(root, 'yarn.lock'), '');

    for (const stdout of ['', '\n\n', '{"location":"."}\n\n{"location":"apps/site"}\n\n']) {
      vi.mocked(spawnSync).mockReturnValueOnce({
        pid: 0,
        status: 0,
        signal: null,
        output: [null, stdout, null],
        stdout,
        stderr: '',
      });
      await expect(detectPackageManager(app)).resolves.toBe('npm');
    }
  });
});

describe('registry prototype-property lookup safety', () => {
  it('returns null for Object.prototype property names on component and adapter registries', () => {
    for (const key of ['toString', 'valueOf', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(getComponentEntry(key)).toBeNull();
      expect(getAdapter(key)).toBeNull();
    }
  });
});

describe('prototype-style-tokens declaration file filtering', () => {
  it('excludes .d.ts, .d.mts, and .d.cts declaration files while retaining runtime sources', async () => {
    const dir = await makeTempDir('pui-collect-src-');
    for (const file of [
      'keep.ts',
      'keep.mts',
      'keep.cts',
      'skip.d.ts',
      'skip.d.mts',
      'skip.d.cts',
      'SKIP.D.MTS',
    ]) {
      await fs.writeFile(path.join(dir, file), 'export {};\n');
    }

    const collected = (await collectSourceFiles(dir)).map((file) => path.basename(file)).sort();
    expect(collected).toEqual(['keep.cts', 'keep.mts', 'keep.ts']);
  });
});
