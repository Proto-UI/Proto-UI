import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));

function fixture(run) {
  const cwd = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-lint-cli-'));
  try {
    return run(cwd, (args) =>
      spawnSync(process.execPath, [cli, 'lint', ...args], { cwd, encoding: 'utf8' })
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('CLI diagnoses bool violations using the imported helper type and performs no author execution', () =>
  fixture((cwd, run) => {
    writeFileSync(path.join(cwd, 'helper.ts'), 'export function value(): number { return 1; }\n');
    writeFileSync(
      path.join(cwd, 'sample.proto.ts'),
      `
    import { value as renamed } from './helper';
    if (renamed()) { const message = 'never run'; }
  `
    );
    const result = run(['sample.proto.ts', '--target', 'react', '--json']);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr, '');
    const report = JSON.parse(result.stdout);
    assert.equal(report.sourceValid, false);
    assert.equal(report.analysisComplete, true);
    assert.ok(report.diagnostics.some((item) => item.ruleId === 'proto/explicit-bool-condition'));
    assert.ok(report.sourceClosure.files.some((entry) => entry.path.endsWith('/helper.ts')));
    assert.equal(report.targets.react.compilable, false);
    assert.equal(existsSync(path.join(cwd, 'generated')), false);
  }));

test('a valid complete file reports analysisComplete: true and all six targets compilable', () =>
  fixture((cwd, run) => {
    writeFileSync(
      path.join(cwd, 'valid.proto.ts'),
      'export function same(a: number, b: number): boolean { return a == b; }\n'
    );
    const result = run(['valid.proto.ts', '--target', 'gpui', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.sourceValid, true);
    assert.equal(report.analysisComplete, true);
    assert.deepEqual(Object.keys(report.targets).sort(), [
      'flutter',
      'gpui',
      'react',
      'vue2',
      'vue3',
      'web-components',
    ]);
    assert.ok(Object.values(report.targets).every((target) => target.compilable === true));
  }));

test('configuration paths resolve real source closures without ambient Node or DOM admission', () =>
  fixture((cwd, run) => {
    writeFileSync(path.join(cwd, 'helper.ts'), 'export const count: number = 3;\n');
    writeFileSync(
      path.join(cwd, 'main.proto.ts'),
      "import { count } from '@fixture/helper'; if (count) {}\n"
    );
    writeFileSync(
      path.join(cwd, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@fixture/helper': ['./helper.ts'] },
          lib: ['es2024', 'dom'],
          types: ['node'],
        },
      })
    );
    const result = run(['main.proto.ts', '--project', 'tsconfig.json', '--json']);
    assert.equal(result.status, 1, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.ok(report.diagnostics.some((item) => item.ruleId === 'proto/explicit-bool-condition'));
    assert.ok(report.sourceClosure.files.some((entry) => entry.path.endsWith('/helper.ts')));
    assert.ok(
      !report.sourceClosure.files.some((entry) => /lib\.dom\.d\.ts|@types\/node/.test(entry.path))
    );
  }));

test('discovered and explicit project noCheck options cannot hide source type errors', () =>
  fixture((cwd, run) => {
    writeFileSync(path.join(cwd, 'main.proto.ts'), 'export const label: string = 1;\n');
    writeFileSync(
      path.join(cwd, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { noCheck: true } })
    );
    for (const projectArguments of [[], ['--project', 'tsconfig.json']]) {
      const result = run(['main.proto.ts', ...projectArguments, '--json']);
      assert.equal(result.status, 1, result.stderr);
      const report = JSON.parse(result.stdout);
      assert.equal(report.sourceValid, false);
      assert.equal(report.sourceClosure.compilerOptions.noCheck, false);
      assert.ok(
        report.diagnostics.some(
          (item) => item.code === 'PUI_TYPESCRIPT_2322' && item.category === 'source-invalid'
        )
      );
    }
  }));

test('nested project paths retain their defining config base instead of selecting a cwd shadow', () =>
  fixture((cwd, run) => {
    mkdirSync(path.join(cwd, 'project'));
    mkdirSync(path.join(cwd, 'config'));
    writeFileSync(path.join(cwd, 'helper.ts'), 'export const flag: number = 7;\n');
    writeFileSync(path.join(cwd, 'project/helper.ts'), 'export const flag: number = 8;\n');
    writeFileSync(path.join(cwd, 'config/helper.ts'), 'export const flag: boolean = true;\n');
    writeFileSync(
      path.join(cwd, 'config/base.json'),
      JSON.stringify({
        compilerOptions: {
          paths: { '@fixture/helper': ['./helper.ts'] },
        },
      })
    );
    writeFileSync(
      path.join(cwd, 'project/tsconfig.json'),
      JSON.stringify({ extends: '../config/base.json' })
    );
    writeFileSync(
      path.join(cwd, 'project/main.proto.ts'),
      "import { flag } from '@fixture/helper'; if (flag) {}\n"
    );
    const result = run(['project/main.proto.ts', '--project', 'project/tsconfig.json', '--json']);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.sourceValid, true);
    assert.equal(report.sourceClosure.complete, true);
    assert.ok(!report.diagnostics.some((item) => item.category === 'source-invalid'));
    assert.equal(
      report.sourceClosure.resolutions.find((item) => item.specifier === '@fixture/helper')
        .resolvedPath,
      path.join(cwd, 'config/helper.ts')
    );
    assert.ok(
      !report.sourceClosure.files.some(
        (item) =>
          item.path === path.join(cwd, 'helper.ts') ||
          item.path === path.join(cwd, 'project/helper.ts')
      )
    );
  }));

