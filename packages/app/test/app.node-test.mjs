import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, check, loadProject, watch } from '@proto.ui/app';
import { build as bundle } from 'esbuild';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { runCli } from '../src/cli.ts';
import { publish } from '../src/outputs.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const example = (name) =>
  readFileSync(path.join(repository, 'internal/compiler/examples', name), 'utf8');
const badge = example('readonly-badge.proto.ts.txt');
const toggle = example('controlled-toggle.proto.ts.txt');
const tabs = example('context-owned-async-tabs.proto.ts.txt');

// The Badge with its reached helper in a second file, so that file is in the closure only.
const helperStart = badge.indexOf('// A reached helper');
const helperEnd = badge.indexOf('export default');
const splitBadge = (helper) =>
  `${badge.slice(0, helperStart)}import { badgeStyle } from './${helper}';\n\n${badge.slice(helperEnd)}`;
const badgeHelper = `import { tw } from '@proto.ui/core/authoring';\n\nexport ${badge.slice(badge.indexOf('function badgeStyle'), helperEnd)}`;
assert.ok(helperStart > 0 && helperEnd > helperStart && badgeHelper.includes('return tw('));

/** What still writes into a test's projects. It stops before the projects are removed, so
 * that a batch in flight cannot create a project's files again. */
const writers = new WeakMap();
const stopFirst = (t, stop) => writers.set(t, [...(writers.get(t) ?? []), stop]);

/** A project under the system temporary directory that resolves both packages as an
 * installed application would. `staging` holds a file until one rename publishes it. */
function createProject(t, manifest, sources) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-')));
  t.after(async () => {
    for (const stop of writers.get(t) ?? []) await stop();
    rmSync(directory, { recursive: true, force: true });
  });
  const root = path.join(directory, 'app');
  const staging = path.join(directory, 'staging');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  mkdirSync(staging);
  for (const name of ['app', 'compiler']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  const put = (file, text) => {
    const staged = path.join(staging, randomUUID());
    writeFileSync(staged, text);
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    renameSync(staged, path.join(root, file));
  };
  const configure = (value) =>
    put(
      'proto.config.ts',
      `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${value});\n`
    );
  configure(manifest);
  for (const [file, text] of Object.entries(sources)) put(file, text);
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  return { root, put, configure, read, at: (file) => path.join(root, file) };
}

/** The generated module of the shared declaration `name`. */
function sharedFile(root, name) {
  const files = readdirSync(path.join(root, 'src/generated')).filter(
    (file) => /^[-_]/.test(file.slice(name.length)) && file.startsWith(name)
  );
  assert.equal(files.length, 1, `${name}: ${files}`);
  return files[0];
}

function produce(root, file, options = {}) {
  const source = path.join(root, file);
  const program = createProtoProgram({ rootNames: [source], currentDirectory: root });
  const result = produceComponentIR(program, { fileName: source, ...options });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** Collects what arrives and hands out the next match, failing after `ms` instead of sleeping. */
function inbox() {
  const items = [];
  let cursor = 0;
  let wake = () => {};
  return {
    items,
    push(item) {
      items.push(item);
      wake();
    },
    async next(matches = () => true, ms = 30_000) {
      const deadline = AbortSignal.timeout(ms);
      for (;;) {
        while (cursor < items.length) {
          const item = items[cursor++];
          if (matches(item)) return item;
        }
        await new Promise((resolve, reject) => {
          wake = resolve;
          deadline.addEventListener(
            'abort',
            () =>
              reject(new Error(`Nothing matched in ${ms} ms. Received: ${JSON.stringify(items)}`)),
            { once: true }
          );
        });
      }
    },
  };
}

async function pui(root, ...args) {
  const output = { stdout: '', stderr: '' };
  const status = await runCli(args, {
    cwd: root,
    stdout: { write: (text) => void (output.stdout += text) },
    stderr: { write: (text) => void (output.stderr += text) },
  });
  return { status, ...output };
}

const brief = (event) =>
  `${event.type} ${path.basename(event.unit?.source ?? event.source ?? '')}`.trim();

test('one manifest builds React, Web Components and GPUI units to the bytes the emitters print', async (t) => {
  const { root, read, at } = createProject(
    t,
    `{
      target: 'react',
      components: [
        'src/prototypes/badge.proto.ts',
        { source: 'src/prototypes/toggle.proto.ts', target: 'web-components', name: 'AppToggle' },
        { source: 'src/prototypes/badge.proto.ts', target: 'gpui', name: 'StatusBadge' },
      ],
    }`,
    { 'src/prototypes/badge.proto.ts': badge, 'src/prototypes/toggle.proto.ts': toggle }
  );
  const expected = {
    'Badge.ts': emitReact(produce(root, 'src/prototypes/badge.proto.ts')),
    'AppToggle.ts': emitWebComponents(
      produce(root, 'src/prototypes/toggle.proto.ts', { publicName: 'AppToggle' })
    ),
    'StatusBadge.rs': emitGpui(
      produce(root, 'src/prototypes/badge.proto.ts', { publicName: 'StatusBadge' })
    ),
  };

  const first = await build(await loadProject(root));
  assert.equal(first.ok, true, JSON.stringify(first.units));
  assert.deepEqual(
    first.units.map((unit) => unit.status),
    ['written', 'written', 'written']
  );
  assert.deepEqual(readdirSync(at('src/generated')).sort(), [
    '.pui-outputs.json',
    'AppToggle.ts',
    'Badge.ts',
    'StatusBadge.rs',
  ]);
  for (const [file, text] of Object.entries(expected)) {
    assert.equal(read(`src/generated/${file}`), text, file);
  }

  // A second build finds the same bytes and leaves every file untouched for the host's watcher.
  const modified = () =>
    readdirSync(at('src/generated')).map(
      (file) => statSync(at(`src/generated/${file}`), { bigint: true }).mtimeNs
    );
  const before = modified();
  const second = await build(await loadProject(root));
  assert.deepEqual(
    second.units.map((unit) => unit.status),
    ['unchanged', 'unchanged', 'unchanged']
  );
  assert.deepEqual(modified(), before);
});

test('pui build exits 1 for a unit that fails, reports file:line:column and keeps its last output', (t) => {
  const { root, put, read } = createProject(t, `{ target: 'react' }`, {
    'src/prototypes/badge.proto.ts': badge,
    'src/prototypes/toggle.proto.ts': toggle,
  });
  const run = () => spawnSync(process.execPath, [cli, 'build'], { cwd: root, encoding: 'utf8' });

  const built = run();
  assert.equal(built.status, 0, built.stderr);
  assert.match(
    built.stdout,
    /^built {2}src\/prototypes\/toggle\.proto\.ts -> src\/generated\/Toggle\.ts \(react, \d+ ms\)$/m
  );
  const lastGood = read('src/generated/Toggle.ts');

  const statement = 'const next = !run.get(active);';
  const broken = toggle.replace(statement, 'const next = !run.get(active;');
  const line = toggle.slice(0, toggle.indexOf(statement)).split('\n').length;
  // The parser expects `)` at the statement's semicolon.
  const column = broken.split('\n')[line - 1].indexOf(';') + 1;
  put('src/prototypes/toggle.proto.ts', broken);
  const failed = run();
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /^failed src\/prototypes\/toggle\.proto\.ts \(react, \d+ ms\)$/m);
  const located =
    /^ {2}src\/prototypes\/toggle\.proto\.ts:(\d+):(\d+): \[PUI_TYPESCRIPT_1005\] \(source-invalid\)/m.exec(
      failed.stderr
    );
  assert.ok(located, failed.stderr);
  assert.deepEqual([Number(located[1]), Number(located[2])], [line, column]);
  assert.match(failed.stderr, /^ {2}kept src\/generated\/Toggle\.ts$/m);
  assert.equal(read('src/generated/Toggle.ts'), lastGood);
  // The other unit still builds.
  assert.match(failed.stdout, /^built {2}src\/prototypes\/badge\.proto\.ts -> .* unchanged\)$/m);
});

