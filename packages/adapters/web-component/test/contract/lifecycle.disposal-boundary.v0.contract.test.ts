import { describe, it, expect } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { __RUN_TEST_SYS } from '@proto.ui/module-test-sys';
import type { TestSysPort } from '@proto.ui/module-test-sys';

describe('contract: adapter-web-component / disposal boundary (v0)', () => {
  it('during unmounted: disposed=false; after unmounted returns: disposed=true', async () => {
    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wc-disposal-boundary',
      setup(def) {
        def.lifecycle.onUnmounted((run: any) => {
          const sys = run[__RUN_TEST_SYS] as TestSysPort;
          sys.trace('in-unmounted');
          const s = sys.snapshot('snapshot-in-unmounted');
          expect(s.domain).toBe('runtime');
          expect(s.disposed).toBe(false);
        });
        return (r) => [r.el('div', 'ok')];
      },
    };

    AdaptToWebComponent(P);

    const el = document.createElement(P.name) as any;
    document.body.appendChild(el);
    const readTrace = Object.getOwnPropertyDescriptor(el, '__debugTestSysTrace')?.get;
    expect(readTrace).toBeTypeOf('function');

    // unmount
    el.remove();
    await Promise.resolve();

    expect(Object.getOwnPropertyDescriptor(el, '__debugTestSysTrace')).toBeUndefined();
    const trace = readTrace!.call(el) as any[];
    const inUnmounted = trace.find((x) => x.label === 'in-unmounted');
    expect(inUnmounted).toBeTruthy();
  });
});
