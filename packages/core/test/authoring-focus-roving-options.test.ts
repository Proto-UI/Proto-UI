import { describe, expect, it, vi } from 'vitest';
import { createHandle, isCoreHandle } from '../src/handle';
import { createFocusRoving } from '../src/authoring-view-handles';

function setup(initial = 'horizontal') {
  const roving = {
    configure: vi.fn(),
    setOrientation: vi.fn(),
    setLoop: vi.fn(),
    setSelectOnFocus: vi.fn(),
    focusFirst: vi.fn(),
    focusLast: vi.fn(),
    focusNext: vi.fn(),
    focusPrev: vi.fn(),
    focusSelected: vi.fn(),
  };
  const syncs: Array<{ compute: (read: never) => unknown; apply: (value: unknown) => void }> = [];
  const values = new Map<unknown, unknown>();
  const host = {
    roving,
    isCoreHandle,
    addSync: (compute: (read: never) => unknown, apply: (value: unknown) => void) => {
      syncs.push({ compute, apply });
    },
    resolveInput: (read: { get(handle: unknown): unknown }, input: unknown) =>
      typeof input === 'string' ? input : read.get(input),
  } as never;
  const read = {
    get: (handle: unknown) =>
      values.get(handle) ?? (handle as { get?: () => unknown }).get?.() ?? initial,
  } as never;
  return { roving, syncs, host, read, values };
}

describe('focusRoving option validation', () => {
  it('validates setup options and rejects unknown or out-of-domain values', () => {
    const { host } = setup();
    expect(() => createFocusRoving({ bogus: true } as never, host)).toThrow(/unknown option bogus/);
    expect(() => createFocusRoving({ navigation: 'pointer' } as never, host)).toThrow(
      /navigation must be one of/
    );
    expect(() => createFocusRoving({ entry: 'last' } as never, host)).toThrow(
      /entry must be one of/
    );
    expect(() => createFocusRoving({ orientation: 'diagonal' } as never, host)).toThrow(
      /orientation must be one of/
    );
    expect(() => createFocusRoving({ loop: 'yes' } as never, host)).toThrow(
      /loop must be a boolean or read handle/
    );
    expect(() => createFocusRoving({ selectOnFocus: 1 } as never, host)).toThrow(
      /selectOnFocus must be a boolean or read handle/
    );
    expect(() => createFocusRoving(null as never, host)).toThrow(/requires options/);
    expect(() => createFocusRoving([] as never, host)).toThrow(/requires options/);
  });

  it('passes only static fields at setup and validates dynamic orientation values', () => {
    const orientation = createHandle({ get: () => 'horizontal' }) as never;
    const loop = createHandle({ get: () => false }) as never;
    const { host, roving, syncs, read } = setup();
    createFocusRoving(
      { navigation: 'arrow', orientation, loop, entry: 'active', selectOnFocus: true },
      host
    );
    expect(roving.configure).toHaveBeenCalledWith({
      navigation: 'arrow',
      entry: 'active',
      selectOnFocus: true,
    });
    expect(syncs).toHaveLength(2);
    expect(syncs[0]!.compute(read)).toBe('horizontal');
    expect(() => syncs[0]!.apply('diagonal')).toThrow(/orientation must be one of/);
    expect(() => syncs[0]!.apply('vertical')).not.toThrow();
    expect(roving.setOrientation).toHaveBeenCalledWith('vertical');
    expect(syncs[1]!.compute(read)).toBe(false);
    syncs[1]!.apply(true);
    expect(roving.setLoop).toHaveBeenCalledWith(true);
  });

  it('validates configure options and wires handle-valued updates', () => {
    const { host, roving, syncs, read } = setup();
    const focusRoving = createFocusRoving({ navigation: 'arrow', entry: 'first' }, host);
    expect(() => focusRoving.configure({ navigation: 'pointer' } as never)).toThrow(
      /navigation must be one of/
    );
    expect(() => focusRoving.configure({ bogus: true } as never)).toThrow(/unknown option bogus/);
    const orientation = createHandle({ get: () => 'vertical' }) as never;
    focusRoving.configure({ orientation, selectOnFocus: false });
    expect(roving.configure).toHaveBeenCalledWith({ selectOnFocus: false });
    expect(syncs).toHaveLength(1);
    expect(syncs[0]!.compute(read)).toBe('vertical');
    syncs[0]!.apply('horizontal');
    expect(roving.setOrientation).toHaveBeenCalledWith('horizontal');
  });

  it('updates handle-valued selectOnFocus through the callback-safe setter', () => {
    const selectOnFocus = createHandle({ get: () => false }) as never;
    const { host, roving, syncs, read } = setup();
    createFocusRoving({ selectOnFocus }, host);
    expect(roving.configure).toHaveBeenCalledWith({});
    expect(syncs).toHaveLength(1);
    expect(syncs[0]!.compute(read)).toBe(false);
    syncs[0]!.apply(true);
    expect(roving.setSelectOnFocus).toHaveBeenCalledWith(true);
    expect(roving.configure).toHaveBeenCalledTimes(1);

    const focusRoving = createFocusRoving({}, host);
    const next = createHandle({ get: () => true }) as never;
    focusRoving.configure({ selectOnFocus: next });
    expect(syncs).toHaveLength(2);
    expect(syncs[1]!.compute(read)).toBe(true);
    syncs[1]!.apply(false);
    expect(roving.setSelectOnFocus).toHaveBeenLastCalledWith(false);
    expect(roving.configure).toHaveBeenCalledTimes(3);
  });
});
