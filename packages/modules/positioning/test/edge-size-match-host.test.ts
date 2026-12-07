import { afterEach, expect, it, vi } from 'vitest';
import type { AnchoredPositionConnection } from '@proto.ui/core';
import { createFloatingUiAnchoredPositionHost } from '../src/web/floating-ui-host';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const rect = (x: number, y: number, width: number, height: number): DOMRect =>
  ({
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({ x, y, width, height }),
  }) as DOMRect;

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

it('edge sizing matches actual declared used boxes before reporting success without switching placement', async () => {
  const root = document.documentElement;
  const oldWidth = Object.getOwnPropertyDescriptor(root, 'clientWidth');
  const oldHeight = Object.getOwnPropertyDescriptor(root, 'clientHeight');
  const anchor = document.createElement('button');
  const floating = document.createElement('div');
  const row = document.createElement('div');
  let lease:
    | ReturnType<ReturnType<typeof createFloatingUiAnchoredPositionHost>['attach']>
    | undefined;
  try {
    Object.defineProperties(root, {
      clientWidth: { configurable: true, get: () => window.innerWidth },
      clientHeight: { configurable: true, get: () => window.innerHeight },
    });
    row.textContent = 'Row';
    row.style.margin = '0';
    floating.style.cssText = 'box-sizing:border-box;padding:5px;border:2px solid black';
    floating.append(row);
    document.body.append(anchor, floating);
    const number = (value: string, fallback: number) =>
      value ? Number.parseFloat(value) : fallback;
    const rowWidth = () => number(row.style.width, 40);
    const rowHeight = () => number(row.style.height, 12);
    // This controlled layout derives every matched dimension from actual owned
    // style writes. The legacy product therefore still reads its intrinsic box.
    // Controlled used-layout inputs, not a native CSS conformance claim.
    const frameWidth = () =>
      Math.max(
        number(floating.style.minWidth, 0),
        Math.min(
          floating.style.width ? number(floating.style.width, 0) : rowWidth() + 14,
          number(floating.style.maxWidth, Infinity)
        )
      );
    Object.defineProperties(anchor, {
      offsetWidth: { configurable: true, get: () => 180 },
      offsetHeight: { configurable: true, get: () => 36 },
      getBoundingClientRect: { configurable: true, value: () => rect(100, 100, 180, 36) },
    });
    Object.defineProperties(row, {
      offsetWidth: { configurable: true, get: rowWidth },
      offsetHeight: { configurable: true, get: rowHeight },
      clientWidth: { configurable: true, get: rowWidth },
      clientHeight: { configurable: true, get: rowHeight },
      scrollWidth: { configurable: true, get: () => 40 },
      scrollHeight: { configurable: true, get: () => 12 },
      getBoundingClientRect: {
        configurable: true,
        value: () => rect(7, 7, rowWidth(), rowHeight()),
      },
    });
    Object.defineProperties(floating, {
      offsetWidth: { configurable: true, get: frameWidth },
      offsetHeight: { configurable: true, get: () => rowHeight() + 14 },
      clientWidth: { configurable: true, get: () => frameWidth() - 4 },
      clientHeight: { configurable: true, get: () => rowHeight() + 10 },
      getBoundingClientRect: {
        configurable: true,
        value: () => rect(0, 0, frameWidth(), rowHeight() + 14),
      },
    });
    const sizing: Array<{
      status: unknown;
      measured: { width: number; height: number };
      placement: { side: string | undefined; align: string | undefined; top: string };
    }> = [];
    // The intersection keeps this falsifier executable against the frozen old
    // API; production declarations will independently define this new request.
    const request: AnchoredPositionConnection & {
      sizeMatch: { reference: unknown; targets: readonly unknown[] };
      onSizeMatch(status: unknown): void;
    } = {
      anchor,
      floating,
      config: {
        side: 'bottom',
        align: 'start',
        sideOffset: 4,
        alignOffset: 0,
        strategy: 'fixed',
        avoidCollisions: false,
        collisionBoundary: 'viewport',
        collisionPadding: 0,
      },
      sizeMatch: { reference: anchor, targets: [row] },
      onSizeMatch: (status) =>
        sizing.push({
          status,
          measured: { width: row.offsetWidth, height: row.offsetHeight },
          placement: {
            side: floating.dataset.side,
            align: floating.dataset.align,
            top: floating.style.top,
          },
        }),
    };
    lease = createFloatingUiAnchoredPositionHost().attach(request);
    await flush();
    expect({ width: row.offsetWidth, height: row.offsetHeight }).toEqual({
      width: 180,
      height: 36,
    });
    const applied = sizing.filter(
      (entry) => (entry.status as { status?: unknown })?.status === 'applied'
    );
    expect(applied.length).toBeGreaterThan(0);
    for (const entry of applied)
      expect(entry).toEqual({
        status: { status: 'applied' },
        measured: { width: 180, height: 36 },
        placement: { side: 'bottom', align: 'start', top: '140px' },
      });
    expect(floating.dataset.side).toBe('bottom');
    expect(floating.dataset.align).toBe('start');
    expect(floating.style.left).toBe('100px');
    expect(floating.style.top).toBe('140px');
  } finally {
    try {
      lease?.dispose();
    } finally {
      if (oldWidth) Object.defineProperty(root, 'clientWidth', oldWidth);
      else Reflect.deleteProperty(root, 'clientWidth');
      if (oldHeight) Object.defineProperty(root, 'clientHeight', oldHeight);
      else Reflect.deleteProperty(root, 'clientHeight');
    }
  }
  expect(row.style.width).toBe('');
  expect(row.style.height).toBe('');
  expect(floating.style.padding).toBe('5px');
});

