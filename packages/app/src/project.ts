import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ConfigError,
  parseConfig,
  type ExternBindingDocument,
  type ProtoTarget,
  type ResolvedComponent,
  type ResolvedConfig,
} from './config.ts';

/** One export of one source file, compiled for one target into one file. */
export interface Unit {
  /** Identity of the unit in the output record: source, export and target. */
  key: string;
  /** Absolute source path. */
  source: string;
  exportName: string;
  /** Public component name from the manifest. The compiler names the component otherwise. */
  name: string | undefined;
  target: ProtoTarget;
  trustedHostTypes: boolean;
}

/** A manifest resolved against its project root. Paths are absolute. */
export interface Project {
  root: string;
  outDir: string;
  /** The manifest's `project`. The compiler finds the nearest tsconfig.json otherwise. */
  tsconfig: string | undefined;
  target: ProtoTarget;
  trustedHostTypes: boolean;
  bindings: ExternBindingDocument;
  /** The manifest's `minimumReact`; React units print for this floor. */
  minimumReact: string | undefined;
  /** The host's own commands from the manifest. */
  host: ResolvedConfig['host'];
  /** True when the manifest lists no components: units follow `*.proto.ts` under `src`. */
  discover: boolean;
  units: readonly Unit[];
}

/** A path relative to the project root, with forward slashes, for messages and the record. */
export function projectPath(root: string, file: string): string {
  const relative = path.relative(root, file);
  return path.isAbsolute(relative) ? file : relative.split(path.sep).join('/');
}

/** The record stores project-relative paths. A local declaration can have the same name as an export. */
export function unitKey(source: string, exportName: string, target: string, shared?: true): string {
  return `${source}#${exportName}@${target}${shared ? ':shared' : ''}`;
}

function isInside(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/** Every `*.proto.ts` under `<root>/src`, and the directories that can receive one. */
export function scanSources(
  root: string,
  outDir: string
): { sources: string[]; directories: string[] } {
  const sources: string[] = [];
  const directories: string[] = [];
  const walk = (directory: string) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw new ConfigError(
        `Cannot read source directory ${directory}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }
    directories.push(directory);
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.') || file === outDir)
          continue;
        walk(file);
      } else if (entry.isFile() && entry.name.endsWith('.proto.ts')) {
        sources.push(file);
      }
    }
  };
  walk(path.join(root, 'src'));
  return { sources, directories };
}

export function discoveredUnits(
  project: Pick<Project, 'root' | 'outDir' | 'target' | 'trustedHostTypes'>
): Unit[] {
  return scanSources(project.root, project.outDir).sources.map((source) => ({
    key: unitKey(projectPath(project.root, source), 'default', project.target),
    source,
    exportName: 'default',
    name: undefined,
    target: project.target,
    trustedHostTypes: project.trustedHostTypes,
  }));
}

function listedUnits(root: string, label: string, components: ResolvedComponent[]): Unit[] {
  const seen = new Set<string>();
  const sources = new Map<string, string>();
  return components.map((component, index) => {
    let source = sources.get(component.source);
    if (source === undefined) {
      source = path.resolve(root, component.source);
      if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
        throw new ConfigError(
          `${label}: "components[${index}]" names ${JSON.stringify(component.source)}, which is not a file in the project.`
        );
      }
      sources.set(component.source, source);
    }
    const key = unitKey(projectPath(root, source), component.exportName, component.target);
    if (seen.has(key)) {
      throw new ConfigError(
        `${label}: "components[${index}]" repeats the unit ${JSON.stringify(key)}.`
      );
    }
    seen.add(key);
    return {
      key,
      source,
      exportName: component.exportName,
      name: component.name,
      target: component.target,
      trustedHostTypes: component.trustedHostTypes,
    };
  });
}

async function importManifest(configFile: string, label: string): Promise<unknown> {
  let bytes;
  try {
    bytes = await readFile(configFile);
  } catch (error) {
    throw new ConfigError(
      `No manifest at ${configFile}. A project has proto.config.ts at its root.`,
      {
        cause: error,
      }
    );
  }
  // The query makes Node load an edited manifest again within one process.
  const url = pathToFileURL(configFile);
  url.searchParams.set('pui', createHash('sha256').update(bytes).digest('hex').slice(0, 16));
  let module;
  try {
    module = await import(url.href);
  } catch (error) {
    throw new ConfigError(
      `${label}: the manifest could not be loaded. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return (module as { default?: unknown }).default;
}

/** Read and check the manifest of the project at `root`. `config` is relative to `root`. */
export async function loadProject(
  root: string,
  options: { config?: string } = {}
): Promise<Project> {
  const projectRoot = path.resolve(root);
  if (!statSync(projectRoot, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ConfigError(`The project root ${projectRoot} is not a directory.`);
  }
  const configFile = path.resolve(projectRoot, options.config ?? 'proto.config.ts');
  const label = projectPath(projectRoot, configFile);
  const config = parseConfig(await importManifest(configFile, label), label);

  const outDir = path.resolve(projectRoot, config.outDir);
  if (path.isAbsolute(config.outDir) || !isInside(projectRoot, outDir)) {
    throw new ConfigError(
      `${label}: "outDir" must name a directory inside the project root; received ${JSON.stringify(config.outDir)}.`
    );
  }
  const tsconfig =
    config.project === undefined ? undefined : path.resolve(projectRoot, config.project);
  if (tsconfig !== undefined && !statSync(tsconfig, { throwIfNoEntry: false })?.isFile()) {
    throw new ConfigError(
      `${label}: "project" names ${JSON.stringify(config.project)}, which is not a file in the project.`
    );
  }
  const base = {
    root: projectRoot,
    outDir,
    target: config.target,
    trustedHostTypes: config.trustedHostTypes,
  };
  return {
    ...base,
    tsconfig,
    bindings: config.bindings,
    minimumReact: config.minimumReact,
    host: config.host,
    discover: config.components === undefined,
    units:
      config.components === undefined
        ? discoveredUnits(base)
        : listedUnits(projectRoot, label, config.components),
  };
}
