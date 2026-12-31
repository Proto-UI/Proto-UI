import { webMotionScales } from '@proto.ui/module-base';
import { afterEach, expect, it, vi } from 'vitest';
import type { AvailableLayoutSnapshot, AvailableSpaceRect } from '@proto.ui/core';
import { createWebAvailableSpaceHost } from '../src/web/available-space-host';
import { readWebLayoutGap, readWebLayoutProgress } from '../src/web/available-layout-host';
const layout = (patch: Partial<AvailableLayoutSnapshot> = {}): AvailableLayoutSnapshot => ({
  edge: 'bottom',
  extent: 'intrinsic',
  fraction: 1,
  minimum: { unit: 'logical', value: 0 },
  maximum: { unit: 'available-minus-root-text', value: 6 },
  displacement: 0,
  settle: null,
  ...patch,
});
const leases: { dispose(): void }[] = [];
afterEach(() => {
  leases.splice(0).forEach((x) => x.dispose());
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.style.removeProperty('font-size');
});
function fixture(value = layout()) {
  document.documentElement.style.fontSize = '16px';
  const target = document.createElement('div');
  document.body.append(target);
  let region: AvailableSpaceRect | null = { x: 10, y: 20, width: 400, height: 1000 };
  const host = createWebAvailableSpaceHost({ readRegion: () => region });
  const lease = host.attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: { status: 'ready', value },
  });
  leases.push(lease);
  return {
    host,
    target,
    lease,
    setRegion: (next: AvailableSpaceRect | null) => {
      region = next;
      lease.requestUpdate();
    },
  };
}
it('lowers intrinsic size and exact six-root-text cap while attaching its own edge', () => {
  const { target, lease } = fixture();
  expect(target.style.height).toBe('auto');
  expect(target.style.maxHeight).toBe('904px');
  expect(target.style.top).toBe('1020px');
  expect(target.style.getPropertyValue('translate')).toBe('0px -100%');
  document.documentElement.style.fontSize = '32px';
  lease.requestUpdate();
  expect(target.style.maxHeight).toBe('808px');
});
it('keeps min below cap and fraction mode independent of that minimum', () => {
  const { target, lease } = fixture(layout({ minimum: { unit: 'logical', value: 2000 } }));
  expect(target.style.minHeight).toBe('904px');
  lease.updateLayout?.({
    status: 'ready',
    value: layout({ extent: 'fraction', fraction: 0.5, minimum: { unit: 'logical', value: 2000 } }),
  });
  expect(target.style.height).toBe('452px');
  expect(target.style.minHeight).toBe('0px');
});
it.each(['top', 'bottom', 'left', 'right'] as const)(
  'places neutral %s edge and changes only displacement',
  (edge) => {
    const { target, lease } = fixture(layout({ edge, maximum: { unit: 'available', value: 1 } }));
    const before = {
      width: target.style.width,
      height: target.style.height,
      maxHeight: target.style.maxHeight,
      maxWidth: target.style.maxWidth,
    };
    const translate = target.style.getPropertyValue('translate');
    lease.updateLayout?.({
      status: 'ready',
      value: layout({ edge, maximum: { unit: 'available', value: 1 }, displacement: 0.5 }),
    });
    expect(target.style.getPropertyValue('translate')).not.toBe(translate);
    expect({
      width: target.style.width,
      height: target.style.height,
      maxHeight: target.style.maxHeight,
      maxWidth: target.style.maxWidth,
    }).toEqual(before);
  }
);
it('fails closed for unknown region without changing other hidden/inert owners, then restores', () => {
  const { target, setRegion, lease } = fixture();
  target.hidden = true;
  target.inert = true;
  setRegion(null);
  expect(target.style.display).toBe('none');
  setRegion({ x: 0, y: 0, width: 400, height: 900 });
  expect(target.style.display).toBe('');
  expect(target.hidden).toBe(true);
  expect(target.inert).toBe(true);
  setRegion(null);
  target.setAttribute('hidden', 'other-owner');
  target.inert = false;
  lease.dispose();
  expect(target.getAttribute('hidden')).toBe('other-owner');
  expect(target.inert).toBe(false);
});
it('retains a later translate writer through state refresh and cleanup', () => {
  const { target, lease } = fixture();
  target.style.setProperty('translate', '7px 9px');
  lease.updateLayout?.({ status: 'ready', value: layout({ displacement: 0.5 }) });
  expect(target.style.getPropertyValue('translate')).toBe('7px 9px');
  lease.requestUpdate();
  expect(target.style.getPropertyValue('translate')).toBe('7px 9px');
  lease.dispose();
  expect(target.style.getPropertyValue('translate')).toBe('7px 9px');
});
it('rejects infeasible chrome and invalid runtime input without publishing NaN dimensions', () => {
  const { target, lease, setRegion } = fixture();
  target.style.padding = '30px';
  setRegion({ x: 0, y: 0, width: 400, height: 120 });
  expect(target.style.display).toBe('none');
  setRegion({ x: 0, y: 0, width: 400, height: 1000 });
  expect(target.style.display).toBe('');
  lease.updateLayout?.({ status: 'invalid' });
  expect(target.style.display).toBe('none');
  expect(target.style.cssText).not.toMatch(/NaN|Infinity/);
  lease.updateLayout?.({ status: 'ready', value: layout() });
  expect(target.style.display).toBe('');
});
it('preserves a later display writer, including its priority, across invalid and recovered frames', () => {
  const { target, lease, setRegion } = fixture();
  setRegion(null);
  target.style.setProperty('display', 'grid', 'important');
  lease.updateLayout?.({ status: 'invalid' });
  expect(target.style.display).toBe('grid');
  expect(lease.getLayoutStatus?.()).toBe('ownership-lost');
  setRegion({ x: 0, y: 0, width: 400, height: 900 });
  setRegion(null);
  expect(target.style.display).toBe('grid');
  expect(target.style.getPropertyPriority('display')).toBe('important');
  lease.dispose();
  expect(target.style.display).toBe('grid');
});
it('restores an original display owner exactly without changing hidden or inert', () => {
  const target = document.createElement('div');
  document.body.append(target);
  target.style.setProperty('display', 'flex', 'important');
  target.hidden = true;
  target.inert = true;
  let region: AvailableSpaceRect | null = null;
  const lease = createWebAvailableSpaceHost({ readRegion: () => region }).attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: { status: 'ready', value: layout() },
  });
  leases.push(lease);
  expect(target.style.display).toBe('none');
  document.documentElement.style.fontSize = '16px';
  region = { x: 0, y: 0, width: 400, height: 900 };
  lease.requestUpdate();
  expect(target.style.display).toBe('flex');
  expect(target.style.getPropertyPriority('display')).toBe('important');
  expect(target.hidden).toBe(true);
  expect(target.inert).toBe(true);
});
it.each(['rotate', 'scale', 'transform'])(
  'rejects unsupported target %s on each apply',
  (property) => {
    const { target, lease } = fixture();
    target.style.setProperty(
      property,
      property === 'rotate' ? '20deg' : property === 'scale' ? '2' : 'translateX(2px)'
    );
    lease.requestUpdate();
    expect(lease.getLayoutStatus?.()).toBe('unsupported-transform');
    expect(target.style.display).toBe('none');
  }
);
it('rejects a transformed composed ancestor including a shadow host', () => {
  const { target, lease } = fixture();
  const wrapper = document.createElement('section');
  document.body.append(wrapper);
  wrapper.attachShadow({ mode: 'open' }).append(target);
  wrapper.style.transform = 'scale(2)';
  lease.requestUpdate();
  expect(lease.getLayoutStatus?.()).toBe('unsupported-transform');
  wrapper.style.removeProperty('transform');
  lease.requestUpdate();
  expect(lease.getLayoutStatus?.()).toBe('ready');
});
it('observes target chrome and root metric with lease-owned resize observations', () => {
  const records: { target?: Element; fire(): void; stopped: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      record: (typeof records)[number];
      constructor(cb: () => void) {
        this.record = { fire: cb, stopped: false };
        records.push(this.record);
      }
      observe(target: Element) {
        this.record.target = target;
      }
      disconnect() {
        this.record.stopped = true;
      }
      unobserve() {}
    }
  );
  const { target, lease, setRegion } = fixture();
  setRegion({ x: 0, y: 0, width: 400, height: 120 });
  const targetRecord = records.find((record) => record.target === target)!;
  expect(targetRecord).toBeDefined();
  target.style.padding = '30px';
  targetRecord.fire();
  expect(lease.getLayoutStatus?.()).toBe('infeasible');
  target.style.padding = '0px';
  targetRecord.fire();
  expect(lease.getLayoutStatus?.()).toBe('ready');
  const metric = records.find((record) =>
    record.target?.hasAttribute('data-pui-available-space-probe')
  )!;
  document.documentElement.style.fontSize = '32px';
  metric.fire();
  expect(lease.getLayoutStatus?.()).toBe('infeasible');
  lease.dispose();
  expect(targetRecord.stopped).toBe(true);
  expect(metric.stopped).toBe(true);
  targetRecord.fire();
  expect(lease.getLayoutStatus?.()).toBe('disposed');
});

