import { afterEach, expect, it, vi } from 'vitest';
import { previewPreloads } from '../../../scripts/preview-preload.mjs';
import { previewCodePanel } from './preview-code';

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

it('preserves the server source, ignores superseded responses and caches only the winner', async () => {
  const root = document.body;
  root.dataset.codeSources = JSON.stringify({ react: '/react', vue: '/vue' });
  root.innerHTML =
    '<figure data-code><div class="code__body"><pre class="code__text"><code>wc</code></pre></div></figure>';
  let deliver!: (response: Response) => void;
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          deliver = resolve;
        })
    )
    .mockResolvedValueOnce(Response.json('<pre class="code__text"><code>vue</code></pre>'));
  const sync = vi.fn();
  const panel = previewCodePanel(root, 'wc', sync)!;
  const first = root.querySelector('code');
  await panel.select('wc');
  expect(root.querySelector('code')).toBe(first);
  expect(request).not.toHaveBeenCalled();
  const stale = panel.select('react');
  await panel.select('vue');
  deliver(Response.json('<pre class="code__text"><code>react</code></pre>'));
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
