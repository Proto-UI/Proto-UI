import { glob, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/** Follow only static edges in the actual shipped client graph. The first
 * visible recipe and the shell are independent. Engines, optional providers
 * and offscreen demos must still wait for the renderer's admission decision. */
export function previewPreloads(chunks) {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const byEntry = new Map(chunks.map((chunk) => [chunk.facadeModuleId, chunk]));
  const client = byEntry.get('apps/www/src/components/PrototypePreviewer/previewer-client.ts');
  const demos = new Map();
  for (const chunk of chunks) {
    const id = chunk.facadeModuleId?.match(/\/([^/]+)\.demo\.ts$/)?.[1];
    if (id) demos.set(id, chunk);
  }
  return (html) => {
    const first = html.match(/<div [^>]*\bdata-previewer-id="[^"]+"[^>]*>/)?.[0];
    const eager =
      first &&
      !first.includes('data-lazy="true"') &&
      !html.includes('data-adapter-panel') &&
      !html.includes('data-demo-matrix');
    if (!eager && !html.includes('data-home-showcase=')) return html;

    const files = new Set();
    const add = (chunk) => {
      if (!chunk || files.has(chunk.fileName)) return;
      files.add(chunk.fileName);
      for (const dep of chunk.imports) add(byFile.get(dep));
    };
    if (eager) {
      add(demos.get(first.match(/\bdata-demo-id="([^"]+)"/)?.[1]));
      add(client);
    }
    for (const [, file] of html.matchAll(
      /<script [^>]*src="\/(_astro\/(?:Header|HomepageRuntime)\.astro[^"]+\.js)"/g
    ))
      add(byFile.get(file));

    const existing = new Set(
      [...html.matchAll(/rel="modulepreload" href="\/([^"]+)"/g)].map((m) => m[1])
    );
    const hints = [...files]
      .filter((file) => !existing.has(file))
      .map((file) => `<link rel="modulepreload" href="/${file}">`)
      .join('');
    return html.replace('</head>', () => hints + '</head>');
  };
}

/** @returns {import('astro').AstroIntegration} */
export function previewDelivery() {
  return {
    name: 'proto-ui-preview-delivery',
    hooks: {
      // External output directories stage client assets until page generation finishes.
      'astro:build:done': async ({ dir }) => {
        const { chunks } = JSON.parse(
          await readFile(new URL('proto-ui-bundle-graph.json', dir), 'utf8')
        );
        const preload = previewPreloads(chunks);
        const cwd = fileURLToPath(dir);
        for await (const path of glob('{en,zh-cn}/**/index.html', { cwd })) {
          if (path.includes('/test/')) continue;
          const entry = resolve(cwd, path);
          const html = await readFile(entry, 'utf8');
          const next = preload(html);
          if (html !== next) await writeFile(entry, next);
        }
      },
    },
  };
}
