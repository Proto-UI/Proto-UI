import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import {
  definePrototype as defineAuthoredPrototype,
  tw as authoredTw,
} from '@proto.ui/core/authoring';
import { declareImageView } from '@proto.ui/module-image-view';
import { declareFilePicker, declareTextControl } from '@proto.ui/module-text-control';
import { AdaptToWebComponent, setElementProps } from '../src';
import { commitChildren } from '../src/commit';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('BF-2: Web Component adapter renderer & capability forwarding', () => {
  it('applies disabled and tabIndex on rendered elements and updates cleanly on prop changes', async () => {
    const ButtonProto = defineAuthoredPrototype({
      name: 'x-bf2-wc-disabled-tabindex',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: true },
          tabIndex: { type: 'number', default: -1 },
        });
        return (renderer) =>
          renderer.el(
            'button',
            {
              style: authoredTw('wc-btn'),
              disabled: renderer.get(props.disabled),
              tabIndex: renderer.get(props.tabIndex),
            },
            ['Press']
          );
      },
    });

    AdaptToWebComponent(ButtonProto);
    const el = document.createElement('x-bf2-wc-disabled-tabindex') as HTMLElement;
    document.body.appendChild(el);
    await Promise.resolve();

    let button = el.querySelector('button')!;
    expect(button).not.toBeNull();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('tabindex')).toBe('-1');
    expect(button.getAttribute('data-pui-style')).toBe('wc-btn');

    setElementProps(el, { disabled: false, tabIndex: 0 });
    await Promise.resolve();

    button = el.querySelector('button')!;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('tabindex')).toBe('0');
  });

  it('supports renderer.nativeControl() for text-control, image-view, and file-picker and fails closed without capability', async () => {
    const textProto = definePrototype({
      name: 'x-bf2-wc-native-text',
      modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
      setup() {
        return (r) => r.nativeControl();
      },
    });
    const imageProto = definePrototype({
      name: 'x-bf2-wc-native-image',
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
      name: 'x-bf2-wc-native-picker',
      modules: [declareFilePicker()],
      setup() {
        return (r) => r.nativeControl();
      },
    });

    AdaptToWebComponent(textProto, { shadow: true });
    AdaptToWebComponent(imageProto, { shadow: true });
    AdaptToWebComponent(pickerProto, { shadow: true });

    const textEl = document.createElement('x-bf2-wc-native-text');
    const imageEl = document.createElement('x-bf2-wc-native-image');
    const pickerEl = document.createElement('x-bf2-wc-native-picker');
    document.body.append(textEl, imageEl, pickerEl);
    await Promise.resolve();

    expect(textEl.shadowRoot?.querySelector('input[part="control"]')).not.toBeNull();
    expect(imageEl.shadowRoot?.querySelector('img[part="image"]')).not.toBeNull();
    const pickerInput = pickerEl.shadowRoot?.querySelector(
      'input[part="control"]'
    ) as HTMLInputElement | null;
    expect(pickerInput).not.toBeNull();
    expect(pickerInput?.type).toBe('file');

    pickerEl.focus();
    expect(pickerEl.shadowRoot?.activeElement).toBe(pickerInput);

    // Negative case: commitChildren rejects nativeControl without native control capability
    const container = document.createElement('div');
    expect(() =>
      commitChildren(container, {
        type: { kind: 'native-control' },
        style: undefined,
        children: null,
      })
    ).toThrow(/requires a native control capability/);
  });
});
