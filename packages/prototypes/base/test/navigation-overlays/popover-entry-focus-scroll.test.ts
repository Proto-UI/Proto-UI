import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { ExposedStateHandle, FocusRequestOptions } from '@proto.ui/core';
import * as base from '../../src/popover';
import * as datePicker from '../../src/date-picker';
import { afterTwoHostFrames } from '../../../test-utils/host-rendering';

// P-BASE-POPOVER opening entry and handback and T-POPOVER-OPENING-ENTRY-0001.
// Real Runtime/Focus/WC effects in Happy DOM are source-host evidence, separate
// from browser scrolling, layout, native input and generated compiler profiles.
const owned = new Set<HTMLElement>();
const lives = { created: 0, disposed: 0 };
const trackLifecycle = {
  onLifecycleEvent(event: { type: string }) {
    if (event.type === 'instance.created') lives.created++;
    if (event.type === 'instance.dispose.done') lives.disposed++;
  },
};
for (const proto of [
  base.popoverRoot,
  base.popoverTrigger,
  base.popoverContent,
  base.popoverTitle,
  base.popoverClose,
])
  AdaptToWebComponent(proto, { diagnostics: trackLifecycle });
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  // A newly acquired WC Portal remains display:none until its actual reveal
  // barrier completes. Microtask delivery alone cannot establish presentation.
  await afterTwoHostFrames();
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function observeNativeFocus(
  element: HTMLElement,
  observe?: (options: FocusOptions | undefined) => void
) {
  const nativeEffect = vi.fn(element.focus.bind(element));
  const attempts: Array<{ rendered: boolean; focused: boolean }> = [];
  const focus = vi.spyOn(element, 'focus').mockImplementation((options) => {
    observe?.(options);
    // Happy DOM otherwise reports successful focus inside display:none. Model
    // only that missing native precondition for these Light DOM fixtures; keep
    // the real focus effect and events once all containing boxes are rendered.
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
      if (getComputedStyle(current).display === 'none') {
        attempts.push({ rendered: false, focused: document.activeElement === element });
        return;
      }
    }
    nativeEffect(options);
    attempts.push({ rendered: true, focused: document.activeElement === element });
  });
  return Object.assign(focus, { nativeEffect, attempts });
}
afterEach(async () => {
  for (const node of owned) node.remove();
  owned.clear();
  await expect.poll(() => lives.disposed).toBe(lives.created);
  vi.restoreAllMocks();
});
type ContentElement = HTMLElement & {
  getExposes(): { open: ExposedStateHandle<boolean> };
};
type FocusElement = HTMLElement & {
  getExposes(): { focusSelf(options?: FocusRequestOptions): void };
};
function fixture(rootProps: Record<string, unknown> = {}, initiallyAttach = true) {
  function element(name: string, props: Record<string, unknown> = {}) {
    const node = document.createElement(name);
    setElementProps(node, props);
    owned.add(node);
    return node;
  }
  const root = element(base.popoverRoot.name, rootProps),
    trigger = element(base.popoverTrigger.name),
    content = element(base.popoverContent.name, {
      enterDuration: 0,
      leaveDuration: 0,
    }) as ContentElement,
    title = element(base.popoverTitle.name),
    close = element(base.popoverClose.name) as FocusElement,
    link = element('a'),
    outside = element('button');
  title.textContent = 'Settings';
  close.textContent = 'Close';
  link.setAttribute('href', '#settings');
  link.textContent = 'Native settings link';
  trigger.textContent = 'Open';
  // Native order differs from logical priority: Close must still win while it
  // is an eligible logical member, including when its host focus is pending.
  content.append(title, link, close);
  root.append(trigger, content);
  // Spy before first mount, forwarding to the real HTMLElement focus effect.
  const focusObservations: Array<{ options: FocusOptions | undefined; alreadyActive: boolean }> =
    [];
  const closeFocus = observeNativeFocus(close, (options) => {
      focusObservations.push({ options, alreadyActive: document.activeElement === close });
    }),
    triggerFocus = observeNativeFocus(trigger),
    linkFocus = observeNativeFocus(link),
    contentFocus = observeNativeFocus(content);
  const requests: unknown[] = [];
  root.addEventListener('openChange', (e) => requests.push((e as CustomEvent).detail));
  if (initiallyAttach) document.body.append(root, outside);
  return {
    root,
    trigger,
    content,
    close,
    link,
    outside,
    closeFocus,
    triggerFocus,
    linkFocus,
    contentFocus,
    requests,
    focusObservations,
  };
}
function expectEntry(
  p: ReturnType<typeof fixture>,
  options: object = { preventScroll: true, focusVisible: false }
) {
  expect(p.closeFocus).toHaveBeenCalled();
  expect(p.focusObservations[0]).toEqual({ options, alreadyActive: false });
  // Existing Focus readiness can re-project an already acquired owner with its
  // own native policy. Any actual acquisition in this opening window must be
  // scroll-preserving; undefined is allowed only while this same target is active.
  for (const call of p.focusObservations)
    if (!call.alreadyActive) expect(call.options).toEqual(options);
  expect(document.activeElement).toBe(p.close);
  expect(p.linkFocus).not.toHaveBeenCalled();
  expect(p.contentFocus).not.toHaveBeenCalled();
  expect(p.trigger.getAttribute('aria-expanded')).toBe('true');
}

