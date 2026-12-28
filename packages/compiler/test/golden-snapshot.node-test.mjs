/**
 * Golden snapshot guard.
 *
 * Every program in `test/golden/manifest.mjs` must still render byte-identical
 * output: the full manifest is covered by the compact hash gate, and the
 * explicit scoped corpus keeps exact full-text snapshots. Regenerate both with
 * `node packages/compiler/test/golden/capture.mjs --update`.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  baselineDir,
  canonicalBytes,
  baselineBytes,
  MAX_BASELINE_STORAGE_BYTES,
  compareHashGate,
  compareProgram,
  MAX_BASELINE_BYTES,
  readBaseline,
  readHashGate,
  renderAll,
  SCOPED_IDS,
} from './golden/harness.mjs';
import { IR_MODULES, MANIFEST } from './golden/manifest.mjs';

const testDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

assert.ok(
  existsSync(baselineDir),
  `missing ${baselineDir}; run \`node packages/compiler/test/golden/capture.mjs --update\``
);
const baseline = readBaseline();
const gate = readHashGate();
const ids = MANIFEST.map((entry) => entry.id);
assert.equal(new Set(ids).size, ids.length, 'golden manifest ids must be unique');

// The full render is shared across every consuming test; it is started lazily
// so the manifest-completeness checks below run without the compiler first.
let renderedAllPromise;
const renderedAll = () => (renderedAllPromise ??= renderAll());

const scopedEntries = MANIFEST.filter((entry) => SCOPED_IDS.has(entry.id));

test('golden manifest covers every authored source fixture and every fixture IR export', () => {
  const authored = [
    ...readdirSync(path.join(testDir, 'fixtures'), { withFileTypes: true })
      .filter((item) => item.isDirectory() && item.name.startsWith('authoring-'))
      .flatMap((item) =>
        readdirSync(path.join(testDir, 'fixtures', item.name))
          .filter((name) => name.endsWith('.proto.ts.txt'))
          .map((name) => `packages/compiler/test/fixtures/${item.name}/${name}`)
      ),
    ...readdirSync(path.join(repoRoot, 'internal/compiler/examples'))
      .filter((name) => name.endsWith('.proto.ts.txt'))
      .map((name) => `internal/compiler/examples/${name}`),
  ].sort();
  const covered = new Set(MANIFEST.flatMap((entry) => (entry.entry ? [entry.entry] : [])));
  assert.deepEqual(
    authored.filter((file) => !covered.has(file)),
    [],
    'authored source fixtures without a golden manifest entry'
  );
  for (const module of IR_MODULES) {
    const exports = [
      ...readFileSync(path.join(testDir, 'fixtures', module), 'utf8').matchAll(
        /^export function (\w+)/gm
      ),
    ]
      .map((match) => match[1])
      .sort();
    const inManifest = new Set(
      MANIFEST.filter((entry) => entry.kind === 'ir' && entry.module === module).map(
        (entry) => entry.export
      )
    );
    assert.deepEqual(
      exports.filter((name) => !inManifest.has(name)),
      [],
      `${module}: exported IR programs without a golden manifest entry`
    );
  }
});

test('golden hash gate covers exactly the manifest programs', () => {
  assert.deepEqual(
    Object.keys(gate.programs).sort(),
    MANIFEST.map((entry) => entry.id).sort(),
    'hash gate and manifest must list the same programs'
  );
});

test('golden scoped corpus is an explicit subset that keeps every direct lookup', () => {
  assert.equal(SCOPED_IDS.size, scopedEntries.length, 'scoped corpus must list each entry once');
  for (const id of SCOPED_IDS)
    assert.ok(ids.includes(id), `scoped corpus id ${id} is not in the manifest`);
  // Programs directly consumed through a golden lookup must stay scoped.
  for (const id of [
    'virtual/local-only-react/LocalCounter-106ce5ad',
    'ir/backend-programs/localCounter',
    'source/authoring-keyed-tasks/owner.KeyedTaskOwner',
    'source/authoring-context/owner.LevelOwner',
    'source/authoring-context-task/owner.LevelTaskOwner',
    'source/authoring-task-policies/owner.PolicyReader',
    'source/examples/controlled-toggle.ControlledToggle',
  ])
    assert.ok(SCOPED_IDS.has(id), `directly referenced golden program ${id} is not scoped`);
});

test('golden full hash gate and scoped snapshots reproduce byte-identical output', async () => {
  const rendered = await renderedAll();
  const scoped = new Map([...rendered].filter(([id]) => SCOPED_IDS.has(id)));
  const problems = [...compareHashGate(rendered)];
  for (const [id, files] of scoped) problems.push(...compareProgram(id, files, baseline));
  assert.deepEqual(problems, [], `\n${problems.join('\n\n')}\n`);
});

test('web goldens declare no compiler name that nothing reads', async () => {
  const rendered = await renderedAll();
  const files = new Map();
  for (const [id, programFiles] of rendered) {
    if (!SCOPED_IDS.has(id)) continue;
    for (const [name, text] of programFiles) {
      if (/\.tsx?\.golden$/.test(name))
        files.set(`/${id}/${name.slice(0, -'.golden'.length)}`, text);
    }
  }
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    noLib: true,
    noResolve: true,
    types: [],
    noUnusedLocals: true,
    noUnusedParameters: true,
  };
  const program = ts.createProgram([...files.keys()], options, {
    ...ts.createCompilerHost(options),
    fileExists: (name) => files.has(name),
    readFile: (name) => files.get(name),
    getSourceFile: (name, target) =>
      files.has(name) ? ts.createSourceFile(name, files.get(name), target, true) : undefined,
  });
  const unread = new Map();
  for (const name of files.keys()) {
    const source = program.getSourceFile(name);
    for (const { start, length, reportsUnnecessary } of program.getSemanticDiagnostics(source)) {
      const text = source.text.slice(start, start + length).replace(/_\d+$/, '');
      if (reportsUnnecessary && /^[$#]/.test(text) && !unread.has(text)) unread.set(text, name);
    }
  }
  assert.deepEqual([...unread], []);
});

test('golden baseline and hash gate stay inside their size budgets', () => {
  assert.ok(baselineBytes() <= MAX_BASELINE_STORAGE_BYTES);
  const bytes = canonicalBytes();
  assert.ok(
    bytes <= MAX_BASELINE_BYTES,
    `canonical baseline is ${bytes} bytes, over the ${MAX_BASELINE_BYTES} byte budget; report it and agree on a storage plan instead of growing it silently`
  );
});

test('golden baseline holds no file the scoped corpus no longer produces', async () => {
  const rendered = await renderedAll();
  const produced = new Set();
  for (const { id } of scopedEntries) {
    for (const name of rendered.get(id).keys()) produced.add(`${id}/${name}`);
  }
  assert.deepEqual(
    [...baseline.keys()].filter((rel) => !produced.has(rel)).sort(),
    [],
    'stale baseline files; run `node packages/compiler/test/golden/capture.mjs --update`'
  );
});
