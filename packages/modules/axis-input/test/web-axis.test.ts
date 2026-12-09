import { describe, expect, it } from 'vitest';
import { bindAxis, type AxisGeometryHost, type AxisSample } from '../src/web';

describe('bindAxis configuration changes', () => {
  it('reports configuration-changed when reverse toggles before the geometry listener', () => {
    const listeners = new Map<string, (event: PointerEvent) => void>();
    const root = {
      ownerDocument: { defaultView: { addEventListener() {} } },
      addEventListener(type: string, fn: (event: PointerEvent) => void) {
        listeners.set(type, fn);
      },
      setPointerCapture() {},
      hasPointerCapture() {
        return true;
      },
      releasePointerCapture() {},
    } as unknown as HTMLElement;
    let measurable = true;
    const geometry: AxisGeometryHost = {
      current: () => ({
        generation: 1,
        revision: 1,
        measurable,
        bounds: { left: 0, top: 0, width: 100, height: 20 } as DOMRect,
      }),
      listen() {},
    };
    let reverse = false;
    const reports: AxisSample[] = [];
    const life = new AbortController();
    bindAxis(
      geometry,
      root,
      life.signal,
      'horizontal',
      () => ({ disabled: false, reverse }),
      (facts) => reports.push(facts)
    );

    measurable = false;
    listeners.get('pointerdown')!({
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 25,
      clientY: 10,
    } as PointerEvent);
    expect(reports).toEqual([]);
    measurable = true;
    listeners.get('pointerdown')!({
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 25,
      clientY: 10,
    } as PointerEvent);
    reverse = true;
    listeners.get('pointermove')!({
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 50,
      clientY: 10,
    } as PointerEvent);

    expect(reports).toHaveLength(2);
    expect(reports[1]).toMatchObject({ phase: 'cancel', reason: 'configuration-changed' });
    life.abort();
  });
});
