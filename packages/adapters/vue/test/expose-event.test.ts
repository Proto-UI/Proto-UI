import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';

import { createVueAdapter } from '../src/adapt';
import { Vue, VueAny, createMountedVueAdapter, flushVue } from './utils/vue';

describe('adapter-vue: expose event bridge', () => {
  it('maps run.expose.emit to Vue emit/onX listener props', async () => {
    const onCheckedChange = vi.fn();

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-expose-event-basic',
      setup(def) {
        def.expose.event('checkedChange', { payload: 'json' });
        def.lifecycle.onMounted((run) => {
          run.expose.emit('checkedChange', { checked: true });
        });
        return (r) => [r.el('div', 'ok')];
      },
    });

    const mounted = createMountedVueAdapter(proto, {
      onCheckedChange,
    });

    await flushVue();

    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith({ checked: true }, undefined);
    expect(mounted.vm.getExposes()).not.toHaveProperty('checkedChange');

    mounted.unmount();
  });

  it('does not leak onX listener props into Proto raw props', async () => {
    let rawKeys: string[] = [];

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-expose-event-props-filter',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
        });
        def.expose.event('checkedChange', { payload: 'json' });
        def.lifecycle.onMounted((run) => {
          rawKeys = Object.keys(run.props.getRaw()).sort();
        });
        return (r) => [r.el('div', 'ok')];
      },
    });

    const mounted = createMountedVueAdapter(proto, {
      label: 'Second',
      onCheckedChange: () => {},
    });

    await flushVue();

    expect(rawKeys).toContain('label');
    expect(rawKeys).not.toContain('onCheckedChange');

    mounted.unmount();
  });

  it('filters merged Vue 3 listener arrays out of raw props while preserving non-listener array props', async () => {
    const firstListener = vi.fn();
    const secondListener = vi.fn();
    let raw: Readonly<Record<string, unknown>> = {};

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-expose-event-merged-listeners',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
        });
        def.expose.event('checkedChange', { payload: 'json' });
        def.lifecycle.onMounted((run) => {
          raw = { ...run.props.getRaw() };
          run.expose.emit('checkedChange', { checked: true });
        });
        return (r) => [r.el('div', 'ok')];
      },
    });

    const mergedProps = Vue.mergeProps(
      {
        label: 'merged',
        onCheckedChange: firstListener,
        onSteps: ['a', 'b'],
        onEmpty: [],
      },
      {
        onCheckedChange: secondListener,
      }
    );

    const mounted = createMountedVueAdapter(proto, mergedProps);
    try {
      await flushVue();

      expect(firstListener).toHaveBeenCalledTimes(1);
      expect(firstListener).toHaveBeenCalledWith({ checked: true }, undefined);
      expect(secondListener).toHaveBeenCalledTimes(1);
      expect(secondListener).toHaveBeenCalledWith({ checked: true }, undefined);
      expect(raw).not.toHaveProperty('onCheckedChange');
      expect(raw).toMatchObject({
        label: 'merged',
        onSteps: ['a', 'b'],
        onEmpty: [],
      });
    } finally {
      mounted.unmount();
    }
  });

  it('does not trigger spurious updates when parent re-renders recreate merged listener arrays', async () => {
    const firstClick = vi.fn();
    const secondClick = vi.fn();
    let watchRawAllCount = 0;
    let updatedCount = 0;
    let rawKeys: string[] = [];

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-merged-listener-no-spurious-update',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
        });
        def.props.watchRawAll(() => {
          watchRawAllCount += 1;
        });
        def.lifecycle.onMounted((run) => {
          rawKeys = Object.keys(run.props.getRaw()).sort();
        });
        def.lifecycle.onUpdated(() => {
          updatedCount += 1;
        });
        return (r) => [r.el('div', String(r.read.props.get().label))];
      },
    });

    const adapter = createVueAdapter(VueAny);
    const Adapted = adapter(proto);
    const tick = Vue.ref(0);
    const label = Vue.ref('initial');

    const Parent = Vue.defineComponent({
      setup() {
        return () =>
          Vue.h('section', [
            Vue.h('span', String(tick.value)),
            Vue.h(
              Adapted,
              Vue.mergeProps({ label: label.value, onClick: firstClick }, { onClick: secondClick })
            ),
          ]);
      },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = VueAny.createApp(Parent);
    app.mount(host);
    try {
      await flushVue();
      expect(rawKeys).toEqual(['label']);
      expect(watchRawAllCount).toBe(0);
      expect(updatedCount).toBe(0);

      tick.value += 1;
      await flushVue();
      expect(watchRawAllCount).toBe(0);
      expect(updatedCount).toBe(0);

      label.value = 'changed';
      await flushVue();
      expect(watchRawAllCount).toBe(1);
      expect(updatedCount).toBe(1);
    } finally {
      app.unmount();
      host.remove();
    }
  });
});
