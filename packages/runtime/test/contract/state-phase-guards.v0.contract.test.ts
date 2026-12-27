import { describe, it, expect } from 'vitest';
import type { Prototype, OwnedStateHandle } from '@proto.ui/core';
import type { StatePort } from '@proto.ui/module-state';
import { executeWithHost, RuntimeHost } from '../../src';

/**
 * Runtime Contract (v0): phase guards for OwnedStateHandle APIs
 *
 * This file asserts the *runtime-enforced* phase policy for owned state:
 * - setup phase:
 *   - `setDefault()` allowed
 *   - `set()` MUST throw
 * - runtime callback phase (e.g. created/mounted/updated/unmounted):
 *   - `set()` allowed
 *   - `setDefault()` MUST throw
 *
 * Notes:
 * - The kernel itself is intentionally phase-agnostic; it accepts operations anytime.
 * - Phase enforcement is a runtime/module concern (SystemCaps / exec-phase guard / module wrapper).
 * - This contract intentionally does NOT cover watch/borrowed/observed/exposed projections.
 */
describe('runtime contract: state phase guards (v0)', () => {
  it.each([false, true])(
    '[T-STATE-0004-CASE-CALLBACK-SCOPE] restores the enclosing callback after nested render (throws=%s)',
    (throws) => {
      let failRender = false;
      let source!: OwnedStateHandle<boolean>;
      let derived!: OwnedStateHandle<boolean>;
      const proto: Prototype = {
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: `nested-render-phase-${throws}`,
        setup(def) {
          source = def.state.bool('source', false);
          derived = def.state.bool('derived', false);
          return () => {
            if (failRender) throw new Error('render canary');
            return null;
          };
        },
      };
      const session = executeWithHost(proto, {
        prototypeName: proto.name,
        getRawProps: () => ({}),
        schedule: (task) => task(),
        commit(_children, signal) {
          signal?.done();
        },
      });
      const kernel = session.kernel!;
      const state = session.caps.getPort<StatePort>('state')!;
      state.watch(source, (_run, event) => {
        if (event.type !== 'next') return;
        failRender = throws;
        if (throws) expect(() => session.controller.update()).toThrow('render canary');
        else session.controller.update();
        expect(kernel.getPhase()).toBe('callback');
        derived.set(event.next);
      });
      state.set(source, true);
      expect(derived.get()).toBe(true);
      expect(kernel.getPhase()).toBe('unknown');
      expect(() => derived.set(false)).toThrow();
      failRender = true;
      expect(() => session.controller.update()).toThrow('render canary');
      expect(kernel.getPhase()).toBe('unknown');
    }
  );

  it('owned handle phase guards: setDefault setup-only; set runtime-only', () => {
    const host: RuntimeHost<any> = {
      prototypeName: 'x-runtime-state-guards',
      getRawProps() {
        return {};
      },
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        task();
      },
    };

    let s!: OwnedStateHandle<boolean>;

    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-runtime-state-guards',
      setup(def) {
        s = def.state.bool('open', false);

        // setup: set must throw; setDefault allowed
        expect(() => s.set(true)).toThrow();
        expect(() => s.setDefault(false)).not.toThrow();

        def.lifecycle.onCreated(() => {
          // runtime callback: set allowed; setDefault must throw
          expect(() => s.setDefault(true)).toThrow();
          expect(() => s.set(true)).not.toThrow();
        });

        return (r) => ['ok'];
      },
    };

    executeWithHost(P, host);
  });

  it.each([false, true])(
    'preserves state mutation admission after a nested render (throws=%s)',
    (throws) => {
      let value!: OwnedStateHandle<boolean>;
      let rejectRender = false;
      const renderFailure = new Error('nested render failed');
      const P: Prototype = {
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'x-runtime-nested-render-state',
        setup(def) {
          value = def.state.bool('value', false);
          return (renderer) => {
            if (rejectRender) throw renderFailure;
            return [value.get() ? 'changed' : 'initial'];
          };
        },
      };
      const host: RuntimeHost<Record<string, unknown>> = {
        prototypeName: P.name,
        getRawProps: () => ({}),
        commit(_children, signal) {
          signal?.done();
        },
        schedule(task) {
          task();
        },
      };
      const session = executeWithHost(P, host);
      rejectRender = throws;
      session.invokeInCallbackScope(() => {
        let failure: unknown;
        try {
          session.controller.update();
        } catch (error) {
          failure = error;
        }
        expect(failure).toBe(throws ? renderFailure : undefined);
        value.set(true, 'reason: resume owning callback after nested render');
      });
      expect(value.get()).toBe(true);
      expect(() => value.set(false)).toThrow();
      expect(value.get()).toBe(true);
    }
  );

  it('[T-STATE-0004-CASE-CALLBACK-SCOPE] dispatches internal state watch callbacks in callback phase', () => {
    const host: RuntimeHost<any> = {
      prototypeName: 'x-runtime-state-watch-callback-scope',
      getRawProps: () => ({}),
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        task();
      },
    };

    let source!: OwnedStateHandle<boolean>;
    let derived!: OwnedStateHandle<boolean>;
    const P: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-runtime-state-watch-callback-scope',
      setup(def) {
        source = def.state.bool('source', false);
        derived = def.state.bool('derived', false);
      },
    };

    const session = executeWithHost(P, host);
    const kernel = session.kernel!;
    const statePort = session.caps.getPort<StatePort>('state')!;
    const phases: string[] = [];
    let receivedRun: unknown;

    statePort.watch(source, (run, event) => {
      if (event.type !== 'next') return;
      receivedRun = run;
      phases.push(kernel.getPhase());
      derived.set(event.next, 'reason: state watch callback regression');
    });

    expect(kernel.getPhase()).toBe('unknown');
    expect(() => statePort.set(source, true, 'reason: privileged host fact')).not.toThrow();
    expect(phases).toEqual(['callback']);
    expect(receivedRun).toBe(kernel.run);
    expect(derived.get()).toBe(true);
    expect(kernel.getPhase()).toBe('unknown');
    expect(() => derived.set(false)).toThrow();

    statePort.watch(source, (_run, event) => {
      if (event.type === 'next') throw new Error('state watcher callback failed');
    });
    expect(() =>
      statePort.set(source, false, 'reason: privileged host fact with throwing watcher')
    ).toThrow('state watcher callback failed');
    expect(kernel.getPhase()).toBe('unknown');
    expect(() => derived.set(true)).toThrow();
  });
});
