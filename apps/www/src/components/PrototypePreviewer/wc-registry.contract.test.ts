import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('virtual:proto-ui/wc/base-tabs-content', () => ({
  BaseTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/brutalist-tabs-content', () => ({
  BrutalistTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/duostrap-tabs-content', () => ({
  DuostrapTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/liquid-glass-surface-root', () => ({
  LiquidGlassSurfaceRoot: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/liquid-glass-tabs-content', () => ({
  LiquidGlassTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));

const MANUAL_KEYS = [
  'base-tabs-content',
  'brutalist-tabs-content',
  'duostrap-tabs-content',
  'liquid-glass-surface-root',
  'liquid-glass-tabs-content',
];

afterEach(() => {
  document.body.replaceChildren();
});

async function loadRegistry(mod: Record<string, unknown>) {
  vi.resetModules();
  vi.doMock('../../generated/compiled/wc/previewer-registry.generated', () => mod);
  return import('./wc-registry');
}

function dummyRegistration(tagName: string) {
  return {
    tagName,
    propKeys: [] as string[],
    load: async () => class extends HTMLElement {},
  };
}

describe('COMPILED_PREVIEW_WC registry contract', () => {
  it('merges only compilerPreviewWc and the 5 manual virtual items, ignoring legacy exports and default', async () => {
    const mod = await loadRegistry({
      compilerPreviewWc: {
        'base-surface-root': { tagName: 'wc-base-surface-root', propKeys: ['color'], load: async () => class extends HTMLElement {} },
        'shadcn-tabs-content': { tagName: 'wc-shadcn-tabs-content', propKeys: ['value'], load: async () => class extends HTMLElement {} },
      },
      compiledPreviewWc: {
        'legacy-only-decoy': dummyRegistration('wc-legacy-decoy'),
      },
      deferredPreviewWc: {
        'deferred-only-decoy': dummyRegistration('wc-deferred-decoy'),
      },
      default: {
        'default-only-decoy': dummyRegistration('wc-default-decoy'),
      },
    });
    const expected = [
      'base-surface-root',
      'shadcn-tabs-content',
      ...MANUAL_KEYS,
    ].sort();
    expect(Object.keys(mod.COMPILED_PREVIEW_WC).sort()).toEqual(expected);
    for (const decoy of ['legacy-only-decoy', 'deferred-only-decoy', 'default-only-decoy']) {
      expect(mod.isCompiledPreviewWc(decoy)).toBe(false);
    }
    const surface = mod.getCompiledPreviewWcRegistration('liquid-glass-surface-root')!;
    expect(surface.staticMaterial).toBe('opaque');
    expect(surface.propKeys).toContain('color');
    expect(surface.propKeys).toContain('material');
    for (const id of MANUAL_KEYS.filter((key) => key !== 'liquid-glass-surface-root')) {
      expect(mod.getCompiledPreviewWcRegistration(id)?.ctor).toBeTypeOf('function');
      expect(mod.getCompiledPreviewWcRegistration(id)?.load).toBeUndefined();
    }
  });

  it('uses an empty generated map when compilerPreviewWc export is absent', async () => {
    const mod = await loadRegistry({
      compiledPreviewWc: { 'legacy-only-decoy': dummyRegistration('wc-legacy-decoy') },
    });
    expect(Object.keys(mod.COMPILED_PREVIEW_WC).sort()).toEqual([...MANUAL_KEYS].sort());
    expect(mod.isCompiledPreviewWc('legacy-only-decoy')).toBe(false);
  });

  it('deduplicates concurrent load() calls, caches resolved ctors, and clears on cache reset', async () => {
    let calls = 0;
    const Ctor = class extends HTMLElement {};
    const mod = await loadRegistry({
      compilerPreviewWc: {
        'lazy-host': {
          tagName: 'wc-lazy-host-contract',
          propKeys: [],
          load: async () => {
            calls++;
            await Promise.resolve();
            return Ctor;
          },
        },
      },
    });
    expect(mod.getCompiledPreviewWcCtor('lazy-host')).toBeUndefined();
    await Promise.all([
      mod.prepareCompiledPreviewWc('lazy-host'),
      mod.prepareCompiledPreviewWc('lazy-host'),
      mod.prepareCompiledPreviewWc('lazy-host'),
    ]);
    expect(calls).toBe(1);
    expect(mod.getCompiledPreviewWcCtor('lazy-host')).toBe(Ctor);
    await mod.prepareCompiledPreviewWc('lazy-host');
    expect(calls).toBe(1);

    mod.clearCompiledWcHostCaches();
    expect(mod.getCompiledPreviewWcCtor('lazy-host')).toBeUndefined();
    await mod.prepareCompiledPreviewWc('lazy-host');
    expect(calls).toBe(2);
  });

  it('never caches a rejected load() so an explicit retry calls load() again', async () => {
    let calls = 0;
    const Ctor = class extends HTMLElement {};
    const mod = await loadRegistry({
      compilerPreviewWc: {
        'flaky-host': {
          tagName: 'wc-flaky-host-contract',
          propKeys: [],
          load: async () => {
            calls++;
            if (calls === 1) throw new Error('network down');
            return Ctor;
          },
        },
      },
    });
    await expect(mod.prepareCompiledPreviewWc('flaky-host')).rejects.toThrow('network down');
    await mod.prepareCompiledPreviewWc('flaky-host');
    expect(calls).toBe(2);
    expect(mod.getCompiledPreviewWcCtor('flaky-host')).toBe(Ctor);
  });

  it('tracks only not-yet-loaded lazy hosts in planPreviewWc deferred set', async () => {
    const mod = await loadRegistry({
      compilerPreviewWc: {
        'lazy-host': {
          tagName: 'wc-lazy-host-contract',
          propKeys: [],
          load: async () => class extends HTMLElement {},
        },
      },
    });
    const root = {
      kind: 'box' as const,
      children: [{ kind: 'proto' as const, prototypeId: 'lazy-host' }],
    };
    const before = mod.planPreviewWc(root, false);
    expect([...before.deferred]).toEqual(['lazy-host']);
    expect(before.ids.size).toBe(0);
    await mod.prepareCompiledPreviewWc('lazy-host');
    const after = mod.planPreviewWc(root, false);
    expect(after.deferred.size).toBe(0);
  });
});
