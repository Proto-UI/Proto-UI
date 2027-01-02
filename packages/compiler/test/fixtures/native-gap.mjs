import assert from 'node:assert/strict';
import { NATIVE_TARGETS } from '../../src/ir.ts';
import { emitTargetSync } from '../../src/target-dispatch.ts';

// Test the diagnostic contract only. Native functionality is tracked separately.
export function assertTrackedNativeGap(component, capabilityKey, trackingRef) {
  for (const target of NATIVE_TARGETS) {
    assert.throws(
      () => emitTargetSync(target, component, { onWarning() {} }),
      (error) => {
        assert.equal(error.code, 'host-lowering', target);
        assert.equal(error.category, 'backend-missing', target);
        assert.equal(error.capabilityKey, capabilityKey, target);
        assert.equal(error.trackingRef, trackingRef, target);
        assert.deepEqual(error.criterion, ['capability-lowering'], target);
        assert.ok(error.source, target);
        return true;
      }
    );
  }
}