function edgeFixture(
  options: {
    rejectWrites?: boolean;
    authoredWidth?: string;
    frame?: {
      boxSizing?: 'border-box' | 'content-box';
      stylesheetWidth?: number;
      width?: { declared: string; used: number };
      minWidth?: { declared: string; used: number };
      maxWidth?: { declared: string; used: number };
    };
  } = {}
) {
  const root = document.documentElement;
  const priorWidth = Object.getOwnPropertyDescriptor(root, 'clientWidth');
  const priorHeight = Object.getOwnPropertyDescriptor(root, 'clientHeight');
  const anchor = document.createElement('button');
  const floating = document.createElement('div');
  const row = document.createElement('div');
  const reference = { width: 180, height: 36 };
  let lease:
    | ReturnType<ReturnType<typeof createFloatingUiAnchoredPositionHost>['attach']>
    | undefined;
  const restoreViewport = () => {
    if (priorWidth) Object.defineProperty(root, 'clientWidth', priorWidth);
    else Reflect.deleteProperty(root, 'clientWidth');
    if (priorHeight) Object.defineProperty(root, 'clientHeight', priorHeight);
    else Reflect.deleteProperty(root, 'clientHeight');
  };
  try {
    Object.defineProperties(root, {
      clientWidth: { configurable: true, get: () => window.innerWidth },
      clientHeight: { configurable: true, get: () => window.innerHeight },
    });
    floating.style.cssText = 'box-sizing:border-box;padding:5px;border:2px solid black';
    if (options.frame?.boxSizing) floating.style.boxSizing = options.frame.boxSizing;
    row.style.margin = '0';
    if (options.authoredWidth) row.style.setProperty('width', options.authoredWidth, 'important');
    if (options.frame?.width) floating.style.setProperty('width', options.frame.width.declared);
    if (options.frame?.minWidth)
      floating.style.setProperty('min-width', options.frame.minWidth.declared);
    if (options.frame?.maxWidth)
      floating.style.setProperty('max-width', options.frame.maxWidth.declared);
    floating.append(row);
    document.body.append(anchor, floating);
    const n = (value: string, fallback: number) => (value ? Number.parseFloat(value) : fallback);
    const width = () => (options.rejectWrites ? 40 : n(row.style.width, 40));
    const height = () => (options.rejectWrites ? 12 : n(row.style.height, 12));
    // Controlled resolved geometry keeps native CSS resolution separate from
    // host ownership. A stylesheet width can require real frame growth even
    // after the target row receives its own size; intrinsic growth alone would
    // never exercise the authored-minimum conflict path.
    const frameWidth = () =>
      Math.max(
        options.frame?.minWidth ? options.frame.minWidth.used : n(floating.style.minWidth, 0),
        Math.min(
          floating.style.width
            ? options.frame?.width
              ? options.frame.width.used
              : n(floating.style.width, 0)
            : (options.frame?.stylesheetWidth ??
                width() + (options.frame?.boxSizing === 'content-box' ? 0 : 14)),
          options.frame?.maxWidth?.used ?? Infinity
        )
      ) + (options.frame?.boxSizing === 'content-box' ? 14 : 0);
    Object.defineProperties(anchor, {
      offsetWidth: { configurable: true, get: () => reference.width },
      offsetHeight: { configurable: true, get: () => reference.height },
      getBoundingClientRect: {
        configurable: true,
        value: () => rect(100, 100, reference.width, reference.height),
      },
    });
    Object.defineProperties(row, {
      offsetWidth: { configurable: true, get: width },
      offsetHeight: { configurable: true, get: height },
      clientWidth: { configurable: true, get: width },
      clientHeight: { configurable: true, get: height },
      scrollWidth: { configurable: true, get: () => 40 },
      scrollHeight: { configurable: true, get: () => 12 },
      getBoundingClientRect: { configurable: true, value: () => rect(7, 7, width(), height()) },
    });
    Object.defineProperties(floating, {
      offsetWidth: { configurable: true, get: frameWidth },
      offsetHeight: { configurable: true, get: () => height() + 14 },
      clientWidth: { configurable: true, get: () => frameWidth() - 4 },
      clientHeight: { configurable: true, get: () => height() + 10 },
      getBoundingClientRect: {
        configurable: true,
        value: () => rect(0, 0, frameWidth(), height() + 14),
      },
    });
    const connection = (
      onSizeMatch: NonNullable<AnchoredPositionConnection['onSizeMatch']>
    ): AnchoredPositionConnection => ({
      anchor,
      floating,
      config: {
        side: 'bottom',
        align: 'start',
        sideOffset: 4,
        alignOffset: 0,
        strategy: 'fixed',
        avoidCollisions: false,
        collisionBoundary: 'viewport',
        collisionPadding: 0,
      },
      sizeMatch: { reference: anchor, targets: [row] },
      onSizeMatch,
    });
    return {
      anchor,
      floating,
      row,
      reference,
      connection,
      attach(request: AnchoredPositionConnection) {
        lease = createFloatingUiAnchoredPositionHost().attach(request);
        return lease;
      },
      dispose() {
        try {
          lease?.dispose();
        } finally {
          restoreViewport();
        }
      },
    };
  } catch (error) {
    restoreViewport();
    throw error;
  }
}

