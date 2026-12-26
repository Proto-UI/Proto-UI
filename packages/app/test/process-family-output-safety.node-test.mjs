import assert from 'node:assert/strict';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, check, loadProject, watch } from '@proto.ui/app';
import { selectFamilyPids } from '../src/host.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const badge = readFileSync(
  path.join(repository, 'internal/compiler/examples/readonly-badge.proto.ts.txt'),
  'utf8'
);

function createProject(t, manifest, sources) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-reg-')));
  t.after(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const root = path.join(directory, 'app');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  for (const name of ['app', 'compiler']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  const put = (file, text) => {
    const dest = path.join(root, file);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  put(
    'proto.config.ts',
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${manifest});\n`
  );
  for (const [file, text] of Object.entries(sources)) put(file, text);
  return { root, put, at: (file) => path.join(root, file) };
}

test('selectFamilyPids preserves exact 64-bit session strings, guards cycles, and handles missing own session', () => {
  // Two 64-bit hex pointers that collide under Number/parseInt(..., 16) due to 53-bit float precision.
  const ownSession = 'fffffe24c8a10200';
  const detachedSession = 'fffffe24c8a10280';
  assert.equal(Number.parseInt(ownSession, 16), Number.parseInt(detachedSession, 16));

  const selected = selectFamilyPids({
    ownPid: 100,
    shell: 200,
    entries: [
      { pid: 100, parent: 1, session: ownSession },
      { pid: 200, parent: 100, session: ownSession },
      { pid: 201, parent: 200, session: ownSession },
      { pid: 202, parent: 200, session: detachedSession },
      { pid: 300, parent: 1, session: ownSession },
      { pid: 301, parent: 1, session: detachedSession },
    ],
    markedPids: [300, 301],
  });
  assert.deepEqual(selected, [200, 201, 300]);

  // Missing ownPid returns [] rather than matching absent sessions.
  assert.deepEqual(
    selectFamilyPids({
      ownPid: 999,
      shell: 200,
      entries: [{ pid: 200, parent: 1, session: ownSession }],
      markedPids: [500],
    }),
    []
  );

  // Parent-child cycle terminates without infinite recursion/OOM.
  const cyclic = selectFamilyPids({
    ownPid: 100,
    shell: 200,
    entries: [
      { pid: 100, parent: 1, session: ownSession },
      { pid: 200, parent: 201, session: ownSession },
      { pid: 201, parent: 200, session: ownSession },
    ],
  });
  assert.deepEqual(cyclic, [200, 201]);
});

test('selectFamilyPids traverses same-session descendants of marked stray processes without traversing ownPid or detached sessions', () => {
  const ownSession = 'fffffe24c8a10200';
  const detachedSession = 'fffffe24c8a10280';

  // Shell already exited (undefined); marked orphan 300 spawned unmarked child 301 and grandchild 302.
  const orphanedTree = selectFamilyPids({
    ownPid: 100,
    shell: undefined,
    entries: [
      { pid: 100, parent: 1, session: ownSession },
      { pid: 105, parent: 100, session: ownSession },
      { pid: 300, parent: 1, session: ownSession },
      { pid: 301, parent: 300, session: ownSession },
      { pid: 302, parent: 301, session: ownSession },
      { pid: 303, parent: 300, session: detachedSession },
      { pid: 400, parent: 1, session: detachedSession },
      { pid: 401, parent: 400, session: detachedSession },
      { pid: 402, parent: 400, session: ownSession },
    ],
    markedPids: [100, 300, 400],
  });
  assert.deepEqual(orphanedTree, [300, 301, 302]);

  // Live shell plus an orphaned marked subtree with a cycle: preserves shell-first order and terminates.
  const combined = selectFamilyPids({
    ownPid: 100,
    shell: 200,
    entries: [
      { pid: 100, parent: 1, session: ownSession },
      { pid: 200, parent: 100, session: ownSession },
      { pid: 201, parent: 200, session: ownSession },
      { pid: 300, parent: 301, session: ownSession },
      { pid: 301, parent: 300, session: ownSession },
    ],
    markedPids: [300],
  });
  assert.deepEqual(combined, [200, 201, 300, 301]);
});

test('build and check refuse to overwrite an unmanaged dangling symlink at an output path', async (t) => {
  const { root, at } = createProject(t, `{ target: 'react' }`, {
    'src/badge.proto.ts': badge,
  });
  mkdirSync(at('src/generated'), { recursive: true });
  const target = path.join(root, 'does-not-exist.ts');
  const link = at('src/generated/Badge.ts');
  symlinkSync(target, link);

  const project = await loadProject(root);
  const built = await build(project);
  assert.equal(built.ok, false);
  assert.equal(built.units[0].status, 'failed');
  assert.equal(built.units[0].failure, 'configuration');
  assert.match(built.units[0].diagnostics[0].message, /\.pui-outputs\.json does not list it/);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readlinkSync(link), target);

  const checked = await check(project);
  assert.equal(checked.ok, false);
  assert.equal(checked.units[0].status, 'unmanaged');
});

test('loadProject and build accept outDir starting with double dots inside the project root', async (t) => {
  const { root, at } = createProject(t, `{ target: 'react', outDir: '..generated' }`, {
    'src/badge.proto.ts': badge,
  });

  const project = await loadProject(root);
  assert.equal(project.outDir, at('..generated'));
  const built = await build(project);
  assert.equal(built.ok, true, JSON.stringify(built.units));
  assert.equal(built.units[0].status, 'written');
  assert.equal(built.units[0].output, at('..generated/Badge.ts'));
});

test('watch does not emit spurious error events after an initial build failure', async (t) => {
  const { root, at, put } = createProject(t, `{ target: 'react' }`, {
    'src/badge.proto.ts': badge,
  });
  // Make .pui-outputs.json a directory so the initial record write rejects.
  mkdirSync(at('src/generated/.pui-outputs.json'), { recursive: true });

  const project = await loadProject(root);
  const errors = [];
  const watchPromise = watch(project, {
    onEvent(event) {
      if (event.type === 'error') errors.push(event.error);
    },
  });

  // Trigger a file modification during the initial build window.
  put('src/badge.proto.ts', `${badge}\n`);

  await assert.rejects(watchPromise);
  // Wait beyond QUIET_MS (40ms) to ensure no stray scheduled flush emits an error.
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(errors, []);
});

test('build and check refuse to adopt an unmanaged live symlink even when its target matches generated bytes', async (t) => {
  const { root, at, put } = createProject(t, `{ target: 'react' }`, {
    'src/badge.proto.ts': badge,
  });
  const initial = await build(await loadProject(root));
  assert.equal(initial.ok, true);
  const link = at('src/generated/Badge.ts');
  const generated = readFileSync(link, 'utf8');
  const target = at('shared/Badge.ts');
  put('shared/Badge.ts', generated);
  rmSync(link);
  rmSync(at('src/generated/.pui-outputs.json'));
  symlinkSync(target, link);

  const project = await loadProject(root);
  const checked = await check(project);
  assert.equal(checked.ok, false);
  assert.equal(checked.units[0].status, 'unmanaged');

  const built = await build(project);
  assert.equal(built.ok, false);
  assert.equal(built.units[0].status, 'failed');
  assert.equal(built.units[0].failure, 'configuration');
  assert.match(built.units[0].diagnostics[0].message, /\.pui-outputs\.json does not list it/);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readlinkSync(link), target);
  assert.equal(
    lstatSync(at('src/generated/.pui-outputs.json'), { throwIfNoEntry: false }),
    undefined
  );

  // Removing the source must never prune the unadopted symlink.
  rmSync(at('src/badge.proto.ts'));
  const afterRemove = await build(await loadProject(root));
  assert.equal(afterRemove.ok, true);
  assert.deepEqual(afterRemove.removed, []);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readFileSync(target, 'utf8'), generated);
});

test('a recorded output used as a linked package entry becomes a protected input', async (t) => {
  const { root, at, put } = createProject(t, `{ target: 'react', outDir: 'node_modules/choice' }`, {
    'src/badge.proto.ts': badge,
    'shared/tone.ts': 'export type Tone = string;\n',
  });
  const project = await loadProject(root);
  const initial = await build(project);
  assert.equal(initial.ok, true, JSON.stringify(initial.units));

  // Keep the output record while the entry becomes the source of an imported type.
  const entry = at('node_modules/choice/Badge.ts');
  const target = at('shared/tone.ts');
  rmSync(entry);
  symlinkSync(target, entry);
  put('node_modules/choice/package.json', JSON.stringify({ name: 'choice', types: './Badge.ts' }));
  put(
    'src/badge.proto.ts',
    `import type { Tone } from 'choice';\n${badge.replace('tone: string', 'tone: Tone')}`
  );

  const checked = await check(project);
  assert.equal(checked.units[0].status, 'collision');
  const built = await build(project);
  assert.equal(built.ok, false);
  assert.equal(built.units[0].failure, 'configuration');
  assert.match(built.units[0].diagnostics[0].message, /Badge\.ts is a source file/);
  assert.equal(readlinkSync(entry), target);
});

function waitForEvent(timeoutMs, label) {
  let resolve;
  const promise = new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`Timed out waiting for ${label}`)), timeoutMs);
    timer.unref();
    resolve = (value) => {
      clearTimeout(timer);
      res(value);
    };
  });
  return { promise, resolve };
}

test('watch follows a linked source when a directory above its parent is replaced', async (t) => {
  const target = '../releases/current/parts/badge.proto.ts';
  const { root, at, put } = createProject(
    t,
    `{ target: 'react', components: [
      { source: 'src/anchor.proto.ts', name: 'Anchor' },
      { source: 'src/badge.proto.ts' }
    ] }`,
    {
      'src/anchor.proto.ts': badge,
      [target]: badge,
      '../releases/next/parts/badge.proto.ts': badge.replace('shenko-status-online', 'next-online'),
    }
  );
  symlinkSync(at(target), at('src/badge.proto.ts'));
  let pending;
  const watcher = await watch(await loadProject(root), {
    onEvent: (event) => pending?.resolve(event),
  });
  t.after(() => watcher.close());
  const output = () => readFileSync(at('src/generated/Badge.ts'), 'utf8');
  assert.match(output(), /shenko-status-online/);

  const expectWrite = async (source, change) => {
    pending = waitForEvent(30_000, `rebuild of ${source}`);
    change();
    const event = await pending.promise;
    assert.equal(event.type, 'built');
    assert.equal(event.unit.source, at(source));
    assert.equal(event.unit.status, 'written');
  };
  await expectWrite('src/badge.proto.ts', () => {
    // Keep the old parts directory alive, with no change to the source symlink itself.
    renameSync(at('../releases/current'), at('../releases/previous'));
    renameSync(at('../releases/next'), at('../releases/current'));
  });
  assert.match(output(), /next-online/);
  // Cross a separate batch so the swap's registration scan cannot discover this edit.
  await expectWrite('src/anchor.proto.ts', () => {
    put('src/anchor.proto.ts', badge.replace('shenko-status-online', 'anchor-online'));
  });
  await expectWrite('src/badge.proto.ts', () => {
    put(`${target}.tmp`, badge.replace('shenko-status-online', 'edited-online'));
    renameSync(at(`${target}.tmp`), at(target));
  });
  assert.match(output(), /edited-online/);
});

test('watch rebuilds when a package entry changes target before registration', async (t) => {
  const start = badge.indexOf('function badgeStyle');
  const end = badge.indexOf('export default');
  const helper = `import { tw } from '@proto.ui/core/authoring';\nexport ${badge.slice(start, end)}`;
  const barrel = "export { badgeStyle } from './helper';\n";
  const { root, at } = createProject(
    t,
    `{ target: 'react', components: [{ source: 'src/badge.proto.ts' }] }`,
    {
      'src/badge.proto.ts': `${badge.slice(0, start)}import { badgeStyle } from 'choice';\n${badge.slice(end)}`,
      '../first/index.ts': barrel,
      '../first/helper.ts': helper,
      '../second/index.ts': barrel,
      '../second/helper.ts': helper.replace('shenko-status-online', 'second-online'),
    }
  );
  const entry = at('../node_modules/choice/index.ts');
  mkdirSync(path.dirname(entry), { recursive: true });
  symlinkSync(at('../first/index.ts'), entry);
  symlinkSync(at('../second/index.ts'), `${entry}.next`);
  const output = () => readFileSync(at('src/generated/Badge.ts'), 'utf8');
  const rebuilt = waitForEvent(30_000, 'rebuild after package entry retarget');
  let initial;
  const watcher = await watch(await loadProject(root), {
    onEvent(event) {
      if (event.type === 'built' && initial === undefined) {
        initial = output();
        // Both barrels have identical bytes. Only the relative helper changes, and
        // the original target and helper remain intact through watch registration.
        renameSync(`${entry}.next`, entry);
      } else if (event.type === 'built' || event.type === 'failed' || event.type === 'error') {
        rebuilt.resolve(event);
      }
    },
  });
  t.after(() => watcher.close());
  const event = await rebuilt.promise;
  assert.equal(event.type, 'built');
  assert.match(initial, /shenko-status-online/);
  assert.equal(event.unit.status, 'written');
  assert.match(output(), /second-online/);
});

test('watch rebuilds when an unmanaged dangling symlink is removed before outDir is watched', async (t) => {
  const { root, at } = createProject(
    t,
    `{ target: 'react', components: [{ source: 'src/badge.proto.ts' }] }`,
    {
      'src/badge.proto.ts': badge,
    }
  );
  mkdirSync(at('src/generated'), { recursive: true });
  const link = at('src/generated/Badge.ts');
  symlinkSync(path.join(root, 'does-not-exist.ts'), link);

  const rebuilt = waitForEvent(800, 'built event after dangling symlink removal');
  let removed = false;
  const watcher = await watch(await loadProject(root), {
    onEvent(event) {
      if (event.type === 'failed' && !removed) {
        removed = true;
        // Runs synchronously before watch's post-batch sync() starts watching outDir.
        rmSync(link);
      } else if (event.type === 'built') {
        rebuilt.resolve(event.unit);
      }
    },
  });
  t.after(() => watcher.close());

  const unit = await rebuilt.promise;
  assert.equal(unit.status, 'written');
  assert.equal(lstatSync(link).isFile(), true);
  assert.equal(lstatSync(link).isSymbolicLink(), false);
});

test('watch rebuilds when an unmanaged live symlink is replaced by a regular file before outDir is watched', async (t) => {
  const { root, at, put } = createProject(
    t,
    `{ target: 'react', components: [{ source: 'src/badge.proto.ts' }] }`,
    {
      'src/badge.proto.ts': badge,
    }
  );
  const initial = await build(await loadProject(root));
  assert.equal(initial.ok, true);
  const link = at('src/generated/Badge.ts');
  const generated = readFileSync(link, 'utf8');
  const target = at('shared/Badge.ts');
  // Use distinct bytes so the initial refusal is exercised independently of occupied() adoption.
  put('shared/Badge.ts', '// hand-written\n');
  rmSync(link);
  rmSync(at('src/generated/.pui-outputs.json'));
  symlinkSync(target, link);

  const rebuilt = waitForEvent(800, 'built event after replacing live symlink with regular file');
  let replaced = false;
  const watcher = await watch(await loadProject(root), {
    onEvent(event) {
      if (event.type === 'failed' && !replaced) {
        replaced = true;
        // Replace the live symlink with a plain file of identical generated bytes: stat() stays file=true.
        rmSync(link);
        writeFileSync(link, generated);
      } else if (event.type === 'built') {
        rebuilt.resolve(event.unit);
      }
    },
  });
  t.after(() => watcher.close());

  const unit = await rebuilt.promise;
  assert.equal(unit.status, 'unchanged');
  assert.equal(lstatSync(link).isFile(), true);
  assert.equal(lstatSync(link).isSymbolicLink(), false);
  assert.equal(lstatSync(at('src/generated/.pui-outputs.json')).isFile(), true);
});
