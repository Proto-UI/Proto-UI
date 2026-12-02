import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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
import { chromium } from 'playwright-core';
import { runCli } from '../src/cli.ts';

const app = fileURLToPath(new URL('../', import.meta.url));
const compiler = fileURLToPath(new URL('../../compiler/', import.meta.url));
const cli = path.join(app, 'src/cli-entry.mjs');
const manifest = (file) => JSON.parse(readFileSync(file, 'utf8'));

function workspace(t) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-host-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

async function pui(args, cwd) {
  let stdout = '';
  let stderr = '';
  const status = await runCli(args, {
    cwd,
    stdout: { write: (text) => void (stdout += text) },
    stderr: { write: (text) => void (stderr += text) },
  });
  return { status, stdout, stderr };
}

/** Stand in for `pnpm install`: link the packages this workspace has installed. The
 * template names exactly these versions, so the project runs what its manifest asks for. */
function install(root) {
  const wanted = manifest(path.join(root, 'package.json'));
  const installed = {
    ...manifest(path.join(app, 'package.json')).devDependencies,
    typescript: manifest(path.join(compiler, 'package.json')).dependencies.typescript,
  };
  const modules = path.join(root, 'node_modules');
  mkdirSync(path.join(modules, '.bin'), { recursive: true });
  for (const [name, version] of Object.entries({
    ...wanted.dependencies,
    ...wanted.devDependencies,
  })) {
    const linked = version.startsWith('link:');
    if (!linked) assert.equal(version, installed[name], `the template's version of ${name}`);
    const target = linked
      ? version.slice('link:'.length)
      : path.join(name === 'typescript' ? compiler : app, 'node_modules', name);
    mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
    symlinkSync(realpathSync(target), path.join(modules, name), 'dir');
  }
  symlinkSync(path.join(modules, 'vite/bin/vite.js'), path.join(modules, '.bin/vite'));
  return wanted;
}

test('pui create writes a project that builds and type-checks, and only into an empty place', async (t) => {
  const directory = workspace(t);
  const root = path.join(directory, 'My App');

  const created = await pui(['create', 'My App'], directory);
  assert.equal(created.status, 0, created.stderr);
  assert.match(created.stdout, /^created My App \(react-vite, 10 files\)\n/);
  const project = install(root);
  assert.equal(project.name, 'my-app');
  assert.equal(project.dependencies['@proto.ui/compiler'], `link:${compiler.replace(/\/$/, '')}`);
  assert.equal(readFileSync(path.join(root, '.gitignore'), 'utf8'), 'node_modules\ndist\n');

  // The second attempt changes nothing in the project that is there.
  const again = await pui(['create', 'My App'], directory);
  assert.equal(again.status, 64);
  assert.match(again.stderr, /My App exists and is not an empty directory/);
  const unknown = await pui(['create', 'other', '--template', 'svelte'], directory);
  assert.equal(unknown.status, 64);
  assert.match(unknown.stderr, /Unknown template "svelte"\. Templates: react-vite\./);

  const built = await pui(['build', '--root', root], directory);
  assert.equal(built.status, 0, built.stderr);
  assert.match(
    built.stdout,
    /^built  src\/prototypes\/toggle\.proto\.ts -> src\/generated\/Toggle\.ts /
  );
  const checked = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', root],
    { encoding: 'utf8' }
  );
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
});

test('pui dev runs the host: a Prototype edit reaches the page without a reload, and both end together', async (t) => {
  const directory = workspace(t);
  const root = path.join(directory, 'app');
  assert.equal((await pui(['create', 'app'], directory)).status, 0);
  install(root);

  // Its own process group, so that a failing test can end the host with it.
  const dev = spawn(process.execPath, [cli, 'dev', '--root', root], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  t.after(() => {
    try {
      process.kill(-dev.pid, 'SIGKILL');
    } catch {
      // Both processes ended in the test.
    }
  });
  let output = '';
  const ended = new Promise((resolve) => dev.once('exit', (status) => resolve(status)));
  const url = await new Promise((resolve, reject) => {
    const read = (chunk) => {
      output += chunk;
      const local = /Local:\s+(http:\/\/\S+)/.exec(output.replace(/\x1b\[[0-9;]*m/g, ''));
      if (local) resolve(local[1]);
    };
    dev.stdout.on('data', read);
    dev.stderr.on('data', read);
    ended.then((status) => reject(new Error(`pui dev ended with ${status}:\n${output}`)));
  });
  // The host starts after the first build.
  assert.match(
    output,
    /built  src\/prototypes\/toggle\.proto\.ts[^\n]*\nready  watching 1 unit\nhost   vite\n/
  );

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  const labels = () => page.locator('button.toggle').allTextContents();
  await page.locator('button.toggle').first().click();
  assert.deepEqual(await labels(), ['On', 'On']);
  await page.evaluate(() => void (window.loadedOnce = true));

  const source = path.join(root, 'src/prototypes/toggle.proto.ts');
  writeFileSync(
    source,
    readFileSync(source, 'utf8').replace(`? 'On' : 'Off'`, `? 'Active' : 'Idle'`)
  );
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button.toggle')].every((button) =>
      ['Active', 'Idle'].includes(button.textContent)
    )
  );
  // The page was not loaded again: the application's state, which the controlled Toggle
  // shows, lived through the update. The regenerated component itself was mounted anew.
  assert.deepEqual(await labels(), ['Idle', 'Active']);
  assert.equal(await page.evaluate(() => window.loadedOnce), true);
  assert.deepEqual(errors, []);

  dev.kill('SIGINT');
  assert.equal(await ended, 0, output);
  await assert.rejects(fetch(url), 'the host stopped with pui dev');
});

test('pui dev ends with status 1 when the host command fails', async (t) => {
  const directory = workspace(t);
  const root = path.join(directory, 'app');
  assert.equal((await pui(['create', 'app'], directory)).status, 0);
  install(root);
  const config = path.join(root, 'proto.config.ts');
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace(`'vite'`, `'node -e "process.exit(3)"'`)
  );

  const dev = spawnSync(process.execPath, [cli, 'dev', '--root', root], { encoding: 'utf8' });
  assert.equal(dev.status, 1, dev.stdout + dev.stderr);
  assert.match(dev.stderr, /error  "node -e \\"process\.exit\(3\)\\"" ended with status 3\n/);
});
