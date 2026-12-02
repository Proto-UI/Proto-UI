import { readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError } from './config.ts';

/** The templates `pui create` can write. The first is the default. */
export const TEMPLATES = ['react-vite'] as const;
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
function owningPackage(specifier: string, name: string): string {
  let directory = path.dirname(fileURLToPath(import.meta.resolve(specifier)));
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
 * is installed and nothing is compiled: the project's own `dev` script does both jobs
 * after its dependencies are installed. */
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
  const existing = statSync(root, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || (await readdir(root)).length > 0)) {
    throw new ConfigError(
      `${root} exists and is not an empty directory. \`pui create\` writes a new project only.`
    );
  }
  // Neither package is published, so a new project links the ones that created it.
  const linked = {
    '@proto.ui/app': packageDirectory,
    '@proto.ui/compiler': owningPackage('@proto.ui/compiler/frontend', '@proto.ui/compiler'),
  };
  const values: Record<string, string> = {
    __NAME__: packageName(root),
    __APP__: `link:${linked['@proto.ui/app']}`,
    __COMPILER__: `link:${linked['@proto.ui/compiler']}`,
  };
  const source = path.join(packageDirectory, 'templates', template);
  const files: string[] = [];
  for (const stored of await templateFiles(source)) {
    const name = path.basename(stored);
    const relative = path.posix.join(path.posix.dirname(stored), storedNames[name] ?? name);
    const text = (await readFile(path.join(source, stored), 'utf8')).replace(
      /__(?:NAME|APP|COMPILER)__/g,
      (key) => values[key]!
    );
    const destination = path.join(root, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, text, { flag: 'wx' });
    files.push(relative);
  }
  return { root, template, files: files.sort(), linked };
}