test('watch recompiles only the unit whose closure changed, keeps its output through a broken edit, recovers, follows a directory that is created again and releases its watchers', async (t) => {
  const { root, put, read, at } = createProject(t, `{ target: 'react' }`, {
    'src/prototypes/badge.proto.ts': splitBadge('tone.ts'),
    'src/prototypes/tone.ts': badgeHelper,
    'src/prototypes/toggle.proto.ts': toggle,
  });
  const events = inbox();
  let closing;
  const watcher = await watch(await loadProject(root), {
    onEvent(event) {
      events.push(event);
      // The last expected event closes the watcher from inside its batch, as a signal can.
      if (events.items.length === 9) closing = watcher.close();
    },
  });
  stopFirst(t, () => watcher.close());
  assert.deepEqual(events.items.map(brief), [
    'built badge.proto.ts',
    'built toggle.proto.ts',
    'ready',
  ]);
  await events.next((event) => event.type === 'ready');

  // tone.ts is no unit. Only the Badge reaches it. This save writes in place, as most
  // editors do: the file is truncated and then written, which is two file events and one batch.
  const inode = () => statSync(at('src/generated/Badge.ts')).ino;
  const lastInode = inode();
  writeFileSync(
    at('src/prototypes/tone.ts'),
    badgeHelper.replace('shenko-status-online', 'app-online')
  );
  const edited = await events.next();
  assert.equal(edited.unit.status, 'written');
  assert.ok(read('src/generated/Badge.ts').includes('app-online'));
  // The output arrived by one rename: a host never reads half a file. The temporary file
  // exists beside the old output, so the published one has another inode.
  assert.notEqual(inode(), lastInode);
  assert.deepEqual(readdirSync(at('src/generated')).sort(), [
    '.pui-outputs.json',
    'Badge.ts',
    'Toggle.ts',
  ]);

  put('src/prototypes/tone.ts', badgeHelper.replace('return tw(', 'return tw(('));
  const broken = await events.next();
  assert.equal(broken.type, 'failed');
  assert.equal(broken.unit.output, at('src/generated/Badge.ts'));
  assert.equal(broken.unit.diagnostics[0].location.file, at('src/prototypes/tone.ts'));
  assert.ok(broken.unit.diagnostics[0].location.line > 1);
  assert.ok(read('src/generated/Badge.ts').includes('app-online'));

  put('src/prototypes/tone.ts', badgeHelper.replace('shenko-status-online', 'app-live'));
  assert.equal((await events.next()).unit.status, 'written');
  assert.ok(read('src/generated/Badge.ts').includes('app-live'));

  // A checkout or a stash removes a directory and creates it again with the same files. That
  // is another directory, and the watch has to move to it to see the edit that follows.
  const files = ['badge.proto.ts', 'tone.ts', 'toggle.proto.ts'].map((name) => [
    `src/prototypes/${name}`,
    read(`src/prototypes/${name}`),
  ]);
  rmSync(at('src/prototypes'), { recursive: true });
  for (const [file, text] of files) put(file, text);
  assert.equal((await events.next()).unit.status, 'unchanged');
  assert.equal((await events.next()).unit.status, 'unchanged');

  // Events arrive in order, so a Toggle recompile caused by tone.ts would stand among the first three.
  put('src/prototypes/toggle.proto.ts', toggle.replace("'On'", "'Active'"));
  assert.equal((await events.next()).unit.status, 'written');
  assert.deepEqual(events.items.slice(3).map(brief), [
    'built badge.proto.ts',
    'failed badge.proto.ts',
    'built badge.proto.ts',
    'built badge.proto.ts',
    'built toggle.proto.ts',
    'built toggle.proto.ts',
  ]);

  // No watch handle may outlive close(), or `pui dev` could not exit. A handle is
  // released at the end of a loop turn.
  await closing;
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(process.getActiveResourcesInfo().includes('FSEventWrap'), false);
});

function levelSources() {
  const part = (name, body) =>
    `import { definePrototype } from '@proto.ui/core/authoring';
import { LEVEL } from './level';
export default definePrototype({ name: '${name}', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup(def) { ${body} } });
`;
  const reader = part(
    'level-reader',
    `const level = def.context.consume(LEVEL); return view => view.el('span', {}, [view.get(level).label]);`
  );
  const owner = part(
    'level-owner',
    `def.context.provide(LEVEL, () => ({ label: 'one' })); return view => view.el('div', {}, [view.slot()]);`
  );
  return {
    'src/level.ts': `import { createContextKey } from '@proto.ui/core/authoring';
export const LEVEL = createContextKey<{ label: string }>('level');
`,
    'src/owner.proto.ts': owner,
    'src/reader.proto.ts': reader,
  };
}

test('a Context and an exported component with the same name keep distinct outputs', async (t) => {
  const source = 'src/reader.proto.ts';
  const reader = (
    withContext
  ) => `import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
${withContext ? "const LEVEL = createContextKey<{ label: string }>('level');" : ''}
const Reader = definePrototype({ name: 'level-reader', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, setup(def) {
  ${withContext ? 'const level = def.context.consume(LEVEL);' : ''}
  return view => view.el('span', {}, [${withContext ? 'view.get(level).label' : "'Standalone'"}]);
} });
export { Reader as LEVEL };
`;
  const { root, read, put, at } = createProject(
    t,
    `{ target: 'react', components: [{ source: '${source}', export: 'LEVEL', name: 'Reader' }] }`,
    { [source]: reader(false) }
  );
  const events = inbox();
  const watcher = await watch(await loadProject(root), { onEvent: events.push });
  stopFirst(t, () => watcher.close());
  await events.next((event) => event.type === 'ready');
  const output = 'src/generated/Reader.ts';
  assert.match(read(output), /Standalone/);
  put(source, reader(true));
  const rebuilt = await events.next((event) => event.type === 'built' || event.type === 'failed');
  assert.equal(rebuilt.unit.output, at(output));
  assert.equal(rebuilt.unit.status, 'written');
  await watcher.close();
  const file = sharedFile(root, 'LEVEL');
  assert.ok(read(output).includes(`from "./${file.slice(0, -3)}"`));
  const reopened = await loadProject(root);
  assert.deepEqual(
    (await build(reopened)).units.map((unit) => unit.status),
    ['unchanged', 'unchanged']
  );
  assert.ok((await check(reopened)).ok);
  put(source, reader(false));
  assert.ok((await build(reopened)).ok);
  assert.match(read(output), /Standalone/);
  assert.equal(existsSync(at(`src/generated/${file}`)), false);
});