it('installs target ResizeObserver lazily when updateLayout enables layout after attach', () => {
  const records: { target: Element | null; fire(): void; stopped: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      record: { target: Element | null; fire(): void; stopped: boolean };
      constructor(cb: ResizeObserverCallback) {
        this.record = {
          target: null,
          stopped: false,
          fire: () => {
            if (!this.record.stopped) cb([], this as unknown as ResizeObserver);
          },
        };
        records.push(this.record);
      }
      observe(target: Element) {
        this.record.target = target;
      }
      disconnect() {
        this.record.stopped = true;
      }
      unobserve() {}
    }
  );
  document.documentElement.style.fontSize = '16px';
  const target = document.createElement('div');
  document.body.append(target);
  const region = { x: 0, y: 0, width: 400, height: 120 };
  const host = createWebAvailableSpaceHost({ readRegion: () => region });
  const lease = host.attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: undefined,
  });
  expect(records.find((r) => r.target === target)).toBeUndefined();
  lease.updateLayout?.({ status: 'ready', value: layout() });
  const targetRecord = records.find((r) => r.target === target);
  expect(targetRecord).toBeDefined();
  expect(lease.getLayoutStatus?.()).toBe('ready');
  target.style.padding = '30px';
  targetRecord!.fire();
  expect(lease.getLayoutStatus?.()).toBe('infeasible');
  lease.dispose();
  expect(targetRecord!.stopped).toBe(true);
});

