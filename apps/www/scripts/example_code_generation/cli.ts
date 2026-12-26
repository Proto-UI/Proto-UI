#!/usr/bin/env node
/**
 * CLI：优先读取显式 authored-code.ts；其余目录沿用静态 DemoSpec 生成路径。
 */
import type { Stats } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generatePrototypeMapping } from './generate-prototype.js';
import type * as LegacyEmitters from './generate-code.js';
import { buildCodeFileContent, type GeneratedDemo } from './source.js';
import {
  AdapterIds,
  type RuntimeId,
} from '../../src/components/PrototypePreviewer/runtimes/ids.js';
import type { DemoSpec } from '../../src/components/PrototypePreviewer/demo-types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEMO_COMPONENTS_ROOT = resolve(__dirname, '../../src/content/docs/demo_components');
const LEGACY_SOURCE = 'legacy DemoSpec static trees (wc/react/vue only)';
const RUNTIME_COMPONENT_IMPORT_PATHS = {
  react: '../proto-ui/components/react',
  vue: '../proto-ui/components/vue',
} as const;

async function loadDemoByPath(filePath: string): Promise<DemoSpec | null> {
  try {
    const mod = await import(pathToFileURL(filePath).href);
    const demo = mod?.default;
    if (demo?.type === 'demo' && demo?.root) return demo as DemoSpec;
  } catch (error) {
    console.warn(`[generate-code] 加载失败: ${filePath}`, error);
  }
  return null;
}

function toPascal(s: string): string {
  return s
    .replace(/[-_]+([a-zA-Z0-9])/g, (_, c) => c.toUpperCase())
    .replace(/^[a-z]/, (c) => c.toUpperCase());
}

function toCamel(s: string): string {
  const pascal = toPascal(s);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function requireCodeMapObject(value: unknown, source: string): object {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`[generate-code] ${source} must be a code map object.`);
  }
  return value;
}

async function loadAuthoredDemos(
  folderPath: string,
  demoFiles: string[]
): Promise<{ demos: GeneratedDemo[]; source: string } | null> {
  const sourcePath = join(folderPath, 'authored-code.ts');
  let sourceStat: Stats;
  try {
    sourceStat = await stat(sourcePath);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
  if (!sourceStat.isFile()) {
    throw new Error(`[generate-code] Authored source is not a file: ${sourcePath}`);
  }
  // This is explicit author input, not automatic lowering of DemoSpec.setup.
  // Invalid or unavailable authored input must fail rather than fall back.
  const mod = await import(pathToFileURL(sourcePath).href);
  const codeMap = requireCodeMapObject(mod.codeMap, sourcePath);
  const hosts = Object.keys(codeMap).sort();
  if (JSON.stringify(hosts) !== JSON.stringify([...AdapterIds].sort())) {
    throw new Error(`[generate-code] ${sourcePath} must provide exactly ${AdapterIds.join(', ')}.`);
  }
  const demoIds = demoFiles.map((file) => basename(file, '.demo.ts')).sort();
  const hostMaps = new Map<RuntimeId, object>();
  for (const runtime of AdapterIds) {
    const entries = requireCodeMapObject(Reflect.get(codeMap, runtime), `${sourcePath} ${runtime}`);
    if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify(demoIds)) {
      throw new Error(
        `[generate-code] ${sourcePath} ${runtime} must cover every folder demo ID exactly.`
      );
    }
    hostMaps.set(runtime, entries);
  }
  const demos = demoIds.map((demoId) => {
    const readCode = (runtime: RuntimeId): string => {
      const hostMap = hostMaps.get(runtime);
      if (hostMap === undefined) {
        throw new Error(`[generate-code] ${sourcePath} is missing the ${runtime} code map.`);
      }
      const code: unknown = Reflect.get(hostMap, demoId);
      if (typeof code !== 'string' || code.trim() === '') {
        throw new Error(
          `[generate-code] ${sourcePath} ${runtime}/${demoId} must be a nonempty string.`
        );
      }
      return code;
    };
    return {
      demoId,
      wc: readCode('wc'),
      react: readCode('react'),
      vue: readCode('vue'),
      vue2: readCode('vue2'),
    };
  });
  return {
    demos,
    source: relative(resolve(__dirname, '../..'), sourcePath).split('\\').join('/'),
  };
}

