import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeProtoProgram, createProtoProgram, PROTO_TARGETS } from '../src/frontend.ts';

const entry = 'entry.proto.ts';
const other = 'other.proto.ts';
const helper = 'helpers/imported.ts';
const sibling = 'helpers/unreferenced.ts';
const addedSibling = 'helpers/added-unreferenced.ts';
const specifier = './helpers/imported.ts';

const entrySource = `import { label } from '${specifier}';\nexport const selected = label;\n`;
const otherSource = 'export const other: number = 1;\n';
const helperV1 = 'export const label: string = "alpha";\n';
const helperV2 = 'export const label: string = "beta";\n';
const helperV3 = 'export function label(): string { return "alpha"; }\n';
const siblingSource = 'export const unreferenced: string = "one";\n';
const siblingChanged = 'export const unreferenced: number = 99;\n';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-source-closure-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = (name) => path.join(directory, name);
  const write = (name, contents) => {
    const target = file(name);
    const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents, 'utf8');
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
    return bytes;
  };
  write(entry, entrySource);
  write(other, otherSource);
  write(helper, helperV1);
  write(sibling, siblingSource);
  const analyze = (rootNames = [entry, other], options = {}) =>
    analyzeProtoProgram(createProtoProgram({ currentDirectory: directory, rootNames, ...options }));
  return { directory, file, write, analyze };
}

test('unreferenced sibling changes and additions leave the closure digest unchanged', (t) => {
  const f = fixture(t);
  const baseline = f.analyze();
  const closure = baseline.sourceClosure;
  assert.equal(closure.complete, true, JSON.stringify(closure.missing));
  assert.equal(baseline.analysisComplete, true);
  assert.equal(baseline.sourceValid, true);

  const siblingPath = f.file(sibling);
  const addedPath = f.file(addedSibling);
  assert.equal(existsSync(siblingPath), true);
  assert.equal(
    closure.files.some((file) => file.path === siblingPath),
    false
  );
  assert.equal(
    closure.resolutionFiles.some((file) => file.path === siblingPath),
    false
  );
  assert.equal(
    closure.resolutionProbes.some((probe) => probe.path === siblingPath),
    false
  );
  assert.equal(
    closure.resolutions.some((item) => item.resolvedPath === siblingPath),
    false
  );

  assert.notEqual(Buffer.byteLength(siblingChanged), Buffer.byteLength(siblingSource));
  f.write(sibling, siblingChanged);
  f.write(addedSibling, 'export const added: boolean = true;\n');
  assert.equal(existsSync(addedPath), true);

  const mutated = f.analyze();
  assert.equal(mutated.sourceClosure.complete, true, JSON.stringify(mutated.sourceClosure.missing));
  assert.equal(mutated.analysisComplete, true);
  assert.equal(mutated.sourceClosure.digest, closure.digest);
  assert.equal(mutated.sourceClosure.configurationHash, closure.configurationHash);
  assert.equal(
    mutated.sourceClosure.files.some((file) => file.path === siblingPath),
    false
  );
  assert.equal(
    mutated.sourceClosure.files.some((file) => file.path === addedPath),
    false
  );
  assert.equal(
    mutated.sourceClosure.resolutionProbes.some((probe) => probe.path === siblingPath),
    false
  );
  assert.equal(
    mutated.sourceClosure.resolutionProbes.some((probe) => probe.path === addedPath),
    false
  );
});

