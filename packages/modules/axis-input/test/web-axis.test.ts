import { describe, expect, it } from 'vitest';
import { webEdgeLayouts } from '@proto.ui/module-base';
import {
  createWebMoveGestureHost,
  bindAxis,
  type AxisGeometryHost,
  type AxisLayoutFrame,
  type AxisSample,
} from '../src/web';

describe('bindAxis configuration changes', () => {
  it('reports configuration-changed when reverse toggles before the geometry listener', () => {
    const listeners = new Map<string, (event: PointerEvent) => void>();
    const root = {
      ownerDocument: { defaultView: { addEventListener() {} } },
      isConnected: true,
      addEventListener(type: string, fn: (event: PointerEvent) => void) {
        listeners.set(type, fn);
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 100, height: 20 };
      },
      style: {},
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

  it('measures each contact start after layout movement and retains that basis until release', () => {
    const listeners = new Map<string, (event: PointerEvent) => void>();
    let bounds = { left: 100, top: 50, width: 100, height: 100 };
    const ownerDocument = { defaultView: { addEventListener() {} } };
    const geometryRoot = {
      ownerDocument,
      isConnected: true,
      getBoundingClientRect() {
        return bounds;
      },
    } as unknown as HTMLElement;
    const root = {
      ownerDocument,
      isConnected: true,
      addEventListener(type: string, fn: (event: PointerEvent) => void) {
        listeners.set(type, fn);
      },
      getBoundingClientRect() {
        throw new Error('input is not the geometry root');
      },
      style: {},
      setPointerCapture() {},
      hasPointerCapture() {
        return true;
      },
      releasePointerCapture() {},
    } as unknown as HTMLElement;
    const geometry: AxisGeometryHost = {
      current: () => ({
        generation: 1,
        revision: 0,
        measurable: true,
        bounds: { left: 0, top: 0, width: 100, height: 100 } as DOMRect,
        root: geometryRoot,
      }),
      listen() {},
    };
    const reports: AxisSample[] = [];
    const life = new AbortController();
    bindAxis(
      geometry,
      root,
      life.signal,
      'both',
      () => ({}),
      (sample) => reports.push(sample)
    );
    const send = (type: string, x: number, y: number) =>
      listeners.get(type)!({
        pointerId: 1,
        button: 0,
        isPrimary: true,
        clientX: x,
        clientY: y,
      } as PointerEvent);

    send('pointerdown', 125, 75);
    bounds = { left: 200, top: 150, width: 100, height: 100 };
    send('pointermove', 150, 100);
    send('pointerup', 150, 100);
    send('pointerdown', 225, 175);
    expect(
      reports.map(({ phase, ratioX, ratioY, totalX, totalY }) => [
        phase,
        ratioX,
        ratioY,
        totalX,
        totalY,
      ])
    ).toEqual([
      ['start', 0.25, 0.25, 0, 0],
      ['move', 0.5, 0.5, 0.25, 0.25],
      ['end', 0.5, 0.5, 0.25, 0.25],
      ['start', 0.25, 0.25, 0, 0],
    ]);
    life.abort();
  });

  it('does not acquire a contact when the view retires during its physical measurement', () => {
    const listeners = new Map<string, (event: PointerEvent) => void>();
    const life = new AbortController();
    let captures = 0;
    const ownerDocument = { defaultView: { addEventListener() {} } };
    const geometryRoot = {
      ownerDocument,
      isConnected: true,
      getBoundingClientRect() {
        life.abort();
        return { left: 0, top: 0, width: 100, height: 100 };
      },
    } as unknown as HTMLElement;
    const root = {
      ownerDocument,
      isConnected: true,
      addEventListener(type: string, fn: (event: PointerEvent) => void) {
        listeners.set(type, fn);
      },
      style: {},
      setPointerCapture() {
        captures++;
      },
      hasPointerCapture() {
        return false;
      },
      releasePointerCapture() {},
    } as unknown as HTMLElement;
    const geometry: AxisGeometryHost = {
      current: () => ({
        generation: 1,
        revision: 0,
        measurable: true,
        bounds: { left: 0, top: 0, width: 100, height: 100 } as DOMRect,
        root: geometryRoot,
      }),
      listen() {},
    };
    const reports: AxisSample[] = [];
    bindAxis(
      geometry,
      root,
      life.signal,
      'both',
      () => ({}),
      (sample) => reports.push(sample)
    );
    listeners.get('pointerdown')!({
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 25,
      clientY: 25,
    } as PointerEvent);
    expect(captures).toBe(0);
    expect(reports).toEqual([]);
  });
});

function testDocument() {
  const blurs: (() => void)[] = [];
  return {
    defaultView: {
      addEventListener(type: string, listener: () => void) {
        if (type === 'blur') blurs.push(listener);
      },
    },
    blur() {
      for (const listener of blurs) listener();
    },
  };
}

function axisFixture(document = testDocument(), mode: 'both' | 'vertical' = 'both') {
  const listeners = new Map<string, (event: PointerEvent) => void>();
  const captured = new Set<number>();
  const calls = { captures: [] as number[], releases: [] as number[], measurements: 0 };
  const hooks: {
    measure: (() => void) | undefined;
    capture: ((id: number) => void) | undefined;
    release: ((id: number) => void) | undefined;
    configure: (() => void) | undefined;
    current: (() => void) | undefined;
    report: ((sample: AxisSample) => void) | undefined;
  } = {
    measure: undefined,
    capture: undefined,
    release: undefined,
    configure: undefined,
    current: undefined,
    report: undefined,
  };
  const input = {
    ownerDocument: document,
    isConnected: true,
    addEventListener(type: string, listener: (event: PointerEvent) => void) {
      listeners.set(type, listener);
    },
    getBoundingClientRect() {
      throw new Error('input is not the geometry root');
    },
    style: {},
    setPointerCapture(id: number) {
      calls.captures.push(id);
      captured.add(id);
      hooks.capture?.(id);
    },
    hasPointerCapture(id: number) {
      return captured.has(id);
    },
    releasePointerCapture(id: number) {
      calls.releases.push(id);
      captured.delete(id);
      hooks.release?.(id);
    },
  };
  const bounds = { left: 100, top: 50, width: 100, height: 100 };
  const physical = {
    ownerDocument: document,
    isConnected: true,
    getBoundingClientRect() {
      calls.measurements++;
      hooks.measure?.();
      return bounds;
    },
  };
  let frame: AxisLayoutFrame = {
    generation: 1,
    revision: 1,
    measurable: true,
    root: physical as unknown as HTMLElement,
    bounds: { left: 0, top: 0, width: 100, height: 100 } as DOMRect,
  };
  let notify: ((frame: AxisLayoutFrame) => void) | undefined;
  const geometry: AxisGeometryHost = {
    current() {
      hooks.current?.();
      return { ...frame };
    },
    listen(_signal, listener) {
      notify = listener;
    },
  };
  const configuration = { disabled: false, reverse: false };
  const reports: AxisSample[] = [];
  const life = new AbortController();
  bindAxis(
    geometry,
    input as unknown as HTMLElement,
    life.signal,
    mode,
    () => {
      hooks.configure?.();
      return { ...configuration };
    },
    (sample) => {
      reports.push(sample);
      hooks.report?.(sample);
    }
  );
  return {
    document,
    input,
    physical,
    bounds,
    calls,
    hooks,
    configuration,
    reports,
    life,
    replaceFrame(patch: Partial<AxisLayoutFrame>, notifyListeners = true) {
      frame = { ...frame, ...patch };
      if (notifyListeners) notify?.({ ...frame });
    },
    loseCapture(id: number) {
      captured.delete(id);
    },
    dispatch(type: string, event: PointerEvent) {
      listeners.get(type)?.(event);
    },
    send(type: string, id = 1, x = 125, y = 75, timeStamp = 0) {
      listeners.get(type)?.({
        pointerId: id,
        button: 0,
        isPrimary: true,
        clientX: x,
        clientY: y,
        timeStamp,
      } as PointerEvent);
    },
  };
}

function nativePointer(type: string) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    clientX: 25,
    clientY: 25,
  });
}

