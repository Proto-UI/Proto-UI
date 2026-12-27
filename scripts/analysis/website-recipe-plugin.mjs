import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPILED_WC_DIR,
  LINKED_WC_ENTRIES,
} from '../../apps/www/scripts/compiled-components-manifest.mjs';

const directory = path.resolve(fileURLToPath(new URL('../..', import.meta.url)), COMPILED_WC_DIR);
const namespace = 'website-wc';
const parts = new Map(
  LINKED_WC_ENTRIES.map((entry) => [
    'surface' in entry ? path.join(directory, entry.id) : `virtual:proto-ui/wc/${entry.id}`,
    entry.id,
  ])
);

async function planModules() {
  const { planWebsiteComponents } =
    await import('../../apps/www/scripts/generate-compiled-components.mjs');
  const shared = new Map();
  const parts = await planWebsiteComponents(undefined, undefined, ({ specifier, text }) =>
    shared.set(specifier, text)
  );
  return { parts, shared };
}

/** Bundle the same linked WC parts as the site, including virtual Content and its owner. */
export function websiteRecipePlugin(onModule) {
  return {
    name: 'website-recipe',
    setup(build) {
      // These isolated bundles import real runtimes locally and never serve Astro retry URLs.
      build.onResolve({ filter: /^virtual:proto-ui\/runtime-retry-urls$/ }, () => ({
        path: 'retry-urls',
        namespace: 'fixture-runtime',
      }));
      build.onLoad({ filter: /.*/, namespace: 'fixture-runtime' }, () => ({
        contents: 'export default {};',
        loader: 'js',
      }));

      let pending;
      build.onResolve(
        // A generated registry imports its siblings with `./part`. Canonicalize
        // those and direct imports to one module before resolving declarations.
        { filter: /^virtual:proto-ui\/wc\/|\/generated\/compiled\/wc\/|^\.\//, namespace: 'file' },
        ({ path: source, resolveDir }) => {
          if (
            source.startsWith('./') &&
            resolveDir !== directory &&
            !source.includes('/generated/compiled/wc/')
          )
            return;
          const key = source.startsWith('virtual:')
            ? source
            : path.resolve(resolveDir, source.replace(/\.ts$/, ''));
          const id = parts.get(key);
          if (id) return { path: id, namespace };
        }
      );
      build.onResolve({ filter: /^\.\//, namespace }, ({ path }) => ({ path, namespace }));
      build.onLoad({ filter: /.*/, namespace }, async ({ path: id }) => {
        const graph = await (pending ??= planModules());
        const contents = (await graph.parts.get(id)?.()) ?? graph.shared.get(id);
        if (contents === undefined) throw new Error(`Missing compiled website module ${id}`);
        onModule?.(`${namespace}:${id}`, contents);
        return { contents, loader: 'ts', resolveDir: directory };
      });
    },
  };
}