test('imported helper and exported declaration changes invalidate the closure digest', (t) => {
  const f = fixture(t);
  const baseline = f.analyze();
  const baseClosure = baseline.sourceClosure;
  assert.equal(baseClosure.complete, true, JSON.stringify(baseClosure.missing));
  assert.equal(baseline.analysisComplete, true);

  const helperPath = f.file(helper);
  const entryPath = f.file(entry);
  const baseHelper = baseClosure.files.find((file) => file.path === helperPath);
  const baseEntry = baseClosure.files.find((file) => file.path === entryPath);
  assert.ok(baseHelper);
  assert.ok(baseEntry);
  assert.equal(baseHelper.role, 'source');
  assert.equal(baseHelper.sourceKind, 'disk');
  assert.equal(baseHelper.sha256, sha256(Buffer.from(helperV1, 'utf8')));

  let previousDigest = baseClosure.digest;
  for (const [label, contents] of [
    ['helper body', helperV2],
    ['exported declaration', helperV3],
  ]) {
    const bytes = f.write(helper, contents);
    const result = f.analyze();
    assert.equal(
      result.sourceClosure.complete,
      true,
      `${label}: ${JSON.stringify(result.sourceClosure.missing)}`
    );
    assert.equal(result.analysisComplete, true, label);
    assert.notEqual(result.sourceClosure.digest, baseClosure.digest, label);
    assert.notEqual(result.sourceClosure.digest, previousDigest, label);
    const record = result.sourceClosure.files.find((file) => file.path === helperPath);
    assert.equal(record?.role, 'source', label);
    assert.equal(record?.sha256, sha256(bytes), label);
    assert.equal(record?.byteLength, bytes.length, label);
    assert.equal(record?.encoding, 'utf-8', label);
    assert.equal(
      result.sourceClosure.files.find((file) => file.path === entryPath)?.sha256,
      baseEntry.sha256,
      label
    );
    const edge = result.sourceClosure.resolutions.find(
      (item) => item.from === entryPath && item.specifier === specifier
    );
    assert.equal(edge?.resolvedPath, helperPath, label);
    previousDigest = result.sourceClosure.digest;
  }
});

test('root module order does not change the closure or its digest', (t) => {
  const f = fixture(t);
  const entryPath = f.file(entry);
  const otherPath = f.file(other);
  const baseline = f.analyze([entry, other]);
  const closure = baseline.sourceClosure;
  assert.equal(closure.complete, true, JSON.stringify(closure.missing));
  assert.deepEqual(closure.rootNames, [entryPath, otherPath].sort());
  assert.equal(
    closure.files.some((file) => file.path === f.file(helper)),
    true
  );

  for (const order of [
    [entry, other],
    [other, entry],
  ]) {
    const result = f.analyze(order);
    assert.equal(
      result.sourceClosure.complete,
      true,
      `${order.join(', ')}: ${JSON.stringify(result.sourceClosure.missing)}`
    );
    assert.deepEqual(result.sourceClosure.rootNames, closure.rootNames);
    assert.deepEqual(
      result.sourceClosure.files.map((file) => file.path),
      closure.files.map((file) => file.path)
    );
    assert.deepEqual(result.sourceClosure.resolutions, closure.resolutions);
    assert.equal(result.sourceClosure.digest, closure.digest);
  }
});

test('source overrides bind effective bytes while stale disk and unreferenced files stay outside the digest', (t) => {
  const f = fixture(t);
  const baseline = f.analyze();
  const baseClosure = baseline.sourceClosure;
  assert.equal(baseClosure.complete, true, JSON.stringify(baseClosure.missing));

  const helperPath = f.file(helper);
  const siblingPath = f.file(sibling);
  f.write(helper, helperV2);
  f.write(sibling, siblingChanged);
  const diskResult = f.analyze();
  assert.equal(
    diskResult.sourceClosure.complete,
    true,
    JSON.stringify(diskResult.sourceClosure.missing)
  );
  assert.notEqual(diskResult.sourceClosure.digest, baseClosure.digest);

  const overridden = f.analyze([entry, other], {
    sourceOverrides: { [helperPath]: helperV1 },
  });
  assert.equal(
    overridden.sourceClosure.complete,
    true,
    JSON.stringify(overridden.sourceClosure.missing)
  );
  assert.equal(overridden.sourceClosure.digest, baseClosure.digest);
  const restored = overridden.sourceClosure.files.find((file) => file.path === helperPath);
  assert.equal(restored?.sourceKind, 'override');
  assert.equal(restored?.sha256, sha256(Buffer.from(helperV1, 'utf8')));
  assert.notEqual(restored?.sha256, sha256(Buffer.from(helperV2, 'utf8')));

  const unreferencedOverride = f.analyze([entry, other], {
    sourceOverrides: {
      [helperPath]: helperV1,
      [siblingPath]: 'export const injected: string = "outside";\n',
    },
  });
  assert.equal(
    unreferencedOverride.sourceClosure.complete,
    true,
    JSON.stringify(unreferencedOverride.sourceClosure.missing)
  );
  assert.equal(unreferencedOverride.sourceClosure.digest, baseClosure.digest);
  assert.equal(
    unreferencedOverride.sourceClosure.files.some((file) => file.path === siblingPath),
    false
  );
});

