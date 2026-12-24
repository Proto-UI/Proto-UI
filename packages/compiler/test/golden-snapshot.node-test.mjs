/**
 * Golden snapshot guard: every program in `test/golden/manifest.mjs` must
 * still produce byte-identical ComponentIR and byte-identical outcomes for all six
 * target paths. Regenerate with `node packages/compiler/test/golden/capture.mjs --update`.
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
  compareProgram,
  MAX_BASELINE_BYTES,
  readBaseline,
  renderProgram,
  TARGETS,
} from './golden/harness.mjs';
import { IR_MODULES, MANIFEST } from './golden/manifest.mjs';

const testDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

assert.ok(
  existsSync(baselineDir),
  `missing ${baselineDir}; run \`node packages/compiler/test/golden/capture.mjs --update\``
);
const baseline = readBaseline();
const ids = MANIFEST.map((entry) => entry.id);
assert.equal(new Set(ids).size, ids.length, 'golden manifest ids must be unique');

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

for (const entry of MANIFEST) {
  test(`golden ${entry.id}`, async () => {
    const problems = compareProgram(entry.id, await renderProgram(entry), baseline);
    assert.deepEqual(problems, [], `\n${problems.join('\n\n')}\n`);
  });
}

/** Names of the compiler that web output still declares without a reader. Only remove entries. */
const UNREAD = [
  '#anatomyProvider0',
  '#provider0',
  '$after',
  '$before',
  '$draw',
  '$emit',
  '$facts',
  '$host',
  '$inputs',
  '$owner',
  '$view',
];

test('web goldens declare no compiler name that nothing reads', () => {
  const files = new Map(
    [...baseline].flatMap(([rel, text]) =>
      /\.tsx?\.golden$/.test(rel) ? [[`/${rel.slice(0, -'.golden'.length)}`, text]] : []
    )
  );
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
  assert.deepEqual([...unread.keys()].sort(), UNREAD, [...unread].join('\n'));
});

test('golden baseline canonical payload stays inside its size budget', () => {
  assert.ok(baselineBytes() <= MAX_BASELINE_STORAGE_BYTES);
  const bytes = canonicalBytes();
  assert.ok(
    bytes <= MAX_BASELINE_BYTES,
    `canonical baseline is ${bytes} bytes, over the ${MAX_BASELINE_BYTES} byte budget; report it and agree on a storage plan instead of growing it silently`
  );
});

test('golden baseline holds no file the manifest no longer produces', () => {
  const produced = new Set();
  for (const { id } of MANIFEST) {
    produced.add(`${id}/ir.json.golden`);
    for (const target of TARGETS) {
      produced.add(`${id}/${target.file}`);
      produced.add(`${id}/${target.id}.rejected.json.golden`);
      produced.add(`${id}/${target.id}.warnings.json.golden`);
    }
  }
  assert.deepEqual(
    [...baseline.keys()].filter((rel) => !produced.has(rel)).sort(),
    [],
    'stale baseline files; run `node packages/compiler/test/golden/capture.mjs --update`'
  );
});