test('units that use one Context import one module, which outlives a failed user and leaves with the last', async (t) => {
  const sources = levelSources();
  const reader = sources['src/reader.proto.ts'];
  const targets = {
    gpui: { ext: 'rs', use: (file) => `super::${path.parse(file).name}::Key` },
    flutter: { ext: 'dart', use: (file) => `import '${file}' as shared;` },
  };
  for (const [target, { ext, use }] of Object.entries(targets)) {
    const native = createProject(t, `{ target: '${target}' }`, sources);
    assert.ok((await build(await loadProject(native.root))).ok);
    const library = sharedFile(native.root, 'LEVEL');
    for (const output of [`Owner.${ext}`, `Reader.${ext}`])
      assert.ok(native.read(`src/generated/${output}`).includes(use(library)), output);
  }

  const { root, put, read, at } = createProject(t, `{ target: 'react' }`, sources);
  const project = await loadProject(root);
  const first = await build(project);
  assert.ok(first.ok, JSON.stringify(first.units));
  const file = sharedFile(root, 'LEVEL');
  assert.deepEqual(
    first.units.map((unit) => path.basename(unit.output)),
    ['Owner.ts', 'Reader.ts', file]
  );
  const specifier = `from "./${file.slice(0, -3)}"`;
  for (const output of ['Owner.ts', 'Reader.ts'])
    assert.ok(read(`src/generated/${output}`).includes(specifier), output);
  assert.ok((await build(project)).units.every((unit) => unit.status === 'unchanged'));
  assert.ok((await check(project)).ok);

  // The Reader keeps its last output, which still imports the module.
  rmSync(at('src/owner.proto.ts'));
  put('src/reader.proto.ts', reader.replace('view.get(level)', 'missing'));
  assert.equal((await build(await loadProject(root))).ok, false);
  assert.ok(existsSync(at(`src/generated/${file}`)));
  assert.equal(existsSync(at('src/generated/Owner.ts')), false);

  put('src/reader.proto.ts', badge);
  assert.ok((await build(await loadProject(root))).ok);
  assert.deepEqual(readdirSync(at('src/generated')).sort(), ['.pui-outputs.json', 'Reader.ts']);
});

test('a failed shared write cannot pin retired Context modules in an explicit watch', async (t) => {
  const sources = levelSources();
  sources['src/tone.ts'] = sources['src/level.ts']
    .replace('LEVEL', 'TONE')
    .replace("'level'", "'tone'");
  sources['src/owner.proto.ts'] = sources['src/owner.proto.ts']
    .replaceAll('LEVEL', 'TONE')
    .replace("'./level'", "'./tone'");
  const { root, at, read, put } = createProject(
    t,
    `{ target: 'react', components: ['src/reader.proto.ts', 'src/owner.proto.ts'] }`,
    sources
  );
  const project = await loadProject(root);
  assert.ok((await build(project)).ok);
  const level = `src/generated/${sharedFile(root, 'LEVEL')}`;
  const tone = `src/generated/${sharedFile(root, 'TONE')}`;
  const generated = read(level);
  // The record admits this path during planning, but publishing over a directory fails.
  rmSync(at(level));
  mkdirSync(at(level));
  const events = inbox();
  const watcher = await watch(project, { onEvent: events.push });
  stopFirst(t, () => watcher.close());
  const failed = await events.next((event) => event.type === 'failed' && event.unit.shared);
  assert.equal(failed.unit.output, at(level));
  assert.equal(failed.unit.failure, 'compile');
  assert.equal(failed.unit.diagnostics[0].code, 'output');
  await events.next((event) => event.type === 'ready');

  rmSync(at(level), { recursive: true });
  put(level, generated);
  for (const [source, replacement] of [
    ['src/reader.proto.ts', badge],
    ['src/owner.proto.ts', toggle],
  ]) {
    put(source, replacement);
    await events.next(
      (event) =>
        event.type === 'built' &&
        event.unit.source === at(source) &&
        event.unit.status === 'written'
    );
  }
  await watcher.close();
  assert.equal(existsSync(at(level)), false);
  assert.equal(existsSync(at(tone)), false);
  const record = JSON.parse(read('src/generated/.pui-outputs.json'));
  assert.deepEqual(
    record.outputs.filter((entry) => entry.shared),
    []
  );
});

async function watchBlockedLevel(t, dropImport) {
  const { root, at, read, put } = createProject(
    t,
    `{ target: 'react', components: [{ source: 'src/reader.proto.ts' }] }`,
    levelSources()
  );
  const project = await loadProject(root);
  assert.ok((await build(project)).ok);
  const file = `src/generated/${sharedFile(root, 'LEVEL')}`;
  const generated = read(file);
  rmSync(at('src/generated/.pui-outputs.json'));
  put(file, '// handwritten\n');
  const events = inbox();
  const watcher = await watch(project, {
    onEvent(event) {
      events.push(event);
      if (event.type !== 'failed' || !event.unit.shared) return;
      // Replace a regular file with another before watch registers outDir.
      put(file, generated);
      if (dropImport) put('src/reader.proto.ts', badge);
    },
  });
  stopFirst(t, () => watcher.close());
  const refusal = await events.next((event) => event.type === 'failed');
  assert.equal(refusal.unit.shared, true);
  assert.equal(refusal.unit.failure, 'configuration');
  assert.equal((await events.next((event) => event.type === 'ready')).ok, false);
  const recorded = () =>
    JSON.parse(read('src/generated/.pui-outputs.json')).outputs.some(
      (entry) => entry.shared && entry.file === path.basename(file)
    );
  return { events, watcher, file, generated, at, read, recorded };
}

test('watch adopts matching Context bytes restored before the output watch starts', async (t) => {
  const { events, file, at, recorded } = await watchBlockedLevel(t, false);
  const rebuilt = await events.next((event) => event.type === 'built' && event.unit.shared);
  assert.equal(rebuilt.unit.output, at(file));
  assert.equal(rebuilt.unit.status, 'unchanged');
  assert.ok(recorded());
});

test('a cached Context refusal cannot adopt and prune a file after its last import leaves', async (t) => {
  const { events, watcher, file, generated, read, recorded } = await watchBlockedLevel(t, true);
  const rebuilt = await events.next((event) => event.type === 'built' && !event.unit.shared);
  assert.equal(rebuilt.unit.status, 'written');
  await watcher.close();
  assert.equal(recorded(), false);
  assert.equal(read(file), generated);
});