it.each([
  { name: 'escaping absolute row', positionedWrapper: false, nested: false, clipped: false },
  { name: 'containing wrapper', positionedWrapper: true, nested: false, clipped: true },
  { name: 'escaping absolute parent', positionedWrapper: false, nested: true, clipped: false },
])('edge sizing follows the containing block for $name', async (scenario) => {
  const f = edgeFixture();
  const wrapper = document.createElement('div');
  wrapper.style.cssText = `position:${scenario.positionedWrapper ? 'relative' : 'static'};overflow:hidden;margin:0;padding:0;border:0`;
  Object.defineProperties(wrapper, {
    offsetWidth: { configurable: true, get: () => 100 },
    clientWidth: { configurable: true, get: () => 100 },
  });
  f.floating.append(wrapper);
  const positioned = scenario.nested ? document.createElement('div') : f.row;
  positioned.style.cssText = 'position:absolute;margin:0;padding:0;border:0';
  // Controlled CSSOM facts; native clipping is exercised separately.
  Object.defineProperty(positioned, 'offsetParent', {
    configurable: true,
    get: () => (scenario.positionedWrapper ? wrapper : f.floating),
  });
  wrapper.append(positioned);
  if (scenario.nested) positioned.append(f.row);
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual(
      scenario.clipped ? { status: 'unavailable', reason: 'size-conflict' } : { status: 'applied' }
    );
    if (scenario.clipped) {
      expect(statuses).not.toContainEqual({ status: 'applied' });
      expect([f.row.style.width, f.row.style.height]).toEqual(['', '']);
    } else {
      expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
    }
  } finally {
    f.dispose();
  }
});

