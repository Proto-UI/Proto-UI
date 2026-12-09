import { describe, expect, it } from 'vitest';
import { WindowCoordinator, type ScrollGeometryHost, type WindowInputs } from '../src/web';

describe('WindowCoordinator anchor bounds', () => {
  it('does not corrupt the anchor when prepending items during negative overscroll', () => {
    const root = document.createElement('div');
    Object.defineProperties(root, {
      clientHeight: { value: 200 },
      scrollTop: { configurable: true, writable: true, value: -150 },
    });
    const frame = { generation: 1, revision: 1, root, measurable: true };
    let update: (() => void) | undefined;
    const geometry: ScrollGeometryHost = {
      current: () => frame,
      listen(_signal, listener) {
        update = () => listener(frame);
      },
    };
    let inputs: WindowInputs = {
      keys: ['a', 'b', 'c', 'd'],
      itemExtent: 100,
      overscan: 0,
      preserveAnchor: true,
    };
    const coordinator = new WindowCoordinator();
    const life = new AbortController();
    coordinator.attach(
      geometry,
      root,
      life.signal,
      'vertical',
      () => inputs,
      () => {}
    );
    update!();
    expect(coordinator.commit(coordinator.request!, coordinator.request!.keys)).toBe(true);

    inputs = { ...inputs, keys: ['x', 'a', 'b', 'c', 'd'] };
    update!();

    expect(coordinator.request).toMatchObject({ start: 0, end: 2, keys: ['x', 'a'] });
    expect(coordinator.commit(coordinator.request!, coordinator.request!.keys)).toBe(true);
    expect(root.scrollTop).toBe(-150);
    life.abort();
  });
});
