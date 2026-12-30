import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AvailableLayoutFrame } from '@proto.ui/core';
import { acquireWebTranslation } from '../src/web/translation-composition';
import { createWebAvailableLayout } from '../src/web/available-layout-host';
import {
  createWebInputOriginAnchor,
  resolveWebInputOriginAnchor,
} from '../src/web/input-origin-anchor';

const zero = { px: 0, rootText: 0, ownBox: 0 };

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.style.removeProperty('font-size');
  vi.restoreAllMocks();
});

describe('module-positioning web transform lease cleanup', () => {
  it('restores baseline instead of writing spurious 0px 0px when the remaining translation owner never wrote', () => {
    for (const initial of ['', 'none']) {
      const el = document.createElement('div');
      if (initial) el.style.setProperty('translate', initial);
      document.body.append(el);

      const layout = acquireWebTranslation(el, 'layout');
      const motion = acquireWebTranslation(el, 'presentation');
      expect(layout.set([zero, { ...zero, ownBox: -1 }])).toBe(true);
      expect(el.style.getPropertyValue('translate')).toBe('0px -100%');

      layout.release();
      expect(el.style.getPropertyValue('translate')).toBe(initial);
      expect(motion.canWrite()).toBe(true);
      expect(motion.set([zero, { ...zero, px: 24 }])).toBe(true);
      expect(el.style.getPropertyValue('translate')).toBe('0px 24px');

      motion.release();
      expect(el.style.getPropertyValue('translate')).toBe(initial);
    }

    // Also verify releasing an idle owner never pollutes inline translate when neither owner wrote.
    const untouched = document.createElement('div');
    document.body.append(untouched);
    const l = acquireWebTranslation(untouched, 'layout');
    const p = acquireWebTranslation(untouched, 'presentation');
    l.release();
    expect(untouched.style.getPropertyValue('translate')).toBe('');
    expect(p.canWrite()).toBe(true);
    p.release();
  });

  it('preserves partial inline margin-* longhands (including !important) across available-layout apply and dispose', () => {
    document.documentElement.style.fontSize = '16px';
    const readyFrame: AvailableLayoutFrame = {
      status: 'ready',
      value: {
        edge: 'bottom',
        extent: 'fraction',
        fraction: 0.5,
        minimum: { unit: 'logical', value: 0 },
        maximum: { unit: 'available-minus-root-text', value: 6 },
        displacement: 0,
        settle: null,
      },
    };
    const rect = { x: 0, y: 0, width: 800, height: 600 };

    // 1. Plain partial inline margin-top
    const el1 = document.createElement('div');
    el1.style.marginTop = '12px';
    document.body.append(el1);
    const host1 = createWebAvailableLayout(el1);
    host1.apply(readyFrame, rect);
    expect(host1.getStatus()).toBe('ready');
    expect(el1.style.marginTop).toBe('0px');
    host1.dispose();
    expect(el1.style.marginTop).toBe('12px');
    expect(el1.style.marginRight).toBe('');
    expect(el1.style.marginBottom).toBe('');
    expect(el1.style.marginLeft).toBe('');

    // 2. Partial !important inline margin-top
    const el2 = document.createElement('div');
    el2.style.setProperty('margin-top', '12px', 'important');
    document.body.append(el2);
    const host2 = createWebAvailableLayout(el2);
    host2.apply(readyFrame, rect);
    expect(host2.getStatus()).toBe('ready');
    host2.dispose();
    expect(el2.style.getPropertyValue('margin-top')).toBe('12px');
    expect(el2.style.getPropertyPriority('margin-top')).toBe('important');
    expect(el2.style.getPropertyValue('margin-right')).toBe('');
  });

  it('isolates listener throws, respects mid-dispose unsubscribes, tracks duplicate callbacks, and ignores post-dispose subscribers on InputOriginAnchor', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const { anchor, dispose } = createWebInputOriginAnchor(el, { x: 10, y: 20 });
    const ref = resolveWebInputOriginAnchor(anchor)!;
    expect(ref).not.toBeNull();

    const called: string[] = [];
    let off2!: () => void;
    ref.subscribeInvalidation(() => {
      called.push('first');
      off2();
      throw 0; // falsy error must still be preserved while later listeners run
    });
    off2 = ref.subscribeInvalidation(() => {
      called.push('second-unsubscribed');
    });
    const dup = vi.fn(() => called.push('dup'));
    const offDup1 = ref.subscribeInvalidation(dup);
    ref.subscribeInvalidation(dup);
    offDup1(); // removing first duplicate must keep second registration alive

    let caught: unknown;
    let threw = false;
    try {
      dispose();
    } catch (error) {
      threw = true;
      caught = error;
    }
    expect(threw).toBe(true);
    expect(caught).toBe(0);
    expect(called).toEqual(['first', 'dup']);
    expect(dup).toHaveBeenCalledTimes(1);

    // Post-dispose subscription returns inert cleanup without retaining callback.
    const late = vi.fn();
    const offLate = ref.subscribeInvalidation(late);
    offLate();
    expect(late).not.toHaveBeenCalled();
  });
});