it.each([
  { contentWidth: 150, expected: { status: 'unavailable', reason: 'size-conflict' } },
  { contentWidth: 40, expected: { status: 'applied' } },
])(
  'edge sizing rechecks $contentWidth px content after a content-only resize',
  async ({ contentWidth, expected }) => {
    // Controlled observer selection and CSSOM facts, not native CSS evidence.
    const observers: ControlledObserver[] = [];
    class ControlledObserver implements ResizeObserver {
      readonly targets = new Map<Element, ResizeObserverBoxOptions>();
      active = true;
      constructor(readonly callback: ResizeObserverCallback) {
        observers.push(this);
      }
      observe(target: Element, options: ResizeObserverOptions = {}) {
        this.targets.set(target, options.box ?? 'content-box');
      }
      unobserve(target: Element) {
        this.targets.delete(target);
      }
      disconnect() {
        this.active = false;
        this.targets.clear();
      }
      notify(target: Element, box: ResizeObserverBoxOptions) {
        if (this.active && this.targets.get(target) === box) this.callback([], this);
      }
    }
    vi.stubGlobal('ResizeObserver', ControlledObserver);
    const f = edgeFixture();
    const statuses: unknown[] = [];
    // Real CSSOM: clientWidth includes padding but excludes borders, and
    // scrollWidth reports overflowing content beyond the padding box. A fixed
    // 150px child overflows after padding grows; a 40px child still fits.
    Object.defineProperties(f.row, {
      clientWidth: { configurable: true, get: () => f.row.offsetWidth },
      scrollWidth: {
        configurable: true,
        get: () =>
          Math.max(
            f.row.clientWidth,
            contentWidth +
              (Number.parseFloat(f.row.style.paddingLeft) || 0) +
              (Number.parseFloat(f.row.style.paddingRight) || 0)
          ),
      },
    });
    try {
      f.attach(f.connection((status) => statuses.push(status)));
      await flush();
      expect(statuses.at(-1)).toEqual({ status: 'applied' });
      expect(f.row.scrollWidth).toBe(f.row.clientWidth);
      expect([f.row.offsetWidth, f.row.offsetHeight, f.floating.offsetWidth]).toEqual([
        180, 36, 194,
      ]);
      f.row.style.paddingLeft = '100px';
      for (const observer of observers) observer.notify(f.row, 'content-box');
      await flush();
      expect(statuses.at(-1)).toEqual(expected);
      if (expected.status === 'applied') {
        expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
        expect(f.row.style.width).toBe('180px');
      } else {
        expect([f.row.style.width, f.row.style.height, f.floating.style.width]).toEqual([
          '',
          '',
          '',
        ]);
      }
      expect(f.row.style.paddingLeft).toBe('100px');
    } finally {
      f.dispose();
    }
  }
);

it('edge sizing rejects a real used-box mismatch and restores partial style writes', async () => {
  const f = edgeFixture({ rejectWrites: true });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(statuses).not.toContainEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([40, 12]);
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
    expect(f.floating.style.minWidth).toBe('');
    expect(f.floating.style.width).toBe('');
  } finally {
    f.dispose();
  }
});

it('edge sizing preserves authored important width rather than silently taking ownership', async () => {
  const f = edgeFixture({ authoredWidth: '70px' });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(f.row.style.width).toBe('70px');
    expect(f.row.style.getPropertyPriority('width')).toBe('important');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
  expect(f.row.style.width).toBe('70px');
  expect(f.row.style.getPropertyPriority('width')).toBe('important');
});

it('edge sizing admits an authored smaller frame minimum without replacing it', async () => {
  const f = edgeFixture({
    frame: { stylesheetWidth: 100, minWidth: { declared: '60px', used: 60 } },
  });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
    expect(f.floating.offsetWidth).toBe(194);
    expect(f.floating.style.minWidth).toBe('60px');
  } finally {
    f.dispose();
  }
  // Restore erases only the owned width write; the authored minimum stays.
  expect(f.floating.style.width).toBe('');
  expect(f.floating.style.minWidth).toBe('60px');
  expect(f.floating.offsetWidth).toBe(100);
});

it('edge sizing honors a resolved non-pixel minimum without editing its declaration', async () => {
  const f = edgeFixture({
    frame: { stylesheetWidth: 100, minWidth: { declared: '6em', used: 96 } },
  });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
    expect(f.floating.offsetWidth).toBe(194);
    expect(f.floating.style.minWidth).toBe('6em');
  } finally {
    f.dispose();
  }
  expect(f.floating.style.width).toBe('');
  expect(f.floating.style.minWidth).toBe('6em');
});

