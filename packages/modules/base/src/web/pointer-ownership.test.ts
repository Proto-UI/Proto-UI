import { describe, expect, it } from 'vitest';
import {
  consumePointerEvent,
  isPointerAvailable,
  ownsPointer,
  reservePointer,
  retirePointer,
  withPointerCapture,
  type PointerOwnership,
} from './pointer-ownership';

function reserve(
  target: HTMLElement,
  pointerId: number,
  releaseCapture: () => void = () => {}
): PointerOwnership {
  const lease = reservePointer(target, pointerId, releaseCapture);
  if (!lease) throw new Error('Expected an available pointer and target.');
  return lease;
}

function thrownBy(operation: () => unknown): unknown {
  let thrown = false;
  let value: unknown;
  try {
    operation();
  } catch (error) {
    thrown = true;
    value = error;
  }
  expect(thrown).toBe(true);
  return value;
}

describe('web pointer ownership', () => {
  it('excludes either a busy target or a busy document pointer and rechecks admission', () => {
    const firstDocument = document.implementation.createHTMLDocument();
    const secondDocument = document.implementation.createHTMLDocument();
    const first = firstDocument.createElement('div');
    const second = firstDocument.createElement('div');
    const elsewhere = secondDocument.createElement('div');

    expect(isPointerAvailable(first, 7)).toBe(true);
    const original = reserve(first, 7);
    expect(ownsPointer(original)).toBe(true);
    expect(isPointerAvailable(first, 8)).toBe(false);
    expect(isPointerAvailable(second, 7)).toBe(false);
    expect(reservePointer(first, 8, () => {})).toBeUndefined();
    expect(reservePointer(second, 7, () => {})).toBeUndefined();
    const distinctContact = reserve(second, 8);
    const distinctDocument = reserve(elsewhere, 7);

    retirePointer(original);
    const successor = reserve(first, 7);
    retirePointer(original);
    expect(ownsPointer(successor)).toBe(true);
    expect(isPointerAvailable(first, 7)).toBe(false);
    retirePointer(successor);
    retirePointer(distinctContact);
    retirePointer(distinctDocument);
    expect(isPointerAvailable(first, 7)).toBe(true);
  });

  it('consumes events only when explicitly accepted by a live lease', () => {
    const target = document.createElement('div');
    const other = document.createElement('div');
    const accepted = new Event('pointerdown');
    const pointerBlocked = new Event('pointerdown');
    const targetBlocked = new Event('pointerdown');
    const different = new Event('pointerdown');
    other.append(target);

    expect(isPointerAvailable(target, 7, accepted)).toBe(true);
    const original = reservePointer(target, 7, () => {}, accepted);
    if (!original) throw new Error('Expected the first event to be accepted.');
    expect(isPointerAvailable(other, 8, accepted)).toBe(true);
    expect(reservePointer(other, 7, () => {}, pointerBlocked)).toBeUndefined();
    expect(reservePointer(target, 8, () => {}, targetBlocked)).toBeUndefined();
    retirePointer(original);
    expect(consumePointerEvent(original, accepted)).toBe(false);
    expect(isPointerAvailable(target, 7, accepted)).toBe(true);

    const ancestor = reservePointer(other, 7, () => {}, accepted);
    if (!ancestor) throw new Error('An unconsumed event should reach an ancestor.');
    expect(consumePointerEvent(ancestor, accepted)).toBe(true);
    expect(consumePointerEvent(ancestor, accepted)).toBe(false);
    expect(isPointerAvailable(other, 8, accepted)).toBe(false);
    expect(reservePointer(other, 8, () => {}, accepted)).toBeUndefined();
    retirePointer(ancestor);

    expect(isPointerAvailable(target, 7, accepted)).toBe(false);
    expect(reservePointer(target, 7, () => {}, accepted)).toBeUndefined();
    expect(isPointerAvailable(other, 7, pointerBlocked)).toBe(true);
    const pointerSuccessor = reservePointer(other, 7, () => {}, pointerBlocked);
    if (!pointerSuccessor) throw new Error('A failed pointer reservation consumed its event.');
    retirePointer(pointerSuccessor);
    expect(isPointerAvailable(target, 8, targetBlocked)).toBe(true);
    const targetSuccessor = reservePointer(target, 8, () => {}, targetBlocked);
    if (!targetSuccessor) throw new Error('A failed target reservation consumed its event.');
    retirePointer(targetSuccessor);
    const next = reservePointer(target, 7, () => {}, different);
    if (!next) throw new Error('A different event should be available.');
    retirePointer(next);
  });

  it('keeps a consumed up event from being handled again by a successor', () => {
    const target = document.createElement('div');
    const up = new Event('pointerup');
    const original = reserve(target, 17);
    expect(consumePointerEvent(original, up)).toBe(true);
    retirePointer(original);

    const successor = reserve(target, 17);
    expect(consumePointerEvent(successor, up)).toBe(false);
    expect(ownsPointer(successor)).toBe(true);
    expect(consumePointerEvent(successor, new Event('pointerup'))).toBe(true);
    retirePointer(successor);
  });

  it('releases only attempted capture and refuses operations after retirement', () => {
    const target = document.createElement('div');
    let releases = 0;
    let operations = 0;
    const unused = reserve(target, 1, () => releases++);
    retirePointer(unused);
    retirePointer(unused);
    expect(releases).toBe(0);
    expect(withPointerCapture(unused, () => operations++)).toBe(false);
    expect(operations).toBe(0);

    const active = reserve(target, 1, () => releases++);
    expect(withPointerCapture(active, () => operations++)).toBe(true);
    expect(operations).toBe(1);
    expect(ownsPointer(active)).toBe(true);
    retirePointer(active);
    retirePointer(active);
    expect(releases).toBe(1);
    expect(ownsPointer(active)).toBe(false);
    expect(isPointerAvailable(target, 1)).toBe(true);
  });

  it('holds both reservations through nested capture and the reentrant release callback', () => {
    const doc = document.implementation.createHTMLDocument();
    const target = doc.createElement('div');
    const other = doc.createElement('div');
    const order: string[] = [];
    const unconsumed = new Event('pointerdown');
    let lease!: PointerOwnership;
    lease = reserve(target, 3, () => {
      order.push('release:start');
      expect(ownsPointer(lease)).toBe(false);
      expect(isPointerAvailable(target, 4)).toBe(false);
      expect(isPointerAvailable(other, 3)).toBe(false);
      expect(reservePointer(target, 4, () => {})).toBeUndefined();
      expect(reservePointer(other, 3, () => {})).toBeUndefined();
      expect(withPointerCapture(lease, () => order.push('unexpected'))).toBe(false);
      retirePointer(lease);
      order.push('release:end');
    });

    expect(
      withPointerCapture(lease, () => {
        order.push('outer:start');
        expect(
          withPointerCapture(lease, () => {
            order.push('inner:start');
            retirePointer(lease);
            expect(ownsPointer(lease)).toBe(false);
            expect(consumePointerEvent(lease, unconsumed)).toBe(false);
            expect(isPointerAvailable(other, 4, unconsumed)).toBe(true);
            expect(isPointerAvailable(target, 4)).toBe(false);
            expect(isPointerAvailable(other, 3)).toBe(false);
            expect(reservePointer(other, 3, () => {})).toBeUndefined();
            order.push('inner:end');
          })
        ).toBe(false);
        expect(isPointerAvailable(other, 3)).toBe(false);
        order.push('outer:end');
      })
    ).toBe(false);
    expect(order).toEqual([
      'outer:start',
      'inner:start',
      'inner:end',
      'outer:end',
      'release:start',
      'release:end',
    ]);
    const successor = reserve(other, 3);
    retirePointer(lease);
    expect(ownsPointer(successor)).toBe(true);
    retirePointer(successor);
  });

  it('keeps the original document pointer and target reserved after adoption', () => {
    const originalDocument = document.implementation.createHTMLDocument();
    const nextDocument = document.implementation.createHTMLDocument();
    const target = originalDocument.createElement('div');
    const originalPeer = originalDocument.createElement('div');
    const nextPeer = nextDocument.createElement('div');
    const lease = reserve(target, 6);

    nextDocument.adoptNode(target);
    expect(target.ownerDocument).toBe(nextDocument);
    expect(isPointerAvailable(target, 8)).toBe(false);
    expect(isPointerAvailable(originalPeer, 6)).toBe(false);
    expect(reservePointer(originalPeer, 6, () => {})).toBeUndefined();
    const independent = reserve(nextPeer, 6);

    retirePointer(lease);
    expect(isPointerAvailable(originalPeer, 6)).toBe(true);
    expect(isPointerAvailable(target, 6)).toBe(false);
    const originalSuccessor = reserve(originalPeer, 6);
    const targetSuccessor = reserve(target, 8);
    retirePointer(lease);
    expect(ownsPointer(originalSuccessor)).toBe(true);
    expect(ownsPointer(targetSuccessor)).toBe(true);
    retirePointer(originalSuccessor);
    retirePointer(targetSuccessor);
    retirePointer(independent);
  });

  it('propagates capture failures while leaving an unretired lease with its owner', () => {
    const target = document.createElement('div');
    const failure = new Error('capture failed');
    let releases = 0;
    const lease = reserve(target, 9, () => releases++);
    expect(
      thrownBy(() =>
        withPointerCapture(lease, () => {
          throw failure;
        })
      )
    ).toBe(failure);
    expect(ownsPointer(lease)).toBe(true);
    expect(isPointerAvailable(target, 9)).toBe(false);
    retirePointer(lease);
    expect(releases).toBe(1);
    expect(isPointerAvailable(target, 9)).toBe(true);
  });

  it('preserves even falsy capture failures when deferred release also fails', () => {
    const target = document.createElement('div');
    for (const failure of [undefined, null, false, 0, -0, '', NaN, new Error('capture')]) {
      let releases = 0;
      const lease = reserve(target, 11, () => {
        releases++;
        throw new Error('release');
      });
      const actual = thrownBy(() =>
        withPointerCapture(lease, () => {
          retirePointer(lease);
          throw failure;
        })
      );
      expect(Object.is(actual, failure)).toBe(true);
      expect(releases).toBe(1);
      expect(ownsPointer(lease)).toBe(false);
      expect(isPointerAvailable(target, 11)).toBe(true);
      retirePointer(lease);
      expect(releases).toBe(1);
    }
  });

  it('propagates release failure and frees ownership for immediate and deferred retirement', () => {
    const target = document.createElement('div');
    for (const deferred of [false, true]) {
      let releases = 0;
      const lease = reserve(target, 12, () => {
        releases++;
        throw undefined;
      });
      if (!deferred) expect(withPointerCapture(lease, () => {})).toBe(true);
      expect(
        thrownBy(() => {
          if (deferred) withPointerCapture(lease, () => retirePointer(lease));
          else retirePointer(lease);
        })
      ).toBeUndefined();
      expect(releases).toBe(1);
      expect(ownsPointer(lease)).toBe(false);
      expect(isPointerAvailable(target, 12)).toBe(true);
      const successor = reserve(target, 12);
      retirePointer(lease);
      expect(ownsPointer(successor)).toBe(true);
      retirePointer(successor);
    }
  });
});
