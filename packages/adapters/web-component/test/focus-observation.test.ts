import { afterEach, expect, it, vi } from 'vitest';
import { observeWebComponentPendingFocus } from '../src/runtime/focus-observation';

const cleanups: Array<() => void> = [];
afterEach(() =>
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => cleanup())
);

function fixture(shadow = false) {
  const host = document.createElement('div');
  host.tabIndex = 0;
  const carrier = shadow ? document.createElement('input') : host;
  if (shadow) host.attachShadow({ mode: 'open' }).append(carrier);
  document.body.append(host);
  let target: HTMLElement | null = carrier;
  let observing = false;
  let ready = false;
  const report = vi.fn();
  const observer = observeWebComponentPendingFocus({
    host,
    getTarget: () => target,
    isObserving: () => observing,
    isReady: () => ready,
    report,
  });
  cleanups.push(() => {
    observer.dispose();
    host.remove();
  });
  return {
    host,
    carrier,
    observer,
    report,
    setTarget: (next: HTMLElement | null) => (target = next),
    startObserving: () => (observing = true),
    ready: () => {
      observing = true;
      ready = true;
      observer.sample();
    },
  };
}

it.each([false, true])(
  'samples only missed physical focus once when ready (shadow=%s)',
  (shadow) => {
    const f = fixture(shadow);
    const publicFocus = vi.fn();
    f.carrier.addEventListener('focus', publicFocus);
    f.carrier.focus();
    f.observer.sample();
    expect(f.report).not.toHaveBeenCalled();
    f.ready();
    expect(f.report.mock.calls).toEqual([[f.carrier]]);
    f.observer.sample();
    f.carrier.focus();
    expect(f.report).toHaveBeenCalledTimes(1);
    expect(publicFocus).toHaveBeenCalledTimes(1);
  }
);

it('does not replay focus already delivered through live ingress', () => {
  const f = fixture();
  f.startObserving();
  f.carrier.focus();
  f.ready();
  expect(f.report).not.toHaveBeenCalled();
});

it.each(['blur', 'replacement', 'disconnect', 'dispose'] as const)(
  'does not grant a stale pending observation after %s',
  (change) => {
    const f = fixture();
    f.carrier.focus();
    if (change === 'blur') f.carrier.blur();
    if (change === 'replacement') f.setTarget(document.createElement('button'));
    if (change === 'disconnect') f.host.remove();
    if (change === 'dispose') f.observer.dispose();
    f.ready();
    expect(f.report).not.toHaveBeenCalled();
  }
);

it('does not treat a retargeted shadow host as the exact active carrier', () => {
  const f = fixture();
  const child = document.createElement('input');
  f.host.attachShadow({ mode: 'open' }).append(child);
  child.focus();
  expect(document.activeElement).toBe(f.host);
  // Even an apparent host focus notification cannot prove exact ownership.
  f.host.dispatchEvent(new FocusEvent('focus'));
  f.ready();
  expect(f.report).not.toHaveBeenCalled();
});

it('does not acquire descendant focus or fabricate an observation from activity alone', () => {
  const f = fixture();
  const child = document.createElement('input');
  f.host.append(child);
  child.focus();
  f.setTarget(child);
  f.ready();
  expect(f.report).not.toHaveBeenCalled();
});

it('retires a pending sample before a reentrant readiness notification', () => {
  const f = fixture();
  f.carrier.focus();
  f.report.mockImplementation(() => f.observer.sample());
  f.ready();
  expect(f.report).toHaveBeenCalledTimes(1);
});
