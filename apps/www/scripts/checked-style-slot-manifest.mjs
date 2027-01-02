import path from 'node:path';
import { createHash } from 'node:crypto';
import { prepareCheckedStyleSlot } from '../src/components/PrototypePreviewer/checked-style-slot.ts';

function canonicalPath(root, file) {
  if (typeof file !== 'string' || !file || file.includes('\0'))
    throw new Error('A checked style source needs a canonical repository identity.');
  const relative = path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
  if (!relative || relative.split('/').some((part) => !part || part === '..' || part === '.'))
    throw new Error('A checked style source must belong to the repository.');
  return relative;
}

function serializeComponent(root, component) {
  return JSON.parse(
    JSON.stringify(component, (_key, value) =>
      value &&
      typeof value === 'object' &&
      typeof value.file === 'string' &&
      typeof value.start === 'number' &&
      typeof value.end === 'number'
        ? { ...value, file: canonicalPath(root, value.file) }
        : value
    )
  );
}

/** Lazily prepare the same checked root for disk and linked Vite emission.
 * The configured original checked batch, not generated code, is the browser artifact. */
export function createWebsiteCheckedStylePlanner(configs, entries, produce, root) {
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  const byRoot = new Map();
  for (const config of configs) {
    const { prototypeId, parts } = config;
    if (
      !/^[a-z0-9-]+$/.test(prototypeId) ||
      byRoot.has(prototypeId) ||
      !parts.includes(prototypeId) ||
      new Set(parts).size !== parts.length ||
      parts.some((id) => !entriesById.has(id))
    )
      throw new Error('A checked style slot needs unique registered components and one root.');
    byRoot.set(prototypeId, config);
  }
  const cache = new Map();
  return {
    get(id) {
      const config = byRoot.get(id);
      if (!config) return undefined;
      if (cache.has(id)) return cache.get(id);
      const inputs = config.parts.map((part) => {
        const { component, declarations } = produce(entriesById.get(part));
        return { component, declarations };
      });
      const slot = prepareCheckedStyleSlot(inputs, config.field);
      const index = config.parts.indexOf(id);
      if (slot[index].component.id !== config.field.componentId)
        throw new Error('A checked style slot must edit the registered root.');
      const payload = {
        target: 'web-components',
        prototypeId: id,
        field: config.field,
        inputs: inputs.map(({ component, declarations }) => ({
          component: serializeComponent(root, component),
          declarations: [...(declarations ?? [])].map(([key, site]) => [
            key,
            { name: site.name, fileName: canonicalPath(root, site.fileName) },
          ]),
        })),
      };
      const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      const manifest = { digest, payload };
      const file = `checked-style-${id}.generated.ts`;
      const output = `// AUTO-GENERATED checked source batch. DO NOT EDIT.
import type { CheckedStyleSlotManifest } from '../../../components/PrototypePreviewer/checked-style-manifest';
export const checkedStyleManifest: CheckedStyleSlotManifest = ${JSON.stringify(manifest)};
`;
      const { original, choices } = payload.field;
      const registration = `{ digest: ${JSON.stringify(digest)}, original: ${JSON.stringify(original)}, choices: ${JSON.stringify(choices)}, load: () => import('./${file.slice(0, -3)}').then(m => m.checkedStyleManifest) }`;
      const prepared = {
        ...slot[index],
        manifest,
        registration,
        file,
        output,
      };
      cache.set(id, prepared);
      return prepared;
    },
  };
}
