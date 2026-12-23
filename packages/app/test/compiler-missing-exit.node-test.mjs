import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { produceComponentIR as produceRealComponentIR } from '@proto.ui/compiler/producer';
import { validateComponent } from '@proto.ui/compiler/targets/validate';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const selfPath = fileURLToPath(import.meta.url);
const toggleSource = readFileSync(
  path.join(repository, 'internal/compiler/examples/controlled-toggle.proto.ts.txt'),
  'utf8'
);

function createProject(t, target) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-compiler-missing-')));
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
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src/toggle.proto.ts'), toggleSource);
  writeFileSync(
    path.join(root, 'proto.config.ts'),
    `import { defineConfig } from '@proto.ui/app';\nexport default defineConfig({ target: '${target}' });\n`
  );
  return root;
}

if (typeof mock.module !== 'function') {
  // ESM module mocking needs a Node flag that the package's plain `node --test` script does
  // not pass; run this file once in a child process with that flag instead.
  test('compiler-missing target lowering classification runs with module mocks enabled', () => {
    const env = { ...process.env, NO_COLOR: '1' };
    // Avoid node:test's recursive-run guard from the outer test worker.
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_TEST_WORKER_ID;
    const child = spawnSync(
      process.execPath,
      ['--experimental-test-module-mocks', '--test', '--test-reporter=tap', selfPath],
      {
        encoding: 'utf8',
        env,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 60_000,
      }
    );
    assert.ifError(child.error);
    const detail = `child stdout:\n${child.stdout}\nchild stderr:\n${child.stderr}`;
    assert.equal(child.status, 0, detail);
    assert.match(
      child.stdout,
      /^ok 1 - target-lowering compiler-missing diagnostics map to unavailable and exit 2$/m,
      detail
    );
    assert.match(child.stdout, /^# pass 1$/m, detail);
    assert.match(child.stdout, /^# fail 0$/m, detail);
  });
} else {
  test('target-lowering compiler-missing diagnostics map to unavailable and exit 2', async (t) => {
    let produced = 0;
    t.mock.module('@proto.ui/compiler/producer', {
      exports: {
        produceComponentIR(program, entry) {
          const result = produceRealComponentIR(program, entry);
          if (result.status !== 'produced') return result;
          // Source-authored recursion is rejected by the producer before lowering. Give the
          // real target emitters a valid IR (still accepted by validateComponent) whose action
          // recurses so target lowering itself throws ComponentIRDiagnostic('compiler-missing').
          const component = structuredClone(result.component);
          const action = component.behaviors.find((behavior) => behavior.phase === 'action');
          assert.ok(action, 'expected a phase action behavior');
          action.body.push({
            kind: 'call',
            fn: action.binding.id,
            args: [],
            source: action.source,
          });
          validateComponent(component);
          produced += 1;
          return { ...result, component };
        },
      },
    });

    const { compileUnit, exitStatus } = await import('../src/compile.ts');
    const { loadProject } = await import('../src/project.ts');
    const { check } = await import('../src/check.ts');
    const { runCli } = await import('../src/cli.ts');

    for (const target of ['react', 'web-components']) {
      const root = createProject(t, target);
      const project = await loadProject(root);

      const compiled = await compileUnit(project, project.units[0]);
      assert.equal(compiled.ok, false, target);
      assert.equal(compiled.failure, 'unavailable', JSON.stringify(compiled));
      assert.equal(exitStatus(compiled.ok ? [] : [compiled.failure]), 2, target);
      assert.equal(compiled.diagnostics.length, 1);
      assert.equal(compiled.diagnostics[0].code, 'recursive-action');
      assert.equal(compiled.diagnostics[0].category, 'compiler-missing');

      const checked = await check(project);
      assert.equal(checked.ok, false, target);
      assert.equal(checked.exitCode, 2, JSON.stringify(checked));
      assert.equal(checked.units[0].status, 'unavailable');
      assert.equal(checked.units[0].diagnostics[0]?.code, 'recursive-action');
      assert.equal(checked.units[0].diagnostics[0]?.category, 'compiler-missing');

      for (const command of ['build', 'check']) {
        let stdout = '';
        let stderr = '';
        const status = await runCli([command, '--root', root], {
          cwd: root,
          stdout: { write: (text) => void (stdout += text) },
          stderr: { write: (text) => void (stderr += text) },
        });
        assert.equal(status, 2, `${target} pui ${command}: stdout=${stdout} stderr=${stderr}`);
        assert.match(stderr, /\[recursive-action\] \(compiler-missing\)/, `${target} ${command}`);
      }
    }
    assert.ok(produced > 0, 'real producer output was mutated before real target lowering');
  });
}
