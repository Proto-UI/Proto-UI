/**
 * Focused policy tests for the full-manifest hash gate and the scoped corpus.
 *
 * These use synthetic rendered maps, so they run without the compiler and pin
 * the gate's mismatch semantics: a missing or extra program, a one-byte target
 * mutation, a declared rejection turning into code (and back), a scoped
 * baseline that no longer matches its snapshot set, and budget enforcement.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  baselineBytes,
  canonicalBytes,
  compareBaseline,
  compareHashGate,
  computeHashGate,
  hashGateBytes,
  MAX_BASELINE_BYTES,
  MAX_BASELINE_STORAGE_BYTES,
  programDigest,
  readHashGate,
  serializeHashGate,
  writeBaseline,
} from './golden/harness.mjs';

const dir = () => mkdtempSync(path.join(tmpdir(), 'proto-golden-hash-gate-'));

const program = (id, targets = { react: 'export const x = 1;\n' }) =>
  new Map([
    ['ir.json.golden', `{"id":"${id}"}\n`],
    ...Object.entries(targets).map(([name, text]) => [`${name}.golden`, text]),
  ]);

function writeGate(t, rendered) {
  const d = dir();
  t.after(() => rmSync(d, { recursive: true, force: true }));
  writeBaseline(rendered, d, { hashGate: serializeHashGate(computeHashGate(rendered)) });
  return d;
}

test('programDigest is deterministic and covers every rendered file byte', () => {
  const a = program('source/a');
  const b = program('source/a');
  assert.equal(programDigest(a), programDigest(b));
  assert.notEqual(programDigest(a), programDigest(program('source/b')));
  b.set('react.golden', 'export const x = 2;\n');
  assert.notEqual(programDigest(a), programDigest(b));
});

test('a missing manifest program in the hash gate is reported', (t) => {
  const rendered = new Map([
    ['source/a', program('source/a')],
    ['virtual/b', program('virtual/b')],
  ]);
  const d = writeGate(t, new Map([['source/a', program('source/a')]]));
  const problems = compareHashGate(rendered, d);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /virtual\/b: no digest/);
});

test('an extra manifest program in the hash gate is reported as stale', (t) => {
  const rendered = new Map([['source/a', program('source/a')]]);
  const d = writeGate(
    t,
    new Map([
      ['source/a', program('source/a')],
      ['virtual/gone', program('virtual/gone')],
    ])
  );
  const problems = compareHashGate(rendered, d);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /virtual\/gone: stale digest/);
});

test('a one-byte target mutation is detected and names the program', (t) => {
  const rendered = new Map([['source/a', program('source/a')]]);
  const d = writeGate(t, rendered);
  rendered.get('source/a').set('react.golden', 'export const x = 2;\n');
  const problems = compareHashGate(rendered, d);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /source\/a: IR or a target outcome changed/);
});

test('a declared rejection changing to code is detected as a target-outcome change', (t) => {
  const rejected = new Map([
    ['ir.json.golden', '{"id":"source/a"}\n'],
    ['react.rejected.json.golden', '{"code":"host-lowering"}\n'],
  ]);
  const d = writeGate(t, new Map([['source/a', rejected]]));
  const nowCode = new Map([
    ['ir.json.golden', '{"id":"source/a"}\n'],
    ['react.golden', 'export const x = 1;\n'],
  ]);
  assert.notEqual(compareHashGate(new Map([['source/a', nowCode]]), d).length, 0);
  assert.deepEqual(compareHashGate(new Map([['source/a', rejected]]), d), []);
});

test('a scoped baseline that no longer matches its snapshot set is reported', (t) => {
  const d = writeGate(
    t,
    new Map([
      ['source/a', program('source/a')],
      ['virtual/b', program('virtual/b')],
    ])
  );
  // Simulate a scope change: `virtual/b` leaves the scoped corpus and
  // `virtual/c` enters it, but the committed snapshots were not regenerated.
  const scoped = new Map([
    ['source/a', program('source/a')],
    ['virtual/c', program('virtual/c')],
  ]);
  const problems = compareBaseline(scoped, d);
  assert.ok(
    problems.some((problem) => problem.includes('virtual/c/ir.json.golden: no baseline')),
    'a newly scoped program without snapshots must be reported'
  );
  assert.ok(
    problems.some((problem) => problem.includes('virtual/b/ir.json.golden: stale')),
    'a program whose snapshots leave the scoped set must be reported'
  );
});

test('hash gate bytes count against both storage and canonical budgets', (t) => {
  const rendered = new Map([['source/a', program('source/a')]]);
  const d = writeGate(t, rendered);
  const text = readFileSync(path.join(d, 'hash-gate.golden'), 'utf8');
  assert.ok(hashGateBytes(d) > 0);
  assert.equal(hashGateBytes(d), Buffer.byteLength(text));
  assert.ok(baselineBytes(d) >= hashGateBytes(d));
  assert.ok(canonicalBytes(d) > 0);
  assert.ok(baselineBytes(d) <= MAX_BASELINE_STORAGE_BYTES);
  assert.ok(canonicalBytes(d) <= MAX_BASELINE_BYTES);
  assert.deepEqual(readHashGate(d), computeHashGate(rendered));
});
