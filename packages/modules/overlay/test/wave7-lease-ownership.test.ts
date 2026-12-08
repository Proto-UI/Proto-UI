import { afterEach, describe, expect, it } from 'vitest';
import { createZIndexOverlayLayerScheduler } from '../src/web/z-index-layer-scheduler';
import { joinEscapeScope, ownsEscapeSample } from '../src/escape-coordinator';

afterEach(() => {
  document.body.replaceChildren();
});

describe('module-overlay wave-7 lease ownership regressions', () => {
  it('does not clobber newer overlay or external z-index values when an older lease releases', () => {
    const scheduler = createZIndexOverlayLayerScheduler({ baseZIndex: 10000, step: 1 });
    const req = { role: 'overlay' as const, offset: 0, modal: false, portal: false };

    // 1. External author override (including !important) survives lease release
    const el1 = document.createElement('div');
    document.body.append(el1);
    const off1 = scheduler.attach(el1, req);
    expect(el1.style.getPropertyValue('z-index')).toBe('10000');

    el1.style.setProperty('z-index', '999', 'important');
    off1();
    expect(el1.style.getPropertyValue('z-index')).toBe('999');
    expect(el1.style.getPropertyPriority('z-index')).toBe('important');

    // Releasing off1 again after value happens to return to '10000' must stay inert.
    el1.style.setProperty('z-index', '10000');
    off1();
    expect(el1.style.getPropertyValue('z-index')).toBe('10000');

    // 2. Successor lease on same target is not clobbered by older lease cleanup
    const el2 = document.createElement('div');
    document.body.append(el2);
    const first = scheduler.attach(el2, req);
    const second = scheduler.attach(el2, req);
    expect(el2.style.getPropertyValue('z-index')).toBe('10002');
    first();
    expect(el2.style.getPropertyValue('z-index')).toBe('10002');
    second();
    expect(el2.style.getPropertyValue('z-index')).toBe('10001');

    // 3. Normal baseline restore preserves original inline value & priority
    const el3 = document.createElement('div');
    el3.style.setProperty('z-index', '50', 'important');
    document.body.append(el3);
    const off3 = scheduler.attach(el3, req);
    expect(el3.style.getPropertyValue('z-index')).toBe('10003');
    expect(el3.style.getPropertyPriority('z-index')).toBe('important');
    off3();
    expect(el3.style.getPropertyValue('z-index')).toBe('50');
    expect(el3.style.getPropertyPriority('z-index')).toBe('important');
  });

  it('prevents stale leave() from evicting a re-joined escape lease and promotes re-joined owners to topmost', () => {
    const scope = {};
    const ownerA = {};
    const ownerB = {};

    // 1. Stale leave1 called after re-open must not evict leave2
    const leave1 = joinEscapeScope(scope, ownerA);
    leave1();
    const leave2 = joinEscapeScope(scope, ownerA);
    leave1();
    expect(ownsEscapeSample(scope, {}, ownerA)).toBe(true);

    // 2. Overlapping re-join: stale leave2 must not evict leave3
    const leave3 = joinEscapeScope(scope, ownerA);
    leave2();
    expect(ownsEscapeSample(scope, {}, ownerA)).toBe(true);

    // 3. Re-joining an existing owner promotes it above ownerB
    const leaveB = joinEscapeScope(scope, ownerB);
    expect(ownsEscapeSample(scope, {}, ownerB)).toBe(true);

    const leaveAPromoted = joinEscapeScope(scope, ownerA);
    const sample = {};
    expect(ownsEscapeSample(scope, sample, ownerB)).toBe(false);
    expect(ownsEscapeSample(scope, sample, ownerA)).toBe(true);

    leave3();
    expect(ownsEscapeSample(scope, {}, ownerA)).toBe(true);

    leaveAPromoted();
    expect(ownsEscapeSample(scope, {}, ownerB)).toBe(true);
    leaveB();
    expect(ownsEscapeSample(scope, {}, ownerB)).toBe(false);
  });
});
