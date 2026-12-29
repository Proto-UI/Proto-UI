import { describe, expect, it } from 'vitest';
import { definePrototype, type GeometrySample } from '@proto.ui/core/authoring';
import { createTestHarness } from './helpers/authoring-harness';

describe('0.4 view.geometry without a positioning host', () => {
  it('reports host-unavailable samples instead of fabricating measurements', () => {
    const samples: GeometrySample[] = [];
    const harness = createTestHarness();
    const proto = definePrototype({
      name: 'geometry-fallback',
      setup(def) {
        const onSample = def.action<[GeometrySample], void>('onSample', (_run, sample) => {
          samples.push(sample);
        });
        const revision = def.state.define<number>('revision', { initialize: () => 1 });
        def.view.geometry({ revision, onSample });
        def.expose.state('revision', revision);
        return (r) => r.slot();
      },
    });
    const mounted = harness.mount(proto);
    expect(samples).toEqual([
      {
        generation: 1,
        revision: 0,
        requested: 1,
        status: 'host-unavailable',
        measurable: false,
        width: 0,
        height: 0,
      },
    ]);
    mounted.dispose();
  });
});