test('invalid CLI target and missing entries fail as invocation errors without writing outputs', () =>
  fixture((_cwd, run) => {
    for (const args of [
      [],
      ['sample.proto.ts', '--target', 'unknown'],
      ['sample.proto.ts', '--out', 'generated'],
    ]) {
      const result = run(args);
      assert.equal(result.status, 64);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /Usage: proto-compiler lint/);
    }
  }));

test('CLI accepts synchronous setup-local helpers and rejects quoted setup persistent captures', () =>
  fixture((cwd, run) => {
    writeFileSync(
      path.join(cwd, 'sync.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'cli-sync-helper',
  setup(def) {
    let count = 0;
    const step = () => { count = count + 1; };
    step();
    return (r) => r.el('span', {}, ['ok']);
  },
});
`
    );
    const ok = run(['sync.proto.ts', '--target', 'react', '--json']);
    assert.equal(ok.status, 0, ok.stderr);
    const okReport = JSON.parse(ok.stdout);
    assert.equal(okReport.sourceValid, true);
    assert.ok(!okReport.diagnostics.some((item) => item.category === 'source-invalid'));

    writeFileSync(
      path.join(cwd, 'quoted.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'cli-quoted-setup',
  'setup'(def) {
    let n = 0;
    const dec = def.action('dec', () => { (n)--; });
    def.expose.action('dec', dec);
    return (r) => r.el('span', {}, ['ok']);
  },
});
`
    );
    const bad = run(['quoted.proto.ts', '--target', 'react', '--json']);
    assert.equal(bad.status, 1, bad.stderr);
    const badReport = JSON.parse(bad.stdout);
    assert.equal(badReport.sourceValid, false);
    assert.ok(
      badReport.diagnostics.some(
        (item) =>
          item.code === 'PUI_PERSISTENT_CAPTURE' && item.ruleId === 'proto/persistent-capture-state'
      )
    );

    writeFileSync(
      path.join(cwd, 'alias-and-plain.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export const plain = {
  setup() {
    let hits = 0;
    const inc = () => { hits += 1; };
    return { inc };
  },
};
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'cli-alias-helper',
  setup(def) {
    let count = 0;
    function bump() { (count)++; }
    const step = bump;
    step();
    (bump as () => void)();
    return (r) => r.el('span', {}, ['ok']);
  },
});
`
    );
    const aliasOk = run(['alias-and-plain.proto.ts', '--target', 'react', '--json']);
    assert.equal(aliasOk.status, 0, aliasOk.stderr);
    const aliasReport = JSON.parse(aliasOk.stdout);
    assert.equal(aliasReport.sourceValid, true);
    assert.ok(!aliasReport.diagnostics.some((item) => item.category === 'source-invalid'));

    writeFileSync(
      path.join(cwd, 'non-null.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'cli-non-null',
  setup(def) {
    let n: number | undefined = 0;
    const bump = def.action('bump', () => { n!++; });
    def.expose.action('bump', bump);
    return (r) => r.el('span', {}, ['ok']);
  },
});
`
    );
    const nonNullBad = run(['non-null.proto.ts', '--target', 'react', '--json']);
    assert.equal(nonNullBad.status, 1, nonNullBad.stderr);
    const nonNullReport = JSON.parse(nonNullBad.stdout);
    assert.equal(nonNullReport.sourceValid, false);
    assert.ok(
      nonNullReport.diagnostics.some(
        (item) =>
          item.code === 'PUI_PERSISTENT_CAPTURE' && item.ruleId === 'proto/persistent-capture-state'
      )
    );
  }));

