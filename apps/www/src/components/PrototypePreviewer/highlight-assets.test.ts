// @vitest-environment node
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const source = 'const label = "中文<&>";\r\nconst value = 1;';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('shares identical inline renders during a build and keeps deferred URLs separate', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'proto-ui-highlight-'));
  try {
    vi.stubEnv('PREVIEW_SOURCE_DIR', directory);
    const highlighter = await import('./code-highlight');
    const expected = await highlighter.highlightCode(source, 'typescript', { highlightLines: [1] });
    const render = vi.spyOn(highlighter, 'highlightCode');
    const { highlightInline, highlightAsset } = await import('./highlight-assets');
    const repeat = () => highlightInline(source, 'typescript', [1]);
    expect(await Promise.all([repeat(), repeat()])).toEqual([expected, expected]);
    expect(await repeat()).toBe(expected);
    expect(render).toHaveBeenCalledTimes(1);
    expect(await highlightInline(source, 'typescript', [2])).not.toBe(expected);
    expect(await highlightInline(source, 'text', [1])).not.toBe(expected);
    expect(await highlightInline(source + '\n', 'typescript', [1])).not.toBe(expected);
    expect(await readdir(directory)).toEqual([]);

    const url = await highlightAsset(source, 'typescript', [1]);
    expect(url).toMatch(/^\/preview-source\/[0-9a-f]{24}\.json$/);
    expect(await readFile(join(directory, basename(url)), 'utf8')).toBe(JSON.stringify(expected));
    expect(await repeat()).toBe(expected);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('renders afresh in development and retains inline data URLs', async () => {
  vi.stubEnv('PREVIEW_SOURCE_DIR', undefined);
  const render = vi.spyOn(await import('./code-highlight'), 'highlightCode');
  const { highlightInline, highlightAsset } = await import('./highlight-assets');
  const html = await highlightInline(source, 'text');
  expect(await highlightInline(source, 'text')).toBe(html);
  expect(render).toHaveBeenCalledTimes(2);
  expect(await highlightAsset(source, 'text')).toBe(
    'data:application/json;base64,' + Buffer.from(JSON.stringify(html)).toString('base64')
  );
});
