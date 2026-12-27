import { readFileSync, statSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ConfigError } from './config.ts';

/** The templates `pui create` can write. The first is the default. */
export const TEMPLATES = ['react-vite', 'vue-vite'] as const;
export type TemplateName = (typeof TEMPLATES)[number];

export interface Created {
  /** Absolute path of the new project. */
  root: string;
  template: TemplateName;
  /** The files written, relative to `root`. */
  files: string[];
  /** The checkout packages the new project links, by package name. */
  linked: Record<string, string>;
}

/** A template stores these names so that tools reading this repository do not take the
 * template for a package or apply its ignore rules. */
const storedNames: Record<string, string> = {
  '_package.json': 'package.json',
  _gitignore: '.gitignore',
};

const packageDirectory = path.resolve(fileURLToPath(new URL('../', import.meta.url)));

/** The directory of the package that owns a resolved module. */
function owningPackage(specifier: string, name: string, from = import.meta.url): string {
  let directory = path.dirname(createRequire(from).resolve(specifier));
  for (;;) {
    try {
      const manifest = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
      if (manifest.name === name) return directory;
    } catch {
      // No manifest here: look one directory up.
    }
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error(`Cannot find the package ${name}.`);
    directory = parent;
  }
}

async function templateFiles(directory: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await templateFiles(path.join(directory, entry.name), relative)));
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

/** A package name from a directory name: lower case, with other characters as hyphens. */
function packageName(directory: string): string {
  const name = path
    .basename(directory)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');
  return name || 'proto-app';
}

/** Write a new project from a template into `directory`, which is new or empty. Nothing
 * is installed and nothing is compiled: the author installs, and the project's own `dev`
 * script then compiles and starts the host. */
export async function create(
  directory: string,
  options: { template?: string } = {}
): Promise<Created> {
  const template = (options.template ?? TEMPLATES[0]) as TemplateName;
  if (!TEMPLATES.includes(template)) {
    throw new ConfigError(
      `Unknown template ${JSON.stringify(options.template)}. Templates: ${TEMPLATES.join(', ')}.`
    );
  }
  const root = path.resolve(directory);
  // Link this checkout and the layout support imported by generated components.
  const linked = {
    '@proto.ui/app': packageDirectory,
    '@proto.ui/compiler': owningPackage('@proto.ui/compiler/frontend', '@proto.ui/compiler'),
    '@proto.ui/module-feedback': owningPackage(
      '@proto.ui/module-feedback/web/host-display',
      '@proto.ui/module-feedback',
      import.meta.resolve('@proto.ui/compiler/frontend')
    ),
  };
  const values: Record<string, string> = {
    __NAME__: packageName(root),
    __APP__: `link:${linked['@proto.ui/app']}`,
    __COMPILER__: `link:${linked['@proto.ui/compiler']}`,
    __FEEDBACK__: `link:${linked['@proto.ui/module-feedback']}`,
  };
  const fill = (text: string) =>
    text.replace(/__(?:NAME|APP|COMPILER|FEEDBACK)__/g, (key) => values[key]!);
  const filled = (_key: string, value: unknown) =>
    typeof value === 'string' ? fill(value) : value;
  const source = path.join(packageDirectory, 'templates', template);
  const files: string[] = [];
  const made: string[] = [];
  try {
    const existing = statSync(root, { throwIfNoEntry: false });
    if (existing && (!existing.isDirectory() || (await readdir(root)).length > 0)) {
      throw new ConfigError(
        `${root} exists and is not an empty directory. \`pui create\` writes a new project only.`
      );
    }
    for (const stored of await templateFiles(source)) {
      const name = path.basename(stored);
      const relative = path.posix.join(path.posix.dirname(stored), storedNames[name] ?? name);
      const raw = await readFile(path.join(source, stored), 'utf8');
      // A path is data in the manifest: as text it could end a string or start an escape.
      const text =
        relative === 'package.json' ? `${JSON.stringify(JSON.parse(raw), filled, 2)}\n` : fill(raw);
      const destination = path.join(root, relative);
      const first = await mkdir(path.dirname(destination), { recursive: true });
      if (first) made.push(first);
      const file = await open(destination, 'wx');
      files.push(relative);
      try {
        await file.writeFile(text);
      } finally {
        await file.close();
      }
    }
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    // Half a project would make the next attempt refuse the directory. What this run
    // wrote goes: its files, and the directories that were not there before it.
    for (const file of files) await rm(path.join(root, file), { force: true }).catch(() => {});
    for (const directory of made.reverse()) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
    throw new ConfigError(
      `Cannot write the project to ${root}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return { root, template, files: files.sort(), linked };
}
