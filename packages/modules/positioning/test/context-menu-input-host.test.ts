import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContextMenuInputIntent } from '@proto.ui/core';
import { createWebContextMenuInputHost } from '../src';

const leases: { dispose(): void }[] = [];
function fixture(onIntent?: (intent: ContextMenuInputIntent) => boolean, onCancel?: () => void) {
  const target = document.createElement('button');
  document.body.append(target);
  const intents: ContextMenuInputIntent[] = [];
  const tasks: { callback(): void; cancelled: boolean }[] = [];
  const lease = createWebContextMenuInputHost().attach({
    target,
    disabled: false,
    onIntent(intent) {
      intents.push(intent);
      return onIntent?.(intent) ?? true;
    },
    scheduleDelay(_ms, callback) {
      const task = { callback, cancelled: false };
      tasks.push(task);
      return {
        cancel() {
          task.cancelled = true;
          onCancel?.();
        },
      };
    },
  });
  leases.push(lease);
  return {
    target,
    intents,
    lease,
    tasks,
    fire: () =>
      tasks
        .filter((task) => !task.cancelled)
        .at(-1)
        ?.callback(),
  };
}
function pointer(target: EventTarget, type: string, init: Partial<PointerEventInit> = {}) {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: 30,
    clientY: 45,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
function context(target: EventTarget, init: MouseEventInit = {}) {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: 140,
    clientY: 170,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
function click(target: EventTarget, detail = 1) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail });
  target.dispatchEvent(event);
  return event;
}
afterEach(() => {
  vi.restoreAllMocks();
  leases.splice(0).forEach((lease) => lease.dispose());
  document.body.replaceChildren();
});

