import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';

import { createMountedReactAdapter } from './utils/fake-react';

describe('adapter-react: slots', () => {
  it('maps slot() to React children', () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'react-slot-basic',
      setup() {
        return (r) => r.el('section', {}, [r.slot()]);
      },
    });

    const mounted = createMountedReactAdapter(proto, {
      children: {
        type: 'span',
        props: { className: 'inner' },
        children: ['hello'],
      },
    });

    expect(mounted.root?.querySelector('section > .inner')?.textContent).toBe('hello');

    mounted.unmount();
  });
});
