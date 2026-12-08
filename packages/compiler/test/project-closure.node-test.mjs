import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeProtoProgram,
  createProtoProgram,
  PROTO_TARGETS,
} from '@proto.ui/compiler/frontend';

const entry = 'app/views/entry.proto.ts';
const selected = 'app/tsconfig.json';
const inherited = 'shared/base.json';
const nearer = 'app/views/tsconfig.json';
const specifier = '@fixture/helper';
const selectedBytes = Buffer.from(
  '\uFEFF{\r\n  "extends": "../shared/base.json",\r\n  "files": ["views/entry.proto.ts"]\r\n}\r\n',
  'utf8'
);
const inheritedBytes = (helper, note) =>
  Buffer.from(
    `\uFEFF{\r\n  // ${note}\r\n  "compilerOptions": { "paths": { "${specifier}": ["../helpers/${helper}.ts"] } }\r\n}\r\n`,
    'utf16le'
  );
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function observe(directory) {
  const program = createProtoProgram({ currentDirectory: directory, rootNames: [entry] });
  const analysis = analyzeProtoProgram(program);
  assert.equal(
    analysis.sourceClosure.complete,
    true,
    JSON.stringify(analysis.sourceClosure.missing)
  );
  assert.equal(analysis.analysisComplete, true);
  assert.deepEqual(Object.keys(analysis.targets), [...PROTO_TARGETS]);
  const entryPath = path.join(directory, entry);
  const checker = program.getTypeChecker();
  const mod = checker.getSymbolAtLocation(program.getSourceFile(entryPath));
  const exported = checker.getExportsOfModule(mod).find((s) => s.name === 'selected');
  assert.ok(exported);
  const decl = checker.getAliasedSymbol(exported).valueDeclaration;
  assert.ok(decl);
  const helper = decl.getSourceFile().fileName;
  const edge = analysis.sourceClosure.resolutions.find(
    (i) => i.from === entryPath && i.specifier === specifier
  );
  assert.equal(edge?.resolvedPath, helper);
  return { analysis, helper: path.relative(directory, helper) };
}

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-project-closure-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const originals = [
    [entry, `export { label as selected } from '${specifier}';\n`],
    ['helpers/a.ts', 'export const label = "A";\n'],
    ['helpers/b.ts', 'export const label = "B";\n'],
    [selected, selectedBytes],
    [inherited, inheritedBytes('a', '甲')],
    ['package.json', '{"type":"module"}\n'],
  ];
  for (const [name, bytes] of originals) {
    const file = path.join(directory, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  const saved = observe(directory);
  assert.equal(saved.helper, 'helpers/a.ts');
  return { directory, saved };
}

test('creating only a nearer tsconfig invalidates saved closure probes and digest', (t) => {
  const { directory, saved } = fixture(t);
  const newProject = path.join(directory, nearer);
  const beforeProbe = saved.analysis.sourceClosure.resolutionProbes.find(
    (p) => p.path === newProject && p.kind === 'file'
  );
  assert.ok(beforeProbe);
  assert.equal(beforeProbe.exists, false);

  writeFileSync(
    newProject,
    JSON.stringify({
      compilerOptions: { paths: { [specifier]: ['../../helpers/b.ts'] } },
      files: ['entry.proto.ts'],
    }),
    { flag: 'wx' }
  );

  const fresh = observe(directory);
  const afterProbe = fresh.analysis.sourceClosure.resolutionProbes.find(
    (p) => p.path === newProject && p.kind === 'file'
  );
  assert.equal(fresh.helper, 'helpers/b.ts');
  assert.ok(afterProbe);
  assert.equal(afterProbe.exists, true);
  assert.notEqual(saved.analysis.sourceClosure.digest, fresh.analysis.sourceClosure.digest);
});

const configRecord = (analysis, directory, name) =>
  analysis.sourceClosure.resolutionFiles.find((file) => file.path === path.join(directory, name));
function assertOriginal(record, bytes, encoding) {
  assert.ok(record, 'Configuration must be recorded in resolutionFiles');
  assert.equal(record.sourceKind, 'disk');
  assert.equal(record.encoding, encoding);
  assert.equal(record.byteLength, bytes.byteLength);
  assert.equal(record.sha256, sha256(bytes));
}

for (const [description, helper, note] of [
  ['only a comment changes', 'a', '乙'],
  ['the inherited path selects the other helper', 'b', '甲'],
]) {
  test(`selected and inherited configuration bind their original BOM and CRLF bytes when ${description}`, (t) => {
    const { directory, saved } = fixture(t);
    const oldBytes = inheritedBytes('a', '甲');
    const newBytes = inheritedBytes(helper, note);
    assert.equal(oldBytes.byteLength, newBytes.byteLength);
    assert.notEqual(sha256(oldBytes), sha256(newBytes));
    writeFileSync(path.join(directory, inherited), newBytes);

    const fresh = observe(directory);
    assert.equal(fresh.helper, `helpers/${helper}.ts`);
    assertOriginal(configRecord(saved.analysis, directory, selected), selectedBytes, 'utf-8');
    assertOriginal(configRecord(fresh.analysis, directory, selected), selectedBytes, 'utf-8');
    assertOriginal(configRecord(saved.analysis, directory, inherited), oldBytes, 'utf-16le');
    assertOriginal(configRecord(fresh.analysis, directory, inherited), newBytes, 'utf-16le');
    assert.notEqual(saved.analysis.sourceClosure.digest, fresh.analysis.sourceClosure.digest);
  });
}
