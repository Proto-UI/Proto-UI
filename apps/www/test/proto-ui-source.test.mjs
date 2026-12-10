// @vitest-environment node
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createProtoUiSourcePlugin, resolveProtoUiSource } from '../src/utils/proto-ui-source.mjs';

const require = createRequire(import.meta.url);
const astroRequire = createRequire(require.resolve('astro/package.json'));
const { createServer } = await import(pathToFileURL(astroRequire.resolve('vite')).href);
const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));
const fixtureDirectory = path.join(repositoryRoot, '.cache');

async function withViteConsumer(repository, consumerSource, run) {
  await mkdir(fixtureDirectory, { recursive: true });
  const root = await mkdtemp(path.join(fixtureDirectory, 'pui-source-consumer-'));
  const consumerPath = path.join(root, 'consumer.mjs');
  await writeFile(consumerPath, consumerSource);
  let server;
  try {
    server = await createServer({
      root,
      configFile: false,
      plugins: [createProtoUiSourcePlugin({ repositoryRoot: repository })],
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });
    return await run(server);
  } finally {
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
}

describe('website Proto UI source resolver', () => {
  it('loads a real Vite consumer from the current manifest-selected source export', async () => {
    const result = await withViteConsumer(
      repositoryRoot,
      "import { getActiveAsHookContext } from '@proto.ui/core/internal';\nexport const selected = typeof getActiveAsHookContext;\n",
      (server) => server.ssrLoadModule('/consumer.mjs')
    );

    expect(result.selected).toBe('function');
    expect(resolveProtoUiSource('@proto.ui/core/internal')).toBe(
      path.join(repositoryRoot, 'packages/core/src/internal.ts').split(path.sep).join('/')
    );
  });

  it('rejects a wrong-but-existing import target in an isolated manifest consumer', async () => {
    await mkdir(fixtureDirectory, { recursive: true });
    const fixtureRoot = await mkdtemp(path.join(fixtureDirectory, 'pui-source-manifest-'));
    const sourcePackage = path.join(repositoryRoot, 'packages/core');
    const fixturePackage = path.join(fixtureRoot, 'packages/core');
    await mkdir(fixturePackage, { recursive: true });
    await cp(path.join(sourcePackage, 'src'), path.join(fixturePackage, 'src'), {
      recursive: true,
    });
    const manifest = JSON.parse(await readFile(path.join(sourcePackage, 'package.json'), 'utf8'));
    manifest.exports['./internal'].import = './dist/index.js';
    await writeFile(path.join(fixturePackage, 'package.json'), JSON.stringify(manifest, null, 2));
    try {
      const wrongTarget = resolveProtoUiSource('@proto.ui/core/internal', {
        repositoryRoot: fixtureRoot,
      });
      expect(wrongTarget).toBe(path.join(fixturePackage, 'src/index.ts').split(path.sep).join('/'));
      expect(wrongTarget).not.toBe(
        path.join(fixturePackage, 'src/internal.ts').split(path.sep).join('/')
      );

      const observed = await withViteConsumer(
        fixtureRoot,
        "import { getActiveAsHookContext } from '@proto.ui/core/internal';\nexport const selected = typeof getActiveAsHookContext;\n",
        async (server) => {
          try {
            return { module: await server.ssrLoadModule('/consumer.mjs') };
          } catch (error) {
            return { error };
          }
        }
      );

      if (observed.error) {
        expect(String(observed.error)).toMatch(
          /getActiveAsHookContext|not exported|does not provide/i
        );
      } else {
        expect(observed.module.selected).not.toBe('function');
      }
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  });

  it('handles null restrictions, nested conditionals, wildcard precedence, multi-star targets, and traversal guards', async () => {
    await mkdir(fixtureDirectory, { recursive: true });
    const fixtureRoot = await mkdtemp(path.join(fixtureDirectory, 'pui-source-exports-'));
    const pkgRoot = path.join(fixtureRoot, 'packages/demo');
    const outsideFile = path.join(fixtureRoot, 'packages/outside.ts');
    await mkdir(path.join(pkgRoot, 'src/icons'), { recursive: true });
    await mkdir(path.join(pkgRoot, 'src/internal'), { recursive: true });
    await mkdir(path.join(pkgRoot, 'src/button'), { recursive: true });
    await writeFile(outsideFile, 'export const outside = true;\n');
    await writeFile(path.join(pkgRoot, 'src/index.ts'), 'export const root = true;\n');
    await writeFile(path.join(pkgRoot, 'src/special.ts'), 'export const special = true;\n');
    await writeFile(path.join(pkgRoot, 'src/custom-special.ts'), 'export const custom = true;\n');
    await writeFile(path.join(pkgRoot, 'src/icons/star.ts'), 'export const icon = true;\n');
    await writeFile(
      path.join(pkgRoot, 'src/icons/star-custom.ts'),
      'export const customIcon = true;\n'
    );
    await writeFile(path.join(pkgRoot, 'src/internal/secret.ts'), 'export const secret = true;\n');
    await writeFile(path.join(pkgRoot, 'src/blocked.ts'), 'export const blocked = true;\n');
    await writeFile(path.join(pkgRoot, 'src/nested.ts'), 'export const nested = true;\n');
    await writeFile(path.join(pkgRoot, 'src/button/button.ts'), 'export const button = true;\n');

    const manifest = {
      name: '@proto.ui/demo',
      exports: {
        '.': { import: { types: './dist/index.d.ts', default: './dist/index.js' } },
        './exact-null': null,
        './*': './dist/*.js',
        './special': './dist/custom-special.js',
        './icons/*': './dist/icons/*-custom.js',
        './internal/*': null,
        './blocked': { import: null, default: './dist/blocked.js' },
        './nested': { import: { types: './dist/nested.d.ts', default: './dist/nested.js' } },
        './components/*': './dist/*/*.js',
      },
    };
    await writeFile(path.join(pkgRoot, 'package.json'), JSON.stringify(manifest, null, 2));

    const shorthandPkgRoot = path.join(fixtureRoot, 'packages/shorthand');
    await mkdir(path.join(shorthandPkgRoot, 'src'), { recursive: true });
    await writeFile(path.join(shorthandPkgRoot, 'src/index.ts'), 'export const ok = true;\n');
    await writeFile(
      path.join(shorthandPkgRoot, 'package.json'),
      JSON.stringify({ name: '@proto.ui/shorthand', exports: './dist/index.js' }, null, 2)
    );

    const norm = (filePath) => filePath.split(path.sep).join('/');
    try {
      // Null-restricted subpaths return null without throwing or falling through to "./*".
      expect(
        resolveProtoUiSource('@proto.ui/demo/exact-null', { repositoryRoot: fixtureRoot })
      ).toBeNull();
      expect(
        resolveProtoUiSource('@proto.ui/demo/internal/secret', { repositoryRoot: fixtureRoot })
      ).toBeNull();
      expect(
        resolveProtoUiSource('@proto.ui/demo/blocked', { repositoryRoot: fixtureRoot })
      ).toBeNull();

      // Nested conditional exports resolve without crashing on non-string intermediate objects.
      expect(resolveProtoUiSource('@proto.ui/demo', { repositoryRoot: fixtureRoot })).toBe(
        norm(path.join(pkgRoot, 'src/index.ts'))
      );
      expect(resolveProtoUiSource('@proto.ui/demo/nested', { repositoryRoot: fixtureRoot })).toBe(
        norm(path.join(pkgRoot, 'src/nested.ts'))
      );

      // Exact match and longer-prefix wildcard win over earlier broader "./*" pattern.
      expect(resolveProtoUiSource('@proto.ui/demo/special', { repositoryRoot: fixtureRoot })).toBe(
        norm(path.join(pkgRoot, 'src/custom-special.ts'))
      );
      expect(
        resolveProtoUiSource('@proto.ui/demo/icons/star', { repositoryRoot: fixtureRoot })
      ).toBe(norm(path.join(pkgRoot, 'src/icons/star-custom.ts')));

      // Multiple "*" placeholders in export targets are all substituted.
      expect(
        resolveProtoUiSource('@proto.ui/demo/components/button', { repositoryRoot: fixtureRoot })
      ).toBe(norm(path.join(pkgRoot, 'src/button/button.ts')));

      // Shorthand string exports resolve root only.
      expect(resolveProtoUiSource('@proto.ui/shorthand', { repositoryRoot: fixtureRoot })).toBe(
        norm(path.join(shorthandPkgRoot, 'src/index.ts'))
      );
      expect(
        resolveProtoUiSource('@proto.ui/shorthand/sub', { repositoryRoot: fixtureRoot })
      ).toBeNull();

      // Traversal outside packageRoot fails closed.
      expect(
        resolveProtoUiSource('@proto.ui/demo/../../outside', { repositoryRoot: fixtureRoot })
      ).toBeNull();
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  });
});
