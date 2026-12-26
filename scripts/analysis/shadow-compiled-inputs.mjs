import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { compiledWcPlugin } from '../../apps/www/scripts/compiled-wc-plugin.mjs';
import { dirname, relative, sep } from 'node:path';

const app = createRequire(new URL('../../apps/www/package.json', import.meta.url));

// 独立浏览器测试也要使用主站的声明图。分别打包磁盘上的两个 Checkbox
// 文件会各自创建 Context，导致 Indicator 无法找到 Root。
export function shadowCompiledPlugin(plugin = compiledWcPlugin()) {
  const namespace = 'linked-wc';
  const context = {
    meta: { watchMode: false },
    error(message) {
      throw new Error(message);
    },
  };
  return {
    name: 'shadow-compiled-wc',
    setup(build) {
      build.onLoad(
        { filter: /[/\\]generated[/\\]compiled[/\\]wc[/\\].*\.ts$/ },
        async ({ path }) => {
          const contents = await plugin.load.call(context, path);
          if (contents != null) return { contents, loader: 'ts' };
        }
      );
      build.onResolve(
        { filter: /^(?:\.\/|virtual:proto-ui\/wc\/)/ },
        async ({ path, importer, namespace: from }) => {
          const id = await plugin.resolveId(path, from === namespace ? `\0${importer}` : importer);
          if (id) return { namespace, path: id.slice(1) };
        }
      );
      build.onLoad({ filter: /.*/, namespace }, async ({ path }) => ({
        contents: await plugin.load.call(context, `\0${path}`),
        loader: 'js',
        resolveDir: dirname(app.resolve('./package.json')),
      }));
    },
  };
}

// 与直接导入主站组件的测试一样，在加载夹具时准备共享的声明图。
export async function prepareShadowCompiledPlugin() {
  const plugin = compiledWcPlugin();
  await plugin.api.prepare();
  return shadowCompiledPlugin(plugin);
}

// Compiler support exports resolve to TypeScript sources. Only generated WCs
// may cross that boundary, and only through the actual public package exports.
export function assertShadowCompiledInputs(inputs) {
  for (const id of [
    'brutalist-badge-root',
    'shadcn-button',
    'shadcn-checkbox-root',
    'shadcn-checkbox-indicator',
  ]) {
    assert.ok(inputs[`apps/www/src/generated/compiled/wc/${id}.ts`], `missing compiled ${id}`);
  }
  for (const [importer, { imports }] of Object.entries(inputs)) {
    for (const { path, original } of imports) {
      if (!/packages\/.+\/src\//.test(path)) continue;
      const support = 'packages/compiler/src/support/';
      if (importer.startsWith(support) && path.startsWith(support)) continue;
      const edge = `${importer} -> ${path}`;
      assert.ok(
        importer.startsWith('apps/www/src/generated/compiled/wc/') ||
          importer.startsWith('linked-wc:virtual:proto-ui/wc/shared/'),
        edge
      );
      assert.ok(original?.startsWith('@proto.ui/compiler/support/'), edge);
      assert.equal(path, relative(process.cwd(), app.resolve(original)).split(sep).join('/'), edge);
    }
  }
}
