import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype, type ScrollSurfaceHandle } from '@proto.ui/core';
import { definePrototype as defineAuthored } from '@proto.ui/core/authoring';
import { asScrollSurface } from '@proto.ui/hooks';
import { AdaptToWebComponent } from '../src';

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

afterEach(() => document.body.replaceChildren());

describe('adapter-web-component: privileged scroll surface', () => {
  it('installs once, resolves adapter projection, and updates facts after host requests', async () => {
    let first: ScrollSurfaceHandle | undefined;
    let second: ScrollSurfaceHandle | undefined;
    const proto = definePrototype<any, any>({
      name: 'x-scroll-module-contract-20260729',
      setup(def) {
        first = asScrollSurface();
        second = asScrollSurface();
        first.configure({ axes: 'vertical', projection: 'auto' });
        def.expose.state('position', first.vertical.position);
        def.expose.state('visibleRatio', first.vertical.visibleRatio);
        def.expose.state('projection', first.projection);
        def.expose.method('scrollTo', (position: number) =>
          first?.request({ kind: 'to', axis: 'vertical', position })
        );
        return (renderer) => renderer.slot();
      },
    });

    const name = proto.name;
    const Ctor = AdaptToWebComponent(proto, {
      register: false,
      registerAs: name,
      scrollProjection: 'composed',
    });
    if (!customElements.get(name)) customElements.define(name, Ctor);
    const element = document.createElement(name) as InstanceType<typeof Ctor>;
    Object.defineProperties(element, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 1000 },
      clientWidth: { configurable: true, value: 100 },
      scrollWidth: { configurable: true, value: 100 },
      scrollTop: { configurable: true, value: 0, writable: true },
      scrollLeft: { configurable: true, value: 0, writable: true },
    });
    document.body.append(element);
    await flush();

    expect(first).toBe(second);
    expect(element.dataset.puiScrollProjection).toBe('composed');
    const exposes = element.getExposes() as any;
    expect(exposes.projection.get()).toBe('composed');
    expect(exposes.visibleRatio.get()).toBe(0.2);

    exposes.scrollTo(0.5);
    expect(element.scrollTop).toBe(400);
    expect(exposes.position.get()).toBe(0.5);

    element.remove();
    await flush();
    expect(element.hasAttribute('data-pui-scroll-projection')).toBe(false);
  });

  it('moves an authored surface along the axis of the moment, and keeps the other one still', async () => {
    const proto = defineAuthored({
      name: 'x-scroll-moves-04',
      setup(def) {
        const props = def.props.define({
          axis: { type: 'enum', options: ['vertical', 'horizontal'], default: 'vertical' },
        });
        const turned = def.state.define('turned', { initialize: () => false });
        const axis = def.derive('axis', (view) =>
          view.get(turned) === (view.get(props.axis) === 'vertical') ? 'horizontal' : 'vertical'
        );
        const surface = def.view.scroll({ mode: axis });
        def.expose.action(
          'turn',
          def.action('turn', (run, position: number, smooth: boolean) => {
            run.set(turned, !run.get(turned));
            surface.moveTo(position, smooth);
          })
        );
        def.expose.state('axes', surface.axes);
        def.expose.state('x', surface.horizontal.position);
        def.expose.state('y', surface.vertical.position);
        def.expose.state('yAfter', surface.vertical.canScrollAfter);
        def.expose.action(
          'go',
          def.action('go', (_run, position: number, smooth: boolean) =>
            surface.moveTo(position, smooth)
          )
        );
        return (view) => view.el('div', {}, [view.slot()]);
      },
    });
    const element = new (AdaptToWebComponent(proto, {
      registerAs: proto.name,
    }))() as any;
    document.body.append(element);
    await flush();
    const size = (width: number, height: number) =>
      Object.defineProperties(element, {
        clientHeight: { configurable: true, value: height },
        scrollHeight: { configurable: true, value: height * 5 },
        clientWidth: { configurable: true, value: width },
        scrollWidth: { configurable: true, value: width * 3 },
      });
    size(0, 0);
    const exposes = element.getExposes();
    const facts = () => [exposes.axes, exposes.x, exposes.y, exposes.yAfter].map((s) => s.get());

    // It waits for a box, and the last call wins.
    exposes.go(1, false);
    exposes.go(0.5, false);
    expect(element.scrollTop).toBe(0);
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect(element.scrollTop).toBe(400);
    expect(facts()).toEqual(['vertical', 0, 0.5, true]);

    element.setProps({ axis: 'horizontal' });
    await flush();
    exposes.go(7, false);
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 400]);
    expect(facts()).toEqual(['horizontal', 1, 0, false]);

    // One action chooses the other axis and where to go on it.
    exposes.turn(0.25, false);
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 200]);
    expect(facts()).toEqual(['vertical', 0, 0.25, true]);
    const moves: unknown[] = [];
    Object.defineProperty(element, 'scrollLeft', {
      configurable: true,
      get: () => 200,
      set: (to: number) => moves.push([to, element.style.scrollBehavior]),
    });
    exposes.turn(0, true);
    expect(moves).toEqual([[0, 'smooth']]);
    delete element.scrollLeft;
    await flush();

    // Another axis drops what waits for a box. What came with the axis still waits.
    size(0, 0);
    exposes.go(0, false);
    element.setProps({ axis: 'vertical' });
    await flush();
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect([element.scrollLeft, element.scrollTop]).toEqual([200, 200]);
    size(0, 0);
    exposes.turn(0.5, false);
    size(100, 200);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect([element.scrollLeft, element.scrollTop]).toEqual([100, 200]);

    element.remove();
    await flush();
    expect(() => exposes.go(0, false)).toThrow(/terminal disposal/);
    expect(element.scrollLeft).toBe(100);
  });

  it('keeps an authored surface at its end until it is led away', async () => {
    const proto = defineAuthored({
      name: 'x-scroll-follows-04',
      setup(def) {
        const surface = def.view.scroll({ mode: 'vertical', follow: 'end' });
        def.expose.state('atEnd', surface.atEnd);
        def.expose.state('following', surface.following);
        def.expose.action('toEnd', def.action('toEnd', () => surface.toEnd()));
        def.expose.action('pause', def.action('pause', () => surface.pauseFollowing()));
        def.expose.action('go', def.action('go', () => surface.moveTo(0, false)));
        return (view) => view.el('div', {}, [view.slot()]);
      },
    });
    const Ctor = AdaptToWebComponent(proto, { registerAs: proto.name });
    const place = () => {
      const element = new Ctor() as any;
      const grow = async (to: number) => {
        Object.defineProperties(element, {
          clientHeight: { configurable: true, value: 200 },
          scrollHeight: { configurable: true, value: to },
        });
        window.dispatchEvent(new Event('resize'));
        await new Promise((resolve) => setTimeout(resolve, 40));
        return [element.scrollTop, exposes.atEnd.get(), exposes.following.get()];
      };
      document.body.append(element);
      const exposes = element.getExposes();
      return { exposes, grow };
    };
    const { exposes, grow } = place();
    expect([exposes.atEnd.get(), exposes.following.get()]).toEqual([true, true]);
    expect(await grow(600)).toEqual([400, true, true]);
    expect(await grow(800)).toEqual([600, true, true]);
    exposes.go();
    expect(await grow(900)).toEqual([0, false, false]);
    exposes.toEnd();
    expect(await grow(1000)).toEqual([800, true, true]);
    exposes.pause();
    expect(exposes.following.get()).toBe(false);
    expect(await grow(1200)).toEqual([800, false, false]);

    // What is asked for before the first layout counts.
    const early = place();
    early.exposes.pause();
    expect(await early.grow(600)).toEqual([0, false, false]);
  });

  it('follows only the end of an axis that stays', async () => {
    for (const [index, options] of [
      { mode: 'both', follow: 'end' },
      { mode: 'vertical', follow: 'start' },
    ].entries()) {
      const proto = defineAuthored({
        name: `x-scroll-follows-wrong-${index}`,
        setup(def) {
          expect(() => def.view.scroll(options as never)).toThrow(/scroll/);
          return (view) => view.el('div', {}, []);
        },
      });
      document.body.append(new (AdaptToWebComponent(proto, { registerAs: proto.name }))());
      await flush();
    }
  });
});
