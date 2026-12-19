import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CAPABILITY_REGISTRY } from '../src/capabilities.ts';
import { TARGET_DESCRIPTIONS } from '../src/target-description.ts';

const cohort = JSON.parse(
  readFileSync(new URL('./golden/no-legacy-cohort.json', import.meta.url), 'utf8')
);
const classification = JSON.parse(
  readFileSync(new URL('./golden/react-legacy-capabilities.json', import.meta.url), 'utf8')
);
const snapshots = new URL('./golden/baseline/snapshots/', import.meta.url);

const NATIVE_LOWERED = new Set([
  'accessible',
  'control-label',
  'style-rule',
  'focus',
  'trigger',
  'material',
  'material-rule',
  'geometry',
  'presence',
  'scroll',
  'overlay',
  'file-picker',
  'text-control',
  'preferences',
  'anatomy',
  'window',
]);
const CATEGORIES = new Set([
  'native-kind-missing',
  'capability-shape',
  'capability-intersection',
  'part-type-anatomy',
  'composition',
]);

function capabilityKinds(ir) {
  const kinds = new Set();
  const visit = (body) => {
    for (const capability of body.capabilities ?? []) kinds.add(capability.kind);
    for (const component of body.components ?? []) visit(component);
  };
  visit(ir);
  return [...kinds].sort();
}

function legacyCapabilityIds() {
  const result = new Map();
  for (const id of cohort.react.legacy) {
    const ir = JSON.parse(readFileSync(new URL(`${id}/ir.json.golden`, snapshots), 'utf8'));
    const kinds = capabilityKinds(ir);
    if (kinds.length) result.set(id, kinds);
  }
  return result;
}

test('every capability-bearing React legacy entry has a fresh classification', () => {
  assert.equal(classification.target, 'react');
  assert.ok(Array.isArray(classification.entries));
  assert.equal(typeof CAPABILITY_REGISTRY, 'object');

  const actual = legacyCapabilityIds();
  const entries = classification.entries;
  const ids = entries.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'classification entries must have unique ids');
  assert.deepEqual(
    [...ids].sort(),
    [...actual.keys()].sort(),
    'capability classification must cover exactly the current capability-bearing React legacy cohort'
  );

  for (const entry of entries) {
    assert.ok(CATEGORIES.has(entry.category), `${entry.id}: unknown category ${entry.category}`);
    assert.deepEqual(entry.kinds, actual.get(entry.id), `${entry.id}: kinds drift`);
    assert.ok(typeof entry.reason === 'string' && entry.reason.trim(), `${entry.id}: reason`);
    for (const kind of entry.kinds) {
      assert.ok(Object.hasOwn(CAPABILITY_REGISTRY, kind), `${entry.id}: unknown kind ${kind}`);
      const realization = TARGET_DESCRIPTIONS.react.realizations[kind];
      assert.ok(realization, `${entry.id}: missing realization for ${kind}`);
      assert.notEqual(realization.role, 'unsupported', `${entry.id}: ${kind} is unsupported`);
    }
    if (entry.category === 'native-kind-missing') {
      assert.ok(
        entry.kinds.some((kind) => !NATIVE_LOWERED.has(kind)),
        `${entry.id}: native-kind-missing needs a kind without native lowering`
      );
    }
    if (entry.category === 'capability-shape' || entry.category === 'capability-intersection') {
      assert.ok(
        entry.kinds.every((kind) => NATIVE_LOWERED.has(kind)),
        `${entry.id}: ${entry.category} must only involve natively lowered kinds`
      );
    }
  }
});
