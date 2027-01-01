import { expect, it } from 'vitest';
import { createAnatomyFamily, definePrototype, type AxisInputSample } from '@proto.ui/core';
import {
  createAnatomyFamily as createAuthoredFamily,
  definePrototype as defineAuthored,
  type AxisSample,
} from '@proto.ui/core/authoring';
import { asAxisInput } from '@proto.ui/hooks';
import type { ScrollMount, ScrollTree } from './scroll-catalog-conformance';

/** Synthetic geometry only: exercises real Adapter/runtime/anatomy/host/callback routing. */
export function axisInputConformance(
  name: string,
  mount: (tree: ScrollTree[]) => Promise<ScrollMount>
) {
  it(`${name}: one input owner retains the original authored part across capture and revokes detached origins`, async () => {
    const family = createAnatomyFamily(`axis-origin-${name}`, {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        track: { cardinality: { min: 1, max: 1 } },
        origin: { cardinality: { min: 0, max: '*' } },
      },
    });
    const samples: AxisInputSample[] = [];
    const root = definePrototype({
      name: `axis-origin-root-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        return (r) => r.slot();
      },
    });
    const track = definePrototype({
      name: `axis-origin-track-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'track' });
        const axis = asAxisInput();
        axis.configure({
          anatomy: family,
          inputRole: 'track',
          geometryRole: 'track',
          originRole: 'origin',
        });
        axis.on((_run, sample) => samples.push(sample));
        def.lifecycle.onMounted(() => axis.sync({ disabled: false }));
        return (r) => r.slot();
      },
    });
    const origins = ['first', 'second'].map((key) =>
      definePrototype({
        name: `axis-origin-${key}-${name}`,
        setup(def) {
          def.anatomy.claim(family, { role: 'origin' });
        },
      })
    );
    const m = await mount([
      { proto: root, children: [{ proto: track, children: origins.map((proto) => ({ proto })) }] },
    ]);
    try {
      await m.flush();
      const [, input, first, second] = Array.from(
        m.host.querySelectorAll<HTMLElement>('[data-pui-root]')
      );
      input.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 10 }) as DOMRect;
      const inside = document.createElement('span');
      second.append(inside);
      const capture: number[] = [];
      input.setPointerCapture = (id) => capture.push(id);
      const pointer = (type: string, x: number, id = 9) =>
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: x,
        });
      await m.dispatch(inside, pointer('pointerdown', 70));
      await m.dispatch(input, pointer('pointermove', 50));
      await m.dispatch(first, pointer('pointerup', 40));
      expect(samples).toMatchObject([
        { phase: 'start', position: 0.7, delta: 0, totalDelta: 0, originIndex: 1 },
        { phase: 'move', position: 0.5, delta: -0.2, totalDelta: -0.2, originIndex: 1 },
        {
          phase: 'end',
          position: 0.4,
          delta: -0.1,
          totalDelta: -0.3,
          originIndex: 1,
          velocity: expect.any(Number),
        },
      ]);
      expect(capture).toEqual([9]);
      await m.dispatch(input, pointer('pointerdown', 10, 10));
      expect(samples.at(-1)).toMatchObject({
        phase: 'start',
        position: 0.1,
        delta: 0,
        totalDelta: 0,
        originIndex: null,
      });
      second.remove();
      await m.dispatch(input, pointer('pointermove', 20, 10));
      expect(samples.at(-1)?.phase).toBe('cancel');
      const count = samples.length;
      await m.dispatch(input, pointer('pointerup', 30, 10));
      expect(samples).toHaveLength(count);
    } finally {
      await m.unmount();
    }
  });
  it(`${name}: an authored axis mode that follows state turns the gesture`, async () => {
    const samples: (readonly [string, string, number, number])[] = [];
    const family = createAuthoredFamily(`axis-mode-${name}`, { roles: { root: {} } });
    const proto = defineAuthored({
      name: `axis-mode-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const mode = def.state.define<'horizontal' | 'vertical'>('mode', {
          initialize: () => 'horizontal',
        });
        def.event.on(
          'key.down',
          def.action('turn', (run) => run.set(mode, 'vertical'))
        );
        def.view.axis({
          mode,
          family,
          onSample: def.action<[AxisSample], void>('sample', (_run, sample) => {
            samples.push([sample.phase, sample.reason, sample.ratioX, sample.ratioY]);
          }),
        });
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    const m = await mount([{ proto: proto as unknown as ScrollTree['proto'] }]);
    try {
      await m.flush();
      const root = m.host.querySelector<HTMLElement>('[data-pui-root]')!;
      root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200 }) as DOMRect;
      root.setPointerCapture = () => {};
      const pointer = (type: string, clientX: number, clientY: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 9,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX,
          clientY,
        });
      await m.dispatch(root, pointer('pointerdown', 25, 50));
      await m.flush();
      await m.dispatch(root, new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
      await m.flush();
      await m.dispatch(root, pointer('pointerup', 25, 50));
      await m.dispatch(root, pointer('pointerdown', 25, 50));
      await m.dispatch(root, pointer('pointerup', 25, 150));
      await m.flush();
      expect(samples.map(([phase, , x, y]) => [phase, x, y])).toEqual([
        ['start', 0.25, 0],
        ['cancel', 0.25, 0],
        ['start', 0, 0.25],
        ['end', 0, 0.75],
      ]);
    } finally {
      await m.unmount();
    }
  });
  it(`${name}: an authored gesture in two directions knows its pixels, keys and presses`, async () => {
    const samples: AxisSample[] = [];
    const family = createAuthoredFamily(`axis-both-${name}`, { roles: { root: {} } });
    const proto = defineAuthored({
      name: `axis-both-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        def.view.axis({
          mode: 'both',
          reverse: true,
          family,
          originRole: 'root',
          onSample: def.action<[AxisSample], void>('sample', (_run, sample) => {
            samples.push(sample);
          }),
        });
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    const m = await mount([{ proto: proto as unknown as ScrollTree['proto'] }]);
    try {
      await m.flush();
      const root = m.host.querySelector<HTMLElement>('[data-pui-root]')!;
      root.getBoundingClientRect = () =>
        ({ left: 10, top: 20, width: 100, height: 200 }) as DOMRect;
      root.setPointerCapture = () => {};
      const pointer = (
        type: string,
        clientX: number,
        clientY: number,
        shiftKey = false,
        timeStamp?: number
      ) => {
        const event = new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 9,
          pointerType: 'pen',
          isPrimary: true,
          button: 0,
          clientX,
          clientY,
          shiftKey,
        });
        if (timeStamp) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
        return m.dispatch(root, event);
      };
      await pointer('pointerdown', 35, 70);
      await pointer('pointerup', 35, 70);
      await pointer('pointerdown', 35, 70);
      await pointer('pointermove', 60, 20, true);
      await pointer('pointercancel', 60, 20);
      await m.flush();
      const keys = { altKey: false, ctrlKey: false, metaKey: false };
      const facts = { pointerType: 'pen', originIndex: 0, ...keys };
      const moved = { ratioX: 0.5, ratioY: 1, totalX: -0.25, totalY: 0.25, x: 50, y: 0 };
      const way = { distanceX: 25, distanceY: -50, pressCount: 2, shiftKey: true };
      expect(samples.slice(2)).toMatchObject([
        { ...facts, phase: 'start', ratioX: 0.75, ratioY: 0.75, x: 25, y: 50, pressCount: 2 },
        { ...facts, ...moved, ...way, phase: 'move', deltaX: -0.25, deltaY: 0.25 },
        { ...facts, ...moved, ...way, phase: 'cancel', deltaX: 0, deltaY: 0 },
      ]);
      expect(samples[0]).toMatchObject({ pressCount: 1, distanceX: 0, shiftKey: false });
      samples.length = 0;
      await pointer('pointerdown', 35, 70, false, 1000);
      await pointer('pointermove', 40, 70, false, 1400);
      await pointer('pointermove', 50, 90, false, 1420);
      await pointer('pointermove', 60, 110, false, 1440);
      await pointer('pointerup', 60, 110, false, 1448);
      await m.flush();
      expect(samples.map((sample) => [sample.velocityX, sample.velocityY])).toEqual([
        ...Array(4).fill([0, 0]),
        [-5, -5],
      ]);
    } finally {
      await m.unmount();
    }
  });
  it(`${name}: normalized host input reaches logical state, with shared keyboard intent and cleanup`, async () => {
    const family = createAnatomyFamily(`axis-fixture-${name}`, {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        track: { cardinality: { min: 1, max: 1 } },
      },
    });
    const samples: AxisInputSample[] = [];
    const values: number[] = [];
    let commits = 0;
    const root = definePrototype({
      name: `axis-root-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
      },
    });
    const track = definePrototype({
      name: `axis-track-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'track' });
        const input = asAxisInput();
        input.configure({ anatomy: family, inputRole: 'track', geometryRole: 'root' });
        const value = def.state.numberRange('fixture-value', 0, { min: 0, max: 1, clamp: true });
        const requestValue = (next: number) => {
          value.set(next);
          values.push(value.get());
        };
        input.on((_run, sample) => {
          samples.push(sample);
          if (sample.phase !== 'cancel') requestValue(sample.position);
          if (sample.phase === 'end') commits++;
        });
        def.lifecycle.onMounted(() => input.sync({ disabled: false }));
        def.event.on('host:disable-axis', () => input.sync({ disabled: true }));
        def.event.on('key.down', (_run, event) => {
          if (event.key === 'ArrowRight') requestValue(0.9);
        });
      },
    });
    const m = await mount([{ proto: root, children: [{ proto: track }] }]);
    let unmounted = false;
    try {
      await m.flush();
      const roots = Array.from(m.host.querySelectorAll<HTMLElement>('[data-pui-root]'));
      expect(roots).toHaveLength(2);
      const [geometry, input] = roots;
      geometry.getBoundingClientRect = () =>
        ({ left: 10, top: 0, width: 200, height: 100 }) as DOMRect;
      input.getBoundingClientRect = () => ({ left: 70, top: 0, width: 20, height: 100 }) as DOMRect;
      const thumb = document.createElement('span');
      input.append(thumb);
      const pointer = (type: string, x: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 3,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: x,
        });
      await m.dispatch(thumb, pointer('pointerdown', 60));
      await m.dispatch(input, pointer('pointermove', 110));
      await m.dispatch(input, pointer('pointerup', 160));
      await m.flush();
      expect(values).toEqual([0.25, 0.5, 0.75]);
      expect(commits).toBe(1);
      expect(samples.map((s) => s.phase)).toEqual(['start', 'move', 'end']);
      await m.dispatch(input, new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
      expect(values.at(-1)).toBe(0.9);
      await m.dispatch(input, pointer('pointerdown', 60));
      await m.dispatch(input, new Event('disable-axis', { bubbles: true }));
      await m.dispatch(input, pointer('pointerup', 210));
      expect(samples.at(-1)).toEqual({ phase: 'cancel', reason: 'disabled' });
      expect(commits).toBe(1);
      await m.unmount();
      unmounted = true;
      expect(input.style.touchAction).toBe('');
      const before = values.length;
      input.dispatchEvent(pointer('pointerdown', 10));
      expect(values).toHaveLength(before);
    } finally {
      if (!unmounted) await m.unmount();
    }
  });
  it(`${name}: extent cancellation restores a consumer preview without committing and releases frames`, async () => {
    // T-AXIS-INPUT-CONTACT-BASIS-0001-CASE-LIFETIME: synthetic geometry, actual runtime routing.
    const frame = () =>
      new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const family = createAnatomyFamily(`axis-basis-${name}`, {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        track: { cardinality: { min: 1, max: 1 } },
      },
    });
    const samples: AxisInputSample[] = [];
    const accepted = 0.4;
    let preview = accepted;
    let requests = 0;
    const root = definePrototype({
      name: `basis-root-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
      },
    });
    const track = definePrototype({
      name: `basis-track-${name}`,
      setup(def) {
        def.anatomy.claim(family, { role: 'track' });
        const value = def.state.numberRange('preview', accepted, { min: 0, max: 1, clamp: true });
        const input = asAxisInput();
        input.configure({ anatomy: family, inputRole: 'track', geometryRole: 'root' });
        input.on((_run, sample) => {
          samples.push(sample);
          if (sample.phase === 'cancel') value.set(accepted);
          else if (sample.phase === 'end') {
            requests++;
            value.set(accepted);
          } else value.set(sample.position);
          preview = value.get();
        });
        def.lifecycle.onMounted(() =>
          input.sync({ disabled: false, contactBasis: 'cancel-on-extent-change' })
        );
      },
    });
    let m: ScrollMount | undefined;
    let unmounted = false;
    try {
      m = await mount([{ proto: root, children: [{ proto: track }] }]);
      await m.flush();
      const [geometry, input] = Array.from(m.host.querySelectorAll<HTMLElement>('[data-pui-root]'));
      let width = 200;
      // The extent-sensitive host observes untransformed CSS size as well as
      // the rect. Supply both sides of this synthetic geometry prerequisite.
      geometry.style.width = `${width}px`;
      geometry.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 100 }) as DOMRect;
      const event = (type: string, x: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 9,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: x,
        });
      await m.dispatch(input, event('pointerdown', 100));
      expect(preview).toBe(0.5);
      width = 300;
      geometry.style.width = `${width}px`;
      await frame();
      await frame();
      await m.flush();
      expect(samples.at(-1)).toEqual({ phase: 'cancel', reason: 'basis-changed' });
      expect(preview).toBe(accepted);
      expect(requests).toBe(0);
      await m.dispatch(input, event('pointerup', 250));
      expect(requests).toBe(0);
      await m.dispatch(input, event('pointerdown', 150));
      await m.dispatch(input, event('pointerup', 250));
      expect(requests).toBe(1);
      expect(preview).toBe(accepted);
      await m.dispatch(input, event('pointerdown', 150));
      await m.unmount();
      unmounted = true;
      const count = samples.length;
      width = 400;
      geometry.style.width = `${width}px`;
      await frame();
      await frame();
      input.dispatchEvent(event('pointerup', 260));
      expect(samples).toHaveLength(count);
    } finally {
      if (m && !unmounted) await m.unmount();
    }
  });
}
