import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fileExists, readJsonFile } from '../utils/fs.js';

export type PackageManager = 'npm' | 'pnpm' | 'yarn';

const cliManifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
) as { version?: unknown };

const cliReleaseVersion = cliManifest.version;

if (typeof cliReleaseVersion !== 'string' || cliReleaseVersion.length === 0) {
  throw new Error('@proto.ui/cli package.json must declare a release version');
}

export const CLI_RELEASE_VERSION = cliReleaseVersion;

export async function detectPackageManager(
  cwd: string,
  { noInstall = false }: { noInstall?: boolean } = {}
): Promise<PackageManager> {
  const app = path.resolve(cwd);
  for (let directory = app; ; directory = path.dirname(directory)) {
    if (directory === app && (await fileExists(path.join(directory, 'pnpm-lock.yaml')))) {
      return 'pnpm';
    }
    if (await fileExists(path.join(directory, 'yarn.lock'))) {
      if (directory === app) return 'yarn';
      const manager = await findWorkspacePackageManager(app, directory);
      const version = /^yarn@(\d+)\./.exec(manager ?? '');
      return version && Number(version[1]) >= 2 && isYarnWorkspaceMember(directory, app, noInstall)
        ? 'yarn'
        : 'npm';
    }
    if (
      (await fileExists(path.join(directory, 'package-lock.json'))) ||
      (await fileExists(path.join(directory, 'npm-shrinkwrap.json')))
    ) {
      return 'npm';
    }
    if (await fileExists(path.join(directory, 'pnpm-workspace.yaml'))) {
      const manager = await findWorkspacePackageManager(app, directory);
      return !manager || manager.startsWith('pnpm@') ? 'pnpm' : 'npm';
    }
    if (path.dirname(directory) === directory) return 'npm';
  }
}

async function findWorkspacePackageManager(app: string, root: string): Promise<string | undefined> {
  // Corepack uses the nearest explicit package manager, even before a lockfile exists.
  for (let project = app; ; project = path.dirname(project)) {
    const manager = (await readProjectPackageJson(project))?.packageManager;
    if (typeof manager === 'string' && manager.length > 0) return manager;
    if (project === root) return undefined;
  }
}

function isYarnWorkspaceMember(root: string, app: string, noInstall: boolean): boolean {
  try {
    const workspaces = runPackageManager('yarn', root, ['workspaces', 'list', '--json'], true);
    return workspaces
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .some((line) => {
        const workspace = JSON.parse(line) as { location?: unknown };
        return (
          typeof workspace.location === 'string' && path.resolve(root, workspace.location) === app
        );
      });
  } catch (error) {
    if (noInstall) return false;
    throw new Error(`Could not verify Yarn workspace membership for ${app} in ${root}.`, {
      cause: error,
    });
  }
}

export function formatInstallCommand(
  pm: PackageManager,
  packages: string[],
  { dev = false, exact = false }: { dev?: boolean; exact?: boolean } = {}
): string {
  const list = packages.join(' ');
  const exactFlag = exact ? (pm === 'yarn' ? ' --exact' : ' --save-exact') : '';
  if (pm === 'pnpm')
    return dev ? `pnpm add -D${exactFlag} ${list}` : `pnpm add${exactFlag} ${list}`;
  if (pm === 'yarn')
    return dev ? `yarn add -D${exactFlag} ${list}` : `yarn add${exactFlag} ${list}`;
  return dev
    ? `npm install --save-dev${exactFlag} ${list}`
    : `npm install --save${exactFlag} ${list}`;
}

export function toExactProtoUiInstallSpec(
  packageName: string,
  version = CLI_RELEASE_VERSION
): string {
  return packageName.startsWith('@proto.ui/') ? `${packageName}@${version}` : packageName;
}

export function installPackages(
  pm: PackageManager,
  cwd: string,
  packages: string[],
  { dev = false, exact = false }: { dev?: boolean; exact?: boolean } = {}
): void {
  if (packages.length === 0) return;

  let args: string[];
  if (pm === 'pnpm') {
    args = ['add', ...(dev ? ['-D'] : []), ...(exact ? ['--save-exact'] : []), ...packages];
  } else if (pm === 'yarn') {
    args = ['add', ...(dev ? ['-D'] : []), ...(exact ? ['--exact'] : []), ...packages];
  } else {
    args = [
      'install',
      dev ? '--save-dev' : '--save',
      ...(exact ? ['--save-exact'] : []),
      ...packages,
    ];
  }
  runPackageManager(pm, cwd, args);
}

export function installProjectDependencies(pm: PackageManager, cwd: string): void {
  runPackageManager(pm, cwd, ['install']);
}

export function canRestoreProjectDependencies(pm: PackageManager, cwd: string): boolean {
  if (process.versions.pnp) return false;
  if (pm === 'npm') return true;

  // Release admission reads installed metadata from the usual node_modules paths.
  if (pm === 'yarn') {
    // Berry emits a JSON string; Classic emits a log record for config values.
    const linker = runPackageManager(pm, cwd, ['config', 'get', 'nodeLinker', '--json'], true);
    return linker === '"node-modules"' || linker === '"pnpm"';
  }
  const get = (key: string) => runPackageManager(pm, cwd, ['config', 'get', key], true);
  if (
    get('node-linker') === 'pnp' ||
    get('symlink') === 'false' ||
    get('enable-modules-dir') === 'false'
  ) {
    return false;
  }
  const modulesDir = get('modules-dir');
  return (
    modulesDir === 'undefined' || path.resolve(cwd, modulesDir) === path.join(cwd, 'node_modules')
  );
}

