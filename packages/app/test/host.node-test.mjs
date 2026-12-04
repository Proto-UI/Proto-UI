import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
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
import { chromium } from 'playwright-core';
import { runCli } from '../src/cli.ts';

const app = fileURLToPath(new URL('../', import.meta.url));
const compiler = fileURLToPath(new URL('../../compiler/', import.meta.url));
const cli = path.join(app, 'src/cli-entry.mjs');
const manifest = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** What differs between the templates: the host's own type check, and what the two
 * Toggles show after an edit when the second was switched off before it. React replaces
 * the regenerated component alone, so the application's state stays. Vue creates the
 * component that imports it anew, here the application's root, and its state starts over. */
const TEMPLATES = {
  'react-vite': {
    check: 'typescript/bin/tsc',
    afterEdit: ['Uncontrolled Idle', 'Controlled Idle'],
  },
  'vue-vite': {
    check: 'vue-tsc/bin/vue-tsc.js',
    afterEdit: ['Uncontrolled Idle', 'Controlled Active'],
  },
};

/** A scratch directory. What a test registers with `first` runs before the directory
 * goes, so that a process ends before its files do. */
function workspace(t) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-host-')));
  const closers = [];
  t.after(async () => {
    for (const close of closers) await Promise.resolve(close()).catch(() => {});
    rmSync(directory, { recursive: true, force: true });
  });
  return { directory, first: (close) => closers.push(close) };
}

/** Start `pui dev` on a project. It leads its own process group, which holds its host
 * too, so a test that fails can end them together. */
