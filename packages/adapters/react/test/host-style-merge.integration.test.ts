import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';

import { createReactAdapter } from '../src/adapt';
import { createFakeReactRuntime } from './utils/fake-react';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function createHostProto(name: string) {
  return definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    },
    name,
    setup() {
      return (r) => r.el('div', {}, ['ok']);
    },
  });
}

describe('adapter-react: host style merging in real React DOM', () => {
  it('merges surfaceStyle < hostStyle < style onto real DOM el.style', async () => {
    const Component = createReactAdapter(React)(createHostProto('react-real-style-precedence'));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: { color: 'blue', padding: '4px', margin: '2px' },
            hostStyle: { color: 'green', margin: '6px', display: 'block' },
            style: { color: 'red', borderWidth: '1px' },
          })
        );
      });

      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('red');
      expect(el!.style.margin).toBe('6px');
      expect(el!.style.padding).toBe('4px');
      expect(el!.style.display).toBe('block');
      expect(el!.style.borderWidth).toBe('1px');
      expect(el!.getAttribute('style')).not.toContain('0:');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('recursively flattens nested array inputs combined with style', async () => {
    const Component = createReactAdapter(React)(createHostProto('react-real-style-nested-array'));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: [{ padding: '4px' }, [{ color: 'green', margin: '2px' }]],
            style: { color: 'red' },
          })
        );
      });

      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.padding).toBe('4px');
      expect(el!.style.margin).toBe('2px');
      expect(el!.style.color).toBe('red');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('parses CSS string input alone and combined with style objects without throwing', async () => {
    const Component = createReactAdapter(React)(createHostProto('react-real-style-string'));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle:
              'color: blue; padding-top: 4px; --token: 2px; float: left; background-image: url(data:image/svg+xml;utf8,<svg/>)',
          })
        );
      });

      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('blue');
      expect(el!.style.paddingTop).toBe('4px');
      expect(el!.style.getPropertyValue('--token')).toBe('2px');
      expect(el!.style.cssFloat).toBe('left');
      expect(el!.style.backgroundImage).toContain('data:image/svg+xml;utf8,<svg/>');

      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: 'color: blue; padding-top: 4px; --token: 2px',
            style: { color: 'red', '--accent': '8px' },
          })
        );
      });

      expect(el!.style.color).toBe('red');
      expect(el!.style.paddingTop).toBe('4px');
      expect(el!.style.getPropertyValue('--token')).toBe('2px');
      expect(el!.style.getPropertyValue('--accent')).toBe('8px');
      expect(el!.style.cssFloat).toBe('');
      expect(el!.style.backgroundImage).toBe('');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('preserves numeric React style values, custom properties, and undefined overrides', async () => {
    const Component = createReactAdapter(React)(createHostProto('react-real-style-numeric'));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: { color: 'blue', padding: '4px' },
            style: {
              color: undefined,
              zIndex: 5,
              opacity: 0.5,
              flexGrow: 0,
              '--custom-prop': '12px',
            },
          })
        );
      });

      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.color).toBe('');
      expect(el!.style.padding).toBe('4px');
      expect(el!.style.zIndex).toBe('5');
      expect(el!.style.opacity).toBe('0.5');
      expect(el!.style.flexGrow).toBe('0');
      expect(el!.style.getPropertyValue('--custom-prop')).toBe('12px');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('normalizes vendor prefixes including -ms- to msCamelCase when parsing CSS strings', () => {
    let capturedStyle: Record<string, unknown> | undefined;
    const fake = createFakeReactRuntime();
    const rawCreateElement = fake.runtime.createElement;
    const inspectingRuntime = {
      ...fake.runtime,
      createElement(type: any, props: any, ...children: any[]) {
        if (typeof type === 'string' && props && 'data-pui-root' in props) {
          capturedStyle = props.style;
        }
        return rawCreateElement(type, props, ...children);
      },
    };
    const Component = createReactAdapter(inspectingRuntime)(
      createHostProto('react-style-vendor-prefix')
    );
    const mounted = fake.render(Component, {
      surfaceStyle:
        '-ms-transform: scale(1); -webkit-line-clamp: 2; float: right; --Case-Var: 3px; background-image: url(data:image/png;base64,abc)',
    });

    try {
      expect(capturedStyle).toEqual({
        msTransform: 'scale(1)',
        WebkitLineClamp: '2',
        cssFloat: 'right',
        '--Case-Var': '3px',
        backgroundImage: 'url(data:image/png;base64,abc)',
      });
    } finally {
      mounted.unmount();
    }
  });

  it('clears removed style keys cleanly across re-renders in real React DOM', async () => {
    const Component = createReactAdapter(React)(createHostProto('react-real-style-rerender'));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: { padding: '4px', '--token': '2px' },
            style: { color: 'red', margin: '8px' },
          })
        );
      });

      const el = host.firstElementChild as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.style.padding).toBe('4px');
      expect(el!.style.color).toBe('red');
      expect(el!.style.margin).toBe('8px');
      expect(el!.style.getPropertyValue('--token')).toBe('2px');

      await act(async () => {
        root.render(
          React.createElement(Component, {
            surfaceStyle: { padding: '4px' },
            style: { color: 'red' },
          })
        );
      });

      expect(el!.style.padding).toBe('4px');
      expect(el!.style.color).toBe('red');
      expect(el!.style.margin).toBe('');
      expect(el!.style.getPropertyValue('--token')).toBe('');

      await act(async () => {
        root.render(React.createElement(Component, {}));
      });

      expect(el!.style.padding).toBe('');
      expect(el!.style.color).toBe('');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('fake-react rejects string and array style props just like real React DOM', () => {
    const fake = createFakeReactRuntime();
    const BadString = fake.runtime.forwardRef(() =>
      fake.runtime.createElement('div', { style: 'color: red' })
    );
    const BadArray = fake.runtime.forwardRef(() =>
      fake.runtime.createElement('div', { style: [{ color: 'red' }] })
    );

    expect(() => fake.render(BadString)).toThrow(/style/);
    expect(() => fake.render(BadArray)).toThrow(/style/);
  });
});
