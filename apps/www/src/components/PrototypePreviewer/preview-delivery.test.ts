import { afterEach, expect, it, vi } from 'vitest';
import { previewPreloads } from '../../../scripts/preview-preload.mjs';
import { previewCodePanel } from './preview-code';
import { highlightVisibleSource } from './load-highlight';
import { highlightCode } from './code-highlight';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('hints only the first eager demo and static dependencies and never preloads a Wasm engine', () => {
  const preload = previewPreloads([
    {
      fileName: 'client.js',
      facadeModuleId: 'apps/www/src/components/PrototypePreviewer/previewer-client.ts',
      imports: ['shared.js'],
      dynamicImports: ['native-frame.js'],
    },
    { fileName: 'first.js', facadeModuleId: 'docs/first.demo.ts', imports: ['shared.js'] },
    { fileName: 'second.js', facadeModuleId: 'docs/second.demo.ts', imports: [] },
    { fileName: 'shared.js', imports: ['client.js'] },
    { fileName: 'native-frame.js', imports: [] },
  ]);
  const html =
    '<head></head><div data-previewer-id="one" data-demo-id="first" data-lazy="auto"></div>' +
    '<div data-previewer-id="two" data-demo-id="second" data-lazy="true"></div>';
  const hints = preload(html);
  expect(hints.match(/href="[^"]+"/g)).toEqual([
    'href="/first.js"',
    'href="/shared.js"',
    'href="/client.js"',
  ]);
  expect(preload(hints)).toBe(hints);
  for (const page of [
    html.replace('auto', 'true'),
    html + '<div data-demo-matrix>',
    html + '<div data-adapter-panel>',
  ])
    expect(preload(page)).toBe(page);
});

it('keeps the live pre and exact copy bytes through a deferred syntax upgrade', async () => {
  const source = 'const text = "<button>$1 & 你好";\n';
  const html = await highlightCode(source, 'typescript');
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(html));
  document.body.innerHTML = '<div><pre data-highlight-src="/source.json"><code></code></pre></div>';
  const content = document.body.firstElementChild as HTMLElement;
  const pre = content.querySelector('pre')!;
  pre.querySelector('code')!.textContent = source;
  await highlightVisibleSource(content);
  expect(content.querySelector('pre')).toBe(pre);
  expect(pre.querySelector('span')).not.toBeNull();
  expect(pre.querySelector('code')?.dataset.rawCode).toBe(source);
  expect(pre.hasAttribute('data-highlight-src')).toBe(false);
});

it('leaves the readable fallback untouched when a deployment returns a different snippet', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(await highlightCode('other', 'text'))
  );
  document.body.innerHTML = '<pre data-highlight-src="/source.json"><code>current</code></pre>';
  const code = document.querySelector('code');
  await highlightVisibleSource(document.body);
  expect(document.querySelector('code')).toBe(code);
  expect(code?.textContent).toBe('current');
});

it('preserves the server source, ignores superseded responses and caches only the winner', async () => {
  const root = document.body;
  root.dataset.codeSources = JSON.stringify({ react: '/react', vue: '/vue' });
  root.innerHTML = '<figure data-code-shell><div data-code-content><code>wc</code></div></figure>';
  let deliver!: (response: Response) => void;
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          deliver = resolve;
        })
    )
    .mockResolvedValueOnce(Response.json('<code>vue</code>'));
  const sync = vi.fn();
  const panel = previewCodePanel(root, 'wc', sync)!;
  const first = root.querySelector('code');
  await panel.select('wc');
  expect(root.querySelector('code')).toBe(first);
  expect(request).not.toHaveBeenCalled();
  const stale = panel.select('react');
  await panel.select('vue');
  deliver(Response.json('<code>react</code>'));
  await stale;
  expect(root.textContent).toBe('vue');
  await panel.select('wc');
  expect(root.textContent).toBe('wc');
  await panel.select('vue');
  expect(root.textContent).toBe('vue');
  expect(request).toHaveBeenCalledTimes(2);
  expect(sync).toHaveBeenCalledTimes(4);
  expect(root.querySelector('[aria-busy]')).toBeNull();
  delete root.dataset.codeSources;
});
