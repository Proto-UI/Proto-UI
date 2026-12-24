#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const require = createRequire(import.meta.url);
const defaultPkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GENERATOR_REL = 'packages/prototypes/lucide/scripts/generate-icons.mjs';
export const GENERATE_COMMAND = 'pnpm --filter @proto.ui/prototypes-lucide run generate:icons';
export const CHECK_COMMAND = 'pnpm --filter @proto.ui/prototypes-lucide run check:icons';

export const LUCIDE_LAYOUT = Object.freeze({
  generatedDir: 'src/generated',
  iconDir: 'src/icons',
  shapeDir: 'src/shapes',
  dataIconsDir: 'data/icons',
  dataManifest: 'data/manifest.json',
});

// Former aggregate locations replaced by src/generated/*; never emitted again.
export const RETIRED_REL_PATHS = Object.freeze([
  'src/icon/icons.generated.ts',
  'src/icons/index.generated.ts',
  'src/loaders.generated.ts',
  'src/manifest.generated.ts',
  'src/snippets.generated.ts',
]);

const WRITE_CONCURRENCY = 16;

const SUPPORTED_TAGS = new Set([
  'path',
  'circle',
  'line',
  'rect',
  'polyline',
  'ellipse',
  'polygon',
]);

class UsageError extends Error {}

