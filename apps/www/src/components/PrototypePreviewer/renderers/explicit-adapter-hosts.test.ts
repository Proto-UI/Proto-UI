import { afterEach, describe, expect, it, vi } from 'vitest';
import { planCompiledHosts } from './compiled-framework';
import { renderDemoReact } from './react';
import { prepareDemoContext } from './shared';
import { claimHostMount, releaseHostMount } from '../runtimes/host-mount';
import { loadReact } from '../runtimes/react-runtime';
import type { DemoSpec } from '../demo-types';

// Adapter ownership is a property of the plan, never of a render-time guess.
for (const host of ['react', 'vue', 'vue2'] as const) {
  describe(`${host} explicit Adapter ownership`, () => {
    it('names the Adapter-owned ids and the compiler artifacts separately', async () => {
      const plan = await planCompiledHosts(host, ['base-button', 'unregistered-prototype']);
      expect([...plan.compiledIds]).toEqual(['base-button']);
      expect([...plan.adapterIds]).toEqual(['unregistered-prototype']);
      expect(plan.compiledOnly).toBe(false);
    });

    it('owns no Adapter host for a fully compiled composition', async () => {
      const plan = await planCompiledHosts(host, ['base-button', 'base-input-root']);
      expect([...plan.adapterIds]).toEqual([]);
      expect(plan.compiledOnly).toBe(true);
    });
  });
}

describe('renderer Adapter boundary', () => {
  const hosts: HTMLElement[] = [];

  afterEach(() => {
    for (const host of hosts.splice(0)) {
      releaseHostMount(host);
      host.remove();
    }
  });

  it('refuses to build an Adapter host that this composition does not declare', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    const runtime = await loadReact();
    const createReactAdapter = vi.fn(() => {
      throw new Error('unexpected Adapter construction');
    });
    const demo: DemoSpec = {
      type: 'demo',
      root: { kind: 'proto', prototypeId: 'base-button', ref: 'button' },
    };
    const lease = claimHostMount(host);
    const context = prepareDemoContext(demo, { isCompiled: () => true });
    await expect(
      renderDemoReact({ runtime: 'react', demo, host }, lease, context, {
        compiled: new Map(),
        adapterIds: new Set(),
        createReactAdapter: createReactAdapter as never,
        runtime,
      })
    ).rejects.toThrow(/no compiler artifact for "base-button"/);
    expect(createReactAdapter).not.toHaveBeenCalled();
  });
});
