import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { analyzeProtoFiles } from '../src/frontend.ts';

const keys = ['ä', 'z', 'é', 'e\u0301'];
const utf16Order = ['e\u0301', 'z', 'ä', 'é'];

function permutations(values) {
  if (values.length === 0) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, candidate) => candidate !== index)).map((rest) => [
      value,
      ...rest,
    ])
  );
}

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-canonical-order-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(path.join(directory, 'entry.ts'), 'export const value = 1;');
  for (const key of keys) {
    writeFileSync(path.join(directory, `${keys.indexOf(key)}.ts`), 'export const value = 1;');
  }
  return (order, swapped = false) =>
    analyzeProtoFiles({
      rootNames: ['entry.ts'],
      currentDirectory: directory,
      compilerOptions: {
        paths: Object.fromEntries(
          order.map((key) => {
            const index = keys.indexOf(key);
            const target = swapped && key === 'ä' ? 'z' : swapped && key === 'z' ? 'ä' : index;
            return [key, [`${target}.ts`]];
          })
        ),
      },
    });
}

test('configuration projection uses locale-independent UTF-16 key order and distinct keys', (t) => {
  const analyze = fixture(t);
  const result = analyze(['ä', 'é', 'z', 'e\u0301']);
  assert.equal(result.sourceClosure.complete, true);
  const projectedKeys = Object.keys(result.sourceClosure.compilerOptions.paths);
  assert.equal(projectedKeys[0], '@proto.ui/core/authoring');
  assert.deepEqual(projectedKeys.slice(1), utf16Order);
  assert.equal(Object.hasOwn(result.sourceClosure.compilerOptions.paths, 'é'), true);
  assert.equal(Object.hasOwn(result.sourceClosure.compilerOptions.paths, 'e\u0301'), true);
});

test('configuration hash and closure digest ignore every paths key insertion permutation', (t) => {
  const analyze = fixture(t);
  const baseline = analyze(keys);
  assert.equal(baseline.sourceClosure.complete, true);
  for (const order of permutations(keys)) {
    const result = analyze(order);
    assert.equal(result.sourceClosure.configurationHash, baseline.sourceClosure.configurationHash);
    assert.equal(result.sourceClosure.digest, baseline.sourceClosure.digest);
  }
});

test('swapping paths values changes configuration hash and closure digest', (t) => {
  const analyze = fixture(t);
  const baseline = analyze(keys);
  const swapped = analyze(keys, true);
  assert.notEqual(
    swapped.sourceClosure.configurationHash,
    baseline.sourceClosure.configurationHash
  );
  assert.notEqual(swapped.sourceClosure.digest, baseline.sourceClosure.digest);
});