test('a removed unit loses its recorded output, in watch and in build, and a file the tool did not write is neither replaced nor deleted', async (t) => {
  const handwritten = 'export const handwritten = true;\n';
  const { root, put, configure, read, at } = createProject(t, `{ target: 'react' }`, {
    'src/prototypes/badge.proto.ts': badge,
    'src/generated/notes.ts': handwritten,
    'src/generated/Toggle.ts': handwritten,
  });
  const generated = () => readdirSync(at('src/generated')).sort();
  const events = inbox();
  const watcher = await watch(await loadProject(root), { onEvent: events.push });
  stopFirst(t, () => watcher.close());
  await events.next((event) => event.type === 'ready');
  assert.deepEqual(generated(), ['.pui-outputs.json', 'Badge.ts', 'Toggle.ts', 'notes.ts']);

  // The new unit's output path holds a file that the record does not list.
  put('src/prototypes/toggle.proto.ts', toggle);
  const refused = await events.next();
  assert.equal(brief(refused), 'failed toggle.proto.ts');
  assert.equal(refused.unit.failure, 'configuration');
  assert.match(
    refused.unit.diagnostics[0].message,
    /^src\/generated\/Toggle\.ts exists and \.pui-outputs\.json does not list it/
  );
  assert.equal(read('src/generated/Toggle.ts'), handwritten);
  // Moving the file away is enough. No source changes.
  renameSync(at('src/generated/Toggle.ts'), at('toggle-by-hand.ts'));
  assert.equal(brief(await events.next()), 'built toggle.proto.ts');

  rmSync(at('src/prototypes/badge.proto.ts'));
  assert.deepEqual(await events.next(), {
    type: 'removed',
    source: at('src/prototypes/badge.proto.ts'),
    output: at('src/generated/Badge.ts'),
  });
  assert.deepEqual(generated(), ['.pui-outputs.json', 'Toggle.ts', 'notes.ts']);
  await watcher.close();

  rmSync(at('src/prototypes/toggle.proto.ts'));
  put('src/generated/Extra.ts', 'export const alsoHandwritten = true;\n');
  const result = await build(await loadProject(root));
  assert.deepEqual(result, {
    ok: true,
    units: [],
    removed: [
      { source: at('src/prototypes/toggle.proto.ts'), output: at('src/generated/Toggle.ts') },
    ],
  });
  assert.deepEqual(generated(), ['Extra.ts', 'notes.ts']);

  // Where the volume tells case apart, badge.ts is not the recorded Badge.ts: a file
  // written by hand under that name is not the tool's either.
  put('src/prototypes/badge.proto.ts', badge);
  assert.equal((await build(await loadProject(root))).ok, true);
  configure(
    `{ target: 'react', components: [{ source: 'src/prototypes/badge.proto.ts', name: 'badge' }] }`
  );
  if (!existsSync(at('src/generated/badge.ts'))) {
    put('src/generated/badge.ts', handwritten);
    const kept = await build(await loadProject(root));
    assert.match(
      kept.units[0].diagnostics[0].message,
      /^src\/generated\/badge\.ts exists and \.pui-outputs\.json does not list it/
    );
    assert.equal(read('src/generated/badge.ts'), handwritten);
    rmSync(at('src/generated/badge.ts'));
  }
  // The unit's own file takes the new spelling, whether the volume holds one file or two.
  assert.equal((await build(await loadProject(root))).ok, true);
  assert.deepEqual(generated(), ['.pui-outputs.json', 'Extra.ts', 'badge.ts', 'notes.ts']);
});

test('an output that takes a new spelling is current under the old one when the new name cannot be taken', async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'pui-respell-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const held = path.join(directory, 'badge.ts');
  const wanted = path.join(directory, 'Badge.ts');
  writeFileSync(held, 'old');
  assert.equal(await publish(wanted, 'new', held), 'written');
  assert.deepEqual(readdirSync(directory), ['Badge.ts']);
  assert.equal(readFileSync(wanted, 'utf8'), 'new');

  // The new name cannot be taken. The file stays under the old one, with the new bytes.
  // Only a volume that tells case apart can hold a directory under the other spelling.
  rmSync(wanted);
  writeFileSync(held, 'old');
  if (existsSync(wanted)) return;
  mkdirSync(path.join(wanted, 'occupied'), { recursive: true });
  await assert.rejects(publish(wanted, 'newer', held));
  assert.deepEqual(readdirSync(directory).sort(), ['Badge.ts', 'badge.ts']);
  assert.equal(readFileSync(held, 'utf8'), 'newer');
});

test('pui dev stays up with nothing to watch and after a failing unit, builds the unit once it or an inherited tsconfig is fixed and exits 0 on SIGINT', async (t) => {
  /** `pui dev` as a process: its output line by line, and its exit status after SIGINT. */
  const dev = (root) => {
    const lines = inbox();
    const child = spawn(process.execPath, [cli, 'dev'], { cwd: root });
    const exit = new Promise((resolve) => {
      child.on('exit', (status, signal) => {
        lines.push(`exited ${status ?? signal}`);
        resolve(status ?? signal);
      });
    });
    stopFirst(t, () => (child.kill('SIGKILL'), exit));
    for (const stream of [child.stdout, child.stderr]) {
      let rest = '';
      stream.setEncoding('utf8').on('data', (chunk) => {
        const parts = `${rest}${chunk}`.split('\n');
        rest = parts.pop();
        for (const part of parts) lines.push(part);
      });
    }
    return {
      async line(start) {
        const text = await lines.next(
          (item) => item.startsWith(start) || item.startsWith('exited')
        );
        assert.ok(
          text.startsWith(start),
          `Expected "${start}". Received: ${lines.items.join(' | ')}`
        );
      },
      stop() {
        child.kill('SIGINT');
        return exit;
      },
    };
  };

  // An empty manifest leaves no directory to watch. The command still waits for its signal.
  const empty = dev(createProject(t, `{ target: 'react', components: [] }`, {}).root);
  await empty.line('ready  watching 0 units');
  assert.equal(await empty.stop(), 0);

  // This project has no src directory yet. Its first source arrives with the directory.
  const statement = 'const next = !run.get(active);';
  // Its tsconfig extends a file one directory above the root, as in a monorepo.
  const base = '{ "compilerOptions": { "strict": true } }\n';
  const { root, put, read } = createProject(t, `{ target: 'react' }`, {
    'tsconfig.json': '{ "extends": "../tsconfig.base.json" }\n',
    '../tsconfig.base.json': base,
  });
  const running = dev(root);
  await running.line('ready  watching 0 units');

  put('src/prototypes/toggle.proto.ts', toggle.replace(statement, 'const next = !run.get(active;'));
  await running.line('failed src/prototypes/toggle.proto.ts');

  put('src/prototypes/toggle.proto.ts', toggle);
  await running.line('built  src/prototypes/toggle.proto.ts -> src/generated/Toggle.ts');
  assert.equal(
    read('src/generated/Toggle.ts'),
    emitReact(produce(root, 'src/prototypes/toggle.proto.ts'))
  );

  // A broken base fails the project before the compiler has a source closure. The base is
  // still what the unit waits for.
  put('../tsconfig.base.json', base.replace('"strict": true', '"module": "nonsense"'));
  await running.line('failed src/prototypes/toggle.proto.ts');
  put('../tsconfig.base.json', base);
  await running.line('built  src/prototypes/toggle.proto.ts -> src/generated/Toggle.ts');
  assert.equal(await running.stop(), 0);
});

