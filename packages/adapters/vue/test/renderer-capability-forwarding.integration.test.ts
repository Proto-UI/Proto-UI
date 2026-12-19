import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import {
  definePrototype as defineAuthoredPrototype,
  tw as authoredTw,
} from '@proto.ui/core/authoring';
import { declareImageView } from '@proto.ui/module-image-view';
import { declareFilePicker, declareTextControl } from '@proto.ui/module-text-control';
import { createVueAdapter } from '../src/adapt';
import { renderTemplateToVue } from '../src/template';
import { VueAny, createMountedVueAdapter, flushVue } from './utils/vue';

describe('BF-2: Vue 3 adapter renderer & capability forwarding', () => {
  it('forwards disabled, tabIndex, style, and composed renderer.child prototypes', async () => {
    const ChildBadge = defineAuthoredPrototype({
      name: 'bf2-vue-child-badge',
      setup(def) {
        const props = def.props.define({
          label: { type: 'string', default: '' },
          disabled: { type: 'boolean', default: false },
          tabIndex: { type: 'number', default: 0 },
        });
        return (renderer) =>
          renderer.el(
            'button',
            {
              style: authoredTw('child-btn'),
              disabled: renderer.get(props.disabled),
              tabIndex: renderer.get(props.tabIndex),
            },
            [renderer.get(props.label)]
          );
      },
    });

    const Parent = defineAuthoredPrototype({
      name: 'bf2-vue-parent',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: true },
          tabIndex: { type: 'number', default: -1 },
          label: { type: 'string', default: 'Go' },
        });
        return (renderer) =>
          renderer.el('div', {}, [
            renderer.child(ChildBadge, {
              key: 'primary',
              props: {
                label: renderer.get(props.label),
                disabled: renderer.get(props.disabled),
                tabIndex: renderer.get(props.tabIndex),
              },
            }),
          ]);
      },
    });

    const adapt = createVueAdapter(VueAny);
    const ParentComp = adapt(Parent);
    const state = VueAny.reactive({ disabled: true, tabIndex: -1, label: 'First' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = VueAny.createApp({
      render: () => VueAny.h(ParentComp, { ...state }),
    });
    app.mount(host);
    try {
      await flushVue();
      const button = host.querySelector('button')!;
      expect(button).not.toBeNull();
      expect(button.textContent).toBe('First');
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('tabindex')).toBe('-1');
      expect(button.className).toContain('child-btn');

      state.disabled = false;
      state.tabIndex = 0;
      state.label = 'Second';
      await flushVue();
      await flushVue();
      expect(button.textContent).toBe('Second');
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('tabindex')).toBe('0');
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it('supports renderer.nativeControl() for text-control, image-view, and file-picker and fails closed without capability', async () => {
    const textProto = definePrototype({
      name: 'bf2-vue-native-text',
      modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
      setup() {
        return (r) => r.nativeControl();
      },
    });
    const imageProto = definePrototype({
      name: 'bf2-vue-native-image',
      modules: [
        declareImageView({
          source: 'https://example.invalid/a.png',
          alternativeText: 'Img',
          a11yMode: 'informative',
          fit: 'contain',
        }),
      ],
      setup() {
        return (r) => r.nativeControl();
      },
    });
    const pickerProto = definePrototype({
      name: 'bf2-vue-native-picker',
      modules: [declareFilePicker()],
      setup() {
        return (r) => r.nativeControl();
      },
    });

    const t = createMountedVueAdapter(textProto, {});
    const i = createMountedVueAdapter(imageProto, {});
    const p = createMountedVueAdapter(pickerProto, {});
    try {
      await flushVue();
      expect(t.root!.tagName.toLowerCase()).toBe('input');
      expect(i.root!.tagName.toLowerCase()).toBe('img');
      expect(p.root!.tagName.toLowerCase()).toBe('input');
      expect((p.root as HTMLInputElement).type).toBe('file');
    } finally {
      t.unmount();
      i.unmount();
      p.unmount();
    }

    expect(() =>
      renderTemplateToVue(
        VueAny,
        { type: { kind: 'native-control' }, style: undefined, children: null },
        { nativeControl: false }
      )
    ).toThrow(/requires a native control capability/);
  });

  it('reuses cached paintRefs per target and skips ref allocation on dry-run', () => {
    const target = {} as any;
    const node = {
      type: { kind: 'paint-reservation' as const, target },
      children: null,
    };
    const captured: any[] = [];
    const fakeVue = {
      h: (_type: any, props: any) => {
        captured.push(props?.ref);
        return props;
      },
    };
    renderTemplateToVue(fakeVue, node as any, { paintRefs: null });
    expect(captured[0]).toBeUndefined();

    const cache = new Map<object, (el: HTMLElement | null) => void>();
    const refA = () => {};
    cache.set(target, refA);
    renderTemplateToVue(fakeVue, node as any, { paintRefs: cache });
    renderTemplateToVue(fakeVue, node as any, { paintRefs: cache });
    expect(captured[1]).toBe(refA);
    expect(captured[2]).toBe(refA);
  });
});
