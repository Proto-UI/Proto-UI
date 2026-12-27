import { describe, it, expect } from 'vitest';
import type { Prototype, TemplateChildren } from '@proto.ui/core';
import { executeWithHost, RuntimeHost } from '../../src';

function createMockHost(prototypeName: string) {
  const calls: string[] = [];
  const scheduled: Array<() => void> = [];
  const commits: TemplateChildren[] = [];

  const host: RuntimeHost<any> = {
    prototypeName,
    getRawProps() {
      return {};
    },
    commit(children, signal) {
      calls.push('commit');
      commits.push(children);
      signal?.done();
    },
    schedule(task) {
      calls.push('schedule-mounted');
      scheduled.push(task);
    },
    // Intentionally omit event caps.
    onRuntimeReady: () => {},
  };

  return { host, calls, scheduled, commits };
}

describe('runtime contract: event (v0)', () => {
  it('no registrations => event.bind is a no-op and must not require caps', () => {
    const protoName = `t-runtime-no-event-${Math.random().toString(16).slice(2)}`;
    const { host } = createMockHost(protoName);

    const P: Prototype = {
      name: protoName,
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(_def: any) {
        return () => ['ok'];
      },
    };

    expect(() => executeWithHost(P as any, host as any)).not.toThrow();
  });
});