it('edge frame growth accounts for content-box chrome without replacing authored sizing', async () => {
  const f = edgeFixture({
    frame: {
      boxSizing: 'content-box',
      stylesheetWidth: 100,
      minWidth: { declared: '60px', used: 60 },
    },
  });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
    expect(f.floating.offsetWidth).toBe(194);
    expect(f.floating.style.boxSizing).toBe('content-box');
    expect(f.floating.style.minWidth).toBe('60px');
  } finally {
    f.dispose();
  }
  expect(f.floating.offsetWidth).toBe(114);
  expect(f.floating.style.width).toBe('');
  expect(f.floating.style.boxSizing).toBe('content-box');
  expect(f.floating.style.minWidth).toBe('60px');
});

it('edge sizing reports authored frame chrome conflicts after an owned width write', async () => {
  const f = edgeFixture({ frame: { boxSizing: 'content-box', stylesheetWidth: 100 } });
  const statuses: unknown[] = [];
  try {
    const lease = f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect(f.floating.style.width).toBe('180px');

    // Valid authored padding and a negative child margin can make the desired
    // frame border box narrower than its chrome, without invalid geometry.
    f.floating.style.paddingLeft = '225px';
    f.row.style.marginLeft = '-220px';
    const frameWidth = () => (Number.parseFloat(f.floating.style.width) || 100) + 234;
    Object.defineProperties(f.floating, {
      offsetWidth: { configurable: true, get: frameWidth },
      clientWidth: { configurable: true, get: () => frameWidth() - 4 },
      getBoundingClientRect: {
        configurable: true,
        value: () => rect(0, 0, frameWidth(), f.floating.offsetHeight),
      },
    });
    lease.requestUpdate();
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(f.floating.style.width).toBe('');
    expect(f.floating.style.paddingLeft).toBe('225px');
    expect(f.row.style.marginLeft).toBe('-220px');
    expect([f.row.style.width, f.row.style.height]).toEqual(['', '']);
  } finally {
    f.dispose();
  }
});

it('edge sizing reports conflict when an authored larger minimum defeats the placement', async () => {
  const f = edgeFixture({ frame: { minWidth: { declared: '9999px', used: 9999 } } });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(f.floating.style.minWidth).toBe('9999px');
    expect(f.floating.style.width).toBe('');
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
});

it('edge sizing rejects authored frame width instead of replacing it', async () => {
  const f = edgeFixture({ frame: { width: { declared: 'calc(20px + 5px)', used: 25 } } });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(f.floating.style.width).toBe('calc(20px + 5px)');
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
});

it('edge sizing reports conflict when an authored maximum defeats the required width', async () => {
  const f = edgeFixture({ frame: { maxWidth: { declared: '120px', used: 120 } } });
  const statuses: unknown[] = [];
  try {
    f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'size-conflict' });
    expect(f.floating.style.maxWidth).toBe('120px');
    expect(f.floating.style.width).toBe('');
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
});

it('edge zero-layout pending resumes with actual positive used boxes on the same connection', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  f.reference.width = 0;
  try {
    const lease = f.attach(f.connection((status) => statuses.push(status)));
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'pending-target', reason: 'missing-target' });
    expect(f.row.style.width).toBe('');
    f.reference.width = 180;
    lease.requestUpdate();
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
  } finally {
    f.dispose();
  }
});

it('edge reconfiguration drops the older async status and uses the current placement', async () => {
  const f = edgeFixture();
  const old: unknown[] = [];
  const current: unknown[] = [];
  try {
    const lease = f.attach(f.connection((status) => old.push(status)));
    const next = f.connection((status) => current.push(status));
    lease.update({ ...next, config: { ...next.config, side: 'top', sideOffset: 8 } });
    await flush();
    expect(old).toEqual([]);
    expect(current.at(-1)).toEqual({ status: 'applied' });
    expect(f.floating.dataset.side).toBe('top');
    expect(f.floating.style.top).toBe('42px');
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
  } finally {
    f.dispose();
  }
});

it('withdrawing edge sizing restores rows and does not deliver late applied status', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  try {
    const lease = f.attach(f.connection((status) => statuses.push(status)));
    const request = f.connection((status) => statuses.push(status));
    const { sizeMatch: _sizing, onSizeMatch: _status, ...ordinary } = request;
    lease.update(ordinary);
    await flush();
    expect(statuses).toEqual([]);
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([40, 12]);
    expect(f.floating.dataset.side).toBe('bottom');
  } finally {
    f.dispose();
  }
});

