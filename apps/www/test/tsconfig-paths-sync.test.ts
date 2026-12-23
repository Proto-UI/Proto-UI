// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface TsConfigLike {
  compilerOptions?: {
    baseUrl?: string;
    paths?: Record<string, string[]>;
  };
}

interface PackageJsonLike {
  exports?: Record<string, string | Record<string, string>>;
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(path.join(repoRoot, relativePath), 'utf8')) as T;
}

function isRequiredSyncedPathKey(key: string): boolean {
  return (
    key.startsWith('@proto.ui/module-') ||
    key.startsWith('@proto.ui/core/') ||
    key.startsWith('@proto.ui/adapter-') ||
    key.startsWith('@proto.ui/compiler/') ||
    (key.startsWith('@proto.ui/prototypes-base/') && key.endsWith('/proto'))
  );
}

function resolveTsconfigPath(
  specifier: string,
  paths: Record<string, string[]>,
  baseDir: string
): string | null {
  let candidates: string[] | undefined;

  if (Object.prototype.hasOwnProperty.call(paths, specifier)) {
    candidates = paths[specifier];
  } else {
    let bestPattern: string | null = null;
    let bestPrefixLength = -1;
    let bestWildcard = '';

    for (const pattern of Object.keys(paths)) {
      const starIndex = pattern.indexOf('*');
      if (starIndex === -1) continue;
      const prefix = pattern.slice(0, starIndex);
      const suffix = pattern.slice(starIndex + 1);
      if (
        specifier.length >= prefix.length + suffix.length &&
        specifier.startsWith(prefix) &&
        specifier.endsWith(suffix) &&
        prefix.length > bestPrefixLength
      ) {
        bestPattern = pattern;
        bestPrefixLength = prefix.length;
        bestWildcard = specifier.slice(prefix.length, specifier.length - suffix.length);
      }
    }

    if (bestPattern !== null) {
      candidates = paths[bestPattern]?.map((target) => target.replace('*', bestWildcard));
    }
  }

  if (!candidates) return null;

  for (const candidate of candidates) {
    const resolved = path.resolve(baseDir, candidate);
    if (resolved.endsWith('.ts') && existsSync(resolved)) {
      return resolved;
    }
  }

  return null;
}

describe('apps/www/tsconfig.json path mappings', () => {
  const rootTsconfig = readJson<TsConfigLike>('tsconfig.json');
  const wwwTsconfig = readJson<TsConfigLike>('apps/www/tsconfig.json');
  const compilerPkg = readJson<PackageJsonLike>('packages/compiler/package.json');

  const rootPaths = rootTsconfig.compilerOptions?.paths ?? {};
  const wwwPaths = wwwTsconfig.compilerOptions?.paths ?? {};
  const wwwBaseDir = path.resolve(
    repoRoot,
    'apps/www',
    wwwTsconfig.compilerOptions?.baseUrl ?? '.'
  );

  it('keeps workspace subpath mappings in sync with root tsconfig.json', () => {
    expect(wwwBaseDir).toBe(repoRoot);

    const requiredKeys = Object.keys(rootPaths).filter(isRequiredSyncedPathKey);
    expect(requiredKeys.length).toBeGreaterThan(0);

    for (const key of requiredKeys) {
      expect(wwwPaths[key], `apps/www/tsconfig.json missing or drifted path "${key}"`).toEqual(
        rootPaths[key]
      );
    }
  });

  it('places @proto.ui/module-*/web* patterns before the wildcard @proto.ui/module-*', () => {
    const wwwKeys = Object.keys(wwwPaths);
    const genericModuleIndex = wwwKeys.indexOf('@proto.ui/module-*');
    expect(genericModuleIndex).toBeGreaterThan(-1);

    const moduleWebKeys = wwwKeys.filter((key) => /^@proto\.ui\/module-[^/]+\/web/.test(key));
    expect(moduleWebKeys).toContain('@proto.ui/module-base/web/*');
    expect(moduleWebKeys).toContain('@proto.ui/module-*/web');

    for (const key of moduleWebKeys) {
      expect(
        wwwKeys.indexOf(key),
        `"${key}" must appear before "@proto.ui/module-*" in apps/www/tsconfig.json`
      ).toBeLessThan(genericModuleIndex);
    }
  });

  it('resolves every @proto.ui/compiler/support/* export to an existing .ts file on disk', () => {
    const supportExports = Object.entries(compilerPkg.exports ?? {}).filter(([subpath]) =>
      subpath.startsWith('./support/')
    );
    expect(supportExports.length).toBeGreaterThan(0);

    for (const [subpath, target] of supportExports) {
      const specifier = `@proto.ui/compiler/${subpath.slice('./'.length)}`;
      const resolved = resolveTsconfigPath(specifier, wwwPaths, wwwBaseDir);
      expect(resolved, `${specifier} must resolve to an existing .ts file`).not.toBeNull();
      const exportPath = typeof target === 'string' ? target : (target.types ?? target.default);
      expect(exportPath, `${specifier} export target`).toBeDefined();
      expect(resolved).toBe(path.resolve(repoRoot, 'packages/compiler', exportPath!));
    }
  });
});