test('an invalid manifest or invocation exits 64, names the key and writes nothing', async (t) => {
  const cases = [
    [`{ target: 'react', outdir: 'generated' }`, /unknown key "outdir"/],
    [`{ target: 'svelte' }`, /"target" must be one of react, gpui, vue2, vue3, web-components/],
    [`{ target: 'react', outDir: '../elsewhere' }`, /"outDir" must name a directory inside/],
    [
      `{ target: 'react', components: [{ source: 'src/badge.proto.ts', nmae: 'Badge' }] }`,
      /unknown key "components\[0\]\.nmae"/,
    ],
    [`{ target: 'react', components: ['src/absent.proto.ts'] }`, /"components\[0\]" names/],
    [
      `{ target: 'react', bindings: { react: { 'app.load': { module: './load' } } } }`,
      /"bindings" is invalid\. The react binding for "app\.load"/,
    ],
  ];
  for (const [manifest, message] of cases) {
    const { root, at } = createProject(t, manifest, { 'src/badge.proto.ts': badge });
    const result = await pui(root, 'build');
    assert.equal(result.status, 64, `${manifest}\n${result.stderr}`);
    assert.match(result.stderr, /^proto\.config\.ts: /);
    assert.match(result.stderr, message);
    assert.equal(existsSync(at('src/generated')), false);
  }

  const { root } = createProject(t, `{ target: 'react' }`, {});
  for (const args of [
    ['deploy'],
    ['build', '--watch'],
    ['build', '--config', 'absent.config.ts'],
  ]) {
    const result = await pui(root, ...args);
    assert.equal(result.status, 64, `${args.join(' ')}\n${result.stderr}`);
  }
  assert.match((await pui(root, 'deploy')).stderr, /^Unknown command: deploy\nUsage: pui /);
});

