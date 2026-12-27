import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { createRuntimeSession } from '@proto.ui/runtime';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import {
  asMessageScrollerReading,
  messageScrollerJump,
  messageScrollerRoot,
  messageScrollerViewport,
} from '../src/message-scroller';
import { fieldsetDescription, fieldsetLegend, fieldsetRoot } from '../src/fieldset';
import { datePickerRoot, datePickerValue } from '../src/date-picker';

for (const proto of [
  messageScrollerRoot,
  messageScrollerViewport,
  messageScrollerJump,
  fieldsetRoot,
  fieldsetLegend,
  fieldsetDescription,
  datePickerRoot,
  datePickerValue,
]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Message scroller, scroll area, fieldset, and date picker state', () => {
  it('asMessageScrollerReading clears restoredSelection on unmount/remount and resumeReading', async () => {
    let api: any;
    const proto = definePrototype({
      name: 'wave6-reading-epoch-test',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asMessageScrollerReading();
      },
    });
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        task();
      },
      onRuntimeReady(wiring) {
        wiring.attach('expose-state', [[EXPOSES_RECORD_SINK_CAP, (next: unknown) => (api = next)]]);
      },
    });
    const call = <T>(fn: () => T): T => {
      let out!: T;
      session.invokeInCallbackScope(() => {
        out = fn();
      });
      return out;
    };
    const selectionRecord = {
      key: 'm1',
      start: 0,
      end: 4,
      prefixHash: 'abcd',
    };
    const selectionFacts = (epoch: number) => ({
      epoch,
      currentKey: 'm1',
      textLength: 10,
      prefixMatches: true,
      selectionAvailable: true,
      collapsed: true,
      endpointsAvailable: true,
      record: selectionRecord,
    });
    const saved = { key: 'm1', offset: 12, edge: 'start' as const };
    try {
      await session.mount();
      call(() => api.beginReading(false, saved));
      const epoch1 = api.getReadingEpoch();
      const ticket1 = call(() => api.planSelectionRestore(selectionFacts(epoch1)));
      expect(ticket1).toBeGreaterThanOrEqual(0);
      call(() => api.commitSelectionRestore(ticket1));

      // Remount destroys the old DOM range; restoredSelection must reset so epoch2 can restore it.
      await session.unmount();
      await session.mount();
      const epoch2 = api.getReadingEpoch();
      const ticket2 = call(() => api.planSelectionRestore(selectionFacts(epoch2)));
      expect(ticket2).toBeGreaterThanOrEqual(0);
      call(() => api.commitSelectionRestore(ticket2));

      // After resumeReading, manually selecting the same range again must enter 'interacting'.
      call(() => api.resumeReading());
      expect(api.readingMode.get()).toBe('following');
      call(() =>
        api.readingInput(
          { kind: 'selection', active: true, inside: true, selection: selectionRecord },
          null
        )
      );
      expect(api.readingMode.get()).toBe('interacting');
    } finally {
      await session.dispose();
    }
  });

  it('messageScrollerJump handles detachment during click and syncs state on reparenting', async () => {
    const rootA = document.createElement('base-message-scroller-root') as any;
    const vpA = document.createElement('base-message-scroller-viewport') as any;
    const jump = document.createElement('base-message-scroller-jump') as any;
    const rootB = document.createElement('base-message-scroller-root') as any;
    const vpB = document.createElement('base-message-scroller-viewport') as any;
    const outside = document.createElement('div');

    setElementProps(rootA, { newContentCount: 5 });
    setElementProps(rootB, { newContentCount: 1 });
    rootA.append(vpA, jump);
    rootB.append(vpB);
    document.body.append(rootA, rootB, outside);
    await flush();

    expect(jump.getExposes().newContentCount.get()).toBe(5);

    // Reparenting jump to rootB updates its synced count.
    rootB.append(jump);
    await flush();
    expect(jump.getExposes().newContentCount.get()).toBe(1);

    // Detaching jump outside any MessageScrollerRoot inside its click handler must not throw ANATOMY_CLAIM_INVALID.
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    jump.addEventListener('click', () => {
      outside.append(jump);
    });
    try {
      expect(() => {
        jump.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
        jump.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
        jump.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true }));
      }).not.toThrow();
      await flush();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('single-axis vertical viewport does not set tabindex=0 on horizontal-only overflow', async () => {
    const root = document.createElement('base-message-scroller-root') as any;
    const vp = document.createElement('base-message-scroller-viewport') as any;
    root.append(vp);
    document.body.appendChild(root);
    await flush();

    Object.defineProperty(vp, 'clientWidth', { value: 100, configurable: true });
    Object.defineProperty(vp, 'scrollWidth', { value: 300, configurable: true });
    Object.defineProperty(vp, 'clientHeight', { value: 100, configurable: true });
    Object.defineProperty(vp, 'scrollHeight', { value: 100, configurable: true });
    vp.dispatchEvent(new Event('scroll'));
    await flush();

    expect(vp.getExposes().scrollAxes.get()).toBe('vertical');
    expect(vp.getAttribute('tabindex')).toBe('-1');

    // Vertical overflow makes it scrollable along its active axis -> tabindex="0".
    Object.defineProperty(vp, 'scrollHeight', { value: 300, configurable: true });
    vp.dispatchEvent(new Event('scroll'));
    await flush();
    expect(vp.getAttribute('tabindex')).toBe('0');
  });

  it('reparenting fieldsetLegend, fieldsetDescription, and datePickerValue updates synced state from the new Root', async () => {
    // Fieldset parts
    const fsDisabled = document.createElement('base-fieldset-root') as any;
    const fsEnabled = document.createElement('base-fieldset-root') as any;
    setElementProps(fsDisabled, { disabled: true });
    setElementProps(fsEnabled, { disabled: false });
    const legend = document.createElement('base-fieldset-legend') as any;
    const desc = document.createElement('base-fieldset-description') as any;
    fsDisabled.append(legend, desc);
    document.body.append(fsDisabled, fsEnabled);
    await flush();

    expect(legend.getExposes().disabled.get()).toBe(true);
    expect(desc.getExposes().disabled.get()).toBe(true);

    fsEnabled.append(legend, desc);
    await flush();
    expect(legend.getExposes().disabled.get()).toBe(false);
    expect(desc.getExposes().disabled.get()).toBe(false);

    // DatePickerValue
    const dpA = document.createElement('base-date-picker-root') as any;
    const dpB = document.createElement('base-date-picker-root') as any;
    setElementProps(dpA, { value: '2026-10-01' });
    setElementProps(dpB, { value: '2026-10-05' });
    const val = document.createElement('base-date-picker-value') as any;
    dpA.append(val);
    document.body.append(dpA, dpB);
    await flush();

    expect(val.getExposes().displayValue.get()).toBe('2026-10-01');
    expect(val.textContent).toBe('2026-10-01');

    dpB.append(val);
    await flush();
    expect(val.getExposes().displayValue.get()).toBe('2026-10-05');
    expect(val.textContent).toBe('2026-10-05');
  });
});
