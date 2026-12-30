import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Astro closes its config runner before Vite loads the first linked component.
import { tsImport } from 'tsx/esm/api';
import {
  COMPILED_WC_DIR,
  COMPILER_PREVIEW_ENTRIES,
  LINKED_WC_ENTRIES,
} from './compiled-components-manifest.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const generator = new URL('./generate-compiled-components.mjs', import.meta.url);
// The load hook runs in Node, outside Vite's alias resolver. Bind the compiler
// and its Core imports to the same checkout even before packages have a dist.
let generatorModule;
async function loadGenerator() {
  return tsImport(generator.href, {
    parentURL: import.meta.url,
    tsconfig: path.join(root, 'tsconfig.json'),
  });
}

const virtual = 'virtual:proto-ui/wc/';
const shared = `\0${virtual}shared/`;
const librarySurface = 'liquid-glass-surface-root';
const normalize = (file) => file.split(path.sep).join('/');

/** Keep the public path and types of each checked-in part. Content and the
 * ordinary library Surface have explicit virtual entries without disk products. */
export function compiledWcPlugin() {
  const components = new Map();
  const virtualIds = new Map();
  const attributes = new Set();
  function registerVirtual(part, name = part) {
    const specifier = virtual + name;
    const id = `\0${specifier}.js`;
    virtualIds.set(specifier, id);
    components.set(id, part);
    return id;
  }
  registerVirtual(librarySurface);
  for (const entry of LINKED_WC_ENTRIES) {
    if ('surface' in entry) {
      components.set(normalize(path.resolve(root, COMPILED_WC_DIR, `${entry.id}.ts`)), entry.id);
    } else {
      registerVirtual(entry.id);
    }
  }
  for (const { id } of COMPILER_PREVIEW_ENTRIES)
    attributes.add(registerVirtual(id, `preview/${id}`));

  let pending;
  let server;
  const watched = new Set();
  const loaded = new Set();

  async function compile() {
    const { planWebsiteComponents } = await (generatorModule ??= loadGenerator());
    const imports = new Map();
    const declarations = new Map();
    const parts = await planWebsiteComponents(
      (file) => watched.add(normalize(file)),
      librarySurface,
      (module) => {
        const id = `${shared}${module.name}.js`;
        imports.set(module.specifier, id);
        if (!declarations.has(id)) declarations.set(id, module.text);
      }
    ).finally(() => {
      // Vite treats load-hook addWatchFile paths as browser imports. The compiler
      // also tracks absent resolution candidates, so watch the closure directly.
      server?.watcher.add([...watched]);
    });
    return { parts, imports, declarations };
  }

  async function graph() {
    const current = (pending ??= compile());
    try {
      const result = await current;
      return current === pending ? result : graph();
    } catch (error) {
      if (current === pending) pending = undefined;
      throw error;
    }
  }

  return {
    name: 'proto-ui-compiled-wc',
    enforce: 'pre',
    api: {
      prepare: async () => {
        await graph();
      },
    },
    configureServer(value) {
      server = value;
    },
    async resolveId(source, importer) {
      if (virtualIds.has(source)) return virtualIds.get(source);
      if (!components.has(importer) || !source.startsWith('./')) return null;
      return (await graph()).imports.get(source) ?? null;
    },
    async load(id) {
      const part = components.get(id);
      if (!part && !id.startsWith(shared)) return null;
      loaded.add(id);
      try {
        const { parts, declarations } = await graph();
        const text = part
          ? await parts.get(part)?.(attributes.has(id) ? 'attribute' : 'class')
          : declarations.get(id);
        if (text === undefined) this.error(`Missing compiled website module ${id}`);
        // Vite's TypeScript transform excludes null-prefixed virtual IDs.
        return id.startsWith('\0') ? stripTypeScriptTypes(text) : text;
      } finally {
        if (!server && this.meta.watchMode) {
          for (const file of watched) this.addWatchFile(file);
        }
      }
    },
    buildEnd() {
      // Once Rollup has loaded all modules, release the TypeScript Program
      // before chunk rendering and static page generation. Watch builds keep it.
      if (!server && !this.meta.watchMode) {
        pending = undefined;
        watched.clear();
        loaded.clear();
      }
    },
    watchChange(file) {
      if (!watched.has(normalize(file))) return;
      pending = undefined;
      watched.clear();
      if (!server) return;
      // Custom-element constructors cannot be redefined in an existing document.
      const seen = new Set();
      for (const id of loaded) {
        const mod = server.moduleGraph.getModuleById(id);
        if (mod) server.moduleGraph.invalidateModule(mod, seen);
      }
      server.ws.send({ type: 'full-reload' });
    },
  };
}
