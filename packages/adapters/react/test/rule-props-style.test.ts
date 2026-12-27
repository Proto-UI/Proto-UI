import { describe, expect, it } from 'vitest';
import { tw, type DefHandle, type Prototype } from '@proto.ui/core';

import { createMountedReactAdapter } from './utils/fake-react';

describe('adapter-react: rule props -> style', () => {
  it('applies rule style on prop change and removes it on deactivate', () => {
    const proto: Prototype<{ active?: boolean }> = {
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'react-rule-props-style',
      setup(def: DefHandle<{ active?: boolean }>) {
        def.props.define({
          active: { type: 'boolean', default: false },
        });

        def.rule({
          when: (w) => w.prop('active').eq(true),
          intent: (i) => i.feedback.style.use(tw('opacity-50')),
        });

        return (r: any) => [r.el('div', {}, ['ok'])];
      },
    } as any;

    const mounted = createMountedReactAdapter(proto, { active: false });

    expect(mounted.root?.classList.contains('opacity-50')).toBe(false);
    expect(mounted.root?.hasAttribute('data-pui-style')).toBe(false);

    mounted.update({ active: true });
    expect(mounted.root?.classList.contains('opacity-50')).toBe(false);
    expect(mounted.root?.getAttribute('data-pui-style')).toBe('opacity-50');

    mounted.update({});
    expect(mounted.root?.classList.contains('opacity-50')).toBe(false);
    expect(mounted.root?.hasAttribute('data-pui-style')).toBe(false);

    mounted.unmount();
  });
});
