/** What a native preview can show: every website demo, and the source of every part it names.
 * Run with `--import tsx`, because demos and parts are TypeScript modules. */
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMPILER_PREVIEW_ENTRIES } from '../compiled-components-manifest.mjs';
import { assertDemoSpec } from '../../src/components/PrototypePreviewer/demo-types.ts';

export const root = resolve(import.meta.dirname, '../../../..');
const libraries = join(root, 'packages/prototypes');
const content = join(root, 'apps/www/src/content');

const files = (dir, test) =>
  readdirSync(dir, { recursive: true })
    .filter((name) => test.test(name))
    .sort()
    .map((name) => join(dir, name));

/** Loads the demos, by the file name that the website uses as the id. */
export async function loadDemos(ids) {
  const demos = new Map();
  for (const file of files(content, /\.demo\.ts$/)) {
    const id = file.split(sep).pop().slice(0, -'.demo.ts'.length);
    if (ids && !ids.includes(id)) continue;
    const { default: spec } = await import(pathToFileURL(file));
    assertDemoSpec(spec);
    demos.set(id, { id, file, spec });
  }
  for (const id of ids ?? []) if (!demos.has(id)) throw new Error(`No demo is named ${id}.`);
  return demos;
}

const isPrototype = (value) =>
  typeof value === 'object' && typeof value?.name === 'string' && typeof value.setup === 'function';

/** Every module of a library that can define a public part, with the start of the names in it. */
function* partModules() {
  for (const { name: library } of readdirSync(libraries, { withFileTypes: true })) {
    const src = join(libraries, library, 'src');
    if (!existsSync(src)) continue;
    for (const file of files(src, /\.proto\.ts$/))
      yield { library, file, prefix: `${library}-${relative(src, file).split(sep)[0]}` };
    const icons = join(src, 'icons');
    if (existsSync(icons))
      for (const file of files(icons, /(?<!\.d|index)\.ts$/))
        yield { library, file, prefix: `${library}-${basename(file, '.ts')}` };
  }
}

/** The module and export that define each part in `ids`, by the part's own name. */
export async function loadParts(ids) {
  const parts = new Map();
  const load = async ({ library, file }) => {
    // A module often exports one part twice, by name and as the default.
    for (const [exportName, value] of Object.entries(await import(pathToFileURL(file))))
      if (isPrototype(value) && (!parts.has(value.name) || exportName === 'default'))
        parts.set(value.name, { id: value.name, library, file, exportName });
  };
  const missing = () => ids.filter((id) => !parts.has(id));
  const rest = [];
  for (const module of partModules())
    if (ids.some((id) => id.startsWith(module.prefix))) await load(module);
    else rest.push(module);
  // A family that names its parts after something else than its folder.
  const others = new Set(missing().map((id) => id.split('-')[0]));
  for (const module of rest)
    if ([...others].some((start) => module.library.startsWith(start))) await load(module);
  // A part can have a source of its own for compilers. The compiled Web previews use it too.
  for (const { id, source, exportName } of COMPILER_PREVIEW_ENTRIES)
    if (parts.has(id)) parts.set(id, { ...parts.get(id), file: join(root, source), exportName });
  return parts;
}

/** Visits every node of a demo, with strings as text nodes. */
export function* nodes(node) {
  if (typeof node === 'string') return yield { kind: 'text', text: node };
  yield node;
  for (const child of node.children ?? []) yield* nodes(child);
}