function runPackageManager(
  pm: PackageManager,
  cwd: string,
  args: string[],
  capture = false
): string {
  // Windows: spawnSync needs shell:true to resolve npm/yarn/pnpm via .cmd shims.
  // Node 18.20+ blocks .cmd/.bat under shell:false (CVE-2024-27980 mitigation).
  const isWindows = process.platform === 'win32';
  const result = spawnSync(pm, args, {
    cwd,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    shell: isWindows,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${pm} ${args.join(' ')} exited with code ${result.status ?? 'unknown'}`);
  }
  return result.stdout?.trim() ?? '';
}

export async function readProjectPackageJson(cwd: string): Promise<Record<string, unknown> | null> {
  const packageJsonPath = path.join(cwd, 'package.json');
  if (!(await fileExists(packageJsonPath))) return null;
  return readJsonFile(packageJsonPath) as Promise<Record<string, unknown>>;
}

export function readInstalledPackageMetadata(
  cwd: string,
  packageName: string
): { name?: unknown; version?: unknown } | null {
  // Follow consumer node_modules ancestors, including hoisted/symlinked
  // packages, without executing exports or using global CommonJS lookup paths.
  for (let directory = path.resolve(cwd); ; directory = path.dirname(directory)) {
    try {
      const manifest: unknown = JSON.parse(
        readFileSync(path.join(directory, 'node_modules', packageName, 'package.json'), 'utf8')
      );
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw new Error('Invalid package metadata');
      }
      return manifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (path.dirname(directory) === directory) return null;
  }
}

export function hasPackage(
  projectPkg: Record<string, unknown> | null,
  packageName: string
): boolean {
  if (!projectPkg) return false;
  const deps = projectPkg.dependencies as Record<string, unknown> | undefined;
  const devDeps = projectPkg.devDependencies as Record<string, unknown> | undefined;
  const peerDeps = projectPkg.peerDependencies as Record<string, unknown> | undefined;
  const optDeps = projectPkg.optionalDependencies as Record<string, unknown> | undefined;
  return Boolean(
    deps?.[packageName] ||
    devDeps?.[packageName] ||
    peerDeps?.[packageName] ||
    optDeps?.[packageName]
  );
}

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

/** Read-only release admission for add. The initial check returns declared packages still missing.
 * Exact declarations may precede the project's first install. Local sources and
 * npm aliases additionally need installed identity; their spec alone cannot
 * prove that the package under the official name belongs to this release.
 */
export function assertRequiredProtoUiRelease({
  cwd,
  projectPkg,
  requiredPackages,
  packageManager,
  afterInstall = false,
}: {
  cwd: string;
  projectPkg: Record<string, unknown>;
  requiredPackages: readonly string[];
  packageManager: PackageManager;
  afterInstall?: boolean;
}): string[] {
  const issues: string[] = [];
  const affected = new Set<string>();
  const undeclaredPackages: string[] = [];
  const uninstalledDeclarations: string[] = [];

  for (const packageName of new Set(requiredPackages)) {
    if (!packageName.startsWith('@proto.ui/')) continue;
    const declarations = dependencyFields.flatMap((field) => {
      const values = projectPkg[field] as Record<string, unknown> | undefined;
      return values && Object.hasOwn(values, packageName)
        ? [{ field, value: values[packageName] }]
        : [];
    });
    if (!declarations.length) {
      if (afterInstall) undeclaredPackages.push(packageName);
      continue;
    }

    const report = (detail: string) => {
      affected.add(packageName);
      issues.push(`${packageName}: ${detail}`);
    };
    let requiresInstalledIdentity = false;
    for (const { field, value } of declarations) {
      if (value === CLI_RELEASE_VERSION) continue;
      if (
        typeof value === 'string' &&
        (/^(?:file|link|workspace):.+/.test(value) ||
          value === `npm:${packageName}@${CLI_RELEASE_VERSION}`)
      ) {
        requiresInstalledIdentity = true;
        continue;
      }
      report(`${field} declares ${JSON.stringify(value)}; expected ${CLI_RELEASE_VERSION}`);
    }

    try {
      const installed = readInstalledPackageMetadata(cwd, packageName);
      if (installed) {
        if (installed.name !== packageName || installed.version !== CLI_RELEASE_VERSION) {
          report(
            `installed identity is ${JSON.stringify(installed.name)}@${JSON.stringify(installed.version)}; expected ${packageName}@${CLI_RELEASE_VERSION}`
          );
        }
      } else if (requiresInstalledIdentity) {
        report('local source or npm alias has no installed package identity to verify');
      } else {
        uninstalledDeclarations.push(packageName);
      }
    } catch {
      report('installed package metadata is unreadable or invalid');
    }
  }

  if (issues.length) {
    const command = formatInstallCommand(
      packageManager,
      [...affected].map((name) => toExactProtoUiInstallSpec(name)),
      { exact: true }
    );
    throw new Error(
      `Proto UI release mismatch: this CLI requires ${CLI_RELEASE_VERSION}.\n` +
        issues.map((issue) => `  - ${issue}`).join('\n') +
        `\nAlign required packages with "${command}" and remove conflicting declarations from other dependency sections before retrying.` +
        '\nLocal sources and npm aliases must already resolve to the expected official package name and exact version.' +
        (afterInstall ? '' : ' No project files were changed.')
    );
  }
  if (undeclaredPackages.length > 0) {
    throw new Error(
      `Required Proto UI packages were not declared in package.json after ${packageManager} install: ${undeclaredPackages.join(', ')}.`
    );
  }
  if (afterInstall && uninstalledDeclarations.length > 0) {
    throw new Error(
      `Required Proto UI packages are still missing after ${packageManager} install: ${uninstalledDeclarations.join(', ')}.`
    );
  }
  return uninstalledDeclarations;
}
