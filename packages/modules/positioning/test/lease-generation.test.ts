import { createWebInputOriginAnchor } from '../src/web/input-origin-anchor';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnchoredPositionConfig } from '@proto.ui/core';
import { createFloatingUiAnchoredPositionHost } from '../src';

const pending = vi.hoisted(
  () =>
    [] as Array<{
      finish(x: number): void;
      applySize(): void;
    }>
);
const cleanup = vi.hoisted(() => vi.fn());
vi.mock('@floating-ui/dom', () => ({
  platform: { getDimensions: () => ({ width: 100, height: 1000 }) },
  autoUpdate: vi.fn((_a, _f, update) => {
    void update();
    return cleanup;
  }),
  offset: () => ({}),
  flip: () => ({}),
  shift: () => ({}),
  size: (options: object) => ({ name: 'size', ...options }),
  computePosition: vi.fn(
    (_anchor, floating, options) =>
      new Promise((resolve) => {
        pending.push({
          finish: (x) =>
            resolve({
              x,
              y: x,
              strategy: options.strategy,
              placement: options.placement,
              middlewareData: { anchorPlace: { x: 0, y: 0 } },
            }),
          applySize: () =>
            options.middleware
              .find((item: { name: string }) => item.name === 'size')
              .apply({
                availableWidth: 123,
                availableHeight: 234,
                rects: { reference: { width: 50, height: 20 } },
                elements: { floating },
              }),
        });
      })
  ),
}));
const config: AnchoredPositionConfig = {
  side: 'bottom',
  align: 'start',
  sideOffset: 4,
  alignOffset: 0,
  strategy: 'fixed',
  avoidCollisions: true,
  collisionBoundary: 'clippingAncestors',
  collisionPadding: 0,
};
afterEach(() => {
  pending.length = 0;
  vi.clearAllMocks();
});