it('calibrates hidden-focus refusal and preserves the real visible native focus effect', () => {
  const parent = document.createElement('div');
  const link = document.createElement('a');
  const outside = document.createElement('button');
  link.href = '#calibration';
  parent.append(link);
  document.body.append(parent, outside);
  owned.add(parent);
  owned.add(outside);
  const linkFocus = observeNativeFocus(link);
  const focus = vi.fn();
  link.addEventListener('focus', focus);
  outside.focus();
  parent.style.display = 'none';
  link.focus();
  expect(document.activeElement).toBe(outside);
  expect(focus).not.toHaveBeenCalled();
  parent.style.display = '';
  link.style.display = 'none';
  link.focus();
  expect(document.activeElement).toBe(outside);
  expect(focus).not.toHaveBeenCalled();
  link.style.display = '';
  link.focus();
  expect(document.activeElement).toBe(link);
  expect(focus).toHaveBeenCalledOnce();
  expect(linkFocus).toHaveBeenCalledTimes(3);
  expect(linkFocus.nativeEffect).toHaveBeenCalledOnce();
  expect(linkFocus.attempts).toEqual([
    { rendered: false, focused: false },
    { rendered: false, focused: false },
    { rendered: true, focused: true },
  ]);
});
describe('Popover opening entry policy', () => {
  it('projects scroll-preserving focus on first open and reopen through the real host', async () => {
    const p = fixture();
    await flush();
    expect(p.closeFocus).not.toHaveBeenCalled();
    p.trigger.click();
    await flush();
    expectEntry(p);
    expect(p.requests).toEqual([{ open: true, reason: 'trigger.press', focusReason: 'pointer' }]);
    p.close.click();
    await flush();
    expect(p.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(p.trigger);
    expect(p.triggerFocus).toHaveBeenCalledWith({ focusVisible: false });
    p.closeFocus.mockClear();
    p.focusObservations.length = 0;
    p.trigger.click();
    await flush();
    expectEntry(p);
    expect(p.requests).toEqual([
      { open: true, reason: 'trigger.press', focusReason: 'pointer' },
      { open: false, reason: 'close.press', focusReason: 'pointer' },
      { open: true, reason: 'trigger.press', focusReason: 'pointer' },
    ]);
  });
  it('enters native-only descendants on open and keyboard reopen', async () => {
    const p = fixture({}, false);
    p.close.remove();
    document.body.append(p.root, p.outside);
    await flush();
    p.trigger.click();
    await flush();
    expect(document.activeElement).toBe(p.link);
    expect(p.linkFocus.mock.calls[0]).toEqual([{ preventScroll: true, focusVisible: false }]);
    // Before Portal reveal, the sampler has no rendered descendant and may
    // attempt its self fallback. The native platform refuses that hidden
    // target; it must never acquire focus or consume the eventual link entry.
    expect(p.contentFocus.nativeEffect).not.toHaveBeenCalled();
    expect(p.contentFocus.attempts.every(({ rendered, focused }) => !rendered && !focused)).toBe(
      true
    );
    expect(p.closeFocus).not.toHaveBeenCalled();
    expect(p.content.getExposes()).not.toHaveProperty('focused');
    expect(p.content.getExposes()).not.toHaveProperty('focusVisible');
    expect(p.content.getExposes()).not.toHaveProperty('rovingSelected');
    p.content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(document.activeElement).toBe(p.trigger);
    expect(p.trigger.getAttribute('aria-expanded')).toBe('false');
    p.linkFocus.mockClear();
    p.trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    p.trigger.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await flush();
    expect(document.activeElement).toBe(p.link);
    expect(p.linkFocus.mock.calls[0]).toEqual([{ preventScroll: true }]);
    expect(p.contentFocus.nativeEffect).not.toHaveBeenCalled();
    expect(p.contentFocus.attempts.every(({ rendered, focused }) => !rendered && !focused)).toBe(
      true
    );
    expect(p.requests).toEqual([
      { open: true, reason: 'trigger.press', focusReason: 'pointer' },
      { open: false, reason: 'escape', focusReason: 'keyboard' },
      { open: true, reason: 'trigger.press', focusReason: 'keyboard' },
    ]);
  });
});
it('uses empty self fallback once and leaves later native insertion for a new opening', async () => {
  const p = fixture({ open: true }, false);
  p.close.remove();
  p.link.remove();
  document.body.append(p.root, p.outside);
  await flush();
  expect(document.activeElement).toBe(p.content);
  expect(p.contentFocus.mock.calls[0]).toEqual([{ preventScroll: true }]);
  expect(p.content.getExposes()).not.toHaveProperty('focused');
  expect(p.content.getAttribute('tabindex')).toBe('0');
  p.contentFocus.mockClear();
  p.content.append(p.link);
  setElementProps(p.root, { open: true });
  await flush();
  expect(document.activeElement).toBe(p.content);
  expect(p.contentFocus).not.toHaveBeenCalled();
  expect(p.linkFocus).not.toHaveBeenCalled();
  setElementProps(p.root, { open: false });
  await flush();
  setElementProps(p.root, { open: true });
  await flush();
  expect(document.activeElement).toBe(p.link);
  expect(p.linkFocus.mock.calls[0]).toEqual([{ preventScroll: true }]);
});
it('applies the same entry option to default-open mounted acquisition', async () => {
  const p = fixture({ defaultOpen: true });
  await flush();
  expectEntry(p, { preventScroll: true });
  expect(p.requests).toEqual([]);
});
it('does not focus on a refused controlled open and preserves later owner acceptance', async () => {
  const p = fixture({ open: false });
  await flush();
  p.trigger.click();
  await flush();
  expect(p.trigger.getAttribute('aria-expanded')).toBe('false');
  expect(p.closeFocus).not.toHaveBeenCalled();
  expect(p.requests).toEqual([{ open: true, reason: 'trigger.press', focusReason: 'pointer' }]);
  setElementProps(p.root, { open: true });
  await flush();
  expectEntry(p);
});
it('does not reacquire entry for unchanged accepted-open updates', async () => {
  const p = fixture({ open: true });
  await flush();
  expectEntry(p, { preventScroll: true });
  p.closeFocus.mockClear();
  setElementProps(p.root, { open: true, a11yLabel: 'Updated settings' });
  await flush();
  expect(p.closeFocus).not.toHaveBeenCalled();
  expect(p.requests).toEqual([]);
});
it('does not rewrite explicit target focus options as a global default', async () => {
  const p = fixture({ defaultOpen: true });
  await flush();
  expectEntry(p, { preventScroll: true });
  p.closeFocus.mockClear();
  p.close.getExposes().focusSelf({ reason: 'programmatic' });
  p.close.getExposes().focusSelf({ reason: 'programmatic', preventScroll: false });
  expect(p.closeFocus.mock.calls).toEqual([[undefined], [{ preventScroll: false }]]);
  expect(document.activeElement).toBe(p.close);
});
it('does not let an old close handback overwrite a synchronously accepted newer opening', async () => {
  const p = fixture({ open: true });
  await flush();
  expectEntry(p, { preventScroll: true });
  p.triggerFocus.mockClear();
  let reopened = false;
  const unsubscribe = p.content.getExposes().open.subscribe((event) => {
    if (event.type !== 'next' || event.next || reopened) return;
    reopened = true;
    setElementProps(p.root, { open: true });
  });
  try {
    setElementProps(p.root, { open: false });
    await flush();
    expect(reopened).toBe(true);
    expect(p.content.getExposes().open.get()).toBe(true);
    expect(p.trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(p.close);
    expect(p.triggerFocus).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});

for (const proto of [
  datePicker.datePickerRoot,
  datePicker.datePickerTrigger,
  datePicker.datePickerContent,
  datePicker.datePickerDay,
  datePicker.datePickerValue,
])
  AdaptToWebComponent(proto, { diagnostics: trackLifecycle });
it('Date Picker Content inherits entry preservation and Day selection still closes', async () => {
  function make(name: string, props: Record<string, unknown> = {}) {
    const node = document.createElement(name);
    setElementProps(node, props);
    owned.add(node);
    return node;
  }
  // Date Picker Value publishes its inherited formatted-value state handle.
  const root = make(datePicker.datePickerRoot.name, { defaultValue: '2026-10-01' }),
    trigger = make(datePicker.datePickerTrigger.name),
    content = make(datePicker.datePickerContent.name, { enterDuration: 0, leaveDuration: 0 }),
    day = make(datePicker.datePickerDay.name, { date: '2026-10-12' }),
    value = make(datePicker.datePickerValue.name) as HTMLElement & {
      getExposes(): { displayValue: ExposedStateHandle<string> };
    },
    command = make(base.popoverClose.name);
  command.textContent = 'Close';
  const observations: Array<{ options: FocusOptions | undefined; alreadyActive: boolean }> = [];
  observeNativeFocus(command, (options) => {
    observations.push({ options, alreadyActive: document.activeElement === command });
  });
  const changes: unknown[] = [];
  root.addEventListener('openChange', (e) => changes.push((e as CustomEvent).detail));
  content.append(command, day);
  root.append(trigger, content, value);
  document.body.append(root);
  await flush();
  trigger.click();
  await flush();
  expect(observations[0]).toEqual({
    options: { preventScroll: true, focusVisible: false },
    alreadyActive: false,
  });
  for (const call of observations)
    if (!call.alreadyActive)
      expect(call.options).toEqual({ preventScroll: true, focusVisible: false });
  expect(document.activeElement).toBe(command);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  day.click();
  await flush();
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger);
  expect(value.getExposes().displayValue.get()).toBe('2026-10-12');
  expect(changes).toEqual([
    { open: true, reason: 'trigger.press', focusReason: 'pointer' },
    { open: false, reason: 'date-selection', focusReason: 'pointer' },
  ]);
});
