import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {
  CHECK_COMMAND,
  GENERATE_COMMAND,
  LUCIDE_LAYOUT,
  RETIRED_REL_PATHS,
  computeLucideGeneratedOutputs,
  normalizeIconNames,
  parseGeneratorArgs,
  planLucideSync,
} from '../../../packages/prototypes/lucide/scripts/generate-icons.mjs';

const NODES = {
  'b-icon': [['path', { d: 'M1 1L2 2' }]],
  'a-icon': [
    ['path', { d: 'M3 4L5 6' }],
    ['circle', { cx: 4, cy: 4, r: 1 }],
  ],
  'C-icon': [['rect', { width: 4, height: 4 }]],
};
const UPSTREAM = { name: 'lucide-static', version: '1.2.3', license: 'ISC' };
const SHA = 'a'.repeat(64);

async function smallOutputs(config = { icons: 'all' }) {
  return computeLucideGeneratedOutputs({
    config,
    nodeMap: NODES,
    upstream: UPSTREAM,
    iconNodesSha256: SHA,
    prettierConfig: { semi: true, singleQuote: true },
  });
}

test('normalizeIconNames sorts deterministically by codepoint for array and all configs', () => {
  assert.deepEqual(normalizeIconNames(['b-icon', 'a-icon', 'C-icon'], NODES), [
    'C-icon',
    'a-icon',
    'b-icon',
  ]);
  assert.deepEqual(normalizeIconNames('all', NODES), ['C-icon', 'a-icon', 'b-icon']);
  assert.throws(() => normalizeIconNames([], NODES), /non-empty/);
  assert.throws(() => normalizeIconNames(['a-icon', 'a-icon'], NODES), /duplicate/);
  assert.throws(() => normalizeIconNames(['missing-icon'], NODES), /not found/);
});

test('generated layout uses src/generated and data directories without retired paths', async () => {
  const out = await smallOutputs({ icons: ['b-icon', 'a-icon'] });
  const rels = out.files.map((f) => f.relPath);
  assert.deepEqual(out.iconNames, ['a-icon', 'b-icon']);
  for (const name of [
    'icon-names.ts',
    'manifest.ts',
    'loader.ts',
    'snippets.ts',
    'icon-registry.ts',
    'icon-exports.ts',
  ]) {
    assert.ok(rels.includes(`${LUCIDE_LAYOUT.generatedDir}/${name}`), `missing ${name}`);
  }
  assert.ok(rels.includes('data/manifest.json'));
  for (const name of ['a-icon', 'b-icon']) {
    assert.ok(rels.includes(`src/icons/${name}.ts`));
    assert.ok(rels.includes(`src/shapes/${name}.ts`));
    assert.ok(rels.includes(`data/icons/${name}.json`));
  }
  assert.ok(!rels.some((rel) => RETIRED_REL_PATHS.includes(rel)));
  assert.ok(!rels.some((rel) => rel.includes('.generated.')));
  assert.ok(!rels.some((rel) => rel.includes('C-icon')));
});

test('every generated TS file header records exact source version and generation command', async () => {
  const out = await smallOutputs();
  for (const f of out.files.filter((entry) => entry.relPath.endsWith('.ts'))) {
    const head = f.content.split('\n').slice(0, 3).join('\n');
    assert.ok(head.includes('lucide-static@1.2.3'), `${f.relPath} missing exact source version`);
    assert.ok(head.includes(`Command: ${GENERATE_COMMAND}`), `${f.relPath} missing command`);
    assert.ok(head.includes('DO NOT EDIT'), `${f.relPath} missing do-not-edit marker`);
  }
});

function runtimeModuleEdges(sourceText) {
  const sf = ts.createSourceFile('check.ts', sourceText, ts.ScriptTarget.Latest, true);
  return sf.statements.filter(
    (st) =>
      (ts.isImportDeclaration(st) && st.importClause?.isTypeOnly !== true) ||
      (ts.isExportDeclaration(st) && st.moduleSpecifier && st.isTypeOnly !== true)
  );
}

