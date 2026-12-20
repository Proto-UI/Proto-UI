import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  MoveGestureCancelReason,
  MoveGestureHost,
  MoveGestureHostLease,
  MoveGestureSample,
} from '@proto.ui/core';
import {
  consumePointerEvent,
  reservePointer,
  retirePointer,
} from '@proto.ui/module-base/web/pointer-ownership';
import { createWebMoveGestureHost as createUntrackedWebMoveGestureHost } from '../src';

const testLeases: MoveGestureHostLease[] = [];

function createWebMoveGestureHost(): MoveGestureHost {
  const host = createUntrackedWebMoveGestureHost();
  return {
    attach(binding) {
      const lease = host.attach(binding);
      testLeases.push(lease);
      return lease;
    },
  };
}

function pointer(
  type: string,
  init: PointerEventInit & { clientX?: number; clientY?: number } = {}
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    ...init,
  });
}

function installPointerCapture(target: HTMLElement) {
  const captured = new Set<number>();
  const setPointerCapture = vi.fn((pointerId: number) => captured.add(pointerId));
  const releasePointerCapture = vi.fn((pointerId: number) => captured.delete(pointerId));
  Object.assign(target, {
    setPointerCapture,
    releasePointerCapture,
    hasPointerCapture: (pointerId: number) => captured.has(pointerId),
  });
  return { captured, setPointerCapture, releasePointerCapture };
}