export function compareCodepoint(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

function toLiteral(value) {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return JSON.stringify(value);
  if (/^-?\d+(\.\d+)?$/.test(value)) return String(Number(value));
  return JSON.stringify(value);
}

function toSvgPropKey(key) {
  return key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function normalizeAttrs(attrs) {
  const out = {};
  for (const [key, value] of Object.entries(attrs)) {
    out[toSvgPropKey(key)] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}

function attrsToObjectLiteral(attrs) {
  const entries = Object.entries(attrs);
  if (entries.length === 0) return '{}';
  return `{ ${entries.map(([key, value]) => `${key}: ${toLiteral(value)}`).join(', ')} }`;
}

function toPascalCase(value) {
  const chunks = value.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return chunks.map((chunk) => chunk[0].toUpperCase() + chunk.slice(1)).join('');
}

function toConstCase(value) {
  return value
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toUpperCase();
}

function buildShapeFactoryBody(nodes, iconName) {
  const calls = [];
  for (const node of nodes) {
    const [tag, rawAttrs] = node;
    if (!SUPPORTED_TAGS.has(tag)) {
      throw new Error(
        `Icon '${iconName}' uses unsupported svg tag '${tag}'. Extend renderer.svg.* before generating this icon.`
      );
    }
    const attrs = normalizeAttrs(rawAttrs ?? {});
    calls.push(`svg.${tag}(${attrsToObjectLiteral(attrs)})`);
  }

  if (calls.length === 0) {
    throw new Error(`Icon '${iconName}' has no drawable nodes in lucide-static icon-nodes.json.`);
  }

  if (calls.length === 1) return calls[0];
  return `[\n    ${calls.join(',\n    ')},\n  ]`;
}

function buildHeader(upstream) {
  return [
    '// AUTO-GENERATED FILE. DO NOT EDIT.',
    `// Source: ${upstream.name}@${upstream.version} icon-nodes.json (license ${upstream.license}) + icons.config.json`,
    `// Command: ${GENERATE_COMMAND}`,
  ].join('\n');
}

export function normalizeIconNames(configuredIcons, nodeMap) {
  const raw =
    configuredIcons === 'all'
      ? Object.keys(nodeMap)
      : Array.isArray(configuredIcons)
        ? [...configuredIcons]
        : null;

  if (!raw || raw.length === 0) {
    throw new Error(
      'icons.config.json must provide "icons": "all" or a non-empty icon name array.'
    );
  }

  const seen = new Set();
  for (const name of raw) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error(`icons.config.json contains invalid icon name: ${JSON.stringify(name)}`);
    }
    if (seen.has(name)) {
      throw new Error(`icons.config.json contains duplicate icon name: ${JSON.stringify(name)}`);
    }
    if (!nodeMap[name]) {
      throw new Error(`Icon '${name}' not found in lucide-static icon-nodes.json.`);
    }
    seen.add(name);
  }
  return [...raw].sort(compareCodepoint);
}

function createIconModuleSource(iconName, nodes, header) {
  const pascal = toPascalCase(iconName);
  const constant = toConstCase(iconName);
  const shapeFactoryName = `LUCIDE_${constant}_SHAPE_FACTORY`;
  const renderName = `renderLucide${pascal}Icon`;
  const asHookName = `asLucide${pascal}Icon`;
  const prototypeName = `lucide${pascal}Icon`;

  return `${header}

import { createLucideFixedIcon } from '../icon/fixed';
import type { LucideShapeFactory, SvgRendererHandle } from '../icon/contracts';
import { renderLucideShape, type RenderLucideShapeOptions } from '../icon/render';

export const LUCIDE_ICON_NAME = ${JSON.stringify(iconName)} as const;
export const ${shapeFactoryName}: LucideShapeFactory = (svg) => ${buildShapeFactoryBody(nodes, iconName)};

export function ${renderName}(
  renderer: SvgRendererHandle,
  options: RenderLucideShapeOptions = {}
) {
  return renderLucideShape(renderer, ${shapeFactoryName}, options);
}

const fixed = createLucideFixedIcon({
  asHookName: ${JSON.stringify(`as-lucide-${iconName}-icon`)},
  prototypeName: ${JSON.stringify(`lucide-${iconName}-icon`)},
  shapeFactory: ${shapeFactoryName},
});

export const ${asHookName} = fixed.asHook;
export const ${prototypeName} = fixed.prototype;
export default ${prototypeName};
`;
}

function createShapeModuleSource(iconName, nodes, header) {
  const constant = toConstCase(iconName);
  const shapeFactoryName = `LUCIDE_${constant}_SHAPE_FACTORY`;

  return `${header}

import type { LucideShapeFactory } from '../icon/contracts';

export const LUCIDE_ICON_NAME = ${JSON.stringify(iconName)} as const;
export const ${shapeFactoryName}: LucideShapeFactory = (svg) => ${buildShapeFactoryBody(nodes, iconName)};

export default ${shapeFactoryName};
`;
}

function createIconNamesSource(iconNames, header) {
  return `${header}

export const LUCIDE_ICON_NAMES = [
${iconNames.map((name) => `  ${JSON.stringify(name)},`).join('\n')}
] as const;

export type LucideIconName = (typeof LUCIDE_ICON_NAMES)[number];

export function isLucideIconName(value: string): value is LucideIconName {
  for (let index = 0; index < LUCIDE_ICON_NAMES.length; index += 1) {
    if (LUCIDE_ICON_NAMES[index] === value) return true;
  }
  return false;
}
`;
}

// Pure metadata literals: zero runtime value imports, zero helper functions.
function createManifestSource(iconNames, upstream, header) {
  const toEntryLiteral = (name) => {
    const pascal = toPascalCase(name);
    return `{ name: ${JSON.stringify(name)}, importPath: ${JSON.stringify(`@proto.ui/prototypes-lucide/icons/${name}`)}, asHookExport: ${JSON.stringify(`asLucide${pascal}Icon`)}, prototypeExport: ${JSON.stringify(`lucide${pascal}Icon`)}, renderExport: ${JSON.stringify(`renderLucide${pascal}Icon`)} }`;
  };

  const entries = iconNames.map((name) => `  ${toEntryLiteral(name)},`).join('\n');
  const mapEntries = iconNames
    .map((name) => `  ${JSON.stringify(name)}: ${toEntryLiteral(name)},`)
    .join('\n');

  return `${header}

import type { LucideIconName } from './icon-names';

export const LUCIDE_UPSTREAM_PACKAGE = ${JSON.stringify(upstream.name)};
export const LUCIDE_UPSTREAM_VERSION = ${JSON.stringify(upstream.version)};
export const LUCIDE_UPSTREAM_LICENSE = ${JSON.stringify(upstream.license)};

export interface LucideIconManifestEntry {
  name: LucideIconName;
  importPath: string;
  asHookExport: string;
  prototypeExport: string;
  renderExport: string;
}

export const LUCIDE_ICON_MANIFEST = [
${entries}
] as const satisfies readonly LucideIconManifestEntry[];

export const LUCIDE_ICON_MANIFEST_MAP: Record<LucideIconName, LucideIconManifestEntry> = {
${mapEntries}
};
`;
}

function createIconRegistrySource(iconNames, header) {
  const imports = iconNames
    .map((name) => {
      const constant = toConstCase(name);
      return `import { LUCIDE_${constant}_SHAPE_FACTORY } from '../shapes/${name}';`;
    })
    .join('\n');

  const entries = iconNames
    .map((name) => {
      const constant = toConstCase(name);
      return `  ${JSON.stringify(name)}: LUCIDE_${constant}_SHAPE_FACTORY,`;
    })
    .join('\n');

  return `${header}

import type { LucideShapeFactory } from '../icon/contracts';
import { LUCIDE_ICON_NAMES, isLucideIconName } from './icon-names';
import type { LucideIconName } from './icon-names';
${imports}

export { LUCIDE_ICON_NAMES, isLucideIconName };
export type { LucideIconName };

export const LUCIDE_ICON_REGISTRY: Record<LucideIconName, LucideShapeFactory> = {
${entries}
};
`;
}

function createIconExportsSource(iconNames, header) {
  const lines = iconNames.flatMap((name) => {
    const pascal = toPascalCase(name);
    const constant = toConstCase(name);
    return [
      `export { default as lucide${pascal}Icon, asLucide${pascal}Icon, renderLucide${pascal}Icon } from '../icons/${name}';`,
      `export { LUCIDE_ICON_NAME as LUCIDE_${constant}_ICON_NAME, LUCIDE_${constant}_SHAPE_FACTORY } from '../icons/${name}';`,
    ];
  });

  return `${header}

${lines.join('\n')}
`;
}

function createAsHookSnippet(iconName) {
  const pascal = toPascalCase(iconName);
  return `import { definePrototype } from '@proto.ui/core';
import { asLucide${pascal}Icon, renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${iconName}';

const iconLikeTrigger = definePrototype({
  name: 'my-trigger',
  setup() {
    asLucide${pascal}Icon();
    return (renderer) => [
      renderer.r.slot(),
      renderLucide${pascal}Icon(renderer, { size: 16 }),
    ];
  },
});`;
}

function createRenderSnippet(iconName) {
  const pascal = toPascalCase(iconName);
  return `import { renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${iconName}';

return (renderer) =>
  renderer.el('span', [
    renderLucide${pascal}Icon(renderer, { size: 16, strokeWidth: 2 }),
  ]);`;
}

function createSnippetsSource(iconNames, header) {
  const pairs = iconNames
    .map((name) => `  [${JSON.stringify(name)}, ${JSON.stringify(toPascalCase(name))}],`)
    .join('\n');
  return [
    header,
    '',
    "import type { LucideIconName } from './icon-names';",
    '',
    "export type LucideIconSnippetKind = 'asHook' | 'render';",
    '',
    'export interface LucideIconSnippets {',
    '  asHook: string;',
    '  render: string;',
    '}',
    '',
    'const LUCIDE_SNIPPET_PAIRS = [',
    pairs,
    '] as const;',
    '',
    'function pascalForIcon(name: string): string {',
    '  for (let index = 0; index < LUCIDE_SNIPPET_PAIRS.length; index += 1) {',
    '    const pair = LUCIDE_SNIPPET_PAIRS[index];',
    '    if (pair[0] === name) return pair[1];',
    '  }',
    '  return name;',
    '}',
    '',
    'export function getLucideIconSnippet(',
    '  name: LucideIconName,',
    "  kind: LucideIconSnippetKind = 'asHook'",
    '): string {',
    '  const pascal = pascalForIcon(name);',
    "  if (kind === 'render') {",
    "    return `import { renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${name}';\n\nreturn (renderer) =>\n  renderer.el('span', [\n    renderLucide${pascal}Icon(renderer, { size: 16, strokeWidth: 2 }),\n  ]);`;",
    '  }',
    "  return `import { definePrototype } from '@proto.ui/core';\nimport { asLucide${pascal}Icon, renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${name}';\n\nconst iconLikeTrigger = definePrototype({\n  name: 'my-trigger',\n  setup() {\n    asLucide${pascal}Icon();\n    return (renderer) => [\n      renderer.r.slot(),\n      renderLucide${pascal}Icon(renderer, { size: 16 }),\n    ];\n  },\n});`;",
    '}',
    '',
  ].join('\n');
}

function createLoadersSource(iconNames, header) {
  const mapEntries = iconNames
    .map((name) => `  ${JSON.stringify(name)}: typeof import('../icons/${name}');`)
    .join('\n');

  const loaderEntries = iconNames
    .map((name) => `  ${JSON.stringify(name)}: () => import('../icons/${name}'),`)
    .join('\n');

  const shapeMapEntries = iconNames
    .map((name) => `  ${JSON.stringify(name)}: typeof import('../shapes/${name}');`)
    .join('\n');

  const shapeLoaderEntries = iconNames
    .map((name) => `  ${JSON.stringify(name)}: () => import('../shapes/${name}'),`)
    .join('\n');

  return `${header}

import type { LucideIconName } from './icon-names';

export type LucideIconModuleMap = {
${mapEntries}
};

export type LucideIconModule = LucideIconModuleMap[LucideIconName];

const LUCIDE_ICON_LOADERS: {
  [K in LucideIconName]: () => Promise<LucideIconModuleMap[K]>;
} = {
${loaderEntries}
};

export function loadLucideIcon<N extends LucideIconName>(
  name: N
): Promise<LucideIconModuleMap[N]> {
  return LUCIDE_ICON_LOADERS[name]();
}

export type LucideIconShapeModuleMap = {
${shapeMapEntries}
};

export type LucideIconShapeModule = LucideIconShapeModuleMap[LucideIconName];

const LUCIDE_ICON_SHAPE_LOADERS: {
  [K in LucideIconName]: () => Promise<LucideIconShapeModuleMap[K]>;
} = {
${shapeLoaderEntries}
};

export function loadLucideIconShape<N extends LucideIconName>(
  name: N
): Promise<LucideIconShapeModuleMap[N]> {
  return LUCIDE_ICON_SHAPE_LOADERS[name]();
}
`;
}

function createDataManifestSource(iconNames, upstream, iconNodesSha256) {
  return JSON.stringify(
    {
      generated: true,
      generator: GENERATOR_REL,
      command: GENERATE_COMMAND,
      checkCommand: CHECK_COMMAND,
      source: {
        package: upstream.name,
        version: upstream.version,
        license: upstream.license,
        iconNodesSha256,
        config: 'icons.config.json',
      },
      count: iconNames.length,
      icons: iconNames,
      exports: {
        icon: './icons/*',
        all: './all',
        manifest: './manifest',
        loaders: './loaders',
        snippets: './snippets',
      },
      layout: {
        generatedDir: LUCIDE_LAYOUT.generatedDir,
        perIconModulesDir: LUCIDE_LAYOUT.iconDir,
        shapeModulesDir: LUCIDE_LAYOUT.shapeDir,
      },
    },
    null,
    2
  );
}

// Pure, deterministic computation of every generated file. Never touches the filesystem.
export async function computeLucideGeneratedOutputs({
  config,
  nodeMap,
  upstream,
  iconNodesSha256,
  prettierConfig = {},
}) {
  if (!upstream || typeof upstream.version !== 'string' || !upstream.version) {
    throw new Error('upstream package metadata with an exact version is required');
  }
  const iconNames = normalizeIconNames(config?.icons, nodeMap);
  const header = buildHeader(upstream);

  const rawTasks = [];
  for (const iconName of iconNames) {
    const nodes = nodeMap[iconName];
    rawTasks.push(
      {
        relPath: `${LUCIDE_LAYOUT.iconDir}/${iconName}.ts`,
        source: createIconModuleSource(iconName, nodes, header),
        parser: 'typescript',
      },
      {
        relPath: `${LUCIDE_LAYOUT.shapeDir}/${iconName}.ts`,
        source: createShapeModuleSource(iconName, nodes, header),
        parser: 'typescript',
      },
      {
        relPath: `${LUCIDE_LAYOUT.dataIconsDir}/${iconName}.json`,
        compactJson: true,
        source: JSON.stringify({
          generated: true,
          name: iconName,
          sourceVersion: `${upstream.name}@${upstream.version}`,
          license: upstream.license,
          command: GENERATE_COMMAND,
          nodes,
        }),
        parser: 'json',
      }
    );
  }

  rawTasks.push(
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-names.ts`,
      source: createIconNamesSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/manifest.ts`,
      source: createManifestSource(iconNames, upstream, header),
      parser: 'typescript',
      formatOptions: { printWidth: 500 },
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/loader.ts`,
      source: createLoadersSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/snippets.ts`,
      source: createSnippetsSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-registry.ts`,
      source: createIconRegistrySource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-exports.ts`,
      source: createIconExportsSource(iconNames, header),
      parser: 'typescript',
      // Pure re-export barrel: keep each export statement on one line so Prettier does not fan it out.
      formatOptions: { printWidth: 200 },
    },
    {
      relPath: LUCIDE_LAYOUT.dataManifest,
      source: createDataManifestSource(iconNames, upstream, iconNodesSha256),
      parser: 'json',
    }
  );

  const formatted = new Array(rawTasks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < rawTasks.length) {
      const index = cursor;
      cursor += 1;
      const task = rawTasks[index];
      formatted[index] = {
        relPath: task.relPath,
        content: task.compactJson
          ? `${JSON.stringify(JSON.parse(task.source))}\n`
          : await format(task.source, {
              ...prettierConfig,
              ...task.formatOptions,
              parser: task.parser,
            }),
      };
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(WRITE_CONCURRENCY, rawTasks.length) }, () => worker())
  );

  formatted.sort((a, b) => compareCodepoint(a.relPath, b.relPath));
  return {
    iconNames,
    source: { ...upstream, iconNodesSha256 },
    files: formatted,
  };
}