function startDev(root, first) {
  const dev = spawn(process.execPath, [cli, 'dev', '--root', root], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const run = { dev, output: '' };
  run.ended = new Promise((resolve) => dev.once('exit', (status) => resolve(status)));
  first(() => {
    try {
      process.kill(-dev.pid, 'SIGKILL');
    } catch {
      // Both processes ended in the test.
    }
    return run.ended;
  });
  const waiting = new Set();
  const read = (chunk) => {
    run.output += String(chunk).replace(/\x1b\[[0-9;]*m/g, '');
    for (const check of waiting) check();
  };
  dev.stdout.on('data', read);
  dev.stderr.on('data', read);
  /** The first group of `pattern` once the output holds it. */
  run.printed = (pattern) =>
    new Promise((resolve, reject) => {
      const check = () => {
        const found = pattern.exec(run.output);
        if (!found) return;
        waiting.delete(check);
        resolve(found[1]);
      };
      waiting.add(check);
      check();
      run.ended.then((status) =>
        reject(new Error(`pui dev ended with ${status} before ${pattern}:\n${run.output}`))
      );
    });
  return run;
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
 * template names exactly these versions, so the project runs what its manifest asks for.
 * React is copied: an installed project has its own, apart from the one the linked
 * compiler's support files find in this checkout. */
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
    if (name === 'react' || name === 'react-dom') {
      cpSync(realpathSync(target), path.join(modules, name), { recursive: true });
    } else {
      symlinkSync(realpathSync(target), path.join(modules, name), 'dir');
    }
  }
  if (wanted.dependencies['react-dom']) {
    symlinkSync(
      path.join(realpathSync(path.join(app, 'node_modules/react-dom')), '../scheduler'),
      path.join(modules, 'scheduler'),
      'dir'
    );
  }
  symlinkSync(path.join(modules, 'vite/bin/vite.js'), path.join(modules, '.bin/vite'));
  return wanted;
}

test('pui create writes a project that builds, type-checks and bundles, and only into an empty place', async (t) => {
  const { directory } = workspace(t);
  const root = path.join(directory, 'My App');
  // An empty directory that is already there is a place for a project too.
  mkdirSync(root);

  const created = await pui(['create', 'My App'], directory);
  assert.equal(created.status, 0, created.stderr);
  assert.match(created.stdout, /^created My App \(react-vite, 12 files\)\n/);
  assert.match(created.stdout, /\n {2}cd 'My App'\n {2}pnpm install\n/);
  const project = install(root);
  assert.equal(project.name, 'my-app');
  assert.equal(project.dependencies['@proto.ui/compiler'], `link:${compiler.replace(/\/$/, '')}`);
  assert.equal(
    readFileSync(path.join(root, '.gitignore'), 'utf8'),
    'node_modules\ndist\n*.local\n'
  );
  assert.match(readFileSync(path.join(root, 'index.html'), 'utf8'), /<title>my-app<\/title>/);

  // The second attempt changes nothing in the project that is there.
  const again = await pui(['create', 'My App'], directory);
  assert.equal(again.status, 64);
  assert.match(again.stderr, /My App exists and is not an empty directory/);
  mkdirSync(path.join(directory, 'kept'));
  writeFileSync(path.join(directory, 'kept/.keep'), '');
  assert.equal((await pui(['create', 'kept'], directory)).status, 64);
  const unknown = await pui(['create', 'other', '--template', 'svelte'], directory);
  assert.equal(unknown.status, 64);
  assert.match(unknown.stderr, /Unknown template "svelte"\. Templates: react-vite, vue-vite\./);
  // A place that cannot be written is reported in one line and leaves nothing behind.
  const blocked = await pui(['create', 'kept/.keep/app'], directory);
  assert.equal(blocked.status, 64);
  assert.match(blocked.stderr, /^Cannot write the project to [^\n]*kept\/\.keep\/app: [^\n]+\n$/);

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [template, { check }] of Object.entries(TEMPLATES)) {
    const at = template === 'react-vite' ? root : path.join(directory, template);
    if (at !== root) {
      const other = await pui(['create', template, '--template', template], directory);
      assert.equal(other.status, 0, other.stderr);
      assert.match(other.stdout, new RegExp(`^created ${template} \\(${template}, 12 files\\)\n`));
      install(at);
    }
    const built = await pui(['build', '--root', at], directory);
    assert.equal(built.status, 0, built.stderr);
    assert.match(
      built.stdout,
      /^built  src\/prototypes\/toggle\.proto\.ts -> src\/generated\/Toggle\.ts /
    );
    const node = (script, ...args) =>
      spawnSync(process.execPath, [path.join(at, 'node_modules', script), ...args], {
        cwd: at,
        encoding: 'utf8',
      });
    // The host's own checker accepts the application with the generated source in it.
    const checked = node(check, '-b');
    assert.equal(checked.status, 0, `${template}\n${checked.stdout}${checked.stderr}`);

    // The production bundle runs. For React it holds one React, the project's own.
    const bundled = node('vite/bin/vite.js', 'build');
    assert.equal(bundled.status, 0, `${template}\n${bundled.stdout}${bundled.stderr}`);
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('http://app.test/**', (route) => {
      const file = new URL(route.request().url()).pathname;
      return route.fulfill({ path: path.join(at, 'dist', file === '/' ? 'index.html' : file) });
    });
    await page.goto('http://app.test/');
    // A page that fails to start says why at once.
    const failed = new Promise((resolve, reject) => page.once('pageerror', reject));
    await Promise.race([page.locator('button.toggle').first().click(), failed]);
    assert.deepEqual(
      [await page.locator('button.toggle').allTextContents(), errors],
      // A button names what it switches and its state in its own text.
      [['Uncontrolled On', 'Controlled On'], []],
      template
    );
    await page.close();
  }
});

