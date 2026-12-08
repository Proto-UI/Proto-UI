import * as React from 'react';
import { act } from 'react';
import type { Prototype } from '@proto.ui/core';
import { createMountedReactAdapter } from './utils/fake-react';
import { viewReadinessA11yConformance } from '../../base/test/fixtures/view-readiness-a11y-conformance';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

viewReadinessA11yConformance('react', async (proto: Prototype) => {
  const mounted = createMountedReactAdapter(proto);
  return {
    root: mounted.root!,
    getExposes: () => mounted.ref.current.getExposes() as { setLevel(value: number): void },
    async act(callback) {
      await act(async () => {
        callback();
        await Promise.resolve();
      });
    },
    async unmount() {
      mounted.unmount();
    },
  };
});
