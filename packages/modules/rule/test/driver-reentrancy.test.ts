import { describe, expect, it, vi } from 'vitest';
import { tw } from '@proto.ui/core';
import { RuleModuleImpl } from '../src/impl';

describe('RuleModuleImpl visual driver reentrancy & epoch guards', () => {
  it('aborts cleanly without throwing or writing feedback when syncFromHost() disposes or detaches', () => {
    for (const action of ['dispose', 'detach'] as const) {
      const rule = new RuleModuleImpl<{ active?: boolean }>();
      rule.define({
        when: (w: any) => w.prop('active').eq(true),
        intent: (i: any) => i.feedback.style.use(tw('opacity-50')),
      });

      const replaceVisualRuntime = vi.fn(() => vi.fn());
      const replaceStyleRuntime = vi.fn(() => vi.fn());
      rule.attachExecutor(() => ({
        propsFacade: { get: () => ({ active: true }) } as any,
        propsPort: {
          syncFromHost: () => {
            if (action === 'dispose') rule.dispose();
            else rule.onMountPhase('detached');
          },
        } as any,
        feedbackPort: {
          replaceVisualRuntime,
          replaceStyleRuntime,
        } as any,
      }));

      expect(() => rule.onProtoPhase('mounted')).not.toThrow();
      expect(replaceVisualRuntime).not.toHaveBeenCalled();
      expect(replaceStyleRuntime).not.toHaveBeenCalled();
    }
  });

  it('retires disposers returned by replaceStyleRuntime and short-circuit replaceVisualRuntime after reentrant detach', () => {
    // 1. replaceStyleRuntime path (no replaceVisualRuntime)
    const rule1 = new RuleModuleImpl<{ active?: boolean }>();
    rule1.define({
      when: (w: any) => w.prop('active').eq(true),
      intent: (i: any) => i.feedback.style.use(tw('opacity-50')),
    });
    const styleDisposer = vi.fn();
    rule1.attachExecutor(() => ({
      propsFacade: { get: () => ({ active: true }) } as any,
      feedbackPort: {
        replaceStyleRuntime: vi.fn(() => {
          rule1.onMountPhase('detached');
          return styleDisposer;
        }),
      } as any,
    }));
    rule1.onProtoPhase('mounted');
    expect(styleDisposer).toHaveBeenCalledOnce();

    // 2. Short-circuit path clearing an existing rule style
    const rule2 = new RuleModuleImpl<{ active?: boolean }>();
    rule2.define({
      when: (w: any) => w.prop('active').eq(true),
      intent: (i: any) => i.feedback.style.use(tw('opacity-50')),
    });
    let shortCircuit = false;
    rule2.registerExtension({
      beforePlan: () => (shortCircuit ? { kind: 'short-circuit' } : { kind: 'continue' }),
    });
    const firstDisposer = vi.fn();
    const clearDisposer = vi.fn();
    let calls = 0;
    rule2.attachExecutor(() => ({
      propsFacade: { get: () => ({ active: true }) } as any,
      feedbackPort: {
        replaceVisualRuntime: vi.fn(() => {
          calls += 1;
          if (calls === 1) return firstDisposer;
          rule2.onMountPhase('detached');
          return clearDisposer;
        }),
      } as any,
    }));
    rule2.onProtoPhase('mounted');
    expect(clearDisposer).not.toHaveBeenCalled();

    shortCircuit = true;
    rule2.onProtoPhase('updated');
    expect(clearDisposer).toHaveBeenCalledOnce();
  });

  it('retires a stale pre-detach disposer with flush: false and re-evaluates after synchronous detach + remount', () => {
    const rule = new RuleModuleImpl<{ active?: boolean }>();
    rule.define({
      when: (w: any) => w.prop('active').eq(true),
      intent: (i: any) => i.feedback.style.use(tw('opacity-50')),
    });

    const staleDisposer = vi.fn();
    const freshDisposer = vi.fn();
    let call = 0;
    const replaceVisualRuntime = vi.fn(() => {
      call += 1;
      if (call === 1) {
        rule.onMountPhase('detached');
        rule.onProtoPhase('mounted');
        return staleDisposer;
      }
      return freshDisposer;
    });

    rule.attachExecutor(() => ({
      propsFacade: { get: () => ({ active: true }) } as any,
      feedbackPort: { replaceVisualRuntime } as any,
    }));

    rule.onProtoPhase('mounted');
    expect(replaceVisualRuntime).toHaveBeenCalledTimes(2);
    expect(staleDisposer).toHaveBeenCalledOnce();
    expect(staleDisposer).toHaveBeenCalledWith({ flush: false });
    expect(freshDisposer).not.toHaveBeenCalled();

    // Subsequent unmount disposes the fresh epoch disposer, not the stale one.
    rule.onProtoPhase('unmounted');
    expect(freshDisposer).toHaveBeenCalledOnce();
    expect(staleDisposer).toHaveBeenCalledOnce();
  });
});