describe('Positioning lease generation', () => {
  it('T-ANCHORED-POSITIONING-0001-CASE-GENERATION: late computations cannot overwrite newer placement or size', async () => {
    const anchor = document.createElement('button');
    const floating = document.createElement('div');
    const oldResolved = vi.fn(),
      resolved = vi.fn();
    const lease = createFloatingUiAnchoredPositionHost().attach({
      anchor,
      floating,
      config,
      onResolved: oldResolved,
    });
    lease.update({ anchor, floating, config: { ...config, side: 'top' }, onResolved: resolved });
    pending[1].applySize();
    pending[1].finish(20);
    await Promise.resolve();
    floating.style.setProperty('--proto-ui-anchor-width', '70px');
    pending[0].applySize();
    pending[0].finish(10);
    await Promise.resolve();
    expect(floating.style.left).toBe('20px');
    expect(floating.dataset.side).toBe('top');
    expect(floating.style.getPropertyValue('--proto-ui-anchor-width')).toBe('70px');
    expect(oldResolved).not.toHaveBeenCalled();
    expect(resolved).toHaveBeenCalledTimes(1);
    lease.dispose();
  });
  it.each(['dispose', 'replace', 'invalid-target'] as const)(
    'revokes pending writes after %s',
    async (action) => {
      const anchor = document.createElement('button');
      const floating = document.createElement('div');
      const resolved = vi.fn();
      const lease = createFloatingUiAnchoredPositionHost().attach({
        anchor,
        floating,
        config,
        onResolved: resolved,
      });
      if (action === 'dispose') lease.dispose();
      else
        lease.update({
          anchor,
          floating: action === 'replace' ? document.createElement('div') : null,
          config,
        });
      pending[0].applySize();
      pending[0].finish(10);
      await Promise.resolve();
      expect(floating.style.cssText).toBe('');
      expect(floating.dataset.side).toBeUndefined();
      expect(resolved).not.toHaveBeenCalled();
      expect(cleanup).toHaveBeenCalledTimes(1);
      lease.dispose();
    }
  );
  it('a disposed lease cannot reinstall observation', () => {
    const anchor = document.createElement('button'),
      floating = document.createElement('div');
    const lease = createFloatingUiAnchoredPositionHost().attach({ anchor, floating, config });
    lease.dispose();
    lease.update({ anchor, floating: document.createElement('div'), config });
    lease.requestUpdate();
    expect(pending).toHaveLength(1);
    // Reinstalled observation would produce a second cleanup.
    lease.dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('restores pending preparation to authored values and preserves newer author writes', () => {
    const anchor = document.createElement('button');
    const floating = document.createElement('div');
    floating.style.setProperty('position', 'relative', 'important');
    floating.style.top = '7px';
    const lease = createFloatingUiAnchoredPositionHost().attach({ anchor, floating, config });
    expect(floating.style.position).toBe('fixed');
    expect(floating.style.top).toBe('4px');
    expect(floating.style.visibility).toBe('hidden');
    expect(floating.style.left).toBe('0px');
    floating.style.setProperty('left', '19px', 'important');
    lease.dispose();
    expect(floating.style.position).toBe('relative');
    expect(floating.style.getPropertyPriority('position')).toBe('important');
    expect(floating.style.top).toBe('7px');
    expect(floating.style.left).toBe('19px');
    expect(floating.style.getPropertyPriority('left')).toBe('important');
  });

  it('a newer equal pending pin survives retirement of the previous owner', async () => {
    const anchor = document.createElement('button');
    const floating = document.createElement('div');
    const host = createFloatingUiAnchoredPositionHost();
    const first = host.attach({ anchor, floating, config });
    const second = host.attach({ anchor, floating, config });
    first.dispose();
    expect(floating.style.position).toBe('fixed');
    expect(floating.style.top).toBe('4px');
    expect(floating.style.left).toBe('0px');
    expect(floating.style.visibility).toBe('hidden');
    pending[1].finish(23);
    await Promise.resolve();
    pending[0].finish(99);
    await Promise.resolve();
    expect(floating.style.left).toBe('23px');
    expect(floating.style.top).toBe('23px');
    expect(floating.style.visibility).toBe('');
    second.dispose();
    // Preparation retirement does not remove an already resolved placement.
    expect(floating.style.left).toBe('23px');
  });

  it('a replaced pending pin cannot publish before its former owner is disposed', async () => {
    const anchor = document.createElement('button');
    const floating = document.createElement('div');
    const firstResolved = vi.fn();
    const host = createFloatingUiAnchoredPositionHost();
    const first = host.attach({ anchor, floating, config, onResolved: firstResolved });
    const second = host.attach({ anchor, floating, config });
    pending[0].applySize();
    pending[0].finish(99);
    await Promise.resolve();
    expect(firstResolved).not.toHaveBeenCalled();
    expect(floating.style.left).toBe('0px');
    expect(floating.style.getPropertyValue('--proto-ui-anchor-width')).toBe('');
    first.dispose();
    expect(floating.style.left).toBe('0px');
    second.dispose();
    expect(floating.style.cssText).toBe('');
  });
});

it('revoked input anchors cancel observation and cannot publish delayed geometry or size', async () => {
  const element = document.createElement('button'),
    floating = document.createElement('div');
  document.body.append(element, floating);
  const anchor = createWebInputOriginAnchor(element, { x: 20, y: 30 });
  const resolved = vi.fn();
  const lease = createFloatingUiAnchoredPositionHost().attach({
    anchor: anchor.anchor,
    floating,
    config,
    onResolved: resolved,
  });
  anchor.dispose();
  expect(cleanup).toHaveBeenCalledOnce();
  pending[0].applySize();
  pending[0].finish(40);
  await Promise.resolve();
  expect(floating.style.left).toBe('');
  expect(floating.style.getPropertyValue('--proto-ui-anchor-width')).toBe('');
  expect(resolved).not.toHaveBeenCalled();
  lease.requestUpdate();
  expect(pending).toHaveLength(1);
  lease.dispose();
  element.remove();
  floating.remove();
});
