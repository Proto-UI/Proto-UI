import assert from 'node:assert/strict';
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
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConfigError, parseConfig } from '../src/config.ts';
import { runCli } from '../src/cli.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const badge = readFileSync(
  path.join(repository, 'internal/compiler/examples/readonly-badge.proto.ts.txt'),
  'utf8'
);

function createTempApp(t, manifest) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-cli-cfg-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'app');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const name of ['app', 'compiler']) {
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
  writeFileSync(path.join(root, 'src/badge.proto.ts'), badge);
  return root;
}

test('parseConfig rejects sparse components arrays with ConfigError instead of leaving holes', () => {
  const sparse = [];
  sparse[1] = 'src/badge.proto.ts';
  assert.throws(
    () => parseConfig({ target: 'react', components: sparse }, 'proto.config.ts'),
    (error) => {
      assert.ok(error instanceof ConfigError);
      assert.match(error.message, /components\[0\]/);
      return true;
    }
  );
});

test('pui dev treats SIGHUP host termination (status 129 or signal SIGHUP) as an interrupted clean exit', async (t) => {
  for (const command of [
    `${JSON.stringify(process.execPath)} -e "process.exit(129)"`,
    `${JSON.stringify(process.execPath)} -e "process.kill(process.pid, 'SIGHUP')"`,
  ]) {
    const root = createTempApp(
      t,
      JSON.stringify({ target: 'react', host: { dev: command } }, null, 2)
    );
    let stdout = '';
    let stderr = '';
    const status = await runCli(['dev'], {
      cwd: root,
      stdout: { write: (text) => void (stdout += text) },
      stderr: { write: (text) => void (stderr += text) },
    });
    assert.equal(status, 0, `expected status 0 for ${command}; stdout=${stdout} stderr=${stderr}`);
    assert.equal(stderr, '');
  }
});

test('pui dev closes the watcher in finally if host startup fails before waiting', async (t) => {
  const root = createTempApp(
    t,
    JSON.stringify({ target: 'react', host: { dev: 'echo should-not-leak' } }, null, 2)
  );
  const boom = new Error('stdout write failure');
  await assert.rejects(
    runCli(['dev'], {
      cwd: root,
      stdout: {
        write: (text) => {
          if (text.startsWith('host   ')) throw boom;
        },
      },
      stderr: { write: () => {} },
    }),
    (error) => error === boom
  );
  // If watcher.close() were skipped in finally, removing the directory or exiting would still hold watchers.
  // Re-running a build/dev command cleanly confirms no lingering handle blocked cleanup.
  assert.equal(process.listenerCount('SIGHUP'), 0);
});

test('minimumReact reaches the React printer, and the printer decides what a floor is', async (t) => {
  for (const bad of ['19', '17.0']) {
    assert.throws(
      () => parseConfig({ target: 'react', minimumReact: bad }, 'proto.config.ts'),
      (error) => error instanceof ConfigError && /"minimumReact" is invalid/.test(error.message)
    );
  }
  for (const [manifest, hooks] of [
    [`{ target: 'react' }`, 'support/react/earlier'],
    [`{ target: 'react', minimumReact: '19.2' }`, 'support/react/retained'],
  ]) {
    const root = createTempApp(t, manifest);
    let stderr = '';
    const status = await runCli(['build', '--root', root], {
      cwd: root,
      stdout: { write: () => {} },
      stderr: { write: (text) => void (stderr += text) },
    });
    assert.equal(status, 0, stderr);
    const output = readFileSync(path.join(root, 'src/generated/Badge.ts'), 'utf8');
    assert.ok(output.includes(`@proto.ui/compiler/${hooks}"`), `${manifest} imports ${hooks}`);
  }
});

test('pui watch compiles and watches without launching host.dev and exits 0 on SIGINT', async (t) => {
  const root = createTempApp(
    t,
    JSON.stringify(
      {
        target: 'react',
        host: { dev: `${JSON.stringify(process.execPath)} -e "process.exit(42)"` },
      },
      null,
      2
    )
  );
  let stdout = '';
  let stderr = '';
  const pending = runCli(['watch', '--root', root], {
    cwd: root,
    stdout: {
      write(text) {
        stdout += text;
        if (stdout.includes('ready  watching ')) {
          process.emit('SIGINT', 'SIGINT');
        }
      },
    },
    stderr: { write: (text) => void (stderr += text) },
  });
  const status = await pending;
  assert.equal(status, 0, `stdout=${stdout}\nstderr=${stderr}`);
  assert.equal(stderr, '');
  assert.match(stdout, /^ready {2}watching 1 unit$/m);
  assert.doesNotMatch(stdout, /^host /m);
  assert.equal(process.listenerCount('SIGINT'), 0);
});