it('disposing edge sizing before the async solve prevents stale placement and status writes', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  try {
    const lease = f.attach(f.connection((status) => statuses.push(status)));
    lease.dispose();
    await flush();
    expect(statuses).toEqual([]);
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
    expect(f.floating.style.top).toBe('');
    expect(f.floating.style.left).toBe('');
    expect(f.floating.style.getPropertyValue('--proto-ui-anchor-width')).toBe('');
  } finally {
    f.dispose();
  }
});

it('an explicit non-null invalid edge reference is unavailable rather than perpetual missing layout', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  const invalid = {};
  try {
    const request = f.connection((status) => statuses.push(status));
    f.attach({ ...request, anchor: invalid, sizeMatch: { reference: invalid, targets: [f.row] } });
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'invalid-association' });
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
});

it('a foreign-document edge reference is rejected without certifying or sizing local rows', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  const other = document.implementation.createHTMLDocument('foreign');
  const anchor = other.createElement('button');
  other.body.append(anchor);
  try {
    const request = f.connection((status) => statuses.push(status));
    f.attach({ ...request, anchor, sizeMatch: { reference: anchor, targets: [f.row] } });
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'unavailable', reason: 'invalid-association' });
    expect(f.row.style.width).toBe('');
    expect(f.row.style.height).toBe('');
  } finally {
    f.dispose();
  }
});

it('a genuinely missing edge reference remains pending and a current replacement can apply', async () => {
  const f = edgeFixture();
  const statuses: unknown[] = [];
  try {
    const request = f.connection((status) => statuses.push(status));
    const lease = f.attach({
      ...request,
      anchor: null,
      sizeMatch: { reference: null, targets: [f.row] },
    });
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'pending-target', reason: 'missing-target' });
    expect(f.row.style.width).toBe('');
    lease.update(request);
    await flush();
    expect(statuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);
  } finally {
    f.dispose();
  }
});

function trackHostObservers() {
  const resizeObservers: Array<{ active: boolean; disconnect: ReturnType<typeof vi.fn> }> = [];
  const mutationObservers: Array<{ active: boolean; disconnect: ReturnType<typeof vi.fn> }> = [];
  const oldResize = Object.getOwnPropertyDescriptor(window, 'ResizeObserver');
  const oldMutation = Object.getOwnPropertyDescriptor(window, 'MutationObserver');
  class FakeResizeObserver {
    entry: { active: boolean; disconnect: ReturnType<typeof vi.fn> };
    constructor(public callback: ResizeObserverCallback) {
      this.entry = {
        active: false,
        disconnect: vi.fn(() => {
          this.entry.active = false;
        }),
      };
      resizeObservers.push(this.entry);
    }
    observe() {
      this.entry.active = true;
    }
    unobserve() {}
    disconnect() {
      this.entry.disconnect();
    }
  }
  class FakeMutationObserver {
    entry: { active: boolean; disconnect: ReturnType<typeof vi.fn> };
    constructor(public callback: MutationCallback) {
      this.entry = {
        active: false,
        disconnect: vi.fn(() => {
          this.entry.active = false;
        }),
      };
      mutationObservers.push(this.entry);
    }
    observe() {
      this.entry.active = true;
    }
    disconnect() {
      this.entry.disconnect();
    }
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('MutationObserver', FakeMutationObserver);
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    value: FakeResizeObserver,
  });
  Object.defineProperty(window, 'MutationObserver', {
    configurable: true,
    value: FakeMutationObserver,
  });
  const docScrollListeners = new Set<EventListenerOrEventListenerObject>();
  const winScrollListeners = new Set<EventListenerOrEventListenerObject>();
  const winResizeListeners = new Set<EventListenerOrEventListenerObject>();
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const docAddSpy = vi
    .spyOn(document, 'addEventListener')
    .mockImplementation((type, listener, options) => {
      if (type === 'scroll' && listener) docScrollListeners.add(listener);
      return origDocAdd(type, listener, options);
    });
  const docRemoveSpy = vi
    .spyOn(document, 'removeEventListener')
    .mockImplementation((type, listener, options) => {
      if (type === 'scroll' && listener) docScrollListeners.delete(listener);
      return origDocRemove(type, listener, options);
    });
  const winAddSpy = vi
    .spyOn(window, 'addEventListener')
    .mockImplementation((type, listener, options) => {
      if (type === 'scroll' && listener) winScrollListeners.add(listener);
      if (type === 'resize' && listener) winResizeListeners.add(listener);
      return origWinAdd(type, listener, options);
    });
  const winRemoveSpy = vi
    .spyOn(window, 'removeEventListener')
    .mockImplementation((type, listener, options) => {
      if (type === 'scroll' && listener) winScrollListeners.delete(listener);
      if (type === 'resize' && listener) winResizeListeners.delete(listener);
      return origWinRemove(type, listener, options);
    });
  return {
    activeResizeCount: () => resizeObservers.filter((entry) => entry.active).length,
    activeMutationCount: () => mutationObservers.filter((entry) => entry.active).length,
    docScrollCount: () => docScrollListeners.size,
    winScrollCount: () => winScrollListeners.size,
    winResizeCount: () => winResizeListeners.size,
    restore() {
      docAddSpy.mockRestore();
      docRemoveSpy.mockRestore();
      winAddSpy.mockRestore();
      winRemoveSpy.mockRestore();
      if (oldResize) Object.defineProperty(window, 'ResizeObserver', oldResize);
      else Reflect.deleteProperty(window, 'ResizeObserver');
      if (oldMutation) Object.defineProperty(window, 'MutationObserver', oldMutation);
      else Reflect.deleteProperty(window, 'MutationObserver');
      vi.unstubAllGlobals();
    },
  };
}

