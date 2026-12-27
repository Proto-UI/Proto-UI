import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype, type DefHandle, type MaterialSlot } from '@proto.ui/core';
import {
  definePrototype as defineAuthoredPrototype,
  tw as authoredTw,
} from '@proto.ui/core/authoring';
import { asFocusable } from '@proto.ui/hooks';
import type { VisualFeedbackFrame } from '@proto.ui/module-feedback';
import { declareImageView } from '@proto.ui/module-image-view';
import { declareFilePicker, declareTextControl } from '@proto.ui/module-text-control';
import { createReactAdapter } from '../src/adapt';
import { renderTemplateToReact } from '../src/template';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mountReact(element: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  const unmount = () => {
    act(() => {
      root.unmount();
    });
    host.remove();
  };
  cleanups.push(unmount);
  return { host, root, unmount };
}

describe('BF-2: React adapter renderer & capability forwarding', () => {
  it('forwards controlled disabled, tabIndex, and style from 0.4 authoring renderer.el and updates reactively', () => {
    const ToggleButton = defineAuthoredPrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bf2-react-controlled-disabled',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', optional: true, controlMode: 'dynamic' },
          tabIndex: { type: 'number', default: 0 },
        });
        const localDisabled = def.state.define<boolean>('localDisabled', {
          initialize: (read) => {
            const p = read.get(props.disabled);
            return p.kind === 'present' ? p.value : false;
          },
        });
        const onDisabledChange = def.expose.event<boolean>('disabledChange');
        def.expose.controlled(props.disabled, onDisabledChange, localDisabled);
        const effectiveDisabled = def.derive('effectiveDisabled', (read) => {
          const p = read.get(props.disabled);
          return p.kind === 'present' ? p.value : read.get(localDisabled);
        });
        const base = authoredTw('btn-primary');
        return (renderer) =>
          renderer.el(
            'button',
            {
              style: base,
              disabled: renderer.get(effectiveDisabled),
              tabIndex: renderer.get(props.tabIndex),
            },
            ['Action']
          );
      },
    });

    const adapt = createReactAdapter(React);
    const Component = adapt(ToggleButton);
    const { host, root } = mountReact(
      React.createElement(Component, { disabled: true, tabIndex: -1 })
    );

    const button = host.querySelector('button')!;
    expect(button).not.toBeNull();
    expect(button.disabled).toBe(true);
    expect(button.tabIndex).toBe(-1);
    expect(button.getAttribute('tabindex')).toBe('-1');
    expect(button.className).toContain('btn-primary');

    act(() => {
      root.render(React.createElement(Component, { disabled: false, tabIndex: 0 }));
    });
    expect(button.disabled).toBe(false);
    expect(button.tabIndex).toBe(0);
    expect(button.getAttribute('tabindex')).toBe('0');
  });

  it('preserves focusable root projection alongside inner element disabled and tabIndex', () => {
    const FocusCombo = definePrototype<{ disabled: boolean; innerTabIndex: number }>({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'bf2-react-focus-combo',
      setup(def: DefHandle<{ disabled: boolean; innerTabIndex: number }>) {
        def.props.define({
          disabled: { type: 'boolean', default: false },
          innerTabIndex: { type: 'number', default: -1 },
        });
        const focus = asFocusable();
        focus.configure({ disabled: false });
        def.props.watch(['disabled'], (_run, next) => {
          focus.setDisabled(next.disabled);
        });
        return (renderer) =>
          renderer.el(
            'button',
            {
              disabled: renderer.read.props.get().disabled,
              tabIndex: renderer.read.props.get().innerTabIndex,
            },
            ['Focus']
          );
      },
    });

    const adapt = createReactAdapter(React);
    const Component = adapt(FocusCombo);
    const { host, root } = mountReact(
      React.createElement(Component, { disabled: false, innerTabIndex: -1 })
    );

    const rootEl = host.querySelector('[data-pui-root]') as HTMLElement;
    const button = host.querySelector('button')!;
    expect(rootEl.getAttribute('tabindex')).toBe('0');
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('tabindex')).toBe('-1');

    act(() => {
      root.render(React.createElement(Component, { disabled: true, innerTabIndex: 0 }));
    });
    expect(rootEl.hasAttribute('tabindex')).toBe(false);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('tabindex')).toBe('0');
  });

  it('declares native text-control, image-view, and file-picker surfaces and rejects invalid sentinels', () => {
    const adapt = createReactAdapter(React);

    const textProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'input' },
        layout: { kind: 'explicit', targets: { react: 'inline-block' } },
      },
      name: 'bf2-react-native-text',
      modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
      setup() {
        return () => null;
      },
    });
    const imageProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'img' },
        layout: { kind: 'explicit', targets: { react: 'inline-block' } },
      },
      name: 'bf2-react-native-image',
      modules: [
        declareImageView({
          source: 'https://example.invalid/a.png',
          alternativeText: 'Sample',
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
        layout: { kind: 'explicit', targets: { react: 'inline-block' } },
      },
      name: 'bf2-react-native-picker',
      modules: [declareFilePicker()],
      setup() {
        return () => null;
      },
    });

    const TextComp = adapt(textProto);
    const ImageComp = adapt(imageProto);
    const PickerComp = adapt(pickerProto);

    const tMount = mountReact(React.createElement(TextComp));
    expect(tMount.host.querySelector('input[data-pui-root]')).not.toBeNull();

    const iMount = mountReact(React.createElement(ImageComp));
    expect(iMount.host.querySelector('img[data-pui-root]')).not.toBeNull();

    const pMount = mountReact(React.createElement(PickerComp));
    const fileInput = pMount.host.querySelector('input[data-pui-root]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    expect(fileInput.type).toBe('file');

    // Negative cases: missing native-control capability, nested placement, sibling placement
    expect(() =>
      renderTemplateToReact(
        { createElement: React.createElement },
        { type: { kind: 'native-control' }, style: undefined, children: null },
        { nativeControl: false }
      )
    ).toThrow(/requires a native control capability/);

    expect(() =>
      renderTemplateToReact(
        { createElement: React.createElement },
        {
          type: 'div',
          children: { type: { kind: 'native-control' }, style: undefined, children: null },
        },
        { nativeControl: true }
      )
    ).toThrow(/must be the sole root node/);

    expect(() =>
      renderTemplateToReact(
        { createElement: React.createElement },
        [
          { type: { kind: 'native-control' }, style: undefined, children: null },
          { type: 'span', children: 'sibling' },
        ],
        { nativeControl: true }
      )
    ).toThrow(/must be the sole root node/);
  });

  it('wires preferences + material feedback reactively through React adapter', async () => {
    let reducedMotion = 'no-preference';
    const listeners = new Map<string, Set<() => void>>();
    const originalMatchMedia = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => {
      if (!listeners.has(query)) listeners.set(query, new Set());
      const set = listeners.get(query)!;
      return {
        media: query,
        get matches() {
          return query === `(prefers-reduced-motion: ${reducedMotion})`;
        },
        addEventListener: (_event: string, fn: () => void) => set.add(fn),
        removeEventListener: (_event: string, fn: () => void) => set.delete(fn),
      };
    });
    cleanups.push(() => {
      vi.stubGlobal('matchMedia', originalMatchMedia);
    });

    const slot: MaterialSlot = {
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: { kind: 'in-app-backdrop' },
      fallback: { fill: 'style', foreground: 'style' },
    };
    const frames: VisualFeedbackFrame[] = [];
    const prefReads: unknown[] = [];

    const MaterialProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'bf2-react-material-pref',
      setup(def) {
        def.feedback.material.declare(slot);
        def.rule({
          when: (w) => w.meta('preference.reducedMotion').eq('no-preference'),
          intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
        });
        let readPref: (() => unknown) | undefined;
        def.meta?.subscribe(['preference.reducedMotion'], () => {
          prefReads.push(readPref?.());
        });
        def.lifecycle.onCreated((run) => {
          readPref = () => run.meta?.get('preference.reducedMotion');
        });
        return (r) => r.el('div', 'glass');
      },
    });

    const adapt = createReactAdapter(React);
    const Component = adapt(MaterialProto, {
      createVisualSink: () => ({
        commit(frame) {
          frames.push(frame);
        },
        release() {},
      }),
    });

    mountReact(React.createElement(Component));
    expect(frames.at(-1)?.material.candidates).toEqual([{ intent: 'liquid-glass' }]);
    expect(prefReads.at(-1)).toBe('no-preference');

    reducedMotion = 'reduce';
    for (const set of listeners.values()) for (const fn of [...set]) fn();
    await act(async () => {
      await Promise.resolve();
    });

    expect(frames.at(-1)?.material.candidates).toEqual([]);
    expect(prefReads.at(-1)).toBe('reduce');
  });
});