test('CLI target admission reports legal unlowered source as true, true, false plus informational backend-missing', () =>
  fixture((cwd, run) => {
    writeFileSync(
      path.join(cwd, 'wcname.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wcname', setup(def) {
  const act = def.action('constructor', () => {});
  def.expose.action('constructor', act);
  return view => view.el('div');
} });
`
    );
    const rejected = run(['wcname.proto.ts', '--target', 'web-components', '--json']);
    assert.equal(rejected.status, 2, rejected.stderr);
    assert.equal(rejected.stderr, '');
    const report = JSON.parse(rejected.stdout);
    assert.equal(report.sourceValid, true);
    assert.equal(report.analysisComplete, true);
    assert.equal(report.selectedTarget, 'web-components');
    assert.deepEqual(report.targets['web-components'], {
      compilable: false,
      reason: 'backend-missing',
    });
    assert.ok(!report.diagnostics.some((item) => item.category === 'source-invalid'));
    assert.ok(
      report.diagnostics.some(
        (item) =>
          item.code === 'host-name' &&
          item.category === 'backend-missing' &&
          item.severity === 'info'
      )
    );
    assert.equal(existsSync(path.join(cwd, 'generated')), false);

    const supported = run(['wcname.proto.ts', '--target', 'react', '--json']);
    assert.equal(supported.status, 0, supported.stderr);
    const supportedReport = JSON.parse(supported.stdout);
    assert.equal(supportedReport.sourceValid, true);
    assert.equal(supportedReport.analysisComplete, true);
    assert.equal(supportedReport.targets.react.compilable, true);
    assert.ok(!supportedReport.diagnostics.some((item) => item.category === 'backend-missing'));

    writeFileSync(
      path.join(cwd, 'barrel.ts'),
      `export type { default as Erased } from './wcname.proto';
export { default as Panel } from './wcname.proto';`
    );
    writeFileSync(
      path.join(cwd, 'entry.ts'),
      `export type * from './barrel';
export type { Panel as TypePanel } from './barrel';
export { type Panel as Inline, Erased as Forwarded, Panel as PublicPanel } from './barrel';`
    );
    const mixed = run(['entry.ts', '--target', 'web-components', '--json']);
    assert.equal(mixed.status, 2, mixed.stderr);
    const mixedReport = JSON.parse(mixed.stdout);
    // Skipping the live alias would lose host-name. Lowering any erased alias would fail
    // production for every target, including React.
    assert.ok(mixedReport.diagnostics.some((item) => item.code === 'host-name'));
    assert.equal(mixedReport.targets.react.compilable, true, mixed.stdout);
  }));

test('CLI target admission reports supported Prototype lowering as compilable on all six target IDs', () =>
  fixture((cwd, run) => {
    writeFileSync(
      path.join(cwd, 'supported.proto.ts'),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'status-panel', setup(def) {
  const act = def.action('run', () => {});
  def.expose.action('run', act);
  return view => view.el('div');
} });
`
    );
    for (const target of ['react', 'gpui', 'vue2', 'vue3', 'web-components', 'flutter']) {
      const result = run(['supported.proto.ts', '--target', target, '--json']);
      assert.equal(result.status, 0, `${target}: ${result.stderr}`);
      const report = JSON.parse(result.stdout);
      assert.equal(report.sourceValid, true, target);
      assert.equal(report.analysisComplete, true, target);
      assert.equal(report.selectedTarget, target);
      assert.equal(report.targets[target].compilable, true, target);
      assert.ok(
        Object.values(report.targets).every((entry) => entry.compilable === true),
        target
      );
      assert.equal(report.diagnostics.length, 0, target);
    }
  }));

