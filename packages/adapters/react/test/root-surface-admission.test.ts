import { rootSurfaceAdmission } from '../../base/test/fixtures/root-surface-admission';
import { createReactAdapter } from '../src';
import { createFakeReactRuntime, createMountedReactAdapter } from './utils/fake-react';

rootSurfaceAdmission(
  'react',
  createReactAdapter(createFakeReactRuntime().runtime),
  async (proto, options) => {
    const mounted = createMountedReactAdapter(proto, {}, options);
    const root = mounted.root;
    if (!root) {
      mounted.unmount();
      throw new Error('Expected an embodied React Root Surface.');
    }
    return { root, dispose: () => mounted.unmount() };
  }
);
