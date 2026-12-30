import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { dispatchPressCommit } from '../fixtures/dom-gestures.mjs';
import { loadGenerated } from '../fixtures/load-generated.mjs';
import { typecheckNativeModule } from '../fixtures/typecheck-native.mjs';
import { loadSources, mount, openDom, webEmitters } from '../fixtures/web-hosts.mjs';

const require = createRequire(import.meta.url);

// 每个入口都从 bundle 导出，避免 tree shaking 丢掉未被其他部件引用的模块。
async function buildBatch(target, batch) {
  try {
    typecheckNativeModule(
      batch.map(({ source }) => source),
      target
    );
    await build({
      stdin: {
        contents: batch.map((_, i) => `export * as part${i} from 'generated:${i}';`).join('\n'),
        loader: 'ts',
        resolveDir: import.meta.dirname,
      },
      bundle: true,
      format: 'esm',
      write: false,
      logLevel: 'silent',
      ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
      plugins: [
        {
          name: 'official-inventory',
          setup(builder) {
            builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
              path: path.slice('generated:'.length),
              namespace: 'generated',
            }));
            builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
              contents: batch[path].source,
              loader: 'ts',
              resolveDir: import.meta.dirname,
            }));
          },
        },
      ],
    });
    for (const { outcome } of batch) {
      outcome.nativeBuildVerified = true;
      delete outcome.nativeBuildReason;
    }
  } catch (error) {
    // 批量失败时单独定位错误，其他入口仍须独立通过检查。
    if (batch.length > 1) {
      const half = Math.floor(batch.length / 2);
      await buildBatch(target, batch.slice(0, half));
      await buildBatch(target, batch.slice(half));
      return;
    }
    const { outcome } = batch[0];
    outcome.nativeBuildReason = 'build-failed';
    outcome.nativeBuildError = error.actual?.join?.('\n') || error.message;
  }
}

// 两条执行路径分别核对预先指定的状态与事件，禁止从 Adapter 快照推导期望。
async function checkToggle(target, use) {
  const events = [];
  const view = await mount(
    target,
    {
      name: 'toggle',
      use,
      props: { defaultActive: true },
      events: ['activeChange'],
      children: ['Toggle'],
    },
    events
  );
  try {
    const root = view.host.firstElementChild;
    const press = () => view.run(() => dispatchPressCommit(root));
    const check = (active, changes) => {
      assert.equal(root.getAttribute('aria-pressed'), String(active));
      assert.deepEqual(
        events.splice(0),
        changes.map((active) => ['toggle', 'activeChange', { active }])
      );
    };
    assert.equal(root.getAttribute('role'), 'button');
    check(true, []);
    await press();
    check(false, [false]);
    await view.setProps({ defaultActive: true, disabled: true });
    await press();
    check(false, []);
    await view.setProps({ active: false });
    await press();
    check(false, [true]);
    await view.setProps({ active: true });
    check(true, []);
  } finally {
    await view.dispose();
  }
}

async function checkAdapter(row) {
  const { createReactAdapter, prototype } = await loadSources(`
    export { createReactAdapter } from './packages/adapters/react/src/index.ts';
    export { default as prototype } from ${JSON.stringify(`./${row.entry}`)};
  `);
  const adapt = createReactAdapter(require('react'));
  await checkToggle('adapter', adapt(prototype, { rootTag: 'div', schedule: (task) => task() }));
}

export async function verifyWebOutputs(rows, outputs) {
  const adapters = new Map();
  for (const target of Object.keys(webEmitters)) {
    const modules = rows.flatMap((row, index) => {
      const outcome = row.targets[target];
      if (!outcome.sourceGenerated) return [];
      const source = outputs[index][target];
      assert.ok(source, `${row.id} on ${target}`);
      return [{ row, outcome, source }];
    });
    for (let i = 0; i < modules.length; i += 256)
      await buildBatch(target, modules.slice(i, i + 256));
    for (const { row, outcome, source } of modules) {
      if (!outcome.nativeBuildVerified) {
        outcome.independentTraceReason = 'build-failed';
        continue;
      }
      if (row.subpath !== './toggle' || row.exportName !== 'default') {
        outcome.independentTraceReason = 'no-scenario';
        continue;
      }
      outcome.scenario = 'toggle-press-disabled-controlled';
      try {
        if (!adapters.size) openDom();
        if (!adapters.has(row.id)) adapters.set(row.id, checkAdapter(row));
        await adapters.get(row.id);
        const sdk = { vue2: 'vue2', vue3: 'vue' }[target];
        const vue = sdk && require(sdk);
        // Vue 2 的启动提示会写入 stdout，保留清单命令的纯 JSON 输出。
        const config = target === 'vue2' ? vue.config : undefined;
        const previous = config && { devtools: config.devtools, productionTip: config.productionTip };
        try {
          if (config) config.devtools = config.productionTip = false;
          const compiled = loadGenerated(source, vue ? { vue } : {});
          await checkToggle(target, compiled[row.producer.componentName]);
        } finally {
          if (config) Object.assign(config, previous);
        }
        outcome.independentTraceVerified = true;
        delete outcome.independentTraceReason;
      } catch (error) {
        outcome.independentTraceReason = 'trace-failed';
        outcome.independentTraceError = error.message;
      }
    }
  }
}