function installCapture(element: HTMLElement) {
  const captured = new Set<number>();
  element.setPointerCapture = (id) => {
    captured.add(id);
  };
  element.hasPointerCapture = (id) => captured.has(id);
  element.releasePointerCapture = (id) => {
    captured.delete(id);
  };
}

function nativeCollisionFixture() {
  const originalDocument = document.implementation.createHTMLDocument('axis origin');
  const input = originalDocument.createElement('div');
  const geometryRoot = originalDocument.createElement('div');
  const moveTarget = document.createElement('div');
  originalDocument.body.append(input, geometryRoot);
  document.body.append(moveTarget);
  installCapture(input);
  installCapture(moveTarget);
  const bounds = { left: 0, top: 0, width: 100, height: 100 } as DOMRect;
  geometryRoot.getBoundingClientRect = () => bounds;
  const geometry: AxisGeometryHost = {
    current: () => ({ generation: 1, revision: 1, measurable: true, bounds, root: geometryRoot }),
    listen() {},
  };
  const reports: AxisSample[] = [];
  const life = new AbortController();
  bindAxis(
    geometry,
    input,
    life.signal,
    'both',
    () => ({}),
    (sample) => reports.push(sample)
  );
  const moves: string[] = [];
  const moveLease = createWebMoveGestureHost().attach({
    target: moveTarget,
    axis: 'horizontal',
    activation: 'immediate',
    onStart: () => moves.push('start'),
    onMove: () => moves.push('move'),
    onEnd: () => moves.push('end'),
    onCancel: () => moves.push('cancel'),
  });
  return {
    originalDocument,
    input,
    geometryRoot,
    moveTarget,
    bounds,
    reports,
    moves,
    recovery() {
      const target = originalDocument.createElement('div');
      originalDocument.body.append(target);
      installCapture(target);
      const recoveryLife = new AbortController();
      const recoveryReports: AxisSample[] = [];
      const recoveryGeometry: AxisGeometryHost = {
        current: () => ({ generation: 1, revision: 1, measurable: true, bounds }),
        listen() {},
      };
      bindAxis(
        recoveryGeometry,
        target,
        recoveryLife.signal,
        'both',
        () => ({}),
        (sample) => recoveryReports.push(sample)
      );
      return { target, reports: recoveryReports, life: recoveryLife };
    },
    dispose() {
      life.abort();
      moveLease.dispose();
      moveTarget.remove();
    },
  };
}

