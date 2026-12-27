import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import type { Prototype, RunHandle } from '@proto.ui/core';
import { createRuntimeSession, type RuntimeHost } from '../../src';

function createHost(): RuntimeHost<any> {
  return {
    prototypeName: 'lifecycle-view-intent',
    getRawProps: () => ({}),
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      task();
    },
  };
}

describe('runtime contract: L1 view intent (v1)', () => {
  it('defaults to present when the prototype does not write view intent', () => {
    const proto: Prototype = {
      name: 'view-intent-default-present',
      setup: () => (renderer) => renderer.el('div', 'ok'),
    };

    const session = createRuntimeSession(proto, createHost());

    expect(session.viewIntent.getSnapshot()).toEqual({ present: true, version: 0 });
    expect(session.mountPhase).toBe('detached');
  });

  it('lets created settle an initially detached intent before the first render', () => {
    const render = vi.fn((renderer: any) => renderer.el('div', 'ok'));
    const proto: Prototype = {
      name: 'view-intent-initial-detached',
      setup(def) {
        def.lifecycle.onCreated((run) => run.lifecycle.setPresent(false));
        return render;
      },
    };

    const session = createRuntimeSession(proto, createHost());

    expect(session.instancePhase).toBe('alive');
    expect(session.mountPhase).toBe('detached');
    expect(session.viewIntent.getSnapshot()).toEqual({ present: false, version: 1 });
    expect(render).not.toHaveBeenCalled();
  });

  it('reconciles authored view intent while detached and across physical reattachment', async () => {
    const renders: number[] = [];
    const proto = definePrototype({
      name: 'authored-view-intent',
      setup(def) {
        const props = def.props.define({ open: { type: 'boolean', default: false } });
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const sync = def.action('sync', (run) => {
          const present = run.get(props.open);
          run.lifecycle.setPresent(present);
          run.lifecycle.setPresent(present);
          if (present) run.set(count, run.get(count) + 1);
        });
        def.lifecycle.onCreated(sync);
        def.observe(props.open, sync);
        return (r) => {
          renders.push(r.get(count));
          return r.el('div');
        };
      },
    });
    const host = createHost();
    host.getRawProps = () => ({ open: false });
    const session = createRuntimeSession(proto, host);
    expect(session.viewIntent.getSnapshot()).toEqual({ present: false, version: 1 });
    expect(renders).toEqual([]);
    const changes: boolean[] = [];
    session.viewIntent.subscribe(({ present }) => changes.push(present));
    session.controller.applyRawProps({ open: true });
    expect(session.mountPhase).toBe('detached');
    await session.mount();
    expect(renders.at(-1)).toBe(1);
    session.controller.applyRawProps({ open: false });
    await session.unmount();
    expect(session.instancePhase).toBe('alive');
    session.controller.applyRawProps({ open: true });
    await session.mount();
    expect(renders.at(-1)).toBe(2);
    expect(changes).toEqual([true, false, true]);
    await session.dispose();
  });

  it('dispatches prop watchers while detached so controlled input can request a view', () => {
    const render = vi.fn((renderer: any) => renderer.el('div', 'ok'));
    const proto: Prototype<any> = {
      name: 'view-intent-controlled-detached-update',
      setup(def) {
        def.props.define({ open: { type: 'boolean', empty: 'fallback' } });
        def.lifecycle.onCreated((run) => {
          run.lifecycle.setPresent(!!run.props.get().open);
        });
        def.props.watch(['open'], (run, next) => {
          run.lifecycle.setPresent(!!next.open);
        });
        return render;
      },
    };
    const host = createHost();
    host.getRawProps = () => ({ open: false });
    const session = createRuntimeSession(proto, host);

    expect(session.viewIntent.getSnapshot()).toEqual({ present: false, version: 1 });
    expect(session.mountPhase).toBe('detached');

    session.controller.applyRawProps({ open: true });

    expect(session.viewIntent.getSnapshot()).toEqual({ present: true, version: 2 });
    expect(session.mountPhase).toBe('detached');
    expect(render).not.toHaveBeenCalled();
  });

  it('is callback-only and rejects captured run usage during unknown and render phases', () => {
    let capturedRun!: RunHandle<any>;
    const proto: Prototype = {
      name: 'view-intent-callback-only',
      setup(def) {
        def.lifecycle.onCreated((run) => {
          capturedRun = run;
          expect(() => run.lifecycle.setPresent(false)).not.toThrow();
        });
        return (renderer) => {
          capturedRun.lifecycle.setPresent(true);
          return renderer.el('div', 'ok');
        };
      },
    };

    const session = createRuntimeSession(proto, createHost());

    expect(() => capturedRun.lifecycle.setPresent(true)).toThrow(/phase/i);
    expect(() => session.mount()).toThrow(/phase/i);
    expect(session.mountPhase).toBe('detached');
  });

  it('versions changed intent, suppresses identical writes, and does not mutate actual mount phase', async () => {
    let capturedRun!: RunHandle<any>;
    const proto: Prototype = {
      name: 'view-intent-versioning',
      setup(def) {
        def.lifecycle.onCreated((run) => {
          capturedRun = run;
        });
        return (renderer) => renderer.el('div', 'ok');
      },
    };
    const session = createRuntimeSession(proto, createHost());
    await session.mount();
    const listener = vi.fn();
    session.viewIntent.subscribe(listener);

    session.invokeInCallbackScope(() => capturedRun.lifecycle.setPresent(false));
    session.invokeInCallbackScope(() => capturedRun.lifecycle.setPresent(false));
    session.invokeInCallbackScope(() => capturedRun.lifecycle.setPresent(true));

    expect(listener.mock.calls.map(([snapshot]) => snapshot)).toEqual([
      { present: false, version: 1 },
      { present: true, version: 2 },
    ]);
    expect(session.viewIntent.getSnapshot()).toEqual({ present: true, version: 2 });
    expect(session.mountPhase).toBe('mounted');
  });

  it('rejects intent mutation after terminal disposal begins', async () => {
    let terminalError: unknown;
    const proto: Prototype = {
      name: 'view-intent-terminal-owner',
      setup(def) {
        def.lifecycle.onBeforeDispose((run) => {
          try {
            run.lifecycle.setPresent(false);
          } catch (error) {
            terminalError = error;
          }
        });
        return (renderer) => renderer.el('div', 'ok');
      },
    };
    const session = createRuntimeSession(proto, createHost());

    await session.dispose();

    expect(terminalError).toBeInstanceOf(Error);
    expect(String(terminalError)).toMatch(/terminal disposal/i);
    expect(session.instancePhase).toBe('disposed');
  });
});
