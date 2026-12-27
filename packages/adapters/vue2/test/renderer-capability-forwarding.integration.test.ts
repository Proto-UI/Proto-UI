import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import {
  definePrototype as defineAuthoredPrototype,
  tw as authoredTw,
} from '@proto.ui/core/authoring';
import { declareImageView } from '@proto.ui/module-image-view';
import { declareFilePicker, declareTextControl } from '@proto.ui/module-text-control';
import { createVue2Adapter } from '../src/adapt';
import { renderTemplateToVue2 } from '../src/template';
import { Vue2Any, Vue2RuntimeAny, createMountedVue2Adapter, flushVue2 } from './utils/vue2';

describe('BF-2: Vue 2 adapter renderer & capability forwarding', () => {
  it('forwards disabled, tabIndex, style, and composed renderer.child prototypes', async () => {
    const ChildButton = defineAuthoredPrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bf2-vue2-child-button',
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
              style: authoredTw('child-v2'),
              disabled: renderer.get(props.disabled),
              tabIndex: renderer.get(props.tabIndex),
            },
            [renderer.get(props.label)]
          );
      },
    });

    const Parent = defineAuthoredPrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bf2-vue2-parent',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: true },
          tabIndex: { type: 'number', default: -1 },
          label: { type: 'string', default: 'One' },
        });
        return (renderer) =>
          renderer.el('div', {}, [
            renderer.child(ChildButton, {
              key: 'k1',
              props: {
                label: renderer.get(props.label),
                disabled: renderer.get(props.disabled),
                tabIndex: renderer.get(props.tabIndex),
              },
            }),
          ]);
      },
    });

    const adapt = createVue2Adapter(Vue2RuntimeAny);
    const ParentComp = adapt(Parent);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const Root = Vue2Any.extend({
      data() {
        return { disabled: true, tabIndex: -1, label: 'One' };
      },
      render(h: any) {
        return h(ParentComp, {
          attrs: { disabled: this.disabled, tabIndex: this.tabIndex, label: this.label },
        });
      },
    });
    const vm = new Root().$mount();
    host.appendChild(vm.$el);
    try {
      await flushVue2();
      const button = host.querySelector('button')!;
      expect(button).not.toBeNull();
      expect(button.textContent).toBe('One');
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('tabindex')).toBe('-1');
      expect(button.className).toContain('child-v2');

      vm.disabled = false;
      vm.tabIndex = 0;
      vm.label = 'Two';
      await flushVue2();
      expect(button.textContent).toBe('Two');
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('tabindex')).toBe('0');
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('declares native text-control, image-view, and file-picker surfaces and rejects invalid sentinels', async () => {
    const textProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'input' },
        layout: { kind: 'explicit', targets: { vue2: 'inline-block' } },
      },
      name: 'bf2-vue2-native-text',
      modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
      setup() {
        return () => null;
      },
    });
    const imageProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'img' },
        layout: { kind: 'explicit', targets: { vue2: 'inline-block' } },
      },
      name: 'bf2-vue2-native-image',
      modules: [
        declareImageView({
          source: 'https://example.invalid/a.png',
          alternativeText: 'Img',
          a11yMode: 'informative',
          fit: 'contain',
        }),
      ],
      setup() {
        return () => null;
      },
    });
    const pickerProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'input' },
        layout: { kind: 'explicit', targets: { vue2: 'inline-block' } },
      },
      name: 'bf2-vue2-native-picker',
      modules: [declareFilePicker()],
      setup() {
        return () => null;
      },
    });

    const t = createMountedVue2Adapter(textProto, {});
    const i = createMountedVue2Adapter(imageProto, {});
    const p = createMountedVue2Adapter(pickerProto, {});
    try {
      await flushVue2();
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
      renderTemplateToVue2(
        { h: () => null },
        { type: { kind: 'native-control' }, style: undefined, children: null },
        { nativeControl: false }
      )
    ).toThrow(/requires a native control capability/);
  });
});