afterEach(() => {
  vi.restoreAllMocks();
  let failed = false;
  let failure: unknown;
  try {
    while (testLeases.length) {
      const lease = testLeases.pop()!;
      try {
        lease.dispose();
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
  } finally {
    document.body.replaceChildren();
  }
  if (failed) throw failure;
});

describe('adapter-base: Web Move Gesture host', () => {
  it('owns one primary contact and reports bounded start, move, and end samples', () => {
    const target = document.createElement('div');
    target.style.touchAction = 'pan-y';
    target.style.userSelect = 'text';
    document.body.append(target);
    const capture = installPointerCapture(target);
    const starts: MoveGestureSample[] = [];
    const moves: MoveGestureSample[] = [];
    const ends: MoveGestureSample[] = [];

    const lease = createWebMoveGestureHost().attach({
      target,
      axis: 'vertical',
      activation: 'immediate',
      onStart: (sample) => starts.push(sample),
      onMove: (sample) => moves.push(sample),
      onEnd: (sample) => ends.push(sample),
      onCancel: () => {},
    });

    expect(target.style.touchAction).toBe('none');
    expect(target.style.userSelect).toBe('none');

    target.dispatchEvent(pointer('pointerdown', { clientX: 10, clientY: 20 }));
    target.dispatchEvent(pointer('pointerdown', { pointerId: 8, clientX: 99, clientY: 99 }));
    target.dispatchEvent(pointer('pointermove', { clientX: 13, clientY: 28 }));
    target.dispatchEvent(pointer('pointerup', { clientX: 14, clientY: 30 }));

    expect(capture.setPointerCapture).toHaveBeenCalledWith(7);
    expect(capture.setPointerCapture).not.toHaveBeenCalledWith(8);
    expect(capture.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(starts).toHaveLength(1);
    expect(moves[0]).toMatchObject({
      input: 'mouse',
      position: { x: 13, y: 28 },
      delta: { x: 3, y: 8 },
      totalDelta: { x: 3, y: 8 },
    });
    expect(ends[0]).toMatchObject({
      position: { x: 14, y: 30 },
      delta: { x: 1, y: 2 },
      totalDelta: { x: 4, y: 10 },
    });

    lease.dispose();
    expect(target.style.touchAction).toBe('pan-y');
    expect(target.style.userSelect).toBe('text');
  });

  it('cancels active ownership on replacement, host cancellation, detach, and disposal', async () => {
    const first = document.createElement('div');
    const second = document.createElement('div');
    document.body.append(first, second);
    installPointerCapture(first);
    const secondCapture = installPointerCapture(second);
    const reasons: MoveGestureCancelReason[] = [];
    const binding = (target: HTMLElement) => ({
      target,
      axis: 'both' as const,
      activation: 'immediate' as const,
      onStart: () => {},
      onMove: () => {},
      onEnd: () => {},
      onCancel: (reason: MoveGestureCancelReason) => reasons.push(reason),
    });

    const lease = createWebMoveGestureHost().attach(binding(first));
    first.dispatchEvent(pointer('pointerdown'));
    lease.update(binding(second));
    expect(reasons).toEqual(['target-replaced']);
    expect(first.style.touchAction).toBe('');
    expect(second.style.touchAction).toBe('none');

    second.dispatchEvent(pointer('pointerdown'));
    second.dispatchEvent(pointer('pointercancel'));
    expect(reasons).toEqual(['target-replaced', 'host-cancel']);

    second.dispatchEvent(pointer('pointerdown'));
    secondCapture.captured.delete(7);
    second.dispatchEvent(pointer('lostpointercapture'));
    expect(reasons).toEqual(['target-replaced', 'host-cancel', 'lost-ownership']);

    second.dispatchEvent(pointer('pointerdown'));
    second.remove();
    second.dispatchEvent(pointer('pointerup'));
    expect(reasons).toEqual([
      'target-replaced',
      'host-cancel',
      'lost-ownership',
      'target-detached',
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reasons).toEqual([
      'target-replaced',
      'host-cancel',
      'lost-ownership',
      'target-detached',
    ]);

    document.body.append(second);
    second.dispatchEvent(pointer('pointerdown'));
    lease.dispose();
    expect(reasons).toEqual([
      'target-replaced',
      'host-cancel',
      'lost-ownership',
      'target-detached',
      'disposed',
    ]);
    expect(second.style.touchAction).toBe('');
  });

  it('rejects non-primary contacts before acquiring ownership', () => {
    const target = document.createElement('div');
    document.body.append(target);
    const capture = installPointerCapture(target);
    const onStart = vi.fn();
    const lease = createWebMoveGestureHost().attach({
      target,
      axis: 'horizontal',
      activation: 'immediate',
      onStart,
      onMove: () => {},
      onEnd: () => {},
      onCancel: () => {},
    });

    target.dispatchEvent(pointer('pointerdown', { button: 1 }));
    target.dispatchEvent(pointer('pointerdown', { isPrimary: false }));

    expect(onStart).not.toHaveBeenCalled();
    expect(capture.setPointerCapture).not.toHaveBeenCalled();
    lease.dispose();
  });
});

describe('adapter-base: shared Move ownership and reentrancy', () => {
  function target(parent: HTMLElement = document.body) {
    const element = document.createElement('div');
    parent.append(element);
    installPointerCapture(element);
    return element;
  }
  function binding(element: HTMLElement, phases: string[]) {
    return {
      target: element,
      axis: 'horizontal' as const,
      activation: 'immediate' as const,
      onStart: () => phases.push('start'),
      onMove: () => phases.push('move'),
      onEnd: () => phases.push('end'),
      onCancel: (reason: MoveGestureCancelReason) => phases.push(reason),
    };
  }
  it('gives overlapping same-target bindings one owner and restores shared styles only after the last lease', () => {
    const element = target();
    element.style.touchAction = 'pan-y';
    element.style.userSelect = 'text';
    const first: string[] = [];
    const second: string[] = [];
    const a = createWebMoveGestureHost().attach(binding(element, first));
    const b = createWebMoveGestureHost().attach(binding(element, second));
    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
    expect(first).toEqual(['start']);
    expect(second).toEqual([]);
    a.dispose();
    expect(element.style.touchAction).toBe('none');
    element.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
    expect(second).toEqual(['start']);
    b.dispose();
    expect(element.style.touchAction).toBe('pan-y');
    expect(element.style.userSelect).toBe('text');
  });
  it('does not steal a bubbling or concurrent contact, while distinct tracks accept distinct contacts', () => {
    const outer = target();
    const inner = target(outer);
    const other = target();
    const outerPhases: string[] = [];
    const innerPhases: string[] = [];
    const otherPhases: string[] = [];
    const a = createWebMoveGestureHost().attach(binding(outer, outerPhases));
    const b = createWebMoveGestureHost().attach(binding(inner, innerPhases));
    const c = createWebMoveGestureHost().attach(binding(other, otherPhases));
    inner.dispatchEvent(pointer('pointerdown'));
    other.dispatchEvent(pointer('pointerdown'));
    other.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
    expect(innerPhases).toEqual(['start']);
    expect(outerPhases).toEqual([]);
    expect(otherPhases).toEqual(['start']);
    inner.dispatchEvent(pointer('pointerup'));
    other.dispatchEvent(pointer('pointerup', { pointerId: 8 }));
    expect(innerPhases).toEqual(['start', 'end']);
    expect(otherPhases).toEqual(['start', 'end']);
    a.dispose();
    b.dispose();
    c.dispose();
  });
  it('does not hand a synchronously released down event to an ancestor', () => {
    const outer = target();
    const inner = target(outer);
    const outerPhases: string[] = [];
    const innerPhases: string[] = [];
    const outerLease = createWebMoveGestureHost().attach(binding(outer, outerPhases));
    const innerLease = createWebMoveGestureHost().attach({
      ...binding(inner, innerPhases),
      onStart: () => {
        innerPhases.push('start');
        innerLease.dispose();
      },
    });

    inner.dispatchEvent(pointer('pointerdown'));
    expect(innerPhases).toEqual(['start', 'disposed']);
    expect(outerPhases).toEqual([]);
    outer.dispatchEvent(pointer('pointerdown'));
    expect(outerPhases).toEqual(['start']);
    outer.dispatchEvent(pointer('pointerup'));
    outerLease.dispose();
  });
  it('does not acquire after shouldStart disposes or replaces the binding', () => {
    const element = target();
    const replacement = target();
    const phases: string[] = [];
    const a = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      shouldStart: () => {
        a.dispose();
        return true;
      },
    });
    element.dispatchEvent(pointer('pointerdown'));
    expect(phases).toEqual([]);
    expect(element.style.touchAction).toBe('');
    const b = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      shouldStart: () => {
        b.update(binding(replacement, phases));
        return true;
      },
    });
    element.dispatchEvent(pointer('pointerdown'));
    expect(phases).toEqual([]);
    replacement.dispatchEvent(pointer('pointerdown'));
    expect(phases).toEqual(['start']);
    b.dispose();
  });
  it('does not reconnect after onCancel disposes during target replacement', () => {
    const element = target();
    const replacement = target();
    const phases: string[] = [];
    const a = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      onCancel: (reason) => {
        phases.push(reason);
        a.dispose();
      },
    });
    element.dispatchEvent(pointer('pointerdown'));
    a.update(binding(replacement, phases));
    replacement.dispatchEvent(pointer('pointerdown'));
    expect(phases).toEqual(['start', 'target-replaced']);
    expect(replacement.style.touchAction).toBe('');
  });
  it('does not deliver a bubbling old cancel to a reentrant successor', () => {
    const element = target();
    const oldPhases: string[] = [];
    const newPhases: string[] = [];
    const successors: MoveGestureHostLease[] = [];
    const old = createWebMoveGestureHost().attach({
      ...binding(element, oldPhases),
      onCancel: (reason) => {
        oldPhases.push(reason);
        old.dispose();
        successors.push(createWebMoveGestureHost().attach(binding(element, newPhases)));
        element.dispatchEvent(pointer('pointerdown'));
      },
    });

    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointercancel'));
    expect(oldPhases).toEqual(['start', 'host-cancel']);
    expect(newPhases).toEqual(['start']);
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(newPhases).toEqual(['start', 'move', 'end']);
    successors[0].dispose();
  });
  it('does not deliver a bubbling old up to a same-target successor', () => {
    const element = target();
    const oldPhases: string[] = [];
    const newPhases: string[] = [];
    const old = createWebMoveGestureHost().attach({
      ...binding(element, oldPhases),
      onEnd: () => {
        oldPhases.push('end');
        old.dispose();
        element.dispatchEvent(pointer('pointerdown'));
      },
    });
    const successor = createWebMoveGestureHost().attach(binding(element, newPhases));

    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerup'));
    expect(oldPhases).toEqual(['start', 'end']);
    expect(newPhases).toEqual(['start']);
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(newPhases).toEqual(['start', 'move', 'end']);
    successor.dispose();
  });
  it('does not deliver a bubbling old move to a same-target successor', () => {
    const element = target();
    const oldPhases: string[] = [];
    const newPhases: string[] = [];
    const old = createWebMoveGestureHost().attach({
      ...binding(element, oldPhases),
      onMove: () => {
        oldPhases.push('move');
        old.dispose();
        element.dispatchEvent(pointer('pointerdown'));
      },
    });
    const successor = createWebMoveGestureHost().attach(binding(element, newPhases));

    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointermove'));
    expect(oldPhases).toEqual(['start', 'move', 'disposed']);
    expect(newPhases).toEqual(['start']);
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(newPhases).toEqual(['start', 'move', 'end']);
    successor.dispose();
  });
  it('does not deliver a genuine old capture loss to a same-target successor', () => {
    const element = target();
    const capture = installPointerCapture(element);
    capture.setPointerCapture.mockImplementationOnce((pointerId) => capture.captured.add(pointerId));
    capture.setPointerCapture.mockImplementationOnce(() => {
      throw new Error('capture unavailable');
    });
    const oldPhases: string[] = [];
    const newPhases: string[] = [];
    const old = createWebMoveGestureHost().attach({
      ...binding(element, oldPhases),
      onCancel: (reason) => {
        oldPhases.push(reason);
        old.dispose();
        element.dispatchEvent(pointer('pointerdown'));
      },
    });
    const successor = createWebMoveGestureHost().attach(binding(element, newPhases));

    element.dispatchEvent(pointer('pointerdown'));
    capture.captured.delete(7);
    element.dispatchEvent(pointer('lostpointercapture'));
    expect(oldPhases).toEqual(['start', 'lost-ownership']);
    expect(newPhases).toEqual(['start']);
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(newPhases).toEqual(['start', 'move', 'end']);
    successor.dispose();
  });
  it('keeps a captured stream outside the hit region without double delivery and cancels window ownership loss', () => {
    const element = target();
    const phases: string[] = [];
    const lease = createWebMoveGestureHost().attach(binding(element, phases));
    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(phases).toEqual(['start', 'move', 'move', 'end']);
    element.dispatchEvent(pointer('pointerdown'));
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(pointer('pointerup'));
    expect(phases).toEqual(['start', 'move', 'move', 'end', 'start', 'lost-ownership']);
    lease.dispose();
  });
  it('rejects synchronous capture loss before starting without leaking a terminal-only sample', () => {
    const element = target();
    const phases: string[] = [];
    Object.assign(element, {
      setPointerCapture() {
        element.dispatchEvent(pointer('lostpointercapture'));
      },
    });
    const lease = createWebMoveGestureHost().attach(binding(element, phases));
    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerup'));
    expect(phases).toEqual([]);
    lease.dispose();
    expect(element.style.touchAction).toBe('');
  });

  it('ignores a descendant capture loss and an old owner loss while capture is held', () => {
    const element = target();
    const child = target(element);
    const capture = installPointerCapture(element);
    const phases: string[] = [];
    const lease = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      activation: 'directional',
    });

    child.dispatchEvent(pointer('pointerdown', { pointerType: 'touch' }));
    child.dispatchEvent(pointer('pointermove', { pointerType: 'touch', clientX: 5 }));
    expect(phases).toEqual(['start', 'move']);
    child.dispatchEvent(pointer('lostpointercapture', { pointerType: 'touch' }));
    element.dispatchEvent(pointer('lostpointercapture', { pointerType: 'touch' }));
    expect(phases).toEqual(['start', 'move']);
    expect(capture.captured.has(7)).toBe(true);

    capture.captured.delete(7);
    element.dispatchEvent(pointer('lostpointercapture', { pointerType: 'touch' }));
    expect(phases).toEqual(['start', 'move', 'lost-ownership']);
    lease.dispose();
  });

  it('holds the contact until an in-flight capture returns after disposal', () => {
    const element = target();
    const captured = new Set<number>();
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    let firstCapture = true;
    const releasePointerCapture = vi.fn((pointerId: number) => captured.delete(pointerId));
    Object.assign(element, {
      setPointerCapture(pointerId: number) {
        if (firstCapture) {
          firstCapture = false;
          first.dispose();
          element.dispatchEvent(pointer('pointerdown'));
        }
        captured.add(pointerId);
      },
      hasPointerCapture: (pointerId: number) => captured.has(pointerId),
      releasePointerCapture,
    });
    const first = createWebMoveGestureHost().attach(binding(element, firstPhases));
    const second = createWebMoveGestureHost().attach(binding(element, secondPhases));

    element.dispatchEvent(pointer('pointerdown'));
    expect(firstPhases).toEqual([]);
    expect(secondPhases).toEqual([]);
    expect(captured.has(7)).toBe(false);
    expect(releasePointerCapture).toHaveBeenCalledTimes(1);

    element.dispatchEvent(pointer('pointerdown'));
    expect(secondPhases).toEqual(['start']);
    expect(captured.has(7)).toBe(true);
    first.dispose();
    expect(captured.has(7)).toBe(true);
    element.dispatchEvent(pointer('pointerup'));
    expect(secondPhases).toEqual(['start', 'end']);
    expect(releasePointerCapture).toHaveBeenCalledTimes(2);
    second.dispose();
  });

  it('holds both target and pointer while release reenters, then permits a successor', () => {
    const element = target();
    const captured = new Set<number>();
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    let firstRelease = true;
    const releasePointerCapture = vi.fn((pointerId: number) => {
      if (firstRelease) {
        firstRelease = false;
        element.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
        element.dispatchEvent(pointer('pointerdown'));
      }
      captured.delete(pointerId);
    });
    Object.assign(element, {
      setPointerCapture: (pointerId: number) => captured.add(pointerId),
      hasPointerCapture: (pointerId: number) => captured.has(pointerId),
      releasePointerCapture,
    });
    const first = createWebMoveGestureHost().attach(binding(element, firstPhases));
    const second = createWebMoveGestureHost().attach(binding(element, secondPhases));

    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerup'));
    expect(firstPhases).toEqual(['start', 'end']);
    expect(secondPhases).toEqual([]);
    expect(captured.has(7)).toBe(false);
    expect(captured.has(8)).toBe(false);

    first.dispose();
    element.dispatchEvent(pointer('pointerdown'));
    expect(secondPhases).toEqual(['start']);
    expect(captured.has(7)).toBe(true);
    first.dispose();
    expect(captured.has(7)).toBe(true);
    element.dispatchEvent(pointer('pointerup'));
    expect(secondPhases).toEqual(['start', 'end']);
    expect(releasePointerCapture).toHaveBeenCalledTimes(2);
    second.dispose();
  });

  it('preserves a reentrant successor’s listeners, observer, and capture while cleaning up', async () => {
    const first = target();
    const second = target();
    const firstCapture = installPointerCapture(first);
    const secondCapture = installPointerCapture(second);
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    const lease = createWebMoveGestureHost().attach(binding(first, firstPhases));
    first.dispatchEvent(pointer('pointerdown'));

    let reentered = false;
    const removeEventListener = document.removeEventListener.bind(document);
    const removeSpy = vi
      .spyOn(document, 'removeEventListener')
      .mockImplementation((type, listener, options) => {
        removeEventListener(type, listener, options);
        if (type === 'pointermove' && !reentered) {
          reentered = true;
          lease.update(binding(second, secondPhases));
          second.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
        }
      });
    try {
      first.dispatchEvent(pointer('pointerup'));
    } finally {
      removeSpy.mockRestore();
    }

    expect(reentered).toBe(true);
    expect(firstPhases).toEqual(['start', 'end']);
    expect(firstCapture.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(secondPhases).toEqual(['start']);
    expect(secondCapture.captured.has(8)).toBe(true);
    expect(secondCapture.releasePointerCapture).not.toHaveBeenCalled();
    document.dispatchEvent(pointer('pointermove', { pointerId: 8 }));
    expect(secondPhases).toEqual(['start', 'move']);
    second.remove();
    await vi.waitFor(() => {
      expect(secondPhases).toEqual(['start', 'move', 'target-detached']);
    });
    expect(secondCapture.releasePointerCapture).toHaveBeenCalledWith(8);
    lease.dispose();
  });

  it('releases the original target when a same-pointer successor starts in another document', () => {
    const first = target();
    const otherDocument = document.implementation.createHTMLDocument('other');
    const second = otherDocument.createElement('div');
    otherDocument.body.append(second);
    const firstCapture = installPointerCapture(first);
    const secondCapture = installPointerCapture(second);
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    const lease = createWebMoveGestureHost().attach(binding(first, firstPhases));
    Object.assign(first, {
      releasePointerCapture(pointerId: number) {
        firstCapture.releasePointerCapture(pointerId);
        lease.update(binding(second, secondPhases));
        second.dispatchEvent(pointer('pointerdown', { pointerId }));
      },
    });

    first.dispatchEvent(pointer('pointerdown'));
    first.dispatchEvent(pointer('pointerup'));
    expect(firstPhases).toEqual(['start', 'end']);
    expect(firstCapture.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(secondPhases).toEqual(['start']);
    expect(secondCapture.captured.has(7)).toBe(true);
    expect(secondCapture.releasePointerCapture).not.toHaveBeenCalled();

    second.dispatchEvent(pointer('pointermove'));
    second.dispatchEvent(pointer('pointerup'));
    expect(secondPhases).toEqual(['start', 'move', 'end']);
    expect(secondCapture.releasePointerCapture).toHaveBeenCalledTimes(1);
    lease.dispose();
  });

  it('retires the original document reservation when the active target is adopted', async () => {
    const first = target();
    const second = target();
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    const firstLease = createWebMoveGestureHost().attach(binding(first, firstPhases));
    const secondLease = createWebMoveGestureHost().attach(binding(second, secondPhases));
    const otherDocument = document.implementation.createHTMLDocument('adopted');

    expect(first.ownerDocument).toBe(document);
    first.dispatchEvent(pointer('pointerdown'));
    otherDocument.body.append(otherDocument.adoptNode(first));
    expect(first.ownerDocument).toBe(otherDocument);
    expect(first.isConnected).toBe(true);
    await vi.waitFor(() => {
      expect(firstPhases).toEqual(['start', 'target-detached']);
    });
    second.dispatchEvent(pointer('pointerdown'));
    expect(secondPhases).toEqual(['start']);
    second.dispatchEvent(pointer('pointerup'));
    firstLease.dispose();
    secondLease.dispose();
  });

  it('retires an adopted old owner even when its same-pointer event was consumed in the new document', () => {
    const first = target();
    const originalSuccessor = target();
    const firstPhases: string[] = [];
    const originalSuccessorPhases: string[] = [];
    const newDocumentPhases: string[] = [];
    const firstLease = createWebMoveGestureHost().attach(binding(first, firstPhases));
    const originalSuccessorLease = createWebMoveGestureHost().attach(
      binding(originalSuccessor, originalSuccessorPhases)
    );
    const otherDocument = document.implementation.createHTMLDocument('adopted');
    const newDocumentTarget = otherDocument.createElement('div');
    otherDocument.body.append(newDocumentTarget);
    installPointerCapture(newDocumentTarget);
    const newDocumentLease = createWebMoveGestureHost().attach(
      binding(newDocumentTarget, newDocumentPhases)
    );

    expect(first.ownerDocument).toBe(document);
    expect(newDocumentTarget.ownerDocument).toBe(otherDocument);
    first.dispatchEvent(pointer('pointerdown'));
    otherDocument.body.append(otherDocument.adoptNode(first));
    expect(first.ownerDocument).toBe(otherDocument);
    expect(first.isConnected).toBe(true);
    newDocumentTarget.dispatchEvent(pointer('pointerdown'));
    first.dispatchEvent(pointer('pointermove', { clientX: 3 }));
    expect(firstPhases).toEqual(['start', 'target-detached']);
    expect(newDocumentPhases).toEqual(['start', 'move']);

    originalSuccessor.dispatchEvent(pointer('pointerdown'));
    expect(originalSuccessorPhases).toEqual(['start']);
    originalSuccessor.dispatchEvent(pointer('pointerup'));
    newDocumentTarget.dispatchEvent(pointer('pointerup'));
    expect(originalSuccessorPhases).toEqual(['start', 'end']);
    expect(newDocumentPhases).toEqual(['start', 'move', 'end']);
    firstLease.dispose();
    originalSuccessorLease.dispose();
    newDocumentLease.dispose();
  });

  it('refuses a down whose still-connected target changes documents in shouldStart', () => {
    const element = target();
    const other = target();
    const capture = installPointerCapture(element);
    const phases: string[] = [];
    const otherPhases: string[] = [];
    const otherDocument = document.implementation.createHTMLDocument('adopted');
    const lease = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      shouldStart: () => {
        otherDocument.body.append(otherDocument.adoptNode(element));
        return true;
      },
    });
    const otherLease = createWebMoveGestureHost().attach(binding(other, otherPhases));
    const down = pointer('pointerdown');

    expect(element.ownerDocument).toBe(document);
    element.dispatchEvent(down);
    expect(element.ownerDocument).toBe(otherDocument);
    expect(element.isConnected).toBe(true);
    expect(down.defaultPrevented).toBe(false);
    expect(capture.setPointerCapture).not.toHaveBeenCalled();
    expect(phases).toEqual([]);
    other.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerdown'));
    expect(otherPhases).toEqual(['start']);
    expect(phases).toEqual(['start']);
    other.dispatchEvent(pointer('pointerup'));
    element.dispatchEvent(pointer('pointerup'));
    lease.dispose();
    otherLease.dispose();
  });

  it('refuses a down dispatched in another document before capture-phase adoption', () => {
    const element = target();
    const capture = installPointerCapture(element);
    const phases: string[] = [];
    const otherDocument = document.implementation.createHTMLDocument('adopted');
    const shouldStart = vi.fn(() => true);
    const lease = createWebMoveGestureHost().attach({ ...binding(element, phases), shouldStart });
    const down = pointer('pointerdown');
    let originalPath = false;
    let reachedTarget = false;
    let originalPathAtTarget = false;
    let newPathAtTarget = false;
    const composedPathSpy = vi.spyOn(down, 'composedPath');
    const adoptDuringCapture = (event: PointerEvent) => {
      if (event !== down) return;
      // Simulate the native frozen dispatch path, which happy-dom recomputes after adoption.
      const dispatchPath = event.composedPath();
      originalPath = dispatchPath.includes(document);
      composedPathSpy.mockReturnValue(dispatchPath);
      otherDocument.body.append(otherDocument.adoptNode(element));
    };
    const observeAtTarget = (event: PointerEvent) => {
      if (event !== down) return;
      reachedTarget = true;
      const path = event.composedPath();
      originalPathAtTarget = path.includes(document);
      newPathAtTarget = path.includes(otherDocument);
    };
    expect(element.ownerDocument).toBe(document);
    document.addEventListener('pointerdown', adoptDuringCapture, true);
    element.addEventListener('pointerdown', observeAtTarget);
    try {
      element.dispatchEvent(down);
    } finally {
      document.removeEventListener('pointerdown', adoptDuringCapture, true);
      element.removeEventListener('pointerdown', observeAtTarget);
      composedPathSpy.mockRestore();
    }

    expect(originalPath).toBe(true);
    expect(reachedTarget).toBe(true);
    expect(originalPathAtTarget).toBe(true);
    expect(newPathAtTarget).toBe(false);
    expect(element.ownerDocument).toBe(otherDocument);
    expect(element.isConnected).toBe(true);
    expect(down.defaultPrevented).toBe(false);
    expect(shouldStart).not.toHaveBeenCalled();
    expect(capture.setPointerCapture).not.toHaveBeenCalled();
    expect(phases).toEqual([]);
    element.dispatchEvent(pointer('pointerdown'));
    element.dispatchEvent(pointer('pointerup'));
    expect(phases).toEqual(['start', 'end']);
    lease.dispose();
  });

  it('accepts a non-composed event whose shadow path has no Document', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const element = document.createElement('div');
    shadow.append(element);
    installPointerCapture(element);
    const phases: string[] = [];
    const lease = createWebMoveGestureHost().attach(binding(element, phases));

    element.dispatchEvent(pointer('pointerdown', { composed: false }));
    element.dispatchEvent(pointer('pointerup', { composed: false }));
    expect(phases).toEqual(['start', 'end']);
    lease.dispose();
  });

  it('rechecks contact ownership after a reentrant shouldStart', () => {
    const first = target();
    const second = target();
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    const secondLease = createWebMoveGestureHost().attach(binding(second, secondPhases));
    const firstLease = createWebMoveGestureHost().attach({
      ...binding(first, firstPhases),
      shouldStart: () => {
        second.dispatchEvent(pointer('pointerdown'));
        return true;
      },
    });
    const down = pointer('pointerdown');

    first.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(firstPhases).toEqual([]);
    expect(secondPhases).toEqual(['start']);
    second.dispatchEvent(pointer('pointerup'));
    firstLease.dispose();
    secondLease.dispose();
  });

  it('does not reacquire a down event consumed during shouldStart', () => {
    const element = target();
    const other = target();
    const phases: string[] = [];
    const down = pointer('pointerdown');
    let consumed = false;
    let reenter = true;
    const lease = createWebMoveGestureHost().attach({
      ...binding(element, phases),
      shouldStart: () => {
        if (reenter) {
          reenter = false;
          const competing = reservePointer(other, down.pointerId, () => {}, down);
          if (competing) {
            try {
              consumed = consumePointerEvent(competing, down);
            } finally {
              retirePointer(competing);
            }
          }
        }
        return true;
      },
    });

    element.dispatchEvent(down);
    expect(consumed).toBe(true);
    expect(down.defaultPrevented).toBe(false);
    expect(phases).toEqual([]);
    element.dispatchEvent(pointer('pointerdown'));
    expect(phases).toEqual(['start']);
    element.dispatchEvent(pointer('pointerup'));
    lease.dispose();
  });

  it.each(['observer', 'listener'] as const)(
    'retires ownership after a %s cleanup failure and preserves the first thrown value',
    (source) => {
      const element = target();
      element.style.touchAction = 'pan-y';
      const capture = installPointerCapture(element);
      const phases: string[] = [];
      const lease = createWebMoveGestureHost().attach(binding(element, phases));
      element.dispatchEvent(pointer('pointerdown'));

      const primary = source === 'observer' ? 0 : new Error('listener cleanup');
      const secondary = source === 'observer' ? new Error('listener cleanup') : 0;
      const disconnect = MutationObserver.prototype.disconnect;
      const disconnectSpy = vi
        .spyOn(MutationObserver.prototype, 'disconnect')
        .mockImplementation(function (this: MutationObserver) {
          disconnect.call(this);
          if (source === 'observer') throw primary;
        });
      const removeEventListener = document.removeEventListener.bind(document);
      const removeSpy = vi
        .spyOn(document, 'removeEventListener')
        .mockImplementation((type, listener, options) => {
          removeEventListener(type, listener, options);
          if (type === 'pointermove') throw source === 'listener' ? primary : secondary;
          if (type === 'pointerup' && source === 'listener') throw secondary;
        });
      let failed = false;
      let thrown: unknown;
      try {
        lease.dispose();
      } catch (error) {
        failed = true;
        thrown = error;
      } finally {
        disconnectSpy.mockRestore();
        removeSpy.mockRestore();
      }

      expect(failed).toBe(true);
      expect(thrown).toBe(primary);
      expect(phases).toEqual(['start', 'disposed']);
      expect(capture.releasePointerCapture).toHaveBeenCalledWith(7);
      expect(element.style.touchAction).toBe('pan-y');
      const successorPhases: string[] = [];
      const successor = createWebMoveGestureHost().attach(binding(element, successorPhases));
      element.dispatchEvent(pointer('pointerdown'));
      element.dispatchEvent(pointer('pointerup'));
      expect(successorPhases).toEqual(['start', 'end']);
      successor.dispose();
    }
  );

  it.each([
    ['falsy', 0],
    ['Error', new Error('cancel callback')],
  ] as const)(
    'restores styles and target listeners after a %s cancel callback failure',
    (_name, failure) => {
      const element = target();
      element.style.touchAction = 'pan-y';
      element.style.userSelect = 'text';
      const capture = installPointerCapture(element);
      const phases: string[] = [];
      const addSpy = vi.spyOn(element, 'addEventListener');
      const removeSpy = vi.spyOn(element, 'removeEventListener');
      let failOnCancel = true;
      const lease = createWebMoveGestureHost().attach({
        ...binding(element, phases),
        onCancel: (reason) => {
          phases.push(reason);
          if (failOnCancel) throw failure;
        },
      });

      let failed = false;
      let thrown: unknown;
      try {
        element.dispatchEvent(pointer('pointerdown'));
        try {
          lease.dispose();
        } catch (error) {
          failed = true;
          thrown = error;
        }
        expect(failed).toBe(true);
        expect(thrown).toBe(failure);
        expect(phases).toEqual(['start', 'disposed']);
        expect(capture.releasePointerCapture).toHaveBeenCalledWith(7);
        expect(element.style.touchAction).toBe('pan-y');
        expect(element.style.userSelect).toBe('text');
        for (const type of [
          'pointerdown',
          'pointermove',
          'pointerup',
          'pointercancel',
          'lostpointercapture',
          'dragstart',
        ]) {
          const added = addSpy.mock.calls.find(([eventType]) => eventType === type);
          expect(added).toBeDefined();
          expect(removeSpy).toHaveBeenCalledWith(type, added![1]);
        }
      } finally {
        failOnCancel = false;
        addSpy.mockRestore();
        removeSpy.mockRestore();
      }

      const successorPhases: string[] = [];
      const successor = createWebMoveGestureHost().attach(binding(element, successorPhases));
      element.dispatchEvent(pointer('pointerdown'));
      element.dispatchEvent(pointer('pointerup'));
      expect(successorPhases).toEqual(['start', 'end']);
      successor.dispose();
    }
  );

  it('reserves a directional pending contact without capture or default prevention', () => {
    const element = target();
    element.style.touchAction = 'manipulation';
    const capture = installPointerCapture(element);
    const firstPhases: string[] = [];
    const secondPhases: string[] = [];
    const first = createWebMoveGestureHost().attach({
      ...binding(element, firstPhases),
      activation: 'directional',
    });
    const second = createWebMoveGestureHost().attach({
      ...binding(element, secondPhases),
      activation: 'directional',
    });
    const down = pointer('pointerdown');
    const pending = pointer('pointermove', { clientX: 2, clientY: 1 });
    const yielded = pointer('pointermove', { clientX: 1, clientY: 4 });

    expect(element.style.touchAction).toBe('pan-y');
    element.dispatchEvent(down);
    element.dispatchEvent(pointer('pointerdown', { pointerId: 8 }));
    element.dispatchEvent(pending);
    expect(down.defaultPrevented).toBe(false);
    expect(pending.defaultPrevented).toBe(false);
    expect(firstPhases).toEqual([]);
    expect(secondPhases).toEqual([]);
    expect(capture.setPointerCapture).not.toHaveBeenCalled();

    element.dispatchEvent(yielded);
    expect(yielded.defaultPrevented).toBe(false);
    expect(capture.releasePointerCapture).not.toHaveBeenCalled();
    first.dispose();
    expect(element.style.touchAction).toBe('pan-y');
    element.dispatchEvent(pointer('pointerdown'));
    const accepted = pointer('pointermove', { clientX: 5 });
    element.dispatchEvent(accepted);
    expect(accepted.defaultPrevented).toBe(true);
    expect(secondPhases).toEqual(['start', 'move']);
    expect(capture.setPointerCapture).toHaveBeenCalledWith(7);
    element.dispatchEvent(pointer('pointerup', { clientX: 5 }));
    second.dispose();
    expect(element.style.touchAction).toBe('manipulation');
  });

  it('continues a session when native pointer capture throws', () => {
    const element = target();
    const phases: string[] = [];
    Object.assign(element, {
      setPointerCapture() {
        throw 0;
      },
    });
    const lease = createWebMoveGestureHost().attach(binding(element, phases));

    element.dispatchEvent(pointer('pointerdown'));
    document.dispatchEvent(pointer('pointermove'));
    document.dispatchEvent(pointer('pointerup'));
    expect(phases).toEqual(['start', 'move', 'end']);
    lease.dispose();
  });
});