test('manifest, snippets, and loader indexes stay separated from eager catalog bodies via AST', async () => {
  const out = await smallOutputs();
  const byRel = new Map(out.files.map((f) => [f.relPath, f.content]));
  const manifest = byRel.get('src/generated/manifest.ts');
  assert.ok(!manifest.includes('../shapes/'), 'manifest must not reference shapes');
  assert.deepEqual(
    runtimeModuleEdges(manifest),
    [],
    'manifest must have zero runtime module edges'
  );

  const loader = byRel.get('src/generated/loader.ts');
  assert.ok(!loader.includes("from '../icons/"), 'loader must not statically import icon modules');
  assert.ok(
    loader.includes("import('../icons/a-icon')"),
    'loader must use dynamic per-icon import'
  );
  assert.ok(loader.includes("import('../shapes/a-icon')"), 'loader must use dynamic shape import');
  assert.deepEqual(
    runtimeModuleEdges(loader),
    [],
    'loader must have zero static runtime module edges'
  );

  const snippets = byRel.get('src/generated/snippets.ts');
  assert.ok(Buffer.byteLength(snippets) < 100_000, 'snippets source must stay compact under 100KB');
  assert.ok(snippets.includes('getLucideIconSnippet'));
  assert.deepEqual(
    runtimeModuleEdges(snippets),
    [],
    'snippets must have zero runtime module edges'
  );
});
test('data manifest and per-icon JSON files carry source version, hash, and command metadata', async () => {
  const out = await smallOutputs();
  const byRel = new Map(out.files.map((f) => [f.relPath, f.content]));
  const manifest = JSON.parse(byRel.get('data/manifest.json'));
  assert.equal(manifest.generated, true);
  assert.equal(manifest.command, GENERATE_COMMAND);
  assert.equal(manifest.checkCommand, CHECK_COMMAND);
  assert.equal(manifest.source.package, 'lucide-static');
  assert.equal(manifest.source.version, '1.2.3');
  assert.equal(manifest.source.iconNodesSha256, SHA);
  assert.equal(manifest.count, 3);
  assert.deepEqual(manifest.icons, ['C-icon', 'a-icon', 'b-icon']);
  assert.equal(manifest.exports.icon, './icons/*');
  assert.equal(manifest.exports.loaders, './loaders');

  const iconJson = JSON.parse(byRel.get('data/icons/a-icon.json'));
  assert.equal(iconJson.name, 'a-icon');
  assert.equal(iconJson.sourceVersion, 'lucide-static@1.2.3');
  assert.equal(iconJson.command, GENERATE_COMMAND);
  assert.deepEqual(iconJson.nodes, NODES['a-icon']);
});

test('planLucideSync reports clean state and isolates missing, mismatched, stale, and retired defects', () => {
  const expected = [
    { relPath: 'a.ts', content: 'A\n' },
    { relPath: 'b.ts', content: 'B\n' },
  ];
  const clean = planLucideSync({
    expectedFiles: expected,
    actualManagedRelPaths: ['a.ts', 'b.ts'],
    actualContents: new Map([
      ['a.ts', 'A\n'],
      ['b.ts', 'B\n'],
    ]),
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.expectedCount, 2);

  const bad = planLucideSync({
    expectedFiles: expected,
    actualManagedRelPaths: ['b.ts', 'extra.ts'],
    actualContents: new Map([
      ['b.ts', 'changed\n'],
      ['extra.ts', 'x\n'],
    ]),
    retiredPresent: ['src/loaders.generated.ts'],
  });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing, ['a.ts']);
  assert.deepEqual(bad.mismatched, ['b.ts']);
  assert.deepEqual(bad.stale, ['extra.ts']);
  assert.deepEqual(bad.retired, ['src/loaders.generated.ts']);
});

test('parseGeneratorArgs accepts only an optional single --check flag', () => {
  assert.deepEqual(parseGeneratorArgs([]), { check: false });
  assert.deepEqual(parseGeneratorArgs(['--check']), { check: true });
  assert.throws(() => parseGeneratorArgs(['--check', '--check']), /duplicate|unknown/);
  assert.throws(() => parseGeneratorArgs(['--write']), /unknown/);
});
