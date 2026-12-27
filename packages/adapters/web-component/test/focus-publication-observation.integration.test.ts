import { expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asFocusable } from '@proto.ui/hooks';
import { asButton } from '../../../prototypes/base/src/button';
import { AdaptToWebComponent } from '../src';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

it('observes a retained parent request before the reconnected carrier event ingress is ready', async () => {
  const rootSurface = {
    resolution: { kind: 'host' },
    layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
  } as const;
  const Outer = AdaptToWebComponent(
    definePrototype({
      name: 'wc-focus-observation-publication-outer',
      rootSurface,
      setup(def) {
        asButton();
        const focus = asFocusable();
        def.expose.method('request', () => focus.focus());
        return (r) => r.slot();
      },
    })
  );
  const hostObservations: Event[] = [];
  const Inner = AdaptToWebComponent(
    definePrototype({
      name: 'wc-focus-observation-publication-inner',
      rootSurface,
      setup(def) {
        asButton();
        def.event.on('host:focus', (_run, event) => hostObservations.push(event as Event));
        return () => null;
      },
    })
  );
  const outer = new Outer();
  const inner = new Inner();
  outer.append(inner);
  document.body.append(outer);
  await flush();
  const nativeFocus = vi.fn(() => expect(hostObservations).toHaveLength(0));
  inner.addEventListener('focus', nativeFocus);
  const reject = vi.spyOn(outer, 'focus').mockImplementation(() => {});
  const rejectInner = vi.spyOn(inner, 'focus').mockImplementation(() => {});
  try {
    (outer.getExposes().request as () => void)();
    inner.remove();
    await flush();
    rejectInner.mockRestore();
    outer.append(inner);
    await flush();
    expect(nativeFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(inner);
    expect((inner.getExposes().focused as { get(): boolean }).get()).toBe(true);
    expect(hostObservations).toHaveLength(1);
    expect(hostObservations[0].target).toBe(inner);
    expect(hostObservations[0].type).toBe('focus');
    (inner.getExposes().focusSelf as () => void)();
    expect(nativeFocus).toHaveBeenCalledTimes(1);
    expect(hostObservations).toHaveLength(1);
    inner.blur();
    expect((inner.getExposes().focused as { get(): boolean }).get()).toBe(false);
  } finally {
    rejectInner.mockRestore();
    reject.mockRestore();
    outer.remove();
    await flush();
  }
});