it('keeps relinquished translate ownership across disabled -> ready cycles', () => {
  document.documentElement.style.fontSize = '16px';
  const target = document.createElement('div');
  document.body.append(target);
  const region = { x: 10, y: 20, width: 400, height: 1000 };
  const host = createWebAvailableSpaceHost({ readRegion: () => region });
  const baseLayout = layout({
    edge: 'bottom',
    extent: 'intrinsic',
    fraction: 1,
    minimum: { unit: 'logical', value: 0 },
    maximum: { unit: 'available', value: 1 },
    displacement: 0,
  });

  const lease = host.attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: { status: 'ready', value: baseLayout },
  });
  expect(lease.getLayoutStatus?.()).toBe('ready');
  expect(target.style.getPropertyValue('translate')).toBe('0px -100%');

  // External writer claims translate with a neutral value -> layout must relinquish translate.
  target.style.setProperty('translate', 'none');
  lease.updateLayout?.({ status: 'ready', value: { ...baseLayout, displacement: 0.5 } });
  expect(target.style.getPropertyValue('translate')).toBe('none');
  expect(lease.getLayoutStatus?.()).toBe('ownership-lost');

  // Cycling through disabled -> ready must NOT re-acquire or overwrite external translate.
  lease.updateLayout?.({ status: 'disabled' });
  lease.updateLayout?.({ status: 'ready', value: { ...baseLayout, displacement: 0.5 } });
  expect(target.style.getPropertyValue('translate')).toBe('none');
  expect(lease.getLayoutStatus?.()).toBe('ownership-lost');

  lease.dispose();
  expect(target.style.getPropertyValue('translate')).toBe('none');
});

it('provides updateLayout and getLayoutStatus on the inert fallback lease for viewless targets', () => {
  const host = createWebAvailableSpaceHost();
  const inertDoc = document.implementation.createHTMLDocument('viewless');
  const target = inertDoc.createElement('div');

  const lease = host.attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: { status: 'ready', value: layout() },
  });
  expect(typeof lease.updateLayout).toBe('function');
  expect(lease.getLayoutStatus?.()).toBe('disabled');
  expect(() => lease.updateLayout?.({ status: 'disabled' })).not.toThrow();
  lease.dispose();
});

it('rejects a matching stylesheet scale once the inline press projection is removed', () => {
  const { target, lease } = fixture();
  const sheet = document.createElement('style');
  sheet.textContent = '.external-scale { scale: 1.0087; }';
  document.body.append(sheet);
  target.classList.add('external-scale');
  webMotionScales.set(target, '1.0087');
  expect(getComputedStyle(target).getPropertyValue('scale')).toBe('1.0087');
  lease.requestUpdate();
  expect(lease.getLayoutStatus?.()).toBe('unsupported-transform');
  sheet.remove();
});

it('keeps the layout box for a live press scale and rejects external takeover', () => {
  const { target, lease } = fixture(layout({ displacement: 0.25 }));
  target.style.setProperty('scale', '1.0087');
  webMotionScales.set(target, '1.0087');
  lease.requestUpdate();
  expect(lease.getLayoutStatus?.()).toBe('ready');
  expect(target.style.getPropertyValue('translate')).toBe('0px -75%');
  target.style.setProperty('scale', '2');
  lease.requestUpdate();
  expect(lease.getLayoutStatus?.()).toBe('unsupported-transform');
});

