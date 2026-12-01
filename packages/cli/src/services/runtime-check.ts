import semver from 'semver';
import {
  canRestoreProjectDependencies,
  formatInstallCommand,
  readInstalledPackageMetadata,
  type PackageManager,
} from './package-manager.js';
import type { Adapter } from '../registry/adapters.js';

export function ensureRuntimePackages({
  adapter,
  projectPkg,
  packageManager,
}: {
  adapter: Adapter;
  projectPkg: Record<string, unknown> | null;
  packageManager: PackageManager;
}): void {
  const missing = adapter.runtimePackages.filter(
    (runtime) => !hasProjectPackage(projectPkg, runtime.name)
  );

  if (missing.length > 0) {
    const installLine = formatInstallCommand(
      packageManager,
      runtimeInstallHint(
        adapter.id,
        missing.map((runtime) => runtime.name)
      )
    );
    throw new Error(
      [
        `[proto-ui] ${adapter.label} runtime is required for adapter "${adapter.id}".`,
        '',
        'Missing dependency:',
        ...missing.map((runtime) => `  ${runtime.name}`),
        '',
        'Install it first:',
        `  ${installLine}`,
      ].join('\n')
    );
  }

  for (const runtime of adapter.runtimePackages) {
    if (!runtime.versionRange) continue;
    const declaredRange = getProjectPackageRange(projectPkg, runtime.name);
    if (!declaredRange || !isCompatibleRuntimeRange(declaredRange, runtime.versionRange)) {
      throw new Error(
        `[proto-ui] ${adapter.label} runtime must satisfy ${runtime.versionRange}; ` +
          `the project declares ${runtime.name}@${declaredRange ?? 'an unrecognized version range'}.`
      );
    }
  }
}

export function ensureInstalledVueRuntime(
  cwd: string,
  adapter: Adapter,
  packageManager: PackageManager
): void {
  const runtime = adapter.runtimePackages.find((entry) => entry.name === 'vue');
  if (!runtime?.versionRange || process.versions.pnp) return;

  let installed;
  try {
    installed = readInstalledPackageMetadata(cwd, runtime.name);
  } catch {
    return;
  }
  if (installed?.name !== runtime.name || typeof installed.version !== 'string') return;
  const version = semver.valid(installed.version);
  if (
    version &&
    !semver.satisfies(version, runtime.versionRange) &&
    canRestoreProjectDependencies(packageManager, cwd)
  ) {
    throw new Error(
      `[proto-ui] ${adapter.label} runtime must satisfy ${runtime.versionRange}; ` +
        `the installed package is ${runtime.name}@${installed.version}.`
    );
  }
}

function hasProjectPackage(
  projectPkg: Record<string, unknown> | null,
  packageName: string
): boolean {
  if (!projectPkg) return false;
  return getProjectPackageRange(projectPkg, packageName) !== null;
}

function getProjectPackageRange(
  projectPkg: Record<string, unknown> | null,
  packageName: string
): string | null {
  if (!projectPkg) return null;
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const dependencies = projectPkg[field] as Record<string, unknown> | undefined;
    const value = dependencies?.[packageName];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function isCompatibleRuntimeRange(declaredRange: string, requiredRange: string): boolean {
  const normalized = declaredRange.replace(/^npm:vue@/, '').trim();
  if (requiredRange === '>=2.6.0 <2.7') {
    // Vue 2 admission stays limited to the supported 2.6 declaration forms.
    return (
      /^(?:v)?2\.6(?:\.\d+)?$/.test(normalized) ||
      /^~2\.6(?:\.\d+)?$/.test(normalized) ||
      /^2\.6(?:\.x|\.\*)?$/.test(normalized) ||
      /^>=\s*2\.6(?:\.0)?\s+<\s*2\.7(?:\.0)?$/.test(normalized)
    );
  }
  const range = semver.validRange(normalized);
  return range === null || semver.intersects(range, requiredRange);
}

function runtimeInstallHint(adapterId: string, missing: string[]): string[] {
  if (adapterId === 'react' && missing.includes('react')) {
    return ['react', 'react-dom'];
  }
  return missing;
}