describe('host-local ContextMenu input', () => {
  it('gives the point of a right click as numbers, including viewport zero', () => {
    const f = fixture();
    expect(context(f.target).defaultPrevented).toBe(true);
    context(f.target, { clientX: 0, clientY: 0 });
    expect(f.intents).toEqual([
      { origin: 'pointer', x: 140, y: 170 },
      { origin: 'pointer', x: 0, y: 0 },
    ]);
  });
  it.each([{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }])(
    'keyboard $key uses the lower left corner of the part and deduplicates native contextmenu',
    (init) => {
      const f = fixture();
      f.target.getBoundingClientRect = () => new DOMRect(10, 20, 200, 60);
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      f.target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(f.intents[0]).toEqual({ origin: 'keyboard', x: 10, y: 80 });
      expect(context(f.target, { button: 0, clientX: 0, clientY: 0 }).defaultPrevented).toBe(true);
      expect(f.intents).toHaveLength(1);
      expect(click(f.target).defaultPrevented).toBe(false);
    }
  );
  it('recognizes long-press, suppresses one compatibility click and menu, preserves later contact', () => {
    const f = fixture();
    expect(pointer(f.target, 'pointerdown').defaultPrevented).toBe(false);
    f.fire();
    expect(f.intents[0]).toEqual({ origin: 'long-press', x: 30, y: 45 });
    expect(f.tasks).toHaveLength(1); // no timeout while the finger is still held
    expect(context(f.target).defaultPrevented).toBe(true);
    pointer(document, 'pointerup');
    expect(click(f.target, 0).defaultPrevented).toBe(false); // accessibility activation
    expect(click(f.target).defaultPrevented).toBe(true);
    expect(click(f.target).defaultPrevented).toBe(false);
    expect(f.intents).toHaveLength(1);
    pointer(f.target, 'pointerdown', { pointerType: 'mouse' });
    expect(click(f.target).defaultPrevented).toBe(false);
  });
  it.each([
    'pointerup',
    'pointercancel',
    'pointermove',
    'second-contact',
    'disabled',
    'dispose',
    'scroll',
    'blur',
  ])('cancels pending long-press on %s, including late timer callbacks', (reason) => {
    const f = fixture();
    pointer(f.target, 'pointerdown');
    const late = f.tasks[0].callback;
    if (reason === 'second-contact')
      pointer(document, 'pointerdown', { pointerId: 2, isPrimary: false });
    else if (reason === 'disabled') f.lease.update({ disabled: true });
    else if (reason === 'dispose') f.lease.dispose();
    else if (reason === 'scroll') document.dispatchEvent(new Event('scroll'));
    else if (reason === 'blur') window.dispatchEvent(new Event('blur'));
    else pointer(document, reason, { clientX: 100 });
    expect(f.tasks[0].cancelled).toBe(true);
    late();
    expect(f.intents).toHaveLength(0);
    expect(click(f.target).defaultPrevented).toBe(false);
  });
  it('detachment invalidates pending work', async () => {
    const f = fixture();
    context(f.target);
    pointer(f.target, 'pointerdown');
    f.target.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    f.tasks[0].callback();
    expect(f.intents).toHaveLength(1);
  });
  it('does not hijack normal click, rejected intent, repeat, disabled input or a later real click', () => {
    const f = fixture(() => false);
    expect(context(f.target).defaultPrevented).toBe(false);
    pointer(f.target, 'pointerdown');
    pointer(document, 'pointerup');
    expect(click(f.target).defaultPrevented).toBe(false);
    f.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', repeat: true }));
    f.lease.update({ disabled: true });
    context(f.target);
    expect(f.intents).toHaveLength(1);
  });
  it('takes no request while disabled and does not revive disposed input', () => {
    const f = fixture();
    context(f.target);
    f.lease.update({ disabled: true });
    context(f.target);
    expect(f.intents).toHaveLength(1);
    f.lease.update({ disabled: false });
    context(f.target);
    f.lease.dispose();
    f.lease.update({ disabled: false });
    context(f.target);
    expect(f.intents).toHaveLength(2);
  });
  it('keeps nested input ownership with the nearest trigger and cancels on a second contact', () => {
    const outer = fixture();
    const inner = fixture();
    outer.target.append(inner.target);
    context(inner.target);
    expect(inner.intents).toHaveLength(1);
    expect(outer.intents).toHaveLength(0);
    pointer(inner.target, 'pointerdown');
    pointer(inner.target, 'pointerdown', { pointerId: 2 });
    inner.tasks.forEach((task) => task.callback());
    outer.tasks.forEach((task) => task.callback());
    expect(inner.intents).toHaveLength(1);
    expect(outer.intents).toHaveLength(0);
  });
  it('reentrant disposal in a callback leaves no suppression', () => {
    let f: ReturnType<typeof fixture>;
    f = fixture(() => {
      f.lease.dispose();
      return true;
    });
    expect(context(f.target).defaultPrevented).toBe(false);
    expect(click(f.target).defaultPrevented).toBe(false);
  });
});

