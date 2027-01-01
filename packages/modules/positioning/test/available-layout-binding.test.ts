import { expect, it, vi } from 'vitest';
import { CapsVault, SYS_CAP, type SystemCaps } from '@proto.ui/module-base';
import type { AvailableLayoutValues } from '@proto.ui/core';
import { readAvailableLayout } from '../src/available-layout';
import { PositioningModuleImpl } from '../src/impl';
import { AVAILABLE_SPACE_HOST_CAP } from '../src/caps';

const system = { ensureSetup() {}, isDisposed: () => false } as unknown as SystemCaps;
const panel = (patch: Partial<AvailableLayoutValues> = {}) =>
  readAvailableLayout({ edge: 'bottom', extent: 'intrinsic', ...patch });
const target = {};

function fixture(host: { supportsLayout?: boolean; updates?: boolean } = {}) {
  const caps = new CapsVault();
  caps.attachBase([[SYS_CAP, system]]);
  const updateLayout = vi.fn();
  const dispose = vi.fn();
  const attach = vi.fn((_request: unknown) => ({
    ...(host.updates === false ? {} : { updateLayout }),
    requestUpdate() {},
    dispose,
  }));
  const provide = () =>
    caps.attach([
      [AVAILABLE_SPACE_HOST_CAP, { supportsLayout: host.supportsLayout ?? true, attach }],
    ]);
  provide();
  const impl = new PositioningModuleImpl(caps);
  const connect = () => impl.availableHandle.connect({ target, boundary: 'root-content' });
  return { caps, impl, connect, provide, attach, updateLayout, dispose };
}

it('gives the defaults of a layout and refuses values that are not possible', () => {
  expect(panel()).toEqual({
    status: 'ready',
    value: {
      edge: 'bottom',
      extent: 'intrinsic',
      fraction: 1,
      minimum: { unit: 'logical', value: 0 },
      maximum: { unit: 'available', value: 1 },
      displacement: 0,
      inset: null,
      settle: null,
    },
  });
  expect(panel({ fraction: Infinity })).toEqual({ status: 'invalid' });
  expect(panel({ displacement: NaN })).toEqual({ status: 'invalid' });
  expect(panel({ settle: { when: true, response: 0, damping: 1 } })).toEqual({ status: 'invalid' });
});

it('gives the last layout to the host when it connects and each later one to its lease', () => {
  const f = fixture();
  f.impl.availableHandle.setLayout!(panel());
  f.impl.availableHandle.setLayout!(panel({ displacement: 0.5 }));
  f.connect();
  expect(f.attach.mock.calls[0]?.[0]).toMatchObject({
    layout: { status: 'ready', value: { displacement: 0.5 } },
  });
  f.impl.availableHandle.setLayout!(panel({ fraction: NaN }));
  expect(f.updateLayout).toHaveBeenLastCalledWith({ status: 'invalid' });
  f.impl.dispose();
  expect(f.dispose).toHaveBeenCalledTimes(1);
  f.impl.availableHandle.setLayout!(panel());
  expect(f.updateLayout).toHaveBeenCalledTimes(1);
});

it('gives the layout again when the host comes back', () => {
  const f = fixture();
  f.impl.availableHandle.setLayout!(panel());
  f.connect();
  f.caps.resetAttached();
  expect(f.dispose).toHaveBeenCalledTimes(1);
  f.impl.availableHandle.setLayout!(panel({ displacement: 1 }));
  expect(f.updateLayout).not.toHaveBeenCalled();
  f.provide();
  expect(f.attach).toHaveBeenLastCalledWith(
    expect.objectContaining({
      layout: { status: 'ready', value: expect.objectContaining({ displacement: 1 }) },
    })
  );
  f.impl.dispose();
});

it('refuses a layout that the host or its lease does not support', () => {
  const host = fixture({ supportsLayout: false });
  host.impl.availableHandle.setLayout!(panel());
  expect(host.connect).toThrow(/Host does not support/);
  expect(host.attach).not.toHaveBeenCalled();
  const lease = fixture({ updates: false });
  lease.impl.availableHandle.setLayout!(panel());
  expect(lease.connect).toThrow(/lease does not support/);
  expect(lease.dispose).toHaveBeenCalledTimes(1);
});
