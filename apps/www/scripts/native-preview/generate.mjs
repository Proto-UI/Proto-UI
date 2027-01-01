/** Everything both engine builds share: which demos an engine has, and the page around it. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { loadDemos, loadParts, nodes, root } from './catalog.mjs';
import { compileParts, moduleName } from './compile.mjs';
import { planDemos } from './plan.mjs';

/** The demos that the engines are built from. */
export const DEMOS = ['demo-liquid-glass-button-targets', 'demo-liquid-glass-toggle-targets'];

/** The plan of one target, with the compiled sources of the parts and the modules they share. */
export async function planTarget(target, extension) {
  const demos = await loadDemos(DEMOS);
  const named = new Set(
    [...demos.values()].flatMap(({ spec }) =>
      [...nodes(spec.root)].flatMap((node) => node.prototypeId ?? [])
    )
  );
  const known = await loadParts([...named]);
  const parts = new Map();
  const wanted = [...named].flatMap((id) => known.get(id) ?? []);
  for (const part of compileParts(wanted, [target]))
    parts.set(part.id, { ...part, library: known.get(part.id).library });
  const plan = planDemos(target, demos, parts);
  const files = {};
  const modules = new Map();
  for (const part of plan.used) {
    const module = moduleName(part.id);
    modules.set(part.id, module);
    files[`${module}.${extension}`] = part[target].source;
    for (const [name, source] of Object.entries(part[target].modules)) {
      if (files[name] !== undefined && files[name] !== source)
        throw new Error(`Two parts print ${name} in two ways.`);
      files[name] = source;
    }
  }
  const inventory = Object.fromEntries(
    [...demos.keys()].map((id) => [id, plan.reasons.get(id) ?? true])
  );
  return { plan, files, modules, inventory };
}

/** Bundles the page script with the setup of each demo that has one, each in a file of its own. */
export async function buildPage(out, { demos }) {
  const setups = demos.filter(({ setup }) => setup);
  const source = `export const setups = {${setups
    .map(
      ({ id, file, texts }) =>
        `${JSON.stringify(id)}: { texts: ${JSON.stringify(texts)}, load: () => import(${JSON.stringify(file)}) }`
    )
    .join(',')}};`;
  await build({
    entryPoints: { host: join(import.meta.dirname, 'host.ts') },
    outdir: out,
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    chunkNames: 'setup-[hash]',
    logLevel: 'warning',
    plugins: [
      {
        name: 'setups',
        setup(plugin) {
          plugin.onResolve({ filter: /^virtual:setups$/ }, () => ({
            path: 'setups',
            namespace: 'setups',
          }));
          plugin.onLoad({ filter: /.*/, namespace: 'setups' }, () => ({
            contents: source,
            loader: 'js',
            resolveDir: root,
          }));
        },
      },
    ],
  });
}

export function writeFiles(directory, files) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(directory, name);
    if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

/** How many demos the target has in each library, and the reasons of the others. */
export function printSummary(target, inventory) {
  const libraries = {};
  for (const [id, state] of Object.entries(inventory)) {
    const library = /^demo-(brutalist|duostrap|liquid-glass|shadcn)/.exec(id)?.[1] ?? 'other';
    const row = (libraries[library] ??= { shown: 0, demos: 0 });
    row.demos += 1;
    if (state === true) row.shown += 1;
  }
  console.log(`${target}: ${JSON.stringify(libraries)}`);
}