test('a shared missing specifier retains the edge and diagnostic span of each sibling importer', (t) => {
  const f = fixture(t);
  const literal = "'./absent'";
  const first = `import { label } from ${literal};`;
  const second = `  export { label } from ${literal};`;
  f.write(entry, first);
  f.write(other, `\n${second}`);

  const { sourceClosure, diagnostics } = f.analyze();
  assert.equal(sourceClosure.complete, false);
  assert.deepEqual(
    sourceClosure.resolutions
      .filter((edge) => edge.specifier === './absent' && edge.resolvedPath === null)
      .map((edge) => edge.from),
    [f.file(entry), f.file(other)]
  );
  assert.deepEqual(
    diagnostics.filter((d) => d.ruleId === 'proto/source-closure').map((d) => d.location),
    [
      { file: f.file(entry), line: 1, column: first.indexOf(literal) + 1, length: literal.length },
      { file: f.file(other), line: 2, column: second.indexOf(literal) + 1, length: literal.length },
    ]
  );
});

test('missing imported helper and missing root are reported as incomplete closures', (t) => {
  const f = fixture(t);
  const baseline = f.analyze();
  assert.equal(
    baseline.sourceClosure.complete,
    true,
    JSON.stringify(baseline.sourceClosure.missing)
  );
  const entryPath = f.file(entry);
  const helperPath = f.file(helper);

  rmSync(helperPath, { force: true });
  const missingDependency = f.analyze();
  assert.equal(missingDependency.sourceClosure.complete, false);
  assert.equal(missingDependency.analysisComplete, false);
  assert.equal(missingDependency.sourceValid, null);
  const miss = missingDependency.sourceClosure.missing.find(
    (item) => item.from === entryPath && item.specifier === specifier
  );
  assert.ok(miss);
  // An unresolved import is recorded by importer and specifier; the frontend has never guessed
  // a file path for it, since a specifier can name several candidate files.
  assert.equal(miss.path, undefined);
  assert.equal(miss.reason, 'Unresolved module.');
  const edge = missingDependency.sourceClosure.resolutions.find(
    (item) => item.from === entryPath && item.specifier === specifier
  );
  assert.equal(edge?.resolvedPath, null);
  assert.equal(
    missingDependency.sourceClosure.files.some((file) => file.path === helperPath),
    false
  );
  assert.notEqual(missingDependency.sourceClosure.digest, baseline.sourceClosure.digest);
  for (const target of PROTO_TARGETS) {
    assert.deepEqual(missingDependency.targets[target], {
      compilable: false,
      reason: 'analysis-incomplete',
    });
  }

  f.write(helper, helperV1);
  const ghost = 'ghost.proto.ts';
  const ghostPath = f.file(ghost);
  const missingRoot = f.analyze([entry, other, ghost]);
  assert.equal(missingRoot.sourceClosure.complete, false);
  assert.equal(missingRoot.analysisComplete, false);
  assert.equal(missingRoot.sourceValid, null);
  const rootMiss = missingRoot.sourceClosure.missing.find(
    (item) => item.path === ghostPath && item.reason === 'Root missing.'
  );
  assert.ok(rootMiss);
  assert.equal(
    missingRoot.sourceClosure.files.some((file) => file.path === ghostPath),
    false
  );
  assert.notEqual(missingRoot.sourceClosure.digest, baseline.sourceClosure.digest);
  for (const target of PROTO_TARGETS) {
    assert.deepEqual(missingRoot.targets[target], {
      compilable: false,
      reason: 'analysis-incomplete',
    });
  }
});
