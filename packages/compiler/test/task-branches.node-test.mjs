import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const fixture = new URL(
  './fixtures/authoring-task-branches/branches.proto.ts.txt',
  import.meta.url
);
const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

/** Keep the authored task bodies intact; give each task a separate entry and a controlled await. */
function independentlyStartedTasks(component) {
  const ir = structuredClone(component);
  for (const task of ir.behaviors.filter((behavior) => behavior.phase === 'task')) {
    const binding = {
      ...task.binding,
      id: `test:start:${task.binding.id}`,
      name: `start_${task.binding.name}`,
    };
    const param = { ...task.params[0], id: `test:duration:${task.binding.id}` };
    ir.behaviors.push({
      binding,
      phase: 'action',
      params: [param],
      dependencies: [],
      body: [
        {
          kind: 'call',
          effect: 'start',
          fn: task.binding.id,
          args: [{ kind: 'ref', id: param.id }],
          source: task.binding.source,
        },
      ],
    });
    ir.actions.push({ name: task.binding.name, fn: binding.id });
  }
  const field = ir.fields.find((field) => field.binding.name === 'fired');
  const projection = { ...field.binding, id: 'test:read:fired', name: 'readFired' };
  ir.behaviors.push({
    binding: projection,
    phase: 'pure',
    params: [],
    dependencies: [field.binding.id],
    body: [
      {
        kind: 'return',
        value: { kind: 'state', id: field.binding.id },
        source: field.binding.source,
      },
    ],
  });
  ir.projections.push({ name: 'fired', fn: projection.id });
  ir.externs = ir.externs.map(({ intrinsic, ...external }) => ({
    ...external,
    name: 'fixture.branch-delay',
  }));
  return ir;
}

const mount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() {
      const host = document.body.appendChild(document.createElement('div'));
      const ref = createRef(), root = createRoot(host);
      flushSync(() => root.render(createElement(TaskBranches, {ref})));
      return { handle: ref.current, host, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp } from 'vue';
    function mount() {
      const host = document.body.appendChild(document.createElement('div'));
      const app = createApp(TaskBranches), handle = app.mount(host);
      return { handle, host, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount() {
      const vm = new TaskBranches(); vm.$mount(); document.body.append(vm.$el);
      return { handle: vm.handle, host: vm.$el, dispose() { vm.$destroy(); vm.$el.remove(); } };
    }`,
  'web-components': `customElements.define('task-branch-probe', TaskBranches);
    function mount() {
      const handle = new TaskBranches(); document.body.append(handle);
      return { handle, host: handle.shadowRoot ?? handle, dispose() { handle.remove(); } };
    }`,
};

const client = `
  import { TaskBranches } from 'generated:TaskBranches';
  import { pending } from 'controlled-delay';
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  window.runBranch = async (name, duration, replies) => {
    const instance = mount(), { handle, host } = instance;
    const trace = [];
    const record = async () => {
      for (let frame = 0; frame < 10 && host.textContent !== handle.status; frame++)
        await new Promise(resolve => requestAnimationFrame(resolve));
      trace.push({ status: handle.status, fired: handle.fired, pending: pending.map(item => item.duration), rendered: host.textContent });
    };
    try {
      const outcome = handle[name](duration).status;
      await tick(); await record();
      for (const reply of replies) {
        const request = pending.shift();
        if (!request) throw new Error('Task lost its continuation before the expected await.');
        request.resolve(reply);
        await tick(); await record();
      }
      return { outcome, trace };
    } finally {
      instance.dispose();
      if (pending.length) throw new Error('Task left an unexpected pending await.');
    }
  };
`;

const observation = (status, fired = 0, pending = []) => ({
  status,
  fired,
  pending,
  rendered: status,
});
const ok = (value) => ({ kind: 'ok', value });
const error = { kind: 'err', error: 'invalid-duration' };
const scenarios = [
  ['guarded', 0, [], [observation('after')]],
  ['guarded', 5, [ok(7)], [observation('start', 0, [5]), observation('after', 7)]],
  ['guarded', 5, [error], [observation('start', 0, [5]), observation('after')]],
  ['retried', 5, [ok(7)], [observation('idle', 0, [5]), observation('done')]],
  [
    'retried',
    -1,
    [error, ok(8)],
    [observation('idle', 0, [-1]), observation('invalid-duration', 0, [-1]), observation('done')],
  ],
  ['nested', 0, [], [observation('nested')]],
  ['nested', 5, [], [observation('nested')]],
  ['nested', 12, [ok(9)], [observation('idle', 0, [12]), observation('nested')]],
];

test('branch awaits resume the source continuation for skipped, successful, failed and nested paths', async (t) => {
  const result = authoredSource(fixture, 'TaskBranches');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const component = independentlyStartedTasks(result.component);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets)) {
    await t.test(target, async () => {
      const bundle = await build({
        stdin: { contents: mount[target] + client, resolveDir: compiler },
        bundle: true,
        write: false,
        define: {
          'process.env.NODE_ENV': '"production"',
          __VUE_OPTIONS_API__: 'true',
          __VUE_PROD_DEVTOOLS__: 'false',
        },
        ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
        plugins: [
          {
            name: 'controlled-branch-fixture',
            setup(builder) {
              builder.onResolve(
                { filter: /^(generated:TaskBranches|controlled-delay)$/ },
                ({ path }) => ({ path, namespace: 'branch-fixture' })
              );
              builder.onLoad({ filter: /.*/, namespace: 'branch-fixture' }, ({ path }) => ({
                contents:
                  path === 'controlled-delay'
                    ? 'export const pending = []; export function delay(duration) { return new Promise(resolve => pending.push({ duration, resolve })); }'
                    : emit(component, {
                        bindings: {
                          'fixture.branch-delay': { module: 'controlled-delay', export: 'delay' },
                        },
                      }),
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        for (const [name, duration, replies, trace] of scenarios) {
          assert.deepEqual(
            await page.evaluate(
              ([name, duration, replies]) => window.runBranch(name, duration, replies),
              [name, duration, replies]
            ),
            { outcome: 'committed', trace },
            `${target}/${name}/${duration}/${JSON.stringify(replies)}`
          );
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
});
