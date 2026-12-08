import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicPackages, selectAffectedPackages } from '../public-packages.mjs';

test('selectAffectedPackages propagates transitive consumers of protoUi.buildDependencies', () => {
  const packages = getPublicPackages();
  const affected = selectAffectedPackages(packages, ['packages/types/src/state.ts']);
  assert.equal(affected.has('@proto.ui/types'), true);
  assert.equal(affected.has('@proto.ui/core'), true);
  assert.equal(affected.has('@proto.ui/prototypes-lucide'), true);
});
