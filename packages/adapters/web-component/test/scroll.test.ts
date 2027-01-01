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
        const surface = def.view.scroll({ mode: props.axis });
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

    element.remove();
    await flush();
    expect(() => exposes.go(0, false)).toThrow(/terminal disposal/);
    expect(element.scrollLeft).toBe(200);
  });
});