describe('bindAxis ownership and physical geometry', () => {
  it('uses supplied bounds when an external geometry host has no root', () => {
    const listeners = new Map<string, (event: PointerEvent) => void>();
    const root = {
      ownerDocument: testDocument(),
      isConnected: true,
      addEventListener(type: string, listener: (event: PointerEvent) => void) {
        listeners.set(type, listener);
      },
      getBoundingClientRect() {
        throw new Error('unexpected input measurement');
      },
      style: {},
      setPointerCapture() {},
      hasPointerCapture() {
        return true;
      },
      releasePointerCapture() {},
    } as unknown as HTMLElement;
    const bounds = { left: 0, top: 0, width: 100, height: 100 };
    const geometry: AxisGeometryHost = {
      current: () => ({ generation: 1, revision: 1, measurable: true, bounds: bounds as DOMRect }),
      listen() {},
    };
    const reports: AxisSample[] = [];
    const life = new AbortController();
    bindAxis(
      geometry,
      root,
      life.signal,
      'horizontal',
      () => ({}),
      (sample) => reports.push(sample)
    );
    const send = (type: string, x: number) =>
      listeners.get(type)!({
        pointerId: 1,
        button: 0,
        isPrimary: true,
        clientX: x,
        clientY: 0,
      } as PointerEvent);

    send('pointerdown', 25);
    bounds.left = 100;
    bounds.width = 200;
    send('pointermove', 50);
    send('pointerup', 50);
    send('pointerdown', 150);
    expect(reports.map(({ phase, ratioX, totalX }) => [phase, ratioX, totalX])).toEqual([
      ['start', 0.25, 0],
      ['move', 0.5, 0.25],
      ['end', 0.5, 0.25],
      ['start', 0.25, 0],
    ]);
    life.abort();
  });

  it('ends with the speed of the last 80 ms on both axes, and with 0 after a rest', () => {
    const fixture = axisFixture();
    for (const rest of [8, 200]) {
      fixture.send('pointerdown', 1, 110, 60, 1000);
      fixture.send('pointermove', 1, 120, 60, 1400);
      fixture.send('pointermove', 1, 130, 70, 1420);
      fixture.send('pointermove', 1, 140, 80, 1440);
      fixture.send('pointerup', 1, 140, 80, 1440 + rest);
    }
    const speeds = fixture.reports.map((sample) =>
      [sample.velocityX, sample.velocityY].map((speed) => Number(speed.toFixed(9)))
    );
    expect(speeds).toEqual([5, 0].flatMap((speed) => [...Array(4).fill([0, 0]), [speed, speed]]));
    fixture.life.abort();
  });

  it('tells what is drawn of a settling edge panel and counts its way from the edge', () => {
    const fixture = axisFixture(testDocument(), 'vertical');
    let drawn: number | undefined = 0.4;
    webEdgeLayouts.set(fixture.physical, { progress: () => drawn, gap: () => 25 });
    fixture.send('pointerdown', 1, 110, 60);
    fixture.send('pointermove', 1, 110, 110);
    fixture.send('pointerup', 1, 110, 110);
    drawn = undefined;
    fixture.send('pointerdown', 1, 110, 60);
    expect(fixture.reports.map((sample) => [sample.layoutProgress, sample.totalY])).toEqual([
      [0.4, 0],
      [-1, 0.4],
      [-1, 0.4],
      [-1, 0],
    ]);
    fixture.life.abort();
  });

  it('preserves the accepted physical bounds across movement and frame revisions', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    fixture.bounds.left = 200;
    fixture.bounds.top = 150;
    fixture.replaceFrame({ revision: 2 });
    fixture.send('pointermove', 1, 150, 100);
    fixture.send('pointerup', 1, 150, 100);
    expect(fixture.calls.measurements).toBe(1);
    fixture.send('pointerdown', 1, 225, 175);
    expect(fixture.calls.measurements).toBe(2);
    expect(
      fixture.reports.map(({ phase, revision, ratioX, ratioY, totalX, totalY }) => [
        phase,
        revision,
        ratioX,
        ratioY,
        totalX,
        totalY,
      ])
    ).toEqual([
      ['start', 1, 0.25, 0.25, 0, 0],
      ['move', 2, 0.5, 0.5, 0.25, 0.25],
      ['end', 2, 0.5, 0.5, 0.25, 0.25],
      ['start', 2, 0.25, 0.25, 0, 0],
    ]);
    fixture.life.abort();
  });

  it.each(['notified', 'silent'] as const)(
    'rejects a %s frame replacement during geometry measurement',
    (kind) => {
      const fixture = axisFixture();
      fixture.hooks.measure = () => {
        fixture.hooks.measure = undefined;
        fixture.replaceFrame({ revision: 2 }, kind === 'notified');
      };
      fixture.send('pointerdown');
      expect(fixture.calls.captures).toEqual([]);
      expect(fixture.reports).toEqual([]);

      fixture.send('pointerdown');
      expect(fixture.reports).toMatchObject([{ phase: 'start', revision: 2, ratioX: 0.25 }]);
      fixture.life.abort();
    }
  );

  it.each(['input', 'physical'] as const)(
    'rejects a start when the %s root disconnects during capture',
    (part) => {
      const fixture = axisFixture();
      fixture.hooks.capture = () => {
        fixture.hooks.capture = undefined;
        fixture[part].isConnected = false;
      };
      fixture.send('pointerdown');
      expect(fixture.calls.captures).toEqual([1]);
      expect(fixture.calls.releases).toEqual([1]);
      expect(fixture.reports).toEqual([]);

      fixture[part].isConnected = true;
      fixture.send('pointerdown');
      expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
      fixture.life.abort();
    }
  );

  it.each(['frame', 'configuration'] as const)(
    'rejects a start when capture changes its %s',
    (kind) => {
      const fixture = axisFixture();
      fixture.hooks.capture = () => {
        fixture.hooks.capture = undefined;
        if (kind === 'frame') fixture.replaceFrame({ generation: 2 }, false);
        else fixture.configuration.reverse = true;
      };
      fixture.send('pointerdown');
      expect(fixture.calls.releases).toEqual([1]);
      expect(fixture.reports).toEqual([]);
      fixture.send('pointerdown');
      expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
      fixture.life.abort();
    }
  );

  it('rechecks configuration changed by the final frame lookup before capture', () => {
    const fixture = axisFixture();
    let reads = 0;
    fixture.hooks.configure = () => {
      if (++reads !== 2) return;
      fixture.hooks.configure = undefined;
      fixture.hooks.current = () => {
        fixture.hooks.current = undefined;
        fixture.configuration.reverse = true;
      };
    };
    fixture.send('pointerdown');
    expect(fixture.calls.captures).toEqual([]);
    expect(fixture.reports).toEqual([]);
    fixture.send('pointerdown');
    expect(fixture.reports).toMatchObject([{ phase: 'start', ratioX: 0.75 }]);
    fixture.life.abort();
  });

  it('does not publish a move when its last frame lookup changes configuration', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    let reads = 0;
    fixture.hooks.current = () => {
      if (++reads !== 2) return;
      fixture.hooks.current = undefined;
      fixture.configuration.reverse = true;
    };
    fixture.send('pointermove');
    expect(fixture.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
      ['start', ''],
      ['cancel', 'configuration-changed'],
    ]);
  });

  it('does not publish a stale revision when final configuration triggers a replacement', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    let reads = 0;
    fixture.hooks.configure = () => {
      if (++reads !== 2) return;
      fixture.hooks.configure = undefined;
      fixture.replaceFrame({ revision: 2 });
    };
    fixture.send('pointermove');
    expect(fixture.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
      ['start', ''],
      ['cancel', 'invalid-geometry'],
    ]);
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture', 'blur'] as const)(
    'retires a pending attempt on %s without admitting a nested down',
    (ending) => {
      const fixture = axisFixture();
      fixture.hooks.measure = () => {
        fixture.hooks.measure = undefined;
        if (ending === 'blur') fixture.document.blur();
        else fixture.send(ending);
        fixture.send('pointerdown', 2);
      };
      fixture.send('pointerdown');
      expect(fixture.calls.captures).toEqual([]);
      expect(fixture.calls.releases).toEqual([]);
      expect(fixture.reports).toEqual([]);

      fixture.send('pointerdown', 2);
      expect(fixture.calls.captures).toEqual([2]);
      expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
      fixture.life.abort();
    }
  );

  it('ignores another pointer ending while a start is pending', () => {
    const fixture = axisFixture();
    fixture.hooks.measure = () => {
      fixture.hooks.measure = undefined;
      fixture.send('pointerup', 2);
    };
    fixture.send('pointerdown');
    expect(fixture.calls.captures).toEqual([1]);
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
    fixture.life.abort();
  });

  it.each(['configure', 'measure'] as const)(
    'reserves before reentrant %s and keeps the first pending down',
    (stage) => {
      const document = testDocument();
      const first = axisFixture(document);
      const other = axisFixture(document);
      first.hooks[stage] = () => {
        first.hooks[stage] = undefined;
        first.send('pointerdown', 2);
        other.send('pointerdown');
      };
      first.send('pointerdown');
      expect(first.calls.captures).toEqual([1]);
      expect(first.reports.map(({ phase }) => phase)).toEqual(['start']);
      expect(other.calls.captures).toEqual([]);
      first.send('pointerup');
      other.send('pointerdown');
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.life.abort();
    }
  );

  it.each(['pointerup', 'abort'] as const)(
    'holds ownership through reentrant %s during capture and release',
    (ending) => {
      const document = testDocument();
      const first = axisFixture(document);
      const other = axisFixture(document);
      const competingCaptures: number[] = [];
      let inCapture = false;
      let releasedDuringCapture = false;
      first.hooks.capture = () => {
        inCapture = true;
        if (ending === 'abort') first.life.abort();
        else first.send('pointerup');
        other.send('pointerdown');
        competingCaptures.push(other.calls.captures.length);
        inCapture = false;
      };
      first.hooks.release = () => {
        releasedDuringCapture = inCapture;
        other.send('pointerdown');
        competingCaptures.push(other.calls.captures.length);
      };
      first.send('pointerdown');
      expect(first.reports).toEqual([]);
      expect(first.calls.releases).toEqual([1]);
      expect(releasedDuringCapture).toBe(false);
      expect(competingCaptures).toEqual([0, 0]);
      expect(other.reports).toEqual([]);

      other.send('pointerdown');
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.life.abort();
    }
  );

  it.each(['disabled', 'unmeasurable', 'capture-failed', 'capture-aborted'] as const)(
    'leaves a %s down event available to another binding',
    (condition) => {
      const document = testDocument();
      const first = axisFixture(document);
      const other = axisFixture(document);
      if (condition === 'disabled') first.configuration.disabled = true;
      else if (condition === 'unmeasurable') first.replaceFrame({ measurable: false }, false);
      else if (condition === 'capture-failed')
        first.hooks.capture = () => {
          throw undefined;
        };
      else first.hooks.capture = () => first.life.abort();
      const event = {
        pointerId: 1,
        button: 0,
        isPrimary: true,
        clientX: 125,
        clientY: 75,
      } as PointerEvent;
      first.dispatch('pointerdown', event);
      expect(first.reports).toEqual([]);
      other.dispatch('pointerdown', event);
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.life.abort();
    }
  );

  it('does not let the same down event reach another binding after synchronous start abort', () => {
    const document = testDocument();
    const first = axisFixture(document);
    const other = axisFixture(document);
    first.hooks.report = (sample) => {
      if (sample.phase === 'start') first.life.abort();
    };
    const event = {
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 125,
      clientY: 75,
    } as PointerEvent;
    first.dispatch('pointerdown', event);
    expect(first.reports.map(({ phase }) => phase)).toEqual(['start', 'cancel']);
    expect(first.calls.releases).toEqual([1]);
    other.dispatch('pointerdown', event);
    expect(other.calls.captures).toEqual([]);
    expect(other.reports).toEqual([]);

    other.send('pointerdown');
    expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
    other.life.abort();
  });

  it.each(['pointerup', 'pointercancel'] as const)(
    'does not let an old %s terminate a synchronously started successor',
    (ending) => {
      const document = testDocument();
      const first = axisFixture(document);
      const other = axisFixture(document);
      first.send('pointerdown');
      first.hooks.report = (sample) => {
        if (sample.phase === (ending === 'pointerup' ? 'end' : 'cancel')) {
          first.hooks.report = undefined;
          other.send('pointerdown');
        }
      };
      const event = { pointerId: 1, clientX: 125, clientY: 75 } as PointerEvent;
      first.dispatch(ending, event);
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.dispatch(ending, event);
      other.send('pointermove', 1, 150, 100);
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start', 'move']);
      other.send('pointerup');
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start', 'move', 'end']);
    }
  );

  it('does not deliver an old move to a successor started by that move', () => {
    const document = testDocument();
    const first = axisFixture(document);
    const other = axisFixture(document);
    first.send('pointerdown');
    first.hooks.report = (sample) => {
      if (sample.phase !== 'move') return;
      first.hooks.report = undefined;
      first.life.abort();
      other.send('pointerdown');
    };
    const event = { pointerId: 1, clientX: 150, clientY: 100 } as PointerEvent;
    first.dispatch('pointermove', event);
    other.dispatch('pointermove', event);
    expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
    other.send('pointerup');
    expect(other.reports.map(({ phase }) => phase)).toEqual(['start', 'end']);
  });

  it.each(['pointerup', 'pointercancel'] as const)(
    'consumes %s when it retires a pending attempt before a successor starts',
    (ending) => {
      const document = testDocument();
      const first = axisFixture(document);
      const other = axisFixture(document);
      const event = { pointerId: 1, clientX: 125, clientY: 75 } as PointerEvent;
      first.hooks.measure = () => {
        first.hooks.measure = undefined;
        first.dispatch(ending, event);
        other.send('pointerdown');
      };
      first.send('pointerdown');
      expect(first.reports).toEqual([]);
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.dispatch(ending, event);
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
      other.send('pointerup');
      expect(other.reports.map(({ phase }) => phase)).toEqual(['start', 'end']);
    }
  );

  it('leaves an unrelated lost-capture event available to its actual owner', () => {
    const document = testDocument();
    const first = axisFixture(document);
    const other = axisFixture(document);
    first.send('pointerdown', 1);
    other.send('pointerdown', 2);
    other.loseCapture(2);
    const event = { pointerId: 2 } as PointerEvent;
    first.dispatch('lostpointercapture', event);
    other.dispatch('lostpointercapture', event);
    expect(other.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
      ['start', ''],
      ['cancel', 'lostpointercapture'],
    ]);
    first.life.abort();
  });

  it('silently rejects a capture failure and releases its attempted capture', () => {
    const fixture = axisFixture();
    fixture.hooks.capture = () => {
      fixture.hooks.capture = undefined;
      throw undefined;
    };
    fixture.send('pointerdown');
    expect(fixture.reports).toEqual([]);
    expect(fixture.calls.releases).toEqual([1]);
    fixture.send('pointerdown');
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
    fixture.life.abort();
  });

  it('ignores a late lost-capture event during a successor capture that is already held', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    fixture.send('pointerup');
    fixture.hooks.capture = () => {
      fixture.hooks.capture = undefined;
      fixture.send('lostpointercapture');
    };
    fixture.send('pointerdown');
    fixture.send('pointermove', 1, 150, 100);
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start', 'end', 'start', 'move']);
    fixture.life.abort();
  });

  it('retires a pending capture when the native capture was actually lost', () => {
    const fixture = axisFixture();
    fixture.hooks.capture = () => {
      fixture.hooks.capture = undefined;
      fixture.loseCapture(1);
      fixture.send('lostpointercapture');
    };
    fixture.send('pointerdown');
    expect(fixture.reports).toEqual([]);
    fixture.send('pointerdown');
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
    fixture.life.abort();
  });

  it('does not let a late lost-capture event cancel a captured successor', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    fixture.send('pointerup');
    fixture.send('pointerdown');
    fixture.send('lostpointercapture');
    fixture.send('pointermove', 1, 150, 100);
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start', 'end', 'start', 'move']);

    fixture.loseCapture(1);
    fixture.send('lostpointercapture');
    fixture.send('lostpointercapture');
    expect(fixture.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
      ['start', ''],
      ['end', ''],
      ['start', ''],
      ['move', ''],
      ['cancel', 'lostpointercapture'],
    ]);
  });

  it('keeps the original document reserved while an adopted input is released', () => {
    const originalDocument = testDocument();
    const first = axisFixture(originalDocument);
    const other = axisFixture(originalDocument);
    let nestedCaptures = -1;
    first.send('pointerdown');
    first.hooks.release = () => {
      other.send('pointerdown');
      nestedCaptures = other.calls.captures.length;
    };
    first.input.ownerDocument = testDocument();
    first.send('pointermove');
    expect(first.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
      ['start', ''],
      ['cancel', 'invalid-geometry'],
    ]);
    expect(nestedCaptures).toBe(0);
    other.send('pointerdown');
    expect(other.reports.map(({ phase }) => phase)).toEqual(['start']);
    other.life.abort();
  });

  it('rejects a pointerdown whose dispatch document is stale after capture adoption', () => {
    const fixture = nativeCollisionFixture();
    try {
      fixture.input.addEventListener(
        'pointerdown',
        () => {
          document.adoptNode(fixture.input);
          fixture.moveTarget.append(fixture.input);
        },
        { capture: true, once: true }
      );
      const event = nativePointer('pointerdown');
      Object.defineProperty(event, 'composedPath', {
        configurable: true,
        value: () => [fixture.input, fixture.originalDocument],
      });
      fixture.input.dispatchEvent(event);
      expect(fixture.reports).toEqual([]);
      expect(fixture.input.hasPointerCapture(1)).toBe(false);
    } finally {
      fixture.dispose();
    }
  });

  it.each(['input', 'geometry'] as const)(
    'retires an active owner when its %s is adopted after another document consumes a move',
    (part) => {
      const fixture = nativeCollisionFixture();
      const recovery = fixture.recovery();
      try {
        fixture.input.dispatchEvent(nativePointer('pointerdown'));
        fixture.moveTarget.dispatchEvent(nativePointer('pointerdown'));
        expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start']);
        expect(fixture.moves).toEqual(['start']);

        const event = nativePointer('pointermove');
        if (part === 'input') {
          document.adoptNode(fixture.input);
          fixture.moveTarget.append(fixture.input);
          fixture.input.dispatchEvent(event);
        } else {
          document.adoptNode(fixture.geometryRoot);
          fixture.moveTarget.append(fixture.geometryRoot);
          fixture.moveTarget.dispatchEvent(event);
          fixture.input.dispatchEvent(event);
        }
        expect(fixture.moves).toEqual(['start', 'move']);
        expect(fixture.reports.map(({ phase, reason }) => [phase, reason])).toEqual([
          ['start', ''],
          ['cancel', 'invalid-geometry'],
        ]);
        recovery.target.dispatchEvent(nativePointer('pointerdown'));
        expect(recovery.reports.map(({ phase }) => phase)).toEqual(['start']);
      } finally {
        recovery.life.abort();
        recovery.target.remove();
        fixture.dispose();
      }
    }
  );

  it.each([
    ['input', 'pointermove'],
    ['geometry', 'pointermove'],
    ['input', 'pointerup'],
    ['geometry', 'pointerup'],
    ['input', 'pointercancel'],
    ['geometry', 'pointercancel'],
  ] as const)(
    'retires a pending owner immediately when its %s is adopted during a consumed %s',
    (part, type) => {
      const fixture = nativeCollisionFixture();
      const recovery = fixture.recovery();
      try {
        fixture.moveTarget.dispatchEvent(nativePointer('pointerdown'));
        expect(fixture.moves).toEqual(['start']);
        fixture.geometryRoot.getBoundingClientRect = () => {
          const event = nativePointer(type);
          if (part === 'input') {
            document.adoptNode(fixture.input);
            fixture.moveTarget.append(fixture.input);
            fixture.input.dispatchEvent(event);
          } else {
            document.adoptNode(fixture.geometryRoot);
            fixture.moveTarget.append(fixture.geometryRoot);
            fixture.moveTarget.dispatchEvent(event);
            fixture.input.dispatchEvent(event);
          }
          recovery.target.dispatchEvent(nativePointer('pointerdown'));
          return fixture.bounds;
        };
        fixture.input.dispatchEvent(nativePointer('pointerdown'));
        expect(fixture.moves).toEqual([
          'start',
          type === 'pointermove' ? 'move' : type === 'pointerup' ? 'end' : 'cancel',
        ]);
        expect(fixture.reports).toEqual([]);
        expect(recovery.reports.map(({ phase }) => phase)).toEqual(['start']);
      } finally {
        recovery.life.abort();
        recovery.target.remove();
        fixture.dispose();
      }
    }
  );

  it('does not let a reentrant end and new start be canceled by an old move', () => {
    const fixture = axisFixture();
    fixture.send('pointerdown');
    fixture.hooks.configure = () => {
      fixture.hooks.configure = undefined;
      fixture.send('pointerup');
      fixture.send('pointerdown');
      fixture.configuration.disabled = true;
    };
    fixture.send('pointermove');
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start', 'end', 'start']);
    fixture.configuration.disabled = false;
    fixture.send('pointerup');
    expect(fixture.reports.map(({ phase }) => phase)).toEqual(['start', 'end', 'start', 'end']);
  });
});

