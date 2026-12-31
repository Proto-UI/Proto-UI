import { describe, expect, it } from 'vitest';
import { definePrototype, type Prototype } from '@proto.ui/core';
import type { RuntimeHost } from '@proto.ui/runtime';
import { executeWithHost } from '@proto.ui/runtime';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { definePrototype as defineAuthoringPrototype } from '@proto.ui/core/authoring';
import { useEscapeKey, useOpenState } from '../src/tools';
import { useTypeaheadNavigation } from '../src/behaviors';

function createHost() {
  const rootTarget = new EventTarget();
  const globalTarget = new EventTarget();

  const host: RuntimeHost<any> = {
    prototypeName: 'as-escape-key-contract',
    getRawProps: () => ({}),
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      task();
    },
    scheduleDelay(ms, task) {
      const timer = setTimeout(task, ms);
      return { cancel: () => clearTimeout(timer) };
    },
    onRuntimeReady(wiring) {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => rootTarget],
        [EVENT_GLOBAL_TARGET_CAP, () => globalTarget],
      ]);
    },
  };

  return { host, rootTarget, globalTarget };
}

describe('prototypes/base: useEscapeKey', () => {
  it('同一 0.4 原型的键盘行为共享 open，实例之间保持独立', async () => {
    const matches: string[] = [];
    const proto = defineAuthoringPrototype({
      name: 'test-keyboard-owner',
      setup() {
        const { open } = useOpenState();
        useEscapeKey({ onEscape: (run) => run.set(open, true) });
        useTypeaheadNavigation({
          isEnabled: (run) => run.get(open),
          getEntries: () => ['alpha', 'beta', 'École', 'Echo'],
          getCurrentIndex: () => -1,
          getText: (entry) => entry,
          onMatch: (run, entry) => {
            matches.push(entry);
            run.set(open, false);
          },
        });
        return (r) => r.slot();
      },
    });
    const a = createHost();
    const b = createHost();
    const first = executeWithHost(proto, a.host);
    const second = executeWithHost(proto, b.host);
    const key = (host: typeof a, key: string) =>
      host.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key } }));
    key(a, 'Escape');
    key(b, 'a');
    key(a, 'b');
    key(a, 'a');
    expect(matches).toEqual(['beta']);
    key(b, 'Escape');
    key(b, 'e');
    expect(matches).toEqual(['beta', 'Echo']);
    await first.session.dispose();
    await second.session.dispose();
  });

  it('runs callback on Escape and ignores other keys', () => {
    const calls: string[] = [];

    const P: Prototype = definePrototype({
      name: 'x-as-escape-key-0100',
      setup() {
        useEscapeKey({
          onEscape: () => {
            calls.push('escape');
          },
        });
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost();
    executeWithHost(P as any, ctx.host as any);

    ctx.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Enter' } }));
    ctx.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Escape' } }));

    expect(calls).toEqual(['escape']);
  });

  it('supports repeated configurable calls and latest callback wins', () => {
    const calls: string[] = [];

    const P: Prototype = definePrototype({
      name: 'x-as-escape-key-0200',
      setup() {
        useEscapeKey({
          onEscape: () => {
            calls.push('first');
          },
        });
        useEscapeKey({
          onEscape: () => {
            calls.push('second');
          },
        });
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost();
    executeWithHost(P as any, ctx.host as any);

    ctx.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Escape' } }));

    expect(calls).toEqual(['second']);
  });

  it('can be disabled through configuration', () => {
    const calls: string[] = [];

    const P: Prototype = definePrototype({
      name: 'x-as-escape-key-0300',
      setup() {
        useEscapeKey({
          onEscape: () => {
            calls.push('escape');
          },
        });
        useEscapeKey({
          enabled: false,
        });
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost();
    executeWithHost(P as any, ctx.host as any);

    ctx.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Escape' } }));

    expect(calls).toEqual([]);
  });
});
