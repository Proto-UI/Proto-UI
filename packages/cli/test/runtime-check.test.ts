// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADAPTER_REGISTRY } from '../src/registry/adapters';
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