test('pui resolves a relative --config against --root, not the caller working directory', async (t) => {
  const { root, put, at } = createProject(t, `{ target: 'react' }`, {
    'src/badge.proto.ts': badge,
  });
  put(
    'custom.config.ts',
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig({ target: 'react', components: ['src/badge.proto.ts'] });\n`
  );
  let stderr = '';
  const status = await runCli(['build', '--root', root, '--config', 'custom.config.ts'], {
    cwd: tmpdir(),
    stdout: { write: () => {} },
    stderr: { write: (text) => void (stderr += text) },
  });
  assert.equal(status, 0, stderr);
  assert.equal(existsSync(at('src/generated/Badge.ts')), true);
});

test('a source root that is not a directory is a configuration error, not an empty project', async (t) => {
  const { root } = createProject(t, `{ target: 'react' }`, { src: 'not a directory\n' });
  await assert.rejects(loadProject(root), /Cannot read source directory/);
  const result = await pui(root, 'build');
  assert.equal(result.status, 64, result.stderr);
  assert.match(result.stderr, /Cannot read source directory/);
});

test('a failed output deletion stays recorded so a later build can retry it, and a watch that could not write the record writes it with its next batch', async (t) => {
  const { root, put, at } = createProject(t, `{ target: 'react' }`, {
    'src/badge.proto.ts': badge,
  });
  assert.equal((await build(await loadProject(root))).ok, true);
  rmSync(at('src/badge.proto.ts'));
  rmSync(at('src/generated/Badge.ts'));
  mkdirSync(at('src/generated/Badge.ts'));
  writeFileSync(at('src/generated/Badge.ts/keep'), 'keep\n');

  const refused = await build(await loadProject(root));
  assert.deepEqual(refused.removed, [{ source: at('src/badge.proto.ts'), output: null }]);
  const record = JSON.parse(readFileSync(at('src/generated/.pui-outputs.json'), 'utf8'));
  assert.equal(record.outputs.length, 1);

  rmSync(at('src/generated/Badge.ts'), { recursive: true, force: true });
  const retried = await build(await loadProject(root));
  assert.deepEqual(retried.removed, [
    { source: at('src/badge.proto.ts'), output: at('src/generated/Badge.ts') },
  ]);
  assert.equal(existsSync(at('src/generated/.pui-outputs.json')), false);

  // The record itself can be what fails. Without it a later run would not know its files.
  const recordFile = at('src/generated/.pui-outputs.json');
  const events = inbox();
  const watcher = await watch(await loadProject(root), { onEvent: events.push });
  stopFirst(t, () => watcher.close());
  await events.next((event) => event.type === 'ready');
  mkdirSync(recordFile);
  put('src/badge.proto.ts', badge);
  assert.equal((await events.next()).type, 'error');
  rmSync(recordFile, { recursive: true });
  put('src/badge.proto.ts', badge.replace('shenko-status-online', 'app-online'));
  assert.equal(brief(await events.next()), 'built badge.proto.ts');
  assert.deepEqual(
    JSON.parse(readFileSync(recordFile, 'utf8')).outputs.map((entry) => entry.file),
    ['Badge.ts']
  );
});

test('two units that would write one file are a manifest error that names both sources, watch builds the one that remains, and a unit keeps its file until its new one is written', async (t) => {
  const { root, put, configure, read, at } = createProject(t, `{ target: 'react' }`, {
    'src/settings/toggle.proto.ts': toggle,
    'src/toolbar/toggle.proto.ts': toggle,
  });
  const result = await pui(root, 'build');
  assert.equal(result.status, 64, result.stderr);
  for (const source of ['src/settings/toggle.proto.ts', 'src/toolbar/toggle.proto.ts']) {
    assert.match(
      result.stderr,
      new RegExp(
        `${source} \\(react\\) and src/\\w+/toggle\\.proto\\.ts \\(react\\) would both write src/generated/Toggle\\.ts`
      )
    );
  }
  assert.equal(existsSync(at('src/generated')), false);

  // A refused unit is built when the other one leaves, although its own source did not
  // change. A unit that holds the file keeps it against one that arrives.
  const events = inbox();
  const watcher = await watch(await loadProject(root), { onEvent: events.push });
  stopFirst(t, () => watcher.close());
  const outcome = async () => {
    const event = await events.next();
    return [event.type, path.relative(root, event.unit?.source ?? event.source)];
  };
  await events.next((event) => event.type === 'ready');
  assert.deepEqual(events.items.map(brief), [
    'failed toggle.proto.ts',
    'failed toggle.proto.ts',
    'ready',
  ]);

  rmSync(at('src/toolbar/toggle.proto.ts'));
  assert.deepEqual(await outcome(), ['built', 'src/settings/toggle.proto.ts']);
  assert.deepEqual(await outcome(), ['removed', 'src/toolbar/toggle.proto.ts']);
  const held = read('src/generated/Toggle.ts');

  put('src/toolbar/toggle.proto.ts', toggle.replace("'On'", "'Active'"));
  assert.deepEqual(await outcome(), ['failed', 'src/toolbar/toggle.proto.ts']);
  assert.equal(read('src/generated/Toggle.ts'), held);
  put('src/settings/toggle.proto.ts', toggle.replace("'On'", "'Enabled'"));
  assert.deepEqual(await outcome(), ['built', 'src/settings/toggle.proto.ts']);
  assert.match(read('src/generated/Toggle.ts'), /Enabled/);

  rmSync(at('src/settings/toggle.proto.ts'));
  assert.deepEqual(await outcome(), ['built', 'src/toolbar/toggle.proto.ts']);
  assert.deepEqual(await outcome(), ['removed', 'src/settings/toggle.proto.ts']);
  assert.match(read('src/generated/Toggle.ts'), /Active/);
  await watcher.close();

  // A unit keeps the file it wrote until its file under a new name is written. Here a file
  // the tool did not write holds the new name, so the unit that asks for the old name is
  // refused as well and the old file keeps its bytes.
  const named = (toolbar, settings) =>
    configure(`{
      target: 'react',
      components: [
        { source: 'src/toolbar/toggle.proto.ts', name: '${toolbar}' },
        { source: 'src/settings/toggle.proto.ts', name: '${settings}' },
      ],
    }`);
  const attempt = async () => {
    const { units } = await build(await loadProject(root));
    return Object.fromEntries(
      units.map((unit) => [
        path.basename(path.dirname(unit.source)),
        unit.diagnostics[0]?.message ?? unit.status,
      ])
    );
  };
  const stillOutput = (file) =>
    new RegExp(
      `^src/generated/${file}\\.ts is still the output of src/toolbar/toggle\\.proto\\.ts`
    );
  put('src/settings/toggle.proto.ts', toggle);
  put('src/generated/Panel.ts', 'export const handwritten = true;\n');
  named('Panel', 'Toggle');
  const blocked = await attempt();
  assert.match(
    blocked.toolbar,
    /^src\/generated\/Panel\.ts exists and \.pui-outputs\.json does not/
  );
  assert.match(blocked.settings, stillOutput('Toggle'));
  assert.match(read('src/generated/Toggle.ts'), /Active/);

  // The other file leaves and both units are written, the one that frees a file first.
  rmSync(at('src/generated/Panel.ts'));
  assert.deepEqual(await attempt(), { settings: 'written', toolbar: 'written' });
  assert.match(read('src/generated/Panel.ts'), /Active/);

  // The same holds when the new file cannot be written. The units swap names, and a
  // directory stands at one of the two paths.
  rmSync(at('src/generated/Toggle.ts'));
  mkdirSync(at('src/generated/Toggle.ts/kept'), { recursive: true });
  named('Toggle', 'Panel');
  const unwritable = await attempt();
  assert.match(unwritable.toolbar, /^Cannot write src\/generated\/Toggle\.ts: /);
  assert.match(unwritable.settings, stillOutput('Panel'));
  assert.match(read('src/generated/Panel.ts'), /Active/);
});

test('an output path that is a file of a source closure is refused and the source stays', async (t) => {
  const { root, read, at } = createProject(
    t,
    `{ target: 'react', outDir: 'src/prototypes', components: ['src/prototypes/badge.proto.ts'] }`,
    {
      'src/prototypes/badge.proto.ts': splitBadge('Badge.ts'),
      'src/prototypes/Badge.ts': badgeHelper,
    }
  );
  const result = await pui(root, 'build');
  assert.equal(result.status, 64, result.stderr);
  assert.match(
    result.stderr,
    /src\/prototypes\/Badge\.ts is a source file of src\/prototypes\/badge\.proto\.ts \(react\)/
  );
  assert.equal(read('src/prototypes/Badge.ts'), badgeHelper);
  assert.equal(existsSync(at('src/prototypes/.pui-outputs.json')), false);
});

test('an unbound extern exits 2 with its position, and the manifest binding table reaches the emitter', async (t) => {
  const unit = `{ source: 'src/tabs.proto.ts', export: 'AsyncTabPanel' }`;
  const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
  const unbound = createProject(t, `{ target: 'react', components: [${unit}] }`, {
    'src/tabs.proto.ts': tabs,
  });
  const refused = await pui(unbound.root, 'build');
  assert.equal(refused.status, 2, refused.stderr);
  // The diagnostic points at the call that reaches the extern.
  const use = 'await task.await(loadTab, requested)';
  const line = tabs.slice(0, tabs.indexOf(use)).split('\n').length;
  const column = tabs.split('\n')[line - 1].indexOf(use) + 1;
  assert.ok(
    refused.stderr.includes(
      `\n  src/tabs.proto.ts:${line}:${column}: [extern-unbound] (extern-unbound) Register extern "authoring.load-tab"`
    ),
    refused.stderr
  );
  assert.equal(existsSync(unbound.at('src/generated')), false);

  const bound = createProject(
    t,
    `{ target: 'react', components: [${unit}], bindings: { react: ${JSON.stringify(bindings)} } }`,
    { 'src/tabs.proto.ts': tabs }
  );
  const accepted = await pui(bound.root, 'build');
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(
    bound.read('src/generated/AsyncTabPanel.ts'),
    emitReact(produce(bound.root, 'src/tabs.proto.ts', { exportName: 'AsyncTabPanel' }), {
      bindings,
      shared: new Map([['ctxk:0', `./${sharedFile(bound.root, 'TAB_SELECTION').slice(0, -3)}`]]),
    })
  );
  assert.match(bound.read('src/generated/AsyncTabPanel.ts'), /from "\.\/tabs-loader"/);
});

test('check reports drift without creating, replacing, adopting or pruning outputs', async (t) => {
  const { root, at, put, read } = createProject(t, `{ target: 'react', trustedHostTypes: true }`, {
    'src/badge.proto.ts': badge,
    'src/toggle.proto.ts': toggle,
    'src/old.proto.ts': badge,
  });
  const run = async (audit) => check(await loadProject(root), { audit });
  const snapshot = () =>
    readdirSync(at('src/generated'))
      .sort()
      .map((name) => {
        const file = at(`src/generated/${name}`);
        const { ino, mtimeNs } = statSync(file, { bigint: true });
        return [name, readFileSync(file), ino, mtimeNs];
      });
  const absent = await run(true);
  assert.equal(absent.exitCode, 1);
  assert.ok(
    absent.units.every(
      (unit) =>
        unit.status === 'missing' && unit.trustedHostTypes && unit.audit.minifiedBundleBytes > 0
    )
  );
  assert.equal(existsSync(at('src/generated')), false);

  assert.ok((await build(await loadProject(root))).ok);
  const before = snapshot();
  const fresh = await run();
  assert.deepEqual([fresh.ok, fresh.exitCode], [true, 0]);
  assert.ok(fresh.units.every((unit) => unit.status === 'fresh' && !('audit' in unit)));
  assert.deepEqual(snapshot(), before);

  const generated = read('src/generated/Badge.ts');
  put('src/generated/Badge.ts', Buffer.from([0xff, 0x00]));
  rmSync(at('src/generated/Toggle.ts'));
  rmSync(at('src/old.proto.ts'));
  put('src/extra.proto.ts', badge);
  put('src/generated/Extra.ts', 'handwritten\n');
  const drifted = snapshot();
  const drift = await run(true);
  assert.equal(drift.exitCode, 64);
  assert.deepEqual(
    drift.units.map(({ name, status }) => [name, status]),
    [
      ['Badge', 'stale'],
      ['Extra', 'unmanaged'],
      ['Toggle', 'missing'],
    ]
  );
  assert.equal(drift.units[0].audit.generatedBytes, Buffer.byteLength(generated));
  assert.deepEqual(snapshot(), drifted);

  rmSync(at('src/generated/.pui-outputs.json'));
  put('src/generated/Badge.ts', generated);
  const unrecorded = await run();
  assert.equal(unrecorded.units[0].status, 'fresh');
  assert.equal(existsSync(at('src/generated/.pui-outputs.json')), false);
});

test('build and check pass the effective trustedHostTypes to all four TypeScript emitters', async (t) => {
  const emitters = {
    react: emitReact,
    vue2: emitVue2,
    vue3: emitVue3,
    'web-components': emitWebComponents,
  };
  const source = 'src/badge.proto.ts';
  const { root, configure, read } = createProject(t, `{ target: 'react' }`, { [source]: badge });
  for (const trustedHostTypes of [false, true]) {
    const components = Object.keys(emitters).map((target, index) => ({
      target,
      source,
      name: `Badge${index}`,
      ...(target === 'vue3' && { trustedHostTypes: !trustedHostTypes }),
    }));
    configure(JSON.stringify({ target: 'react', trustedHostTypes, components }));
    const project = await loadProject(root);
    assert.ok((await build(project)).ok);
    const checked = await check(project, { audit: true });
    assert.equal(checked.exitCode, 0, JSON.stringify(checked));
    for (const unit of checked.units) {
      const expected = unit.target === 'vue3' ? !trustedHostTypes : trustedHostTypes;
      assert.equal(unit.trustedHostTypes, expected);
      const ir = produce(root, source, { publicName: unit.name });
      const bytes = read(`src/generated/${unit.name}.ts`);
      assert.equal(bytes, emitters[unit.target](ir, { trustedHostTypes: expected }));
      assert.notEqual(bytes, emitters[unit.target](ir, { trustedHostTypes: !expected }));
      assert.equal(unit.audit.generatedBytes, Buffer.byteLength(bytes));
      assert.equal(unit.audit.dispatchAction, 'eliminated');
      assert.ok(unit.audit.minifiedBundleBytes > 0);
    }
  }
});

test('check preserves compiler diagnostics and prioritizes configuration, drift or compile, then unavailable', async (t) => {
  const broken = 'src/error.proto.ts';
  const unbound = { source: 'src/tabs.proto.ts', export: 'AsyncTabPanel' };
  const rivals = ['src/a/badge.proto.ts', 'src/b/badge.proto.ts'];
  const { root, configure, at } = createProject(t, `{ target: 'react' }`, {
    [broken]: 'export default (',
    [unbound.source]: tabs,
    [rivals[0]]: badge,
    [rivals[1]]: badge,
  });
  const run = async (components) => {
    configure(JSON.stringify({ target: 'react', components }));
    const result = await pui(root, 'check', '--json');
    assert.equal(result.stderr, '');
    const json = JSON.parse(result.stdout);
    assert.equal(json.exitCode, result.status);
    return json;
  };
  const all = await run([broken, unbound, ...rivals]);
  assert.equal(all.exitCode, 64);
  assert.deepEqual(
    all.units.map((unit) => unit.status),
    ['collision', 'collision', 'compile', 'unavailable']
  );
  assert.ok(all.units[0].diagnostics[0].message.includes(rivals[1]));
  assert.equal(all.units[2].diagnostics[0].location.file, at(broken));
  assert.equal(all.units[3].diagnostics[0].code, 'extern-unbound');
  assert.equal((await run([broken, unbound])).exitCode, 1);
  assert.equal((await run([rivals[0], unbound])).exitCode, 1);
  assert.equal((await run([unbound])).exitCode, 2);
  assert.equal(existsSync(at('src/generated')), false);
});

test('check --audit measures the emitted module, its runtime support and reached host bindings', async (t) => {
  const bindings = {
    'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' },
    'app.unused': { module: './unrelated', export: 'unused' },
  };
  const components = [{ source: 'src/tabs.proto.ts', export: 'AsyncTabPanel', name: 'Panel' }];
  const { root, at } = createProject(
    t,
    JSON.stringify({
      target: 'react',
      outDir: 'host/src/generated',
      components,
      bindings: { react: bindings },
    }),
    { 'src/tabs.proto.ts': tabs }
  );
  mkdirSync(at('host/node_modules/@proto.ui'), { recursive: true });
  const compilerLink = at('host/node_modules/@proto.ui/compiler');
  renameSync(at('node_modules/@proto.ui/compiler'), compilerLink);
  renameSync(at('proto.config.ts'), at('local.config.ts'));
  const project = await loadProject(root, { config: 'local.config.ts' });
  const absent = await check(project, { audit: true });
  assert.equal(absent.units[0].status, 'missing');
  assert.ok(absent.units[0].audit.minifiedBundleBytes > 0, JSON.stringify(absent));
  assert.equal(existsSync(at('host/src')), false);
  assert.ok((await build(project)).ok);
  const args = ['check', '--root', root, '--config', 'local.config.ts', '--audit'];
  const result = await pui(tmpdir(), ...args, '--json');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  const [unit] = JSON.parse(result.stdout).units;
  assert.equal(unit.status, 'fresh');
  assert.equal(unit.source, at('src/tabs.proto.ts'));
  assert.equal(unit.output, at('host/src/generated/Panel.ts'));
  assert.equal(unit.audit.dispatchAction, 'retained');
  const dispatchers = Object.entries(unit.audit.supportImports)
    .filter(([, names]) => names.includes('dispatchAction'))
    .map(([specifier]) => specifier);
  assert.equal(dispatchers.length, 1);
  assert.deepEqual(unit.audit.boundExterns, {
    'authoring.load-tab': bindings['authoring.load-tab'],
  });
  assert.equal(unit.audit.generatedBytes, statSync(unit.output).size);
  const bundled = await bundle({
    entryPoints: [unit.output],
    absWorkingDir: path.dirname(unit.output),
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    external: ['react', 'react-dom', 'vue', './tabs-loader'],
  });
  const entry = bundled.metafile.inputs[path.basename(unit.output)];
  const directSupport = entry.imports.flatMap(({ original }) =>
    original?.startsWith('@proto.ui/compiler/support/') ? [original] : []
  );
  assert.deepEqual(new Set(Object.keys(unit.audit.supportImports)), new Set(directSupport));
  assert.equal(unit.audit.minifiedBundleBytes, bundled.outputFiles[0].contents.byteLength);
  const human = await pui(tmpdir(), ...args);
  assert.equal(human.status, 0);
  for (const fact of [
    'fresh  Panel (react)',
    'src/tabs.proto.ts -> host/src/generated/Panel.ts',
    `generated ${unit.audit.generatedBytes} B`,
    `minified ${unit.audit.minifiedBundleBytes} B`,
    'dispatchAction retained',
    'trustedHostTypes false',
    ...directSupport,
    'authoring.load-tab -> ./tabs-loader#loadTab',
  ])
    assert.ok(human.stdout.includes(fact), fact);

  rmSync(compilerLink);
  assert.equal((await check(project)).ok, true);
  const failed = await pui(tmpdir(), ...args, '--json');
  assert.equal(failed.status, 1);
  const [measured] = JSON.parse(failed.stdout).units;
  assert.equal(measured.status, 'fresh');
  assert.equal(measured.audit.minifiedBundleBytes, null);
  assert.match(measured.diagnostics[0].message, /Could not resolve.*compiler\/support/);
});

test('trustedHostTypes validates boolean overrides and rejects GPUI before emission', async (t) => {
  const source = 'src/badge.proto.ts';
  const { root, at, configure } = createProject(t, `{ target: 'gpui' }`, { [source]: badge });
  for (const [config, diagnostic] of [
    [{ target: 'gpui', trustedHostTypes: true }, /trustedHostTypes.*TypeScript target.*gpui/],
    [{ target: 'gpui', trustedHostTypes: true, components: [] }, /trustedHostTypes.*gpui/],
    [{ target: 'gpui', trustedHostTypes: true, components: [source] }, /trustedHostTypes.*gpui/],
    [
      { target: 'react', trustedHostTypes: true, components: [{ target: 'gpui', source }] },
      /components\[0\]\.trustedHostTypes.*gpui/,
    ],
    [
      { target: 'gpui', components: [{ source, trustedHostTypes: true }] },
      /components\[0\]\.trustedHostTypes.*gpui/,
    ],
    [{ target: 'react', trustedHostTypes: 'yes' }, /"trustedHostTypes" must be a boolean/],
    [
      { target: 'react', components: [{ source, trustedHostTypes: null }] },
      /components\[0\]\.trustedHostTypes.*boolean/,
    ],
  ]) {
    configure(JSON.stringify(config));
    await assert.rejects(loadProject(root), diagnostic);
    const checked = await pui(root, 'check', '--audit', '--json');
    assert.equal(checked.status, 64);
    assert.match(JSON.parse(checked.stdout).diagnostics[0].message, diagnostic);
    assert.equal((await pui(root, 'build')).status, 64);
    assert.equal(existsSync(at('src/generated')), false);
  }
  configure(
    JSON.stringify({
      target: 'react',
      trustedHostTypes: true,
      components: [{ source, target: 'gpui', trustedHostTypes: false }],
    })
  );
  const { units, exitCode } = await check(await loadProject(root), { audit: true });
  assert.equal(exitCode, 1, JSON.stringify(units));
  assert.equal(units[0].status, 'missing');
  assert.ok(units[0].audit.generatedBytes > 0);
  assert.equal(units[0].audit.minifiedBundleBytes, null);
  assert.equal(units[0].audit.dispatchAction, null);
  assert.equal(existsSync(at('src/generated')), false);
  for (const args of [
    ['build', '--audit'],
    ['dev', '--json'],
    ['check', '--audit=false'],
    ['check', '--json', '--json'],
  ]) {
    assert.equal((await pui(root, ...args)).status, 64);
  }
});

test('check --audit skips TypeScript bundling for non-TS targets like Flutter', async (t) => {
  const { root } = createProject(
    t,
    JSON.stringify({
      target: 'flutter',
      components: [{ source: 'src/proto/badge.proto.ts' }],
    }),
    { 'src/proto/badge.proto.ts': badge }
  );
  const before = await check(await loadProject(root), { audit: true });
  assert.equal(before.exitCode, 1, JSON.stringify(before.units));
  assert.equal(before.units[0].status, 'missing');
  assert.equal(before.units[0].audit.bundleError, undefined);
  assert.ok(before.units[0].audit.generatedBytes > 0);
  assert.equal(before.units[0].audit.minifiedBundleBytes, null);
  assert.equal(before.units[0].audit.dispatchAction, null);

  const built = await build(await loadProject(root));
  assert.equal(built.ok, true, JSON.stringify(built.units));
  assert.equal(built.units[0].status, 'written');

  const after = await check(await loadProject(root), { audit: true });
  assert.equal(after.exitCode, 0, JSON.stringify(after.units));
  assert.equal(after.units[0].status, 'fresh');
  assert.equal(after.units[0].audit.bundleError, undefined);
  assert.ok(after.units[0].audit.generatedBytes > 0);
  assert.equal(after.units[0].audit.minifiedBundleBytes, null);
  assert.equal(after.units[0].audit.dispatchAction, null);
});

const orientationList = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
const list = (name: string) => definePrototype({ name, rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
  const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', { initialize: () => 'vertical' });
  const accessible = asAccessible();
  accessible.role('tablist');
  accessible.state('orientation', orientation);
  return (view) => view.el('div', {}, [view.slot()]);
} });
export const First = list('first');
export const Second = list('second');
`;

test('a rediscovered source reports its warning again after removal', async (t) => {
  const source = 'src/orientation-list.proto.ts';
  const content = `${orientationList}export default First;\n`;
  const { root, at, put } = createProject(t, `{ target: 'flutter' }`, { [source]: content });
  const lines = inbox();
  const warnings = [];
  const watching = runCli(['watch'], {
    cwd: root,
    stdout: { write: lines.push },
    stderr: { write: (text) => warnings.push(text) },
  });
  try {
    await lines.next((text) => text.startsWith('ready'));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /warning \[host-unexpressed\].*orientation/);
    rmSync(at(source));
    await lines.next((text) => text.startsWith(`removed ${source}`));
    put(source, content);
    await lines.next((text) => text.startsWith(`built  ${source}`));
    assert.deepEqual(warnings, [warnings[0], warnings[0]]);
  } finally {
    process.emit('SIGHUP');
    assert.equal(await watching, 0);
  }
});

test('a fact the target cannot express is a warning, printed once for all units and rebuilds', async (t) => {
  const list = orientationList;
  const source = 'src/prototypes/list.proto.ts';
  const { root, put } = createProject(
    t,
    `{ target: 'flutter', components: [
      { source: '${source}', export: 'First' },
      { source: '${source}', export: 'Second' },
      { source: '${source}', export: 'First', name: 'Web', target: 'react' },
    ] }`,
    { [source]: list }
  );
  const line = `  ${source}:6:3: warning [host-unexpressed] (host-limit) flutter compiles this part without its accessible orientation. Flutter Semantics has no orientation property.\n`;
  const count = (text) => text.split(line).length - 1;

  const built = await pui(root, 'build');
  assert.equal(built.status, 0, built.stderr);
  assert.equal(count(built.stderr), 1, built.stderr);
  const checked = await pui(root, 'check', '--json');
  assert.equal(checked.status, 0, checked.stderr);
  assert.deepEqual(
    JSON.parse(checked.stdout).units.map(({ name, status, diagnostics }) => [
      name,
      status,
      diagnostics.map(({ code, severity }) => `${severity} ${code}`),
    ]),
    [
      ['First', 'fresh', ['warning host-unexpressed']],
      ['Web', 'fresh', []],
      ['Second', 'fresh', ['warning host-unexpressed']],
    ]
  );

  const lines = inbox();
  let stderr = '';
  const watching = runCli(['watch'], {
    cwd: root,
    stdout: { write: (text) => lines.push(text) },
    stderr: { write: (text) => void (stderr += text) },
  });
  const stop = () => process.emit('SIGHUP');
  t.after(stop);
  await lines.next((text) => text.startsWith('ready'));
  // Each edit rebuilds every unit. The fact goes and comes back at the end.
  for (const [text, printed] of [
    [list.replace("'second'", "'other'"), 1],
    [list.replace(/  accessible.state.*\n/, ''), 1],
    [list, 2],
  ]) {
    put(source, text);
    for (let unit = 0; unit < 3; unit++) await lines.next((text) => text.startsWith('built'));
    assert.equal(count(stderr), printed, stderr);
  }
  stop();
  assert.equal(await watching, 0);
});
