import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompiledHost } from './renderers/compiled-framework';
import {
  clearCompiledHostCaches,
  compiledInstances,
  planCompiledHosts,
} from './renderers/compiled-framework';
import type { DemoInstance } from './renderers/shared';

const state = vi.hoisted(() => ({
  compilerHosts: new Map<string, unknown>(),
  defaultReact: new Map<string, unknown>(),
  defaultLoad: vi.fn(),
  compilerLoad: vi.fn(),
}));

vi.mock('../../generated/compiled/react/index.mjs', () => ({
  get compilerHosts() {
    return state.compilerHosts;
  },
  get default() {
    return state.defaultReact;
  },
}));

afterEach(() => {
  clearCompiledHostCaches();
  state.compilerHosts = new Map();
  state.defaultReact = new Map();
  state.defaultLoad.mockReset();
  state.compilerLoad.mockReset();
});

describe('compiler host registry selection', () => {
  it('reads compilerHosts exclusively and never falls back to default', async () => {
    state.defaultReact = new Map([
      ['legacy-only-id', { trigger: false, facts: [], events: [], associations: false, load: state.defaultLoad }],
    ]);
    state.defaultLoad.mockResolvedValue({ default: () => ({}) });
    const bind = vi.fn(() => ({ kind: 'compiled-component' }));
    state.compilerLoad.mockResolvedValue({ default: bind });
    state.compilerHosts = new Map([
      ['new-compiler-id', { trigger: true, facts: ['disabled'], events: [], associations: false, load: state.compilerLoad }],
    ]);

    const plan = await planCompiledHosts('react', ['legacy-only-id', 'new-compiler-id']);
    expect(plan.isCompiled('legacy-only-id')).toBe(false);
    expect(plan.isCompiled('new-compiler-id')).toBe(true);
    expect(plan.compiledOnly).toBe(false);
    expect(state.defaultLoad).not.toHaveBeenCalled();

    const loaded = await plan.load({}, undefined);
    expect(loaded.get('new-compiler-id')?.Component).toEqual({ kind: 'compiled-component' });
    expect(loaded.has('legacy-only-id')).toBe(false);
  });

  it('treats a module without compilerHosts as an empty registry even when default has entries', async () => {
    state.compilerHosts = undefined as unknown as Map<string, unknown>;
    state.defaultReact = new Map([
      ['legacy-only-id', { trigger: false, facts: [], events: [], associations: false, load: state.defaultLoad }],
    ]);
    const plan = await planCompiledHosts('react', ['legacy-only-id']);
    expect(plan.isCompiled('legacy-only-id')).toBe(false);
    expect(plan.compiledOnly).toBe(false);
  });

  it('loads deferred module entries once per runtime and reloads after cache reset', async () => {
    state.compilerLoad.mockResolvedValue({ default: () => ({}) });
    state.compilerHosts = new Map([
      ['cached-id', { trigger: false, facts: [], events: [], associations: false, load: state.compilerLoad }],
    ]);
    const runtime = {};
    const first = await planCompiledHosts('react', ['cached-id']);
    await first.load(runtime);
    await first.load(runtime);
    expect(state.compilerLoad).toHaveBeenCalledTimes(1);

    clearCompiledHostCaches();
    const second = await planCompiledHosts('react', ['cached-id']);
    await second.load(runtime);
    expect(state.compilerLoad).toHaveBeenCalledTimes(2);
  });
});

describe('compiledInstances command-only handles (facts.length === 0)', () => {
  const host: CompiledHost = {
    trigger: false,
    facts: [],
    events: [],
    associations: false,
    Component: null,
  };

  it('exposes functions on fact-less handles, calls them, and cleans up on release/dispose', () => {
    const refs = new Map<string, DemoInstance>();
    const changed = vi.fn();
    const instances = compiledInstances(refs, changed);
    const announce = vi.fn();
    const retire = vi.fn();
    const handle = { __announce: announce, __retire: retire };
    const hostEntry = { ...host };

    const ref = instances.bind('group', hostEntry);
    ref(handle);
    const publicInstance = refs.get('group');
    expect(publicInstance).toBeDefined();
    const exposes = (publicInstance!.getExposes?.() ?? {}) as Record<string, unknown>;
    expect(exposes.__announce).toBe(announce);
    expect(exposes.__retire).toBe(retire);
    (exposes.__announce as () => void)();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalled();

    instances.release('group');
    expect(refs.has('group')).toBe(false);
    expect(retire).not.toHaveBeenCalled();

    // Re-mount then dispose via the manager lifecycle.
    ref(handle);
    expect(refs.has('group')).toBe(true);
    instances.dispose();
    expect(refs.has('group')).toBe(false);
  });

  it('never lets commands shadow declared facts and removes disconnected handles on detach', () => {
    const refs = new Map<string, DemoInstance>();
    const instances = compiledInstances(refs, () => {});
    const factHost: CompiledHost = { ...host, facts: ['busy'] };
    const ref = instances.bind('region', factHost);
    ref({ busy: true, __announce: vi.fn(), busyFn: () => 'shadow-attempt' });
    const inst = refs.get('region')!;
    const exposes = (inst.getExposes?.() ?? {}) as Record<string, unknown>;
    expect((exposes.busy as { get(): boolean }).get()).toBe(true);
    expect(typeof exposes.busyFn).toBe('function');
    ref(null);
    expect(refs.has('region')).toBe(false);
  });
});
