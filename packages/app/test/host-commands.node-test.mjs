import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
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

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const documents = readFileSync(
  path.join(repository, 'internal/compiler/examples/context-owned-async-tabs.proto.ts.txt'),
  'utf8'
);

function shellWord(value) {
  return process.platform === 'win32'
    ? `"${value.replaceAll('"', '""')}"`
    : `'${value.replaceAll("'", `'\\''`)}'`;
}

const command = (stage) => [process.execPath, 'host.mjs', stage].map(shellWord).join(' ');

/** The host checks the generated Rust it receives; it does not compile or execute Rust.
 * Actual GPUI execution is covered by the native consumer, independently of CLI orchestration. */
const hostSource = `
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const stage = process.argv[2];
const plan = JSON.parse(readFileSync('plan.json', 'utf8'));
const source = readFileSync('src/generated/DocumentReader.rs', 'utf8');
assert.ok(source.includes('pub struct DocumentReader'));
assert.ok(source.includes(JSON.stringify(plan.selection)));
if (stage === 'build') writeFileSync('host-artifact.rs', source);
else if (plan.requiresBuild) assert.equal(readFileSync('host-artifact.rs', 'utf8'), source);
appendFileSync('events.jsonl', JSON.stringify({ stage, source }) + '\\n');

if (plan.exitStatus?.[stage] !== undefined) process.exit(plan.exitStatus[stage]);
if (plan.hold === stage || plan.failWithWorker === stage) {
  const worker = spawn(process.execPath, ['worker.mjs'], {
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  worker.once('message', ({ port }) => {
    process.stdout.write('worker http://127.0.0.1:' + port + '\\n', () => {
      if (plan.failWithWorker === stage) process.exit(23);
    });
  });
} else if (plan.fail === stage) process.exit(23);
`;

const workerSource = `
import { createServer } from 'node:http';
const server = createServer((_, response) => response.end('running'));
server.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
`;

function project(
  t,
  host = { build: command('build'), run: command('run'), package: command('package') }
) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-host-commands-')));
  const root = path.join(directory, 'native app');
  const closers = [];
  t.after(async () => {
    for (const close of closers) await close();
    rmSync(directory, { recursive: true, force: true });
  });
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  for (const name of ['app', 'compiler']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  const at = (file) => path.join(root, file);
  const put = (file, text) => {
    mkdirSync(path.dirname(at(file)), { recursive: true });
    writeFileSync(at(file), text);
  };
  const config = {
    target: 'gpui',
    components: [{ source: 'src/documents.proto.ts', name: 'DocumentReader' }],
    bindings: { gpui: { 'authoring.load-tab': { path: 'crate::loader::load_document' } } },
    host,
  };
  const configure = () =>
    put(
      'proto.config.ts',
      `import { defineConfig } from '@proto.ui/app';\nexport default defineConfig(${JSON.stringify(config)});\n`
    );
  const plan = (value = {}) =>
    put('plan.json', JSON.stringify({ selection: 'alpha', requiresBuild: true, ...value }));
  const events = () =>
    existsSync(at('events.jsonl'))
      ? readFileSync(at('events.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((row) => JSON.parse(row))
      : [];
  put('src/documents.proto.ts', documents);
  put('host.mjs', hostSource);
  put('worker.mjs', workerSource);
  configure();
  plan();
  return { root, at, put, config, configure, plan, events, closers };
}

function start(app, command) {
  const child = spawn(process.execPath, [cli, command], {
    cwd: app.root,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const waiting = new Set();
  const state = { child, output: '', status: undefined };
  const read = (chunk) => {
    state.output += String(chunk);
    for (const check of waiting) check();
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  state.ended = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => {
      state.status = status;
      state.signal = signal;
      for (const check of waiting) check();
      resolve(state);
    });
  });
  app.closers.push(async () => {
    try {
      if (process.platform === 'win32') child.kill('SIGKILL');
      else process.kill(-child.pid, 'SIGKILL');
    } catch {
      // The process group has already ended.
    }
    await state.ended;
  });
  state.printed = (pattern) =>
    new Promise((resolve, reject) => {
      const finish = (error, value) => {
        clearTimeout(timeout);
        waiting.delete(check);
        if (error) reject(error);
        else resolve(value);
      };
      const check = () => {
        const found = pattern.exec(state.output);
        if (found) finish(undefined, found[1]);
        else if (state.status !== undefined)
          finish(new Error(`pui ended before ${pattern}:\n${state.output}`));
      };
      const timeout = setTimeout(
        () => finish(new Error(`Timed out before ${pattern}:\n${state.output}`)),
        30_000
      );
      waiting.add(check);
      check();
    });
  return state;
}

test(
  'build, run and package hand fresh GPUI document-reader output to the host in order',
  { timeout: 60_000 },
  async (t) => {
    const app = project(t);
    for (const verb of ['build', 'run', 'package']) {
      const selection = `selection-${verb}`;
      app.put(
        'src/documents.proto.ts',
        documents.replace("default: 'alpha'", `default: '${selection}'`)
      );
      app.plan({ selection });
      const result = await start(app, verb).ended;
      assert.equal(result.status, 0, result.output);
      const generated = readFileSync(app.at('src/generated/DocumentReader.rs'), 'utf8');
      const latest = app.events().at(-1);
      assert.equal(latest.stage, verb === 'build' ? 'build' : verb);
      assert.equal(latest.source, generated);
    }
    assert.deepEqual(
      app.events().map(({ stage }) => stage),
      ['build', 'build', 'run', 'build', 'package']
    );
    assert.equal(app.events()[0].source.includes('selection-package'), false);
  }
);

test(
  'run and package can invoke their host directly when host.build is absent',
  { timeout: 60_000 },
  async (t) => {
    for (const verb of ['run', 'package']) {
      const app = project(t, { [verb]: command(verb) });
      app.plan({ requiresBuild: false });
      const result = await start(app, verb).ended;
      assert.equal(result.status, 0, result.output);
      assert.deepEqual(
        app.events().map(({ stage }) => stage),
        [verb]
      );
      assert.equal(existsSync(app.at('host-artifact.rs')), false);
    }
  }
);

test(
  'a missing required host command is rejected before generation or host.build',
  { timeout: 60_000 },
  async (t) => {
    for (const verb of ['run', 'package']) {
      const app = project(t, { build: command('build') });
      app.put('src/documents.proto.ts', 'export default { this source is deliberately invalid');
      const result = await start(app, verb).ended;
      assert.equal(result.status, 64, result.output);
      assert.ok(result.output.includes(`host.${verb}`), result.output);
      assert.equal(existsSync(app.at('src/generated')), false);
      assert.deepEqual(app.events(), []);
    }
  }
);

test(
  'whitespace-only host commands are invalid before generation',
  { timeout: 60_000 },
  async (t) => {
    for (const key of ['build', 'run', 'package']) {
      const app = project(t);
      app.config.host[key] = ' \t\n ';
      app.configure();
      const result = await start(app, key).ended;
      assert.equal(result.status, 64, result.output);
      assert.ok(result.output.includes(`host.${key}`), result.output);
      assert.equal(existsSync(app.at('src/generated')), false);
      assert.deepEqual(app.events(), []);
    }
  }
);

test(
  'failed compilation and an unbound extern never launch a host with last-good output',
  { timeout: 60_000 },
  async (t) => {
    const app = project(t);
    const initial = await start(app, 'build').ended;
    assert.equal(initial.status, 0, initial.output);
    const original = readFileSync(app.at('src/generated/DocumentReader.rs'), 'utf8');
    app.put('src/documents.proto.ts', 'export default { this source is deliberately invalid');
    const invalid = await start(app, 'run').ended;
    assert.equal(invalid.status, 1, invalid.output);
    app.put('src/documents.proto.ts', documents);
    app.config.bindings = {};
    app.configure();
    const unbound = await start(app, 'package').ended;
    assert.equal(unbound.status, 2, unbound.output);
    assert.match(unbound.output, /extern-unbound/);
    assert.deepEqual(
      app.events().map(({ stage }) => stage),
      ['build']
    );
    assert.equal(readFileSync(app.at('src/generated/DocumentReader.rs'), 'utf8'), original);
  }
);

test(
  'a failing build prevents either terminal stage and terminal failures remain failures',
  { timeout: 60_000 },
  async (t) => {
    for (const [verb, fail, expected] of [
      ['run', 'build', ['build']],
      ['package', 'build', ['build']],
      ['run', 'run', ['build', 'run']],
      ['package', 'package', ['build', 'package']],
    ]) {
      const app = project(t);
      app.plan({ fail });
      const result = await start(app, verb).ended;
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /status 23/);
      assert.deepEqual(
        app.events().map(({ stage }) => stage),
        expected
      );
    }
  }
);

test(
  'a host build that reports interruption stops the pipeline without reporting success',
  { timeout: 60_000 },
  async (t) => {
    for (const [verb, status] of [
      ['run', 130],
      ['package', 143],
    ]) {
      const app = project(t);
      app.plan({ exitStatus: { build: status } });
      const result = await start(app, verb).ended;
      assert.equal(result.status, 1, result.output);
      assert.deepEqual(
        app.events().map(({ stage }) => stage),
        ['build']
      );
    }
  }
);

test(
  'an interrupted build stops descendants and cannot start run; run interruption also cleans up',
  {
    timeout: 60_000,
    skip: process.platform === 'win32' && 'POSIX signals and process groups',
  },
  async (t) => {
    for (const [hold, signal, expected] of [
      ['build', 'SIGINT', ['build']],
      ['run', 'SIGTERM', ['build', 'run']],
    ]) {
      const app = project(t);
      app.plan({ hold });
      const running = start(app, 'run');
      const url = await running.printed(/^worker (\S+)$/m);
      assert.equal(await (await fetch(url)).text(), 'running');
      running.child.kill(signal);
      const result = await running.ended;
      assert.equal(result.status, 1, result.output);
      await assert.rejects(fetch(url), 'the host worker must stop with the pui invocation');
      assert.deepEqual(
        app.events().map(({ stage }) => stage),
        expected
      );
    }
  }
);

test(
  'a host build that exits unsuccessfully cannot leave its worker running or start package',
  {
    timeout: 60_000,
    skip: process.platform === 'win32' && 'POSIX process-family cleanup',
  },
  async (t) => {
    const app = project(t);
    app.plan({ failWithWorker: 'build' });
    const running = start(app, 'package');
    const url = await running.printed(/^worker (\S+)$/m);
    const result = await running.ended;
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /status 23/);
    await assert.rejects(fetch(url), 'an orphaned host worker must be stopped');
    assert.deepEqual(
      app.events().map(({ stage }) => stage),
      ['build']
    );
  }
);