// Pure, read-only comparison plan between expected outputs and existing disk files.
export function planLucideSync({
  expectedFiles,
  actualManagedRelPaths,
  actualContents,
  retiredPresent = [],
}) {
  const expectedMap = new Map(expectedFiles.map((f) => [f.relPath, f.content]));
  const actualSet = new Set(actualManagedRelPaths);
  const missing = [];
  const mismatched = [];
  const stale = [];

  for (const relPath of expectedMap.keys()) {
    if (!actualSet.has(relPath)) missing.push(relPath);
  }
  for (const [relPath, content] of expectedMap) {
    if (actualSet.has(relPath) && actualContents.get(relPath) !== content) {
      mismatched.push(relPath);
    }
  }
  for (const relPath of actualManagedRelPaths) {
    if (!expectedMap.has(relPath)) stale.push(relPath);
  }

  missing.sort(compareCodepoint);
  mismatched.sort(compareCodepoint);
  stale.sort(compareCodepoint);
  const retired = [...retiredPresent].sort(compareCodepoint);

  return {
    ok:
      missing.length === 0 && mismatched.length === 0 && stale.length === 0 && retired.length === 0,
    missing,
    mismatched,
    stale,
    retired,
    expectedCount: expectedFiles.length,
  };
}

async function loadUpstreamInputs(pkgDir) {
  const configPath = path.join(pkgDir, 'icons.config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const lucidePkgPath = require.resolve('lucide-static/package.json', { paths: [pkgDir] });
  const lucideDir = path.dirname(lucidePkgPath);
  const lucidePackage = JSON.parse(await fs.readFile(lucidePkgPath, 'utf8'));
  const nodeMapPath = path.join(lucideDir, 'icon-nodes.json');
  const rawNodes = await fs.readFile(nodeMapPath);
  const nodeMap = JSON.parse(rawNodes.toString('utf8'));
  const iconNodesSha256 = crypto.createHash('sha256').update(rawNodes).digest('hex');
  const upstream = {
    name: lucidePackage.name,
    version: lucidePackage.version,
    license: lucidePackage.license,
  };
  return { config, nodeMap, upstream, iconNodesSha256 };
}

async function listTsFiles(dirRel, pkgDir, { exclude = new Set() } = {}) {
  const abs = path.join(pkgDir, dirRel);
  let entries;
  try {
    entries = await fs.readdir(abs, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !exclude.has(entry.name))
    .map((entry) => toPosix(`${dirRel}/${entry.name}`));
}

async function listManagedFiles(pkgDir) {
  const out = [];
  out.push(
    ...(await listTsFiles(LUCIDE_LAYOUT.iconDir, pkgDir, { exclude: new Set(['index.ts']) }))
  );
  out.push(...(await listTsFiles(LUCIDE_LAYOUT.shapeDir, pkgDir)));
  out.push(...(await listTsFiles(LUCIDE_LAYOUT.generatedDir, pkgDir)));
  let dataEntries = [];
  try {
    dataEntries = await fs.readdir(path.join(pkgDir, LUCIDE_LAYOUT.dataIconsDir), {
      withFileTypes: true,
    });
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  for (const entry of dataEntries) {
    if (entry.isFile() && entry.name.endsWith('.json')) {
      out.push(toPosix(`${LUCIDE_LAYOUT.dataIconsDir}/${entry.name}`));
    }
  }
  try {
    const st = await fs.stat(path.join(pkgDir, LUCIDE_LAYOUT.dataManifest));
    if (st.isFile()) out.push(LUCIDE_LAYOUT.dataManifest);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  return out.sort(compareCodepoint);
}

async function buildPlan(pkgDir) {
  const { config, nodeMap, upstream, iconNodesSha256 } = await loadUpstreamInputs(pkgDir);
  const prettierConfig =
    (await resolveConfig(path.join(pkgDir, LUCIDE_LAYOUT.generatedDir, 'manifest.ts'))) ?? {};
  const computed = await computeLucideGeneratedOutputs({
    config,
    nodeMap,
    upstream,
    iconNodesSha256,
    prettierConfig,
  });
  const actualManagedRelPaths = await listManagedFiles(pkgDir);
  const actualContents = new Map(
    await Promise.all(
      actualManagedRelPaths.map(async (rel) => [
        rel,
        await fs.readFile(path.join(pkgDir, rel), 'utf8'),
      ])
    )
  );
  const retiredPresent = [];
  for (const rel of RETIRED_REL_PATHS) {
    try {
      await fs.access(path.join(pkgDir, rel));
      retiredPresent.push(rel);
    } catch {
      // absent is expected
    }
  }
  const plan = planLucideSync({
    expectedFiles: computed.files,
    actualManagedRelPaths,
    actualContents,
    retiredPresent,
  });
  return { plan, computed };
}

// Public read-only check: never creates, deletes, or modifies any file.
export async function checkLucideGenerated({ pkgDir = defaultPkgDir } = {}) {
  return buildPlan(pkgDir);
}

async function writeExpectedFiles(pkgDir, computed) {
  for (const dirRel of [
    LUCIDE_LAYOUT.iconDir,
    LUCIDE_LAYOUT.shapeDir,
    LUCIDE_LAYOUT.generatedDir,
    LUCIDE_LAYOUT.dataIconsDir,
    path.dirname(LUCIDE_LAYOUT.dataManifest),
  ]) {
    await fs.mkdir(path.join(pkgDir, dirRel), { recursive: true });
  }

  const files = computed.files;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const index = cursor;
      cursor += 1;
      const entry = files[index];
      await fs.writeFile(path.join(pkgDir, entry.relPath), entry.content, 'utf8');
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(WRITE_CONCURRENCY, files.length) }, () => worker())
  );

  const { plan } = await buildPlan(pkgDir);
  for (const rel of plan.stale) {
    await fs.rm(path.join(pkgDir, rel), { force: true });
  }
  for (const rel of RETIRED_REL_PATHS) {
    await fs.rm(path.join(pkgDir, rel), { force: true });
  }
}

export function parseGeneratorArgs(argv) {
  let check = false;
  for (const arg of argv) {
    if (arg === '--check' && !check) {
      check = true;
      continue;
    }
    throw new UsageError(`unknown or duplicate argument: ${arg}`);
  }
  return { check };
}

const USAGE =
  'Usage: node packages/prototypes/lucide/scripts/generate-icons.mjs [--check]\n' +
  '  default   regenerate data/ and src/ icon modules and indexes from lucide-static\n' +
  '  --check   read-only verification: report missing/mismatched/stale/retired files and exit 1 without writing\n';

async function main(argv) {
  let opts;
  try {
    opts = parseGeneratorArgs(argv);
  } catch (error) {
    process.stderr.write(`[prototypes-lucide] ${error.message}\n${USAGE}`);
    return 64;
  }

  const pkgDir = defaultPkgDir;
  if (opts.check) {
    const { plan, computed } = await checkLucideGenerated({ pkgDir });
    if (!plan.ok) {
      const report = [
        `[prototypes-lucide] --check FAILED: missing=${plan.missing.length} mismatched=${plan.mismatched.length} stale=${plan.stale.length} retired=${plan.retired.length}`,
        ...plan.missing.slice(0, 10).map((p) => `  missing: ${p}`),
        ...plan.mismatched.slice(0, 10).map((p) => `  mismatched: ${p}`),
        ...plan.stale.slice(0, 10).map((p) => `  stale: ${p}`),
        ...plan.retired.map((p) => `  retired still present: ${p}`),
        `Run: ${GENERATE_COMMAND}`,
      ];
      process.stderr.write(`${report.join('\n')}\n`);
      return 1;
    }
    process.stdout.write(
      `[prototypes-lucide] --check OK: ${plan.expectedCount} files match lucide-static@${computed.source.version} (${computed.iconNames.length} icons, read-only)\n`
    );
    return 0;
  }

  await writeExpectedFiles(pkgDir, (await buildPlan(pkgDir)).computed);
  const { plan, computed } = await checkLucideGenerated({ pkgDir });
  if (!plan.ok) {
    process.stderr.write('[prototypes-lucide] post-write verification failed\n');
    return 1;
  }
  process.stdout.write(
    `[prototypes-lucide] generated ${computed.iconNames.length} icon modules and indexes from lucide-static@${computed.source.version}\n`
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`[prototypes-lucide] generation failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}