function adoptIntoFrame(target: HTMLElement) {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const doc = frame.contentDocument!;
  // HappyDOM 15 adoptNode installs a non-configurable own ownerDocument,
  // unlike the browser getter; keep it configurable for repeat-adoption coverage.
  if (!Object.hasOwn(target, 'ownerDocument'))
    Object.defineProperty(target, 'ownerDocument', {
      value: target.ownerDocument,
      configurable: true,
    });
  doc.body.append(doc.adoptNode(target));
  return { doc, win: frame.contentWindow! };
}
describe('same-target document ownership', () => {
  it.each([
    'pointerup',
    'pointercancel',
    'pointermove',
    'second-contact',
    'scroll',
    'blur',
    'hidden',
  ])('rebinds cancellation to the adopted document on %s', (reason) => {
    const f = fixture();
    const next = adoptIntoFrame(f.target);
    f.lease.update({ disabled: false });
    pointer(f.target, 'pointerdown');
    const task = f.tasks.at(-1)!;
    if (reason === 'second-contact') pointer(next.doc, 'pointerdown', { pointerId: 2 });
    else if (reason === 'scroll') next.doc.dispatchEvent(new Event('scroll'));
    else if (reason === 'blur') next.win.dispatchEvent(new Event('blur'));
    else if (reason === 'hidden') {
      Object.defineProperty(next.doc, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      next.doc.dispatchEvent(new Event('visibilitychange'));
    } else pointer(next.doc, reason, { clientX: 100 });
    expect(task.cancelled).toBe(true);
    task.callback();
    expect(f.intents).toHaveLength(0);
  });
  it('cancels old work while preserving same-document updates', () => {
    const f = fixture();
    context(f.target);
    pointer(f.target, 'pointerdown');
    const task = f.tasks.at(-1)!;
    f.lease.update({ disabled: false });
    expect(task.cancelled).toBe(false);
    adoptIntoFrame(f.target);
    f.lease.update({ disabled: false });
    expect(task.cancelled).toBe(true);
    task.callback();
    expect(f.intents).toHaveLength(1);
  });
  it('removes old listeners over repeated adoption and cleans the final document on dispose', () => {
    const f = fixture();
    const first = adoptIntoFrame(f.target);
    f.lease.update({ disabled: false });
    const second = adoptIntoFrame(f.target);
    f.lease.update({ disabled: false });
    pointer(f.target, 'pointerdown');
    const task = f.tasks.at(-1)!;
    document.dispatchEvent(new Event('scroll'));
    first.doc.dispatchEvent(new Event('scroll'));
    first.win.dispatchEvent(new Event('blur'));
    expect(task.cancelled).toBe(false);
    const removed = vi.spyOn(second.doc, 'removeEventListener');
    const removedWindow = vi.spyOn(second.win, 'removeEventListener');
    f.lease.dispose();
    expect(task.cancelled).toBe(true);
    expect(removed.mock.calls.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'pointerdown',
        'pointermove',
        'pointerup',
        'pointercancel',
        'scroll',
        'visibilitychange',
      ])
    );
    expect(removedWindow).toHaveBeenCalledWith('blur', expect.any(Function));
    f.lease.update({ disabled: false });
    context(f.target);
    task.callback();
    expect(f.intents).toHaveLength(0);
  });
  it('rechecks adoption at target input even before a module refresh', () => {
    const f = fixture();
    context(f.target);
    const next = adoptIntoFrame(f.target);
    pointer(f.target, 'pointerdown');
    pointer(next.doc, 'pointerup');
    expect(f.tasks.at(-1)!.cancelled).toBe(true);
  });
});

it('adoption cancels late hold callbacks before any observer or explicit update', () => {
  const f = fixture();
  pointer(f.target, 'pointerdown');
  const task = f.tasks[0];
  adoptIntoFrame(f.target);
  task.callback();
  expect(task.cancelled).toBe(true);
  expect(f.intents).toHaveLength(0);
});
it('adoption ends the suppression of the old document and takes requests in the new one', async () => {
  const f = fixture();
  pointer(f.target, 'pointerdown');
  f.fire();
  adoptIntoFrame(f.target);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(click(f.target).defaultPrevented).toBe(false);
  context(f.target);
  expect(f.intents).toHaveLength(2);
});