describe('bindAxis direction and readOnly', () => {
  const contact = (mode: string, options: () => object) => {
    const root = document.body.appendChild(document.createElement('div'));
    const bounds = { left: 0, top: 0, width: 100, height: 100 } as DOMRect;
    root.setPointerCapture = root.releasePointerCapture = () => {};
    root.hasPointerCapture = () => true;
    root.getBoundingClientRect = () => bounds;
    const reports: AxisSample[] = [];
    const life = new AbortController();
    bindAxis(
      {
        current: () => ({ generation: 1, revision: 1, measurable: true, bounds, root }),
        listen() {},
      },
      root,
      life.signal,
      mode,
      options,
      (sample) => reports.push(sample)
    );
    return {
      reports,
      resize(width: number) {
        root.style.width = `${width}px`;
        bounds.width = width;
      },
      send(type: string, clientX: number, clientY: number, keys = {}) {
        const event = new MouseEvent(type, { clientX, clientY, button: 0, ...keys });
        Object.assign(event, { pointerId: 1, isPrimary: true });
        root.dispatchEvent(event);
      },
      end() {
        life.abort();
        root.remove();
      },
    };
  };

  it('counts a right-to-left horizontal axis from the right and leaves the vertical one alone', () => {
    const { reports, send, end } = contact('both', () => ({ direction: 'rtl' }));
    send('pointerdown', 20, 20);
    send('pointermove', 30, 30);
    end();
    expect(reports.slice(0, 2)).toMatchObject([
      { phase: 'start', ratioX: 0.8, ratioY: 0.2 },
      { phase: 'move', ratioX: 0.7, ratioY: 0.3, deltaX: -0.1, deltaY: 0.1 },
    ]);
  });

  it('gives the contact in pixels of the region, whichever way the axis counts', () => {
    const { reports, send, end } = contact('horizontal', () => ({ reverse: true }));
    send('pointerdown', 20, 20);
    send('pointerup', 20, 20);
    send('pointerdown', 22, 20);
    send('pointermove', 32, 15, { altKey: true });
    end();
    expect(reports.slice(1, 4)).toMatchObject([
      { phase: 'end', pressCount: 1 },
      { phase: 'start', x: 22, y: 20, distanceX: 0, pressCount: 2, altKey: false },
      { phase: 'move', x: 32, y: 15, distanceX: 10, distanceY: -5, pressCount: 2, altKey: true },
    ]);
  });

  it('ignores direction on a vertical axis', () => {
    let direction = 'ltr';
    const { reports, send, end } = contact('vertical', () => ({ direction }));
    send('pointerdown', 20, 20);
    direction = 'rtl';
    send('pointermove', 30, 30);
    end();
    expect(reports.slice(0, 2)).toMatchObject([{ phase: 'start' }, { phase: 'move', ratioY: 0.3 }]);
  });

  it('cancels once when a live contact basis changes and measures the next contact', () => {
    let contactBasis = 'preserve-start';
    const { reports, send, end, resize } = contact('horizontal', () => ({ contactBasis }));
    resize(100);
    send('pointerdown', 20, 20);
    send('pointermove', 25, 20);
    contactBasis = 'cancel-on-extent-change';
    send('pointermove', 30, 20);
    send('pointerup', 30, 20);
    send('pointerdown', 20, 20);
    resize(120);
    send('pointerup', 30, 20);
    end();
    expect(reports).toMatchObject([
      { phase: 'start' },
      { phase: 'move' },
      { phase: 'cancel', reason: 'configuration-changed' },
      { phase: 'start' },
      { phase: 'cancel', reason: 'basis-changed' },
    ]);
  });

  it('cancels a held gesture when its epoch changes', () => {
    let epoch = 0;
    const { reports, send, end } = contact('horizontal', () => ({ epoch }));
    send('pointerdown', 20, 20);
    epoch = 1;
    send('pointermove', 30, 20);
    end();
    expect(reports).toMatchObject([
      { phase: 'start' },
      { phase: 'cancel', reason: 'configuration-changed' },
    ]);
  });

  it('starts no gesture while read-only and cancels a held one', () => {
    let readOnly = true;
    const { reports, send, end } = contact('horizontal', () => ({ readOnly }));
    send('pointerdown', 20, 20);
    expect(reports).toEqual([]);
    readOnly = false;
    send('pointerdown', 20, 20);
    readOnly = true;
    send('pointermove', 30, 20);
    end();
    expect(reports).toMatchObject([{ phase: 'start' }, { phase: 'cancel', reason: 'disabled' }]);
  });
});
