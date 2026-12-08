import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as select from '../src/select';
import * as field from '../src/field';
import * as toast from '../src/toast';
import * as slider from '../src/slider';
import * as toggleGroup from '../src/toggle-group';
import * as numberField from '../src/number-field';

const prototypes = [
  select.selectRoot,
  select.selectTrigger,
  field.fieldSelectTrigger,
  select.selectContent,
  select.selectItem,
  field.fieldRoot,
  toast.toastViewport,
  toast.toastRoot,
  toast.toastAction,
  toast.toastClose,
  slider.sliderRoot,
  slider.sliderTrack,
  slider.sliderThumb,
  slider.sliderFieldThumb,
  toggleGroup.toggleGroupRoot,
  toggleGroup.toggleGroupItem,
  numberField.numberFieldRoot,
  numberField.numberFieldInput,
  numberField.numberFieldLabel,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of prototypes) {
  AdaptToWebComponent(proto as any, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(proto.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(proto.name, count);
      },
    },
  });
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

const exposes = (el: HTMLElement) => (el as any).getExposes();

function track<T extends HTMLElement>(el: T): T {
  owned.add(el);
  return el;
}

afterEach(async () => {
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

describe('Wave 9G: Select, Toast, Slider, ToggleGroup, and NumberField retirement & scrub regressions', () => {
  it('Select item and FieldSelectTrigger tolerate detach during select, prop updates, and blur', async () => {
    const errors: unknown[] = [];
    const onError = (ev: ErrorEvent) => {
      errors.push(ev.error);
      ev.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      const fRoot = track(document.createElement(field.fieldRoot.name));
      const root = track(document.createElement(select.selectRoot.name));
      const trigger = track(document.createElement(field.fieldSelectTrigger.name));
      const content = track(document.createElement(select.selectContent.name));
      const itemA = track(document.createElement(select.selectItem.name));
      const itemB = track(document.createElement(select.selectItem.name));

      setElementProps(root, { defaultOpen: true });
      setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
      setElementProps(itemA, { value: 'a', textValue: 'Alpha' });
      setElementProps(itemB, { value: 'b', textValue: 'Beta' });
      itemA.textContent = 'Alpha';
      itemB.textContent = 'Beta';

      let selected = 0;
      itemA.addEventListener('select', () => {
        selected++;
        itemA.remove();
      });

      content.append(itemA, itemB);
      root.append(trigger, content);
      fRoot.append(root);
      document.body.append(fRoot);
      await flush();

      // Clicking itemA detaches it during 'select'; requestSelectOpen must catch ANATOMY_CLAIM_INVALID.
      expect(() => itemA.click()).not.toThrow();
      expect(selected).toBe(1);

      // Detach itemB synchronously before disposal and update props (triggers notifySelectItemSnapshotChanged).
      itemB.remove();
      expect(() =>
        setElementProps(itemB, { value: 'b2', textValue: 'Beta 2', disabled: true })
      ).not.toThrow();

      // Focus FieldSelectTrigger, detach synchronously before disposal, then blur / press keys / click.
      trigger.focus();
      await flush();
      trigger.remove();
      expect(() => trigger.blur()).not.toThrow();
      expect(() => setElementProps(trigger, { disabled: true })).not.toThrow();
      expect(() => setElementProps(trigger, { disabled: false })).not.toThrow();
      expect(() => trigger.click()).not.toThrow();
      expect(() =>
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      ).not.toThrow();
      expect(() =>
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      ).not.toThrow();

      await flush();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('ToastAction and ToastClose tolerate detach during action press and focus blur', async () => {
    const errors: unknown[] = [];
    const onError = (ev: ErrorEvent) => {
      errors.push(ev.error);
      ev.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      const viewport = track(document.createElement(toast.toastViewport.name));
      const root = track(document.createElement(toast.toastRoot.name));
      const action = track(document.createElement(toast.toastAction.name));
      const close = track(document.createElement(toast.toastClose.name));
      setElementProps(root, { defaultOpen: true, duration: 0 });
      action.textContent = 'Undo';
      close.textContent = 'Dismiss';
      let actionCount = 0;
      action.addEventListener('action', () => {
        actionCount++;
        // Detach action (or root) synchronously inside 'action' handler before dismissToast runs.
        action.remove();
      });
      root.append(action, close);
      viewport.append(root);
      document.body.append(viewport);
      await flush();

      expect(() => action.click()).not.toThrow();
      expect(actionCount).toBe(1);

      // Focus close, detach synchronously before disposal, then blur (triggers notifyFocus).
      close.focus();
      await flush();
      close.remove();
      expect(() => close.blur()).not.toThrow();
      expect(() => close.click()).not.toThrow();

      await flush();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('Slider thumb/field-thumb and ToggleGroup items tolerate root/part detach mid-interaction', async () => {
    const errors: unknown[] = [];
    const onError = (ev: ErrorEvent) => {
      errors.push(ev.error);
      ev.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      // Slider: valueChange listener synchronously removes thumb during keyboard ArrowRight before commitValue.
      const fRoot = track(document.createElement(field.fieldRoot.name));
      const sRoot = track(document.createElement(slider.sliderRoot.name));
      const trackEl = track(document.createElement(slider.sliderTrack.name));
      const thumb = track(document.createElement(slider.sliderFieldThumb.name));
      setElementProps(sRoot, { defaultValue: 50, min: 0, max: 100, step: 5 });
      trackEl.append(thumb);
      sRoot.append(trackEl);
      fRoot.append(sRoot);

      let valueChanges = 0;
      sRoot.addEventListener('valueChange', () => {
        valueChanges++;
        thumb.remove();
      });

      const tgRoot = track(document.createElement(toggleGroup.toggleGroupRoot.name));
      const tgItem = track(document.createElement(toggleGroup.toggleGroupItem.name));
      setElementProps(tgItem, { value: 'bold' });
      tgItem.textContent = 'Bold';
      tgRoot.append(tgItem);

      document.body.append(fRoot, tgRoot);
      await flush();

      // Focus thumb, press ArrowRight -> requestValue emits valueChange -> removes thumb -> commitValue & blur must not throw.
      thumb.focus();
      await flush();
      expect(() =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      ).not.toThrow();
      expect(() => thumb.blur()).not.toThrow();
      expect(valueChanges).toBe(1);

      // ToggleGroupItem detached synchronously before disposal: focus / click must not throw ANATOMY_CLAIM_INVALID.
      tgItem.focus();
      await flush();
      tgItem.remove();
      expect(() => tgItem.blur()).not.toThrow();
      expect(() => tgItem.click()).not.toThrow();

      await flush();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('NumberFieldLabel ignores rejected beginScrub (preserving active scrub) and tolerates detach during endScrub', async () => {
    const root = track(document.createElement(numberField.numberFieldRoot.name));
    const label = track(document.createElement(numberField.numberFieldLabel.name));
    const input = track(document.createElement(numberField.numberFieldInput.name));
    setElementProps(root, { defaultValue: 10, step: 1, scrub: true });
    label.textContent = 'Amount';
    root.append(label, input);
    document.body.append(root);
    await flush();

    // Mock label geometry so AxisInput can compute horizontal deltas.
    label.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 100,
        height: 20,
        right: 100,
        bottom: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const sendPointer = (type: string, x: number, pointerId: number) =>
      label.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          isPrimary: true,
          pointerType: 'mouse',
          pointerId,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: x,
          clientY: 10,
        })
      );

    // 1. Start a programmatic scrub so Label's beginScrub() returns false.
    expect(exposes(root).beginScrub()).toBe(true);
    expect(exposes(root).dragging.get()).toBe(true);

    sendPointer('pointerdown', 10, 1);
    sendPointer('pointermove', 60, 1);
    sendPointer('pointerup', 60, 1);
    await flush();

    // Regression: rejected beginScrub must NOT let pointermove/pointerup call scrubBy/endScrub
    // and terminate the existing active scrub session.
    expect(exposes(root).dragging.get()).toBe(true);
    expect(exposes(root).getValue()).toBe(10);

    // End the programmatic scrub cleanly.
    exposes(root).endScrub();
    expect(exposes(root).dragging.get()).toBe(false);

    // 2. Now drag Label where valueChange removes Label during pointerup before endScrub runs — must not throw ANATOMY_CLAIM_INVALID.
    let changed = 0;
    root.addEventListener('valueChange', () => {
      changed++;
      label.remove();
    });

    sendPointer('pointerdown', 10, 2);
    expect(exposes(root).dragging.get()).toBe(true);
    expect(() => sendPointer('pointerup', 60, 2)).not.toThrow();
    await flush();
    expect(changed).toBeGreaterThanOrEqual(1);
  });
});