test('CLI target admission differs between react and gpui when only gpui lowering is missing', () =>
  fixture((cwd, run) => {
    const file = 'press-start.proto.ts';
    writeFileSync(
      path.join(cwd, file),
      `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'press-start', setup(def) {
  const onStart = def.action('onStart', () => {});
  def.event.on('press.start', onStart);
  return view => view.el('div');
} });
`
    );
    const rejected = run([file, '--target', 'gpui', '--json']);
    assert.equal(rejected.status, 2, rejected.stderr);
    assert.equal(rejected.stderr, '');
    const report = JSON.parse(rejected.stdout);
    assert.equal(report.sourceValid, true);
    assert.equal(report.analysisComplete, true);
    assert.equal(report.selectedTarget, 'gpui');
    assert.deepEqual(report.targets.gpui, { compilable: false, reason: 'backend-missing' });
    assert.equal(report.targets.react.compilable, true);
    assert.ok(!report.diagnostics.some((item) => item.category === 'source-invalid'));
    assert.ok(
      report.diagnostics.some(
        (item) =>
          item.code === 'host-lowering' &&
          item.category === 'backend-missing' &&
          item.severity === 'info'
      )
    );
    assert.equal(existsSync(path.join(cwd, 'generated')), false);

    const compileGpui = spawnSync(
      process.execPath,
      [cli, 'compile', file, '--target', 'gpui', '--json'],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(compileGpui.status, 2, compileGpui.stderr);
    assert.ok(
      JSON.parse(compileGpui.stderr).diagnostics.some((item) => item.code === 'host-lowering')
    );

    const supported = run([file, '--target', 'react', '--json']);
    assert.equal(supported.status, 0, supported.stderr);
    const supportedReport = JSON.parse(supported.stdout);
    assert.equal(supportedReport.sourceValid, true);
    assert.equal(supportedReport.analysisComplete, true);
    assert.equal(supportedReport.selectedTarget, 'react');
    assert.equal(supportedReport.targets.react.compilable, true);
    assert.equal(supportedReport.diagnostics.length, 0);

    const compileReact = spawnSync(
      process.execPath,
      [cli, 'compile', file, '--target', 'react', '--json'],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(compileReact.status, 0, compileReact.stderr);
  }));

test('CLI target admission keeps an unbound target extern extern-unbound without claiming source-invalid', () =>
  fixture((cwd, run) => {
    const file = 'extern-target.proto.ts';
    writeFileSync(
      path.join(cwd, file),
      `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';
const readLabel = declareExtern<[key: string], string>({
  name: 'labels.browser', effect: 'after-state-commit', lifetime: 'task', async: true, targets: ['react', 'flutter'],
});
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'extern-target', setup(def) {
  const label = def.state.define<string>('label', { initialize: () => '' });
  const load = def.task('load', { policy: 'latest' }, async task => {
    const value = await task.await(readLabel, 'main');
    task.set(label, value);
  });
  const refresh = def.action('refresh', run => { run.start(load); });
  def.lifecycle.onCreated(refresh);
  return view => view.el('span', {}, [view.get(label)]);
} });
`
    );
    const rejected = run([file, '--target', 'gpui', '--json']);
    assert.equal(rejected.status, 2, rejected.stderr);
    assert.equal(rejected.stderr, '');
    const report = JSON.parse(rejected.stdout);
    assert.equal(report.sourceValid, true);
    assert.equal(report.analysisComplete, true);
    assert.equal(report.selectedTarget, 'gpui');
    assert.deepEqual(report.targets.gpui, { compilable: false, reason: 'backend-missing' });
    assert.ok(!report.diagnostics.some((item) => item.category === 'source-invalid'));
    assert.ok(
      report.diagnostics.some(
        (item) =>
          item.code === 'extern-unbound' &&
          item.category === 'extern-unbound' &&
          item.severity === 'info'
      )
    );
    assert.equal(existsSync(path.join(cwd, 'generated')), false);

    const compileGpui = spawnSync(
      process.execPath,
      [cli, 'compile', file, '--target', 'gpui', '--json'],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(compileGpui.status, 2, compileGpui.stderr);
    assert.ok(
      JSON.parse(compileGpui.stderr).diagnostics.some(
        (item) => item.code === 'extern-unbound' && item.category === 'extern-unbound'
      )
    );
  }));
