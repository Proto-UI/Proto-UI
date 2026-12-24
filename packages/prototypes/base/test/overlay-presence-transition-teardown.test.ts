import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createTransitionMachine } from '../src/transition/machine';
import type { TransitionState } from '../src/transition/types';
import { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem } from '../src/dropdown';
import {
  contextMenuRoot,
  contextMenuTrigger,
  contextMenuContent,
  contextMenuItem,
} from '../src/context-menu';
import { tooltipRoot, tooltipTrigger, tooltipContent } from '../src/tooltip';
import {
  comboboxRoot,
  comboboxInput,
  comboboxChips,
  comboboxChip,
  comboboxContent,
  comboboxItem,
} from '../src/combobox';
import { formRoot, formField, formSubmit } from '../src/form';
import { fieldControl } from '../src/field';
import { selectRoot, selectTrigger, selectValue, selectContent, selectItem } from '../src/select';

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  vi.useRealTimers();
  await flush();
});

describe('Base overlay presence and transition teardown', () => {
  it('createTransitionMachine.initialize(true, false) settles to entered without playing enter animation on synchronous mount', () => {
    let state: TransitionState = 'closed';
    const events: string[] = [];
    let machine!: ReturnType<typeof createTransitionMachine>;
    machine = createTransitionMachine({
      getState: () => state,
      setState: (next) => {
        state = next;
      },
      setViewPresent: (present) => {
        if (present) machine.mounted();
      },
      getInterrupt: () => 'reverse',
      getDuration: () => 150,
      schedule: () => ({ cancel() {} }),
      emit: (name) => events.push(name),
    });

    machine.initialize(true, false);
    expect(state).toBe('entered');
    expect(events).toEqual([]);
  });

  it('Escape dismissal reaches Root even when zero-duration Presence synchronously detaches view on Dropdown, ContextMenu, and Tooltip', async () => {
    // 1. Dropdown Escape dismissal
    const DRoot = AdaptToWebComponent(dropdownRoot, { registerAs: 'w4-dd-root' });
    const DTrigger = AdaptToWebComponent(dropdownTrigger, { registerAs: 'w4-dd-trigger' });
    const DContent = AdaptToWebComponent(dropdownContent, { registerAs: 'w4-dd-content' });
    const DItem = AdaptToWebComponent(dropdownItem, { registerAs: 'w4-dd-item' });
    const ddRoot = new DRoot();
    const ddTrigger = new DTrigger();
    const ddContent = new DContent();
    const ddItem = new DItem();
    ddContent.append(ddItem);
    ddRoot.append(ddTrigger, ddContent);
    const ddRequests: unknown[] = [];
    ddRoot.addEventListener('openChange', (e: Event) => {
      ddRequests.push((e as CustomEvent).detail);
    });
    setElementProps(ddRoot, { defaultOpen: true });
    document.body.append(ddRoot);
    await flush();
    expect(ddRoot.getExposes().open.get()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(ddRequests).toEqual([expect.objectContaining({ open: false, reason: 'escape' })]);
    expect(ddRoot.getExposes().open.get()).toBe(false);
    ddRoot.remove();
    await flush();

    // 2. ContextMenu Escape dismissal
    const CRoot = AdaptToWebComponent(contextMenuRoot, { registerAs: 'w4-cm-root' });
    const CTrigger = AdaptToWebComponent(contextMenuTrigger, { registerAs: 'w4-cm-trigger' });
    const CContent = AdaptToWebComponent(contextMenuContent, { registerAs: 'w4-cm-content' });
    const CItem = AdaptToWebComponent(contextMenuItem, { registerAs: 'w4-cm-item' });
    const cmRoot = new CRoot();
    const cmTrigger = new CTrigger();
    const cmContent = new CContent();
    const cmItem = new CItem();
    cmContent.append(cmItem);
    cmRoot.append(cmTrigger, cmContent);
    const cmRequests: unknown[] = [];
    cmRoot.addEventListener('openChange', (e: Event) => {
      cmRequests.push((e as CustomEvent).detail);
    });
    setElementProps(cmRoot, { defaultOpen: true });
    document.body.append(cmRoot);
    await flush();
    expect(cmRoot.getExposes().open.get()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(cmRequests).toEqual([expect.objectContaining({ open: false, reason: 'escape' })]);
    expect(cmRoot.getExposes().open.get()).toBe(false);
    cmRoot.remove();
    await flush();

    // 3. Tooltip Escape dismissal
    const TRoot = AdaptToWebComponent(tooltipRoot, { registerAs: 'w4-tt-root' });
    const TTrigger = AdaptToWebComponent(tooltipTrigger, { registerAs: 'w4-tt-trigger' });
    const TContent = AdaptToWebComponent(tooltipContent, { registerAs: 'w4-tt-content' });
    const ttRoot = new TRoot();
    const ttTrigger = new TTrigger();
    const ttContent = new TContent();
    ttRoot.append(ttTrigger, ttContent);
    const ttRequests: unknown[] = [];
    ttRoot.addEventListener('openChange', (e: Event) => {
      ttRequests.push((e as CustomEvent).detail);
    });
    setElementProps(ttRoot, { defaultOpen: true, openDelay: 0, closeDelay: 0 });
    document.body.append(ttRoot);
    await flush();
    expect(ttRoot.getExposes().open.get()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(ttRequests).toEqual([expect.objectContaining({ open: false, reason: 'escape' })]);
    expect(ttRoot.getExposes().open.get()).toBe(false);
    ttRoot.remove();
  });

  it('Tooltip trigger and content clear interaction flags when unmounted while hovered', async () => {
    vi.useFakeTimers();
    const TRoot = AdaptToWebComponent(tooltipRoot, { registerAs: 'w4-tt-unmount-root' });
    const TTrigger = AdaptToWebComponent(tooltipTrigger, { registerAs: 'w4-tt-unmount-trigger' });
    const TContent = AdaptToWebComponent(tooltipContent, { registerAs: 'w4-tt-unmount-content' });
    const root = new TRoot();
    const trigger = new TTrigger();
    const content = new TContent();
    root.append(trigger, content);
    setElementProps(root, { openDelay: 0, closeDelay: 0 });
    document.body.append(root);
    await flush();

    // Hover trigger -> tooltip opens; then remove trigger without pointerleave.
    trigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(10);
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    trigger.remove();
    await flush();
    vi.advanceTimersByTime(10);
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    root.remove();
  });

  it('Combobox chip.remove() does not throw ANATOMY_CLAIM_INVALID when valuesChange synchronously removes the chip', async () => {
    const Root = AdaptToWebComponent(comboboxRoot, { registerAs: 'w4-cb-root' });
    const Input = AdaptToWebComponent(comboboxInput, { registerAs: 'w4-cb-input' });
    const Chips = AdaptToWebComponent(comboboxChips, { registerAs: 'w4-cb-chips' });
    const Chip = AdaptToWebComponent(comboboxChip, { registerAs: 'w4-cb-chip' });
    const Content = AdaptToWebComponent(comboboxContent, { registerAs: 'w4-cb-content' });
    const Item = AdaptToWebComponent(comboboxItem, { registerAs: 'w4-cb-item' });

    const root = new Root();
    const input = new Input();
    const chips = new Chips();
    const chip = new Chip();
    const content = new Content();
    const item = new Item();
    setElementProps(root, { multiple: true, defaultValues: ['alpha'] });
    setElementProps(chip, { value: 'alpha' });
    setElementProps(item, { value: 'alpha', textValue: 'Alpha' });
    chips.append(chip);
    content.append(item);
    root.append(chips, input, content);
    root.addEventListener('valuesChange', () => {
      // Synchronously unmount the chip during valuesChange (typical framework list re-render).
      chip.remove();
    });
    document.body.append(root);
    await flush();

    expect(() => chip.getExposes().remove()).not.toThrow();
    expect(root.getExposes().selectedCount.get()).toBe(0);
    root.remove();
  });

  it('Form root finish() cancels waiting and resets pending when duplicate field name appears during async validation', async () => {
    const FRoot = AdaptToWebComponent(formRoot, { registerAs: 'w4-form-root' });
    const FSubmit = AdaptToWebComponent(formSubmit, { registerAs: 'w4-form-submit' });
    const Field = AdaptToWebComponent(formField, { registerAs: 'w4-form-field' });
    const Control = AdaptToWebComponent(fieldControl, { registerAs: 'w4-field-control' });

    const form = new FRoot();
    const fieldA = new Field();
    const ctrlA = new Control();
    const fieldB = new Field();
    const ctrlB = new Control();
    const submit = new FSubmit();

    let requestId = '';
    fieldA.addEventListener('validationRequest', (e: Event) => {
      requestId = (e as CustomEvent).detail.requestId;
    });
    setElementProps(fieldA, { name: 'email', externalValidation: true });
    setElementProps(ctrlA, { defaultValue: 'a@test.com' });
    setElementProps(fieldB, { name: 'nick' });
    setElementProps(ctrlB, { defaultValue: 'nick' });
    fieldA.append(ctrlA);
    fieldB.append(ctrlB);
    form.append(fieldA, fieldB, submit);
    document.body.append(form);
    await flush();

    form.getExposes().requestSubmit();
    await flush();
    expect(form.getExposes().pending.get()).toBe(true);
    expect(requestId).not.toBe('');

    // Rename fieldB to duplicate fieldA's name while async validation is pending.
    expect(() => setElementProps(fieldB, { name: 'email' })).toThrow(/FORM_DUPLICATE_NAME/);
    await flush();
    // finish() must have cancelled waiting and cleared pending instead of leaving form stuck pending.
    expect(form.getExposes().pending.get()).toBe(false);
    // Resolving the stale async request must not re-throw or leave pending stuck.
    expect(() =>
      fieldA.getExposes().resolveValidation(requestId, { invalid: false })
    ).not.toThrow();
    expect(form.getExposes().pending.get()).toBe(false);
    form.remove();
  });

  it('Select root pops activeControlledFrames cleanly even when field change notification throws', async () => {
    const SRoot = AdaptToWebComponent(selectRoot, { registerAs: 'w4-sel-root' });
    const STrigger = AdaptToWebComponent(selectTrigger, { registerAs: 'w4-sel-trigger' });
    const SValue = AdaptToWebComponent(selectValue, { registerAs: 'w4-sel-value' });
    const SContent = AdaptToWebComponent(selectContent, { registerAs: 'w4-sel-content' });
    const SItem = AdaptToWebComponent(selectItem, { registerAs: 'w4-sel-item' });

    const root = new SRoot();
    const trigger = new STrigger();
    const valueEl = new SValue();
    const content = new SContent();
    const itemA = new SItem();
    const itemB = new SItem();
    setElementProps(itemA, { value: 'a', textValue: 'A' });
    setElementProps(itemB, { value: 'b', textValue: 'B' });
    trigger.append(valueEl);
    content.append(itemA, itemB);
    root.append(trigger, content);
    setElementProps(root, { value: 'a' });
    document.body.append(root);
    await flush();

    // Inject a one-shot throw from __fieldSelectChange during flushControlledNotifications.
    let throwOnce = true;
    const origExposes = (trigger as any).getExposes();
    const origNotify = origExposes.__fieldSelectChange;
    origExposes.__fieldSelectChange = () => {
      if (throwOnce) {
        throwOnce = false;
        throw new Error('field-notify-boom');
      }
      return origNotify?.();
    };
    root.addEventListener('valueChange', (e: Event) => {
      setElementProps(root, { value: (e as CustomEvent).detail.value });
    });

    let caught: unknown;
    try {
      root.getExposes().requestValue({ value: 'b', textValue: 'B', reason: 'pointer' });
    } catch (err) {
      caught = err;
    }
    // Whether field notify threw synchronously or was bypassed, subsequent controlled requests must work cleanly.
    expect(caught === undefined || (caught as Error).message === 'field-notify-boom').toBe(true);
    expect(() =>
      root.getExposes().requestValue({ value: 'a', textValue: 'A', reason: 'pointer' })
    ).not.toThrow();
    expect(root.getExposes().value.get()).toBe('a');
    root.remove();
  });
});
