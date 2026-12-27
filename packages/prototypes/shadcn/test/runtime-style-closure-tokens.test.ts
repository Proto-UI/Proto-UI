import { describe, expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core';
import { collectFamilyRuntimeStyleClosure } from '../../../../scripts/styles/runtime-style-closure';

describe('Runtime style closure owned decoration token collection', () => {
  it('collects setup-time owned decoration style tokens emitted via def.feedback.style.to(target).use(...)', async () => {
    const decorated = definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: 'x-wave10-decorated-closure-probe',
      setup(def) {
        const deco = def.feedback.style.declareDecoration();
        def.feedback.style.use(tw('relative'));
        def.feedback.style.to(deco).use(tw('bg-red-500 opacity-50'));
        return (r) => [r.r.slot(), r.decoration(deco)];
      },
    });

    const result = await collectFamilyRuntimeStyleClosure([decorated]);
    expect(result.mountedCount).toBe(1);
    expect(result.unmounted).toEqual([]);
    expect(result.tokens).toContain('relative');
    expect(result.tokens).toContain('bg-red-500');
    expect(result.tokens).toContain('opacity-50');
    expect(result.tokensByPrototype.get(decorated.name)).toEqual([
      'bg-red-500',
      'opacity-50',
      'relative',
    ]);
  });
});
