import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { RAW_PROPS_SOURCE_CAP } from '@proto.ui/module-props';
import { createRuntimeSession } from '../src/instance/session';

describe('RuntimeSession dirty update flushing across mount lifecycle', () => {
  it('flushes an update that arrived during async mounting instead of dropping it on finishMount', async () => {
    let raw = { count: 1 };
    let notifyProps = () => {};
    const signals: Array<{ done(): void }> = [];
    const commits: unknown[] = [];
    const callbacks: string[] = [];

    const proto = definePrototype<{ count: number }>({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'dirty-during-mounting',
      setup(def) {
        def.props.define({ count: { type: 'number', default: 0 } });
        def.lifecycle.onMounted((run) => callbacks.push(`mounted:${run.props.get().count}`));
        def.lifecycle.onUpdated((run) => callbacks.push(`updated:${run.props.get().count}`));
        return (r) => String(r.read.props.get().count);
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => raw,
      commit(children, signal) {
        commits.push(children);
        if (signal) signals.push(signal);
      },
      schedule: (fn) => fn(),
      onRuntimeReady(w) {
        w.attach('props', [
          [
            RAW_PROPS_SOURCE_CAP,
            {
              get: () => raw,
              subscribe: (cb: () => void) => {
                notifyProps = cb;
                return () => {};
              },
            },
          ],
        ]);
      },
    });

    try {
      const mounting = session.mount();
      expect(commits).toEqual(['1']);
      expect(signals).toHaveLength(1);

      // Props update arrives while mountPhase === 'mounting'.
      raw = { count: 2 };
      notifyProps();
      session.controller.update();
      expect(commits).toEqual(['1']);

      // Completing the mount commit must run mounted and immediately schedule the dirty update commit.
      signals.shift()!.done();
      await mounting;

      expect(commits).toEqual(['1', '2']);
      expect(session.children).toBe('2');
      expect(signals).toHaveLength(1);

      signals.shift()!.done();
      expect(callbacks).toEqual(['mounted:2', 'updated:2']);
    } finally {
      await session.dispose();
    }
  });

  it('does not trigger a redundant update after mount when update() ran before mount() while detached', async () => {
    let raw = { count: 1 };
    let notifyProps = () => {};
    const commits: unknown[] = [];
    const callbacks: string[] = [];

    const proto = definePrototype<{ count: number }>({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'dirty-before-mount',
      setup(def) {
        def.props.define({ count: { type: 'number', default: 0 } });
        def.lifecycle.onMounted((run) => callbacks.push(`mounted:${run.props.get().count}`));
        def.lifecycle.onUpdated((run) => callbacks.push(`updated:${run.props.get().count}`));
        return (r) => String(r.read.props.get().count);
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => raw,
      commit(children, signal) {
        commits.push(children);
        signal?.done();
      },
      schedule: (fn) => fn(),
      onRuntimeReady(w) {
        w.attach('props', [
          [
            RAW_PROPS_SOURCE_CAP,
            {
              get: () => raw,
              subscribe: (cb: () => void) => {
                notifyProps = cb;
                return () => {};
              },
            },
          ],
        ]);
      },
    });

    try {
      // Update while still detached -> mount() itself will already render count === 2.
      raw = { count: 2 };
      notifyProps();
      session.controller.update();

      await session.mount();
      expect(commits).toEqual(['2']);
      expect(callbacks).toEqual(['mounted:2']);
    } finally {
      await session.dispose();
    }
  });
});
