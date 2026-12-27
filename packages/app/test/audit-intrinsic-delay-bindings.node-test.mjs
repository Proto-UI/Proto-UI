import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, check, loadProject } from '@proto.ui/app';
import { auditUnit } from '../src/audit.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));

function createProject(t, manifest, sources) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-wave9-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'app');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  for (const name of ['app', 'compiler', 'core']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  writeFileSync(
    path.join(root, 'proto.config.ts'),
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${manifest});\n`
  );
  for (const [file, text] of Object.entries(sources)) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

const DELAY_ONLY_PROTO = `import { definePrototype, delay } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'delay-only', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  setup(def) {
    const status = def.state.define<string>('status', { initialize: () => 'idle' });
    const timer = def.task<[number], void>('timer', { policy: 'latest' }, async (task, ms) => {
      task.set(status, 'waiting');
      const result = await task.await(delay, ms);
      task.set(status, result.kind === 'ok' ? 'done' : 'failed');
    });
    def.expose.action('start', def.action<[number], void>('start', (run, ms) => run.start(timer, ms)));
    def.expose.state('status', status);
    return (view) => view.el('span', {}, [view.get(status)]);
  },
});
`;

const DELAY_AND_EXTERN_PROTO = `import { declareExtern, definePrototype, delay } from '@proto.ui/core/authoring';
import type { Result } from '@proto.ui/core/authoring';

const fetchCount = declareExtern<[id: string], Result<number, string>>({
  name: 'fetchCount',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

export default definePrototype({
  name: 'delay-and-extern', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  setup(def) {
    const status = def.state.define<string>('status', { initialize: () => 'idle' });
    const job = def.task<[string], void>('job', { policy: 'latest' }, async (task, id) => {
      task.set(status, 'waiting');
      await task.await(delay, 25);
      const count = await task.await(fetchCount, id);
      task.set(status, count.kind === 'ok' ? 'done' : 'failed');
    });
    def.expose.action('runJob', def.action<[string], void>('runJob', (run, id) => run.start(job, id)));
    def.expose.state('status', status);
    return (view) => view.el('span', {}, [view.get(status)]);
  },
});
`;

test('check --audit succeeds for components using intrinsic delay with no extern bindings', async (t) => {
  const root = createProject(
    t,
    `{
      target: 'react',
      outDir: 'generated',
      components: [{ name: 'DelayOnly', source: 'src/delay-only.proto.ts' }],
    }`,
    {
      'src/delay-only.proto.ts': DELAY_ONLY_PROTO,
    }
  );

  const project = await loadProject(root);
  assert.equal((await build(project)).ok, true);
  const report = await check(project, { audit: true });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.units.length, 1);
  assert.ok(report.units[0].audit);
  assert.deepEqual(report.units[0].audit.boundExterns, {});
  assert.equal(typeof report.units[0].audit.minifiedBundleBytes, 'number');
});

test('check --audit filters intrinsic delay when project bindings exist for other externs', async (t) => {
  const root = createProject(
    t,
    `{
      target: 'react',
      outDir: 'generated',
      components: [{ name: 'DelayAndExtern', source: 'src/delay-and-extern.proto.ts' }],
      bindings: {
        react: {
          fetchCount: { module: './externs.ts', export: 'fetchCount' },
        },
      },
    }`,
    {
      'src/delay-and-extern.proto.ts': DELAY_AND_EXTERN_PROTO,
    }
  );

  const project = await loadProject(root);
  assert.equal((await build(project)).ok, true);
  const report = await check(project, { audit: true });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.units.length, 1);
  assert.ok(report.units[0].audit);
  assert.deepEqual(report.units[0].audit.boundExterns, {
    fetchCount: { module: './externs.ts', export: 'fetchCount' },
  });
});

test('auditUnit tolerates missing target bindings or unbound names defensively', async () => {
  const project = {
    root: repository,
    outDir: repository,
    bindings: {},
  };
  const unit = { target: 'react' };
  const result = await auditUnit(project, unit, 'export const ok = 1;\n', ['delay', 'missing']);
  assert.deepEqual(result.boundExterns, {});
  assert.equal(typeof result.minifiedBundleBytes, 'number');
});
