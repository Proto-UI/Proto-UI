import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';

import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';

describe('adapter-vue2: host style merging and style prop boundary', () => {
  it('merges mixed CSS string and object surfaceStyle / hostStyle / style with precedence', async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue2: 'block' } },
      },
      name: 'vue2-host-style-mixed-precedence',
      setup() {
        return (r) => [r.el('div', 'ok')];
      },
    });

    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const Root = Vue2Any.extend({
      render(h: any) {
        return h(Component, {
          props: {
            surfaceStyle:
              'color: blue; padding-top: 4px; --token: 2px; background-image: url(data:image/svg+xml;utf8,<svg/>)',
            hostStyle: { color: 'green', margin: '6px' },
          },
          style: { color: 'red', opacity: '0.5' },
        });
      },
    });

    const vm = new Root().$mount();
    host.appendChild(vm.$el);
    await flushVue2();

    try {
      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('red');
      expect(el!.style.paddingTop).toBe('4px');
      expect(el!.style.margin).toBe('6px');
      expect(el!.style.opacity).toBe('0.5');
      expect(el!.style.getPropertyValue('--token')).toBe('2px');
      expect(el!.style.backgroundImage).toContain('data:image/svg+xml;utf8,<svg/>');
      expect(el!.getAttribute('style')).not.toContain('0:');
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('merges nested mixed string/object arrays and clears removed keys on re-render', async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue2: 'block' } },
      },
      name: 'vue2-host-style-nested-rerender',
      setup() {
        return (r) => [r.el('div', 'ok')];
      },
    });

    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const state = Vue2Any.observable({
      surfaceStyle: ['color: blue; padding-top: 4px', [{ margin: '2px' }]] as any,
      hostStyle: 'color: green; padding-top: 8px' as any,
      style: { paddingTop: '12px' } as any,
    });

    const Root = Vue2Any.extend({
      render(h: any) {
        return h(Component, {
          props: {
            surfaceStyle: state.surfaceStyle,
            hostStyle: state.hostStyle,
          },
          style: state.style,
        });
      },
    });

    const vm = new Root().$mount();
    host.appendChild(vm.$el);
    await flushVue2();

    try {
      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('green');
      expect(el!.style.paddingTop).toBe('12px');
      expect(el!.style.margin).toBe('2px');

      state.surfaceStyle = 'color: blue';
      state.hostStyle = undefined;
      state.style = undefined;
      vm.$forceUpdate();
      await flushVue2();

      expect(el!.style.color).toBe('blue');
      expect(el!.style.paddingTop).toBe('');
      expect(el!.style.margin).toBe('');
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('does not leak style into prototype raw props whether passed via VNode style or attrs.style', async () => {
    let rawFromAttrs: Readonly<Record<string, unknown>> = {};
    let seenStyleFromAttrs: unknown = 'unset';

    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue2: 'block' } },
      },
      name: 'vue2-style-prop-boundary',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
        });
        def.lifecycle.onMounted((run) => {
          rawFromAttrs = { ...run.props.getRaw() };
          seenStyleFromAttrs = (run.props.get() as { style?: unknown }).style;
        });
        return (r) => [r.el('div', String(r.read.props.get().label))];
      },
    });

    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const Root = Vue2Any.extend({
      render(h: any) {
        return h(Component, {
          props: {
            surfaceStyle: 'color: blue; padding-top: 4px',
          },
          attrs: {
            label: 'kept',
            style: { color: 'red' },
          },
        });
      },
    });

    const vm = new Root().$mount();
    host.appendChild(vm.$el);
    await flushVue2();

    try {
      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('red');
      expect(el!.style.paddingTop).toBe('4px');
      expect(rawFromAttrs).toEqual({ label: 'kept' });
      expect(seenStyleFromAttrs).toBeUndefined();
    } finally {
      vm.$destroy();
      host.remove();
    }
  });
});