it('synchronous dispose inside onSizeMatch during restart leaks no autoUpdate, root, or scroll observers', async () => {
  const tracked = trackHostObservers();
  const f = edgeFixture();
  try {
    const initial = f.connection(() => {});
    const { sizeMatch: _s, onSizeMatch: _o, ...ordinary } = initial;
    const lease = f.attach(ordinary);
    expect(tracked.docScrollCount()).toBe(1);
    expect(tracked.winResizeCount()).toBeGreaterThan(0);

    let disposedSynchronously = false;
    f.reference.width = 0;
    lease.update(
      f.connection(() => {
        disposedSynchronously = true;
        lease.dispose();
      })
    );

    expect(disposedSynchronously).toBe(true);
    expect(tracked.activeResizeCount()).toBe(0);
    expect(tracked.activeMutationCount()).toBe(0);
    expect(tracked.docScrollCount()).toBe(0);
    expect(tracked.winScrollCount()).toBe(0);
    expect(tracked.winResizeCount()).toBe(0);
    await flush();
  } finally {
    f.dispose();
    tracked.restore();
  }
});

it('synchronous lease.update inside onSizeMatch cleans up superseded autoUpdate without leaking inner observers', async () => {
  const tracked = trackHostObservers();
  const f = edgeFixture();
  const innerStatuses: unknown[] = [];
  try {
    const initial = f.connection(() => {});
    const { sizeMatch: _s, onSizeMatch: _o, ...ordinary } = initial;
    const lease = f.attach(ordinary);
    const baselineResize = tracked.activeResizeCount();
    const baselineWinResize = tracked.winResizeCount();
    const baselineWinScroll = tracked.winScrollCount();

    let reentered = false;
    f.reference.width = 0;
    lease.update(
      f.connection(() => {
        reentered = true;
        f.reference.width = 180;
        lease.update(f.connection((status) => innerStatuses.push(status)));
      })
    );

    expect(reentered).toBe(true);
    // Only the inner restart's observers should remain active (superseded outer stopAuto was called).
    expect(tracked.docScrollCount()).toBe(1);
    expect(tracked.winResizeCount()).toBe(baselineWinResize);
    expect(tracked.winScrollCount()).toBe(baselineWinScroll);
    expect(tracked.activeResizeCount()).toBe(baselineResize + 2);

    await flush();
    expect(innerStatuses.at(-1)).toEqual({ status: 'applied' });
    expect([f.row.offsetWidth, f.row.offsetHeight]).toEqual([180, 36]);

    lease.dispose();
    expect(tracked.activeResizeCount()).toBe(0);
    expect(tracked.activeMutationCount()).toBe(0);
    expect(tracked.docScrollCount()).toBe(0);
    expect(tracked.winScrollCount()).toBe(0);
    expect(tracked.winResizeCount()).toBe(0);
  } finally {
    f.dispose();
    tracked.restore();
  }
});
