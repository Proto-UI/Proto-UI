// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runAddCommand } from '../src/commands/add';
import { ADAPTER_REGISTRY } from '../src/registry/adapters';
import { CLI_RELEASE_VERSION } from '../src/services/package-manager';
import { ensureInstalledVueRuntime, ensureRuntimePackages } from '../src/services/runtime-check';

const adapter = ADAPTER_REGISTRY.vue;
const verifyDeclaration = (vue: string) =>
  ensureRuntimePackages({
    adapter,
    projectPkg: { dependencies: { vue } },
    packageManager: 'pnpm',
  });

describe('Vue 3 runtime admission', () => {
  it('uses the official adapter peer range', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../adapters/vue/package.json', import.meta.url), 'utf8')
    );
    expect(adapter.runtimePackages).toEqual([
      { name: 'vue', versionRange: manifest.peerDependencies.vue },
    ]);
  });

  it.each([
    '2.6.14',
    '^2.6.14',
    '2.7.x',
    '3.3.13',
    '<3.4.0',
    '^4.0.0',
    'npm:vue@~2.6.14',
    '3.5.0-rc.1',
  ])('rejects the incompatible Vue declaration %s', (vue) => {
    expect(() => verifyDeclaration(vue)).toThrow('Vue runtime must satisfy >=3.4.0 <4');
  });

  it.each([
    '3.4.0',
    '3.5.31',
    '^3.3.13',
    '^2.6.14 || ^3.5.31',
    'npm:vue@^3.5.0',
    'workspace:^',
    'link:../vue',
    'file:../vue',
    'https://example.com/vue.tgz',
    'next',
  ])('admits an intersecting or unresolved Vue declaration %s', (vue) => {
    expect(() => verifyDeclaration(vue)).not.toThrow();
  });

  it('checks the installed identity after admitting an intersecting declaration', () => {
    expect(() => verifyDeclaration('^2.6.14 || ^3.5.31')).not.toThrow();
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'pui-vue-runtime-'));
    try {
      const app = path.join(cwd, 'apps/site');
      const installed = path.join(cwd, 'node_modules/vue/package.json');
      mkdirSync(app, { recursive: true });
      mkdirSync(path.dirname(installed), { recursive: true });
      writeFileSync(installed, JSON.stringify({ name: 'vue', version: '2.6.14' }));
      expect(() => ensureInstalledVueRuntime(app, adapter, 'npm')).toThrow(
        'the installed package is vue@2.6.14'
      );
      writeFileSync(installed, JSON.stringify({ name: 'vue', version: '3.5.31' }));
      expect(() => ensureInstalledVueRuntime(app, adapter, 'npm')).not.toThrow();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('Vue 2 add installed runtime verification', () => {
  it.each(['2.7.16', '3.5.31'])(
    'rejects incompatible installed vue@%s in proto-ui add vue2 before writing config or facades, then succeeds with vue@2.6.14',
    async (installedVueVersion) => {
      const originalCwd = process.cwd();
      const cwd = mkdtempSync(path.join(os.tmpdir(), 'pui-vue2-add-runtime-'));
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        writeFileSync(
          path.join(cwd, 'package.json'),
          JSON.stringify({
            name: 'pui-vue2-add-runtime',
            private: true,
            dependencies: {
              vue: '2.6.14',
              '@proto.ui/adapter-vue2': CLI_RELEASE_VERSION,
              '@proto.ui/prototypes-base': CLI_RELEASE_VERSION,
            },
          })
        );
        for (const [pkgName, version] of [
          ['@proto.ui/adapter-vue2', CLI_RELEASE_VERSION],
          ['@proto.ui/prototypes-base', CLI_RELEASE_VERSION],
          ['vue', installedVueVersion],
        ] as const) {
          const pkgDir = path.join(cwd, 'node_modules', ...pkgName.split('/'));
          mkdirSync(pkgDir, { recursive: true });
          writeFileSync(
            path.join(pkgDir, 'package.json'),
            JSON.stringify({ name: pkgName, version })
          );
        }

        const configPath = path.join(cwd, 'proto-ui/config.json');
        mkdirSync(path.dirname(configPath), { recursive: true });
        const initialConfig = JSON.stringify({
          version: 1,
          rootDir: 'proto-ui',
          stylesDir: 'src/styles',
          styles: { enabled: false, preset: null },
          adapters: {},
          components: {},
        });
        writeFileSync(configPath, initialConfig);

        process.chdir(cwd);
        await expect(runAddCommand(['vue2', 'base-button', '--no-interactive'])).rejects.toThrow(
          `Vue 2 runtime must satisfy >=2.6.0 <2.7; the installed package is vue@${installedVueVersion}.`
        );
        expect(readFileSync(configPath, 'utf8')).toBe(initialConfig);
        expect(existsSync(path.join(cwd, 'proto-ui/components/vue2/index.js'))).toBe(false);

        writeFileSync(
          path.join(cwd, 'node_modules/vue/package.json'),
          JSON.stringify({ name: 'vue', version: '2.6.14' })
        );
        await expect(
          runAddCommand(['vue2', 'base-button', '--no-interactive'])
        ).resolves.toBeUndefined();
        expect(existsSync(path.join(cwd, 'proto-ui/components/vue2/index.js'))).toBe(true);
      } finally {
        logSpy.mockRestore();
        process.chdir(originalCwd);
        rmSync(cwd, { recursive: true, force: true });
      }
    }
  );
});