export async function planDemoFolder(folderPath: string, selected: boolean) {
  const folderName = basename(folderPath);
  const entries = await readdir(folderPath, { withFileTypes: true });
  const demoFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.demo.ts'))
    .map((entry) => join(folderPath, entry.name))
    .sort((a, b) => a.localeCompare(b));
  if (!demoFiles.length) {
    if (selected) throw new Error(`[generate-code] No demos in ${folderName}.`);
    return null;
  }

  const authored = await loadAuthoredDemos(folderPath, demoFiles);
  const stem = toCamel(folderName);
  const name = `${stem}Code.ts`;
  const outFile = join(folderPath, name);
  const target = entries.find((entry) => entry.name === name);
  // The previewer loads every *Code.ts. A second spelling would compete with
  // the existing map. Unrelated siblings such as button/baseButtonCode.ts stay independent.
  let conflict = entries.find(
    (entry) =>
      entry.name !== name &&
      entry.name.endsWith('Code.ts') &&
      toCamel(entry.name.slice(0, -'Code.ts'.length)) === stem
  );
  if (!conflict && target) {
    const header = target.isFile() ? (await readFile(outFile, 'utf8')).split(/\r?\n/, 1)[0] : '';
    const generatedFrom = (source: string) =>
      header === `// Generated by scripts/example_code_generation/cli.ts from ${source}.`;
    // A new explicit source may replace a legacy projection. Losing that source
    // must never downgrade a four-host map to the three-host legacy emitter.
    if (!generatedFrom(LEGACY_SOURCE) && !(authored && generatedFrom(authored.source))) {
      conflict = target;
    }
  }
  if (conflict) {
    const message = `[generate-code] Preserving existing code map: ${join(folderPath, conflict.name)}`;
    if (selected) throw new Error(message);
    console.warn(message);
    return null;
  }
  return { authored, demoFiles, outFile };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--folder' || !args[1])) {
    throw new Error('Usage: generate-code [--folder <existing demo folder>]');
  }
  const requestedFolder = args[1];
  const rootEntries = await readdir(DEMO_COMPONENTS_ROOT, { withFileTypes: true });
  const folders = rootEntries
    .filter((entry) => entry.isDirectory() && (!requestedFolder || entry.name === requestedFolder))
    .map((entry) => join(DEMO_COMPONENTS_ROOT, entry.name))
    .sort((a, b) => a.localeCompare(b));
  if (requestedFolder && folders.length !== 1) {
    throw new Error(`[generate-code] Unknown demo folder: ${requestedFolder}`);
  }
  let legacy: typeof LegacyEmitters | undefined;

  for (const folderPath of folders) {
    const plan = await planDemoFolder(folderPath, !!requestedFolder);
    if (!plan) continue;
    const folderName = basename(folderPath);
    const { authored, demoFiles, outFile } = plan;
    if (authored) {
      await writeFile(outFile, await buildCodeFileContent(authored.demos, authored.source), 'utf8');
      console.log(`[generate-code] 已写入 ${outFile}（explicit authored source, four hosts）`);
      continue;
    }

    // Preserve the legacy static-tree route for folders without authored input.
    // It does not translate setup/ref callbacks or provide a Vue2 projection.
    // The selected folder determines the plugin. Authored-only runs never load these emitters.
    legacy ??= await import('./generate-code.ts');
    const generated: GeneratedDemo[] = [];
    for (const demoFile of demoFiles) {
      const demo = await loadDemoByPath(demoFile);
      if (!demo) continue;

      const demoId = basename(demoFile, '.demo.ts');
      const components = generatePrototypeMapping(demo.root);
      const wc = legacy.generateWebComponentCode(demo);
      const react = await legacy.generateReactCode(demo, toPascal(demoId) + 'Demo', {
        components,
        path: RUNTIME_COMPONENT_IMPORT_PATHS.react,
      });
      const vue = await legacy.generateVueCode(demo, {
        components,
        path: RUNTIME_COMPONENT_IMPORT_PATHS.vue,
      });
      generated.push({ demoId, wc, react, vue });
      console.log(`[generate-code] 已生成 ${folderName}/${demoId}`);
    }

    if (generated.length === 0) continue;

    await writeFile(outFile, await buildCodeFileContent(generated, LEGACY_SOURCE), 'utf8');
    console.log(`[generate-code] 已写入 ${outFile}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