test('pui dev runs the host: a Prototype edit reaches the page without a reload, and both end together', async (t) => {
  const { directory, first } = workspace(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  first(() => browser.close());
  for (const [template, { afterEdit }] of Object.entries(TEMPLATES)) {
    const root = path.join(directory, template);
    assert.equal((await pui(['create', template, '--template', template], directory)).status, 0);
    install(root);

    const run = startDev(root, first);
    const url = await run.printed(/Local:\s+(http:\/\/\S+)/);
    // The host starts after the first build.
    assert.match(
      run.output,
      /built  src\/prototypes\/toggle\.proto\.ts[^\n]*\nready  watching 1 unit\nhost   vite\n/
    );

    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);
    const toggles = page.locator('button.toggle');
    await toggles.first().click();
    await toggles.last().click();
    // The second Toggle shows the application's own state, which is now off.
    assert.deepEqual(await toggles.allTextContents(), ['Uncontrolled On', 'Controlled Off']);
    await page.evaluate(() => void (window.loadedOnce = true));

    const source = path.join(root, 'src/prototypes/toggle.proto.ts');
    writeFileSync(
      source,
      readFileSync(source, 'utf8').replace(`? 'On' : 'Off'`, `? 'Active' : 'Idle'`)
    );
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button.toggle')].every((button) =>
        /(Active|Idle)$/.test(button.textContent)
      )
    );
    // The page was not loaded again. The regenerated component was mounted anew, and what
    // else started over is the host's own rule for a changed module.
    assert.deepEqual(await toggles.allTextContents(), afterEdit, template);
    assert.equal(await page.evaluate(() => window.loadedOnce), true, template);
    assert.deepEqual(errors, [], template);
    await page.close();

    run.dev.kill('SIGINT');
    assert.equal(await run.ended, 0, run.output);
    await assert.rejects(fetch(url), `${template}: the host stopped with pui dev`);
  }
});

test('pui dev ends every process of its host when it alone is asked to stop, and reports a host that failed', async (t) => {
  const { directory, first } = workspace(t);
  const root = path.join(directory, 'app');
  assert.equal((await pui(['create', 'app'], directory)).status, 0);
  install(root);
  // A host that serves until it ends, so that a request tells whether it still runs.
  writeFileSync(
    path.join(root, 'host.mjs'),
    `import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
const [mode] = process.argv.slice(2);
if (mode === 'exit') process.exit(Number(process.env.STATUS));
if (mode === 'stay') process.on('SIGTERM', () => console.log('asked'));
if (mode === 'deaf') process.on('SIGINT', () => {});
// A wrapper ends at an interrupt, and the server it started does not.
if (mode === 'wrap') {
  spawn(process.execPath, ['host.mjs', 'deaf'], { stdio: 'inherit' });
  console.log('wrapper ' + process.pid);
} else {
  createServer((request, response) => response.end('up')).listen(0, '127.0.0.1', function () {
    console.log('up http://127.0.0.1:' + this.address().port);
  });
}
`
  );
  const config = path.join(root, 'proto.config.ts');
  const template = readFileSync(config, 'utf8');
  const host = (command) =>
    writeFileSync(config, template.replace(`'vite'`, JSON.stringify(command)));

  // Each command keeps a shell between `pui dev` and the host, which a signal to the
  // shell alone would leave running. A second request ends a host that ignores the first.
  for (const [command, ...signals] of [
    ['node host.mjs | cat', 'SIGTERM'],
    ['true && node host.mjs stay', 'SIGINT', 'SIGINT'],
    ['node host.mjs', 'SIGHUP'],
    // An interrupt typed in the terminal ends the command, and a server that ignores it
    // stays behind and no longer leads back to the command. Here the command alone is
    // interrupted, so that it has certainly ended when \`pui dev\` looks for its processes.
    ['node host.mjs wrap', 'WRAPPER'],
  ]) {
    host(command);
    const run = startDev(root, first);
    const url = await run.printed(/^up (\S+)$/m);
    assert.equal(await (await fetch(url)).text(), 'up');
    if (signals[0] === 'WRAPPER') {
      process.kill(Number(await run.printed(/^wrapper (\d+)$/m)), 'SIGINT');
    } else run.dev.kill(signals[0]);
    if (signals[1]) {
      await run.printed(/^(asked)$/m);
      run.dev.kill(signals[1]);
    }
    assert.equal(await run.ended, 0, `${command}\n${run.output}`);
    await assert.rejects(fetch(url), `${command}: the host stopped with pui dev`);
  }

  // A leading assignment is part of the command, as in a package script.
  host('STATUS=3 node host.mjs exit');
  const failed = spawnSync(process.execPath, [cli, 'dev', '--root', root], { encoding: 'utf8' });
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stderr, /error  "STATUS=3 node host\.mjs exit" ended with status 3\n/);
  assert.equal(existsSync(path.join(root, 'src/generated/Toggle.ts')), true);
});