it('treats an ancestor with paint containment as the screen', () => {
  const watched = new Map<Element, () => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly changed: () => void) {}
      observe(element: Element) {
        watched.set(element, this.changed);
      }
      disconnect() {
        for (const [element, changed] of watched)
          if (changed === this.changed) watched.delete(element);
      }
    }
  );
  const target = document.createElement('aside');
  const page = document.createElement('main');
  const screen = document.createElement('section');
  page.style.transform = 'translateX(40px)';
  screen.style.setProperty('contain', 'paint');
  let width = 300;
  Object.defineProperties(screen, {
    clientWidth: { get: () => width },
    offsetWidth: { get: () => width },
    clientHeight: { value: 200 },
    offsetHeight: { value: 200 },
  });
  page.append(screen);
  document.body.append(page);
  screen.append(target);
  const lease = createWebAvailableSpaceHost().attach({
    target,
    boundary: 'root-content',
    viewEpoch: 1,
    layout: { status: 'ready', value: layout() },
  });
  leases.push(lease);
  expect(lease.getLayoutStatus?.()).toBe('ready');
  expect(target.style.left).toBe('0px');
  expect(target.style.width).toBe('300px');

  // Its size may change without the window.
  width = 260;
  watched.get(screen)!();
  expect(target.style.width).toBe('260px');

  lease.dispose();
  expect(watched.has(screen)).toBe(false);
});

it('settles on a spring from the drawn place and with the speed of the hand', () => {
  let now = 0;
  let next: FrameRequestCallback | null = null;
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    next = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => (next = null));
  const { target, lease } = fixture();
  const settle = { response: 0.344, damping: 1 };
  const send = (displacement: number, by: typeof settle | null, fraction = 0.5) =>
    lease.updateLayout?.({
      status: 'ready',
      value: layout({ edge: 'bottom', extent: 'fraction', fraction, displacement, settle: by }),
    });
  const shift = () =>
    Number(/(-?[\d.]+)%/.exec(target.style.getPropertyValue('translate').split(' ')[1]!)![1]) /
      100 +
    1;
  const pass = (ms: number) => {
    now += ms;
    const run = next;
    next = null;
    run?.(now);
  };
  send(0, null);
  expect(readWebLayoutProgress(target)).toBeUndefined();
  now = 1000;
  send(0.1, null);
  now = 1040;
  send(0.3, null);
  expect(shift()).toBeCloseTo(0.3);

  // Let go at 5 heights per second: it goes on before it turns.
  send(0, settle);
  expect(shift()).toBeCloseTo(0.3);
  pass(16);
  const on = shift();
  expect(on).toBeGreaterThan(0.33);
  for (let i = 0; i < 8; i++) pass(16);
  const caught = shift();
  expect(caught).toBeLessThan(on);
  expect(caught).toBeGreaterThan(0.01);
  // A hand that catches it learns where it is.
  expect(readWebLayoutProgress(target)).toBeCloseTo(0.5 * (1 - caught));

  for (let i = 0; i < 80; i++) pass(16);
  expect(shift()).toBe(0);
  expect(next).toBeNull();
  expect(readWebLayoutProgress(target)).toBeUndefined();

  // The size takes the same way, and nothing moves for a reader who wants no motion.
  const height = () => Number.parseFloat(target.style.height);
  const small = height();
  send(0, settle, 1);
  pass(50);
  expect(height()).toBeGreaterThan(small);
  expect(height()).toBeLessThan(small * 2);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  send(0, settle, 0.5);
  expect(height()).toBe(small);
});

it('keeps room around the panel, counts it in and closes it up to the full extent', () => {
  const inset = { size: 8, until: 0.5 };
  const maximum = { unit: 'available', value: 1 } as const;
  const { target, lease } = fixture(layout({ extent: 'fraction', fraction: 0.5, inset, maximum }));
  const box = () =>
    ['left', 'width', 'height', 'translate'].map((name) => target.style.getPropertyValue(name));
  const show = (patch: Partial<AvailableLayoutSnapshot>) =>
    lease.updateLayout?.({
      status: 'ready',
      value: layout({ extent: 'fraction', inset, maximum, ...patch }),
    });
  // Its upper edge is where it is without the room: half of 1000 px.
  expect(box()).toEqual(['18px', '384px', '492px', '0px calc(-100% + -8px + 0rem)']);
  expect(readWebLayoutGap(target)).toBe(8);
  show({ fraction: 0.75 });
  expect(box()).toEqual(['14px', '392px', '746px', '0px calc(-100% + -4px + 0rem)']);
  show({ fraction: 1 });
  expect(box()).toEqual(['10px', '400px', '1000px', '0px -100%']);
  show({ fraction: 0.5, displacement: 1 });
  expect(box()[3]).toBe('0px 0px');
  show({ extent: 'intrinsic' });
  expect(box()).toEqual(['18px', '384px', 'auto', '0px calc(-100% + -8px + 0rem)']);
  lease.dispose();
  expect(target.style.getPropertyValue('--pui-slide-gap')).toBe('');
});