it('retains fresh pending observation acquired during old task cancellation on adoption', async () => {
  let reentered = false;
  const f = fixture(undefined, () => {
    if (reentered) return;
    reentered = true;
    pointer(f.target, 'pointerdown');
  });
  pointer(f.target, 'pointerdown');
  adoptIntoFrame(f.target);
  f.lease.update({ disabled: false });
  expect(f.tasks).toHaveLength(2);
  expect(f.tasks[0].cancelled).toBe(true);
  expect(f.tasks[1].cancelled).toBe(false);
  f.target.remove();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.tasks[1].cancelled).toBe(true);
});
it('disposal rejects reentry from the cancellation of pending work', () => {
  const f = fixture(undefined, () => pointer(f.target, 'pointerdown'));
  context(f.target);
  pointer(f.target, 'pointerdown');
  f.lease.dispose();
  expect(f.tasks).toHaveLength(1);
  expect(f.tasks[0].cancelled).toBe(true);
  expect(f.intents).toHaveLength(1);
});
it('observes new-document release during reentrant old-task cancellation', () => {
  let reentered = false;
  const f = fixture(undefined, () => {
    if (reentered) return;
    reentered = true;
    pointer(f.target, 'pointerdown');
    pointer(f.target.ownerDocument, 'pointerup');
  });
  pointer(f.target, 'pointerdown');
  adoptIntoFrame(f.target);
  f.lease.update({ disabled: false });
  expect(f.tasks).toHaveLength(2);
  expect(f.tasks[1].cancelled).toBe(true);
  f.tasks[1].callback();
  expect(f.intents).toHaveLength(0);
});

it.each([undefined, null, false, 0, ''])(
  'dispose removes listeners despite first falsy cancel failure %s',
  (failure) => {
    const f = fixture(undefined, () => {
      throw failure;
    });
    context(f.target);
    pointer(f.target, 'pointerdown');
    const targetRemove = vi.spyOn(f.target, 'removeEventListener');
    const documentRemove = vi.spyOn(document, 'removeEventListener');
    const windowRemove = vi.spyOn(window, 'removeEventListener');
    let caught = false,
      actual: unknown;
    try {
      f.lease.dispose();
    } catch (error) {
      caught = true;
      actual = error;
    }
    expect(caught).toBe(true);
    expect(actual).toBe(failure);
    expect(targetRemove).toHaveBeenCalledTimes(4);
    expect(documentRemove).toHaveBeenCalledTimes(6);
    expect(windowRemove).toHaveBeenCalledTimes(1);
    expect(() => f.lease.dispose()).not.toThrow();
    expect(targetRemove).toHaveBeenCalledTimes(4);
    vi.restoreAllMocks();
  }
);
it('dispose cancels the timer after observer cleanup throws', () => {
  const first = { cause: 'observer' },
    later = { cause: 'timer' };
  const f = fixture(undefined, () => {
    throw later;
  });
  context(f.target);
  pointer(f.target, 'pointerdown');
  vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementation(() => {
    throw first;
  });
  let actual: unknown;
  try {
    f.lease.dispose();
  } catch (error) {
    actual = error;
  }
  expect(actual).toBe(first);
  expect(f.tasks[0].cancelled).toBe(true);
  vi.restoreAllMocks();
});

it('disabled reset permits later reuse though the cancellation of the suppression fails', () => {
  const failure = { cause: 'suppression cancellation' };
  const f = fixture(undefined, () => {
    throw failure;
  });
  f.target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true })
  );
  let actual: unknown;
  try {
    f.lease.update({ disabled: true });
  } catch (error) {
    actual = error;
  }
  expect(actual).toBe(failure);
  expect(f.tasks[0].cancelled).toBe(true);
  f.lease.update({ disabled: false });
  context(f.target);
  expect(f.intents).toHaveLength(2);
});

it('accepts cross-realm iframe HTMLElements without throwing TypeError', () => {
  const target = document.createElement('div');
  document.body.append(target);
  vi.stubGlobal('HTMLElement', class ForeignHTMLElement {});
  expect(target instanceof HTMLElement).toBe(false);
  const intents: ContextMenuInputIntent[] = [];
  const lease = createWebContextMenuInputHost().attach({
    target,
    disabled: false,
    onIntent(intent) {
      intents.push(intent);
      return true;
    },
    scheduleDelay: () => ({ cancel() {} }),
  });
  try {
    target.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 40,
        clientY: 50,
      })
    );
    expect(intents).toHaveLength(1);
    expect(intents[0].origin).toBe('pointer');
  } finally {
    lease.dispose();
    vi.unstubAllGlobals();
  }
});
