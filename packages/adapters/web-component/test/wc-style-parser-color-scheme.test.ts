import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core';
import { AdaptToWebComponent } from '../src';
import { validateShadowStyleArtifact } from '../src/shadow-style-artifact';
import { createOpaqueMaterialVisualSink } from '../src/material/owned-texture-sink';
import { createOwnedTwTokenApplier } from '../src/feedback-style';
import { createRebindableColorSchemeSource } from '../src/color-scheme-source';
import { installDebugHooks, removeDebugHooks, __WC_DEBUG_SYS } from '../src/debug/hooks';
import { finalStyleFrame } from '../../../modules/feedback/src/material/final-style-sink';
import type { OwnedMaterialConfig } from '../../../modules/feedback/src/material/owned-slot';

const owned: HTMLElement[] = [];

afterEach(() => {
  for (const el of owned.splice(0)) el.remove();
  vi.restoreAllMocks();
});

describe('Web Component parser, material fallback, color-scheme, and debug hooks', () => {
  it('validateShadowStyleArtifact blocks escaped-newline string bypasses and nested-paren :host-context theme selectors', () => {
    const makeArtifact = (cssText: string) => ({
      kind: 'proto-ui.shadow-style' as const,
      version: 1 as const,
      environment: 'host-color-scheme-v1' as const,
      cssText,
    });

    // Regression 1: escaped newline inside a CSS string previously broke maskShadowCssStrings,
    // swallowing subsequent `:root`, `@media (prefers-color-scheme: dark)`, and `:host-context(.dark)`.
    expect(() =>
      validateShadowStyleArtifact(makeArtifact('.a { content: "a\\\nb"; } :root { --x: "y"; }'))
    ).toThrow();
    expect(() =>
      validateShadowStyleArtifact(
        makeArtifact(
          '.a { content: "a\\\r\nb"; } @media (prefers-color-scheme: dark) { .b { content: "y"; } }'
        )
      )
    ).toThrow();
    expect(() =>
      validateShadowStyleArtifact(
        makeArtifact('.a { content: "a\\\nb"; } :host-context(.dark) { content: "y"; }')
      )
    ).toThrow();

    // Regression 2: nested parens inside :host-context(...) previously truncated at the first `)`.
    expect(() =>
      validateShadowStyleArtifact(makeArtifact(':host-context(:not(.light).dark) { color: red; }'))
    ).toThrow();
    expect(() =>
      validateShadowStyleArtifact(
        makeArtifact(':host-context(:is([data-theme="dark"])) { color: red; }')
      )
    ).toThrow();
    expect(() =>
      validateShadowStyleArtifact(makeArtifact(':host-context(:where(.x):root) { color: red; }'))
    ).toThrow();

    // Valid escaped newline in string and benign nested :host-context still pass.
    expect(() =>
      validateShadowStyleArtifact(
        makeArtifact('.a { content: "a\\\nb"; } :host-context(:not(.compact)) { color: blue; }')
      )
    ).not.toThrow();
  });

  it('owned-texture-sink clears stale resolvedForeground on early frame errors instead of painting unreadable opaque-fallback', () => {
    const host = document.createElement('div');
    host.style.color = 'rgb(0, 0, 0)';
    document.body.append(host);
    owned.push(host);

    const sink = createOpaqueMaterialVisualSink(host, createOwnedTwTokenApplier(host));
    const validConfig: OwnedMaterialConfig = {
      version: 1,
      material: { kind: 'refractive', variant: 'regular' },
      sampling: { kind: 'owned-scene', slot: 'scene' },
      shape: { geometry: 'style', kind: 'rounded-rect' },
      fallback: { fill: [1, 1, 1, 1], foreground: 'style' },
      interaction: { kind: 'button-press' },
    };

    try {
      // Frame 1 establishes a valid dark foreground (`[0, 0, 0, 1]`) with white fallback fill.
      sink.commit(
        finalStyleFrame(tw('rounded-full'), 1, 1, {
          config: validConfig,
          pressed: false,
          disabled: false,
          bindingsReady: false,
        })
      );
      expect(host.dataset.materialQuality).toBe('opaque-fallback');

      // Frame 2 switches text to white (unreadable against white fallback fill) and passes an
      // invalid material declaration that throws before recomputing foreground.
      // Regression: stale `resolvedForeground` previously passed the >= 4.5 contrast check and
      // painted white-on-white `opaque-fallback`.
      host.style.color = 'rgb(255, 255, 255)';
      const invalidConfig = { ...validConfig, version: 2 } as unknown as OwnedMaterialConfig;
      sink.commit(
        finalStyleFrame(tw('bg-slate-900 rounded-full'), 1, 2, {
          config: invalidConfig,
          pressed: false,
          disabled: false,
          bindingsReady: false,
        })
      );
      expect(host.dataset.materialQuality).toBe('unavailable');
      expect(host.dataset.materialReason).toBe('complete-readable-fallback-unavailable');
    } finally {
      sink.release(1);
    }
  });

  it('createRebindableColorSchemeSource does not leak document subscriptions on duplicate subscribe(fn) or clear stale teardown', () => {
    const doc1 = document.implementation.createHTMLDocument('wave9-cs-1');
    const doc2 = document.implementation.createHTMLDocument('wave9-cs-2');
    let adds = 0;
    let removes = 0;
    const fakeMedia = {
      matches: false,
      addEventListener: () => {
        adds++;
      },
      removeEventListener: () => {
        removes++;
      },
    };
    Object.defineProperty(doc1, 'defaultView', {
      configurable: true,
      value: { matchMedia: () => fakeMedia },
    });
    Object.defineProperty(doc2, 'defaultView', {
      configurable: true,
      value: { matchMedia: () => fakeMedia },
    });

    let scheme = 'light';
    const source = createRebindableColorSchemeSource(() => scheme, doc1);
    const fn = vi.fn();

    // Duplicate subscribe of the same callback must NOT overwrite & leak the first underlying lease.
    const u1 = source.subscribe(fn);
    const u2 = source.subscribe(fn);
    expect(adds).toBe(1);

    u1();
    u2();
    expect(removes).toBe(1);

    // Adopting a new document while unsubscribed must not double-invoke a stale unsubscribe.
    source.adoptDocument(doc2);
    expect(removes).toBe(1);
    expect(adds).toBe(1);

    // Re-subscribing after adoptDocument acquires cleanly on doc2 and releases cleanly.
    const u3 = source.subscribe(fn);
    expect(adds).toBe(2);
    u3();
    expect(removes).toBe(2);
  });

  it('removeDebugHooks deletes __debugTestSysTrace and __debugClearTestSysTrace closures on element retirement', async () => {
    const el = document.createElement('div');
    const capsHub = { getPort: () => ({ getTrace: () => ['a'], clearTrace: () => {} }) };
    installDebugHooks(el, capsHub);
    expect(Object.getOwnPropertyDescriptor(el, '__debugTestSysTrace')).toBeDefined();
    expect(Object.getOwnPropertyDescriptor(el, '__debugClearTestSysTrace')).toBeDefined();
    expect((el as any).__debugTestSysTrace).toEqual(['a']);

    removeDebugHooks(el);
    expect((el as any)[__WC_DEBUG_SYS]).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(el, '__debugTestSysTrace')).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(el, '__debugClearTestSysTrace')).toBeUndefined();

    // End-to-end Web Component retirement also removes debug hook properties.
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'x-wave9-debug-hook-cleanup',
      setup() {
        return (r) => r.r.slot();
      },
    });
    AdaptToWebComponent(proto);
    const wc = document.createElement(proto.name);
    document.body.append(wc);
    await Promise.resolve();
    await Promise.resolve();
    expect(Object.getOwnPropertyDescriptor(wc, '__debugTestSysTrace')).toBeDefined();

    wc.remove();
    await expect
      .poll(() => Object.getOwnPropertyDescriptor(wc, '__debugTestSysTrace'))
      .toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(wc, '__debugClearTestSysTrace')).toBeUndefined();
  });
});
