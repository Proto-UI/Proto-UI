import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { createReactAdapter } from '../src/adapt';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  document.body.innerHTML = '';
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

describe('FR-3: React adapter constrained numeric and collection values', () => {
  it('enforces Meter, Slider, and RangeSlider constraints through React Adapter with atomic rollback', () => {
    const MeterSliderRange = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'fr3-react-meter-slider-range',
      setup(def) {
        const props = def.props.define({
          meter: { type: 'number', default: 40, constraints: { min: 0, max: 100 } },
        });
        const slider = def.state.define<number>('slider', {
          initialize: () => 25,
          constraints: { integer: true, min: 0, max: 100, step: 5 },
        });
        const range = def.state.define<readonly number[]>('range', {
          initialize: () => [20, 80],
          constraints: {
            min: 0,
            max: 100,
            step: 10,
            sorted: 'asc',
            unique: true,
            minLength: 2,
            maxLength: 3,
          },
        });
        def.expose.state('slider', slider);
        def.expose.state('range', range);
        def.expose.action(
          'setBoth',
          def.action<[number, readonly number[]], void>('setBoth', (run, nextSlider, nextRange) => {
            run.set(slider, nextSlider);
            run.set(range, nextRange);
          })
        );
        return (r) =>
          r.el('div', {}, [
            `meter=${r.get(props.meter)} slider=${r.get(slider)} range=${r.get(range).join(',')}`,
          ]);
      },
    });

    const adapt = createReactAdapter(React);
    const Component = adapt(MeterSliderRange);
    const ref = React.createRef<any>();
    const { host, root } = mountReact(React.createElement(Component, { ref, meter: 60 }));

    expect(host.textContent).toBe('meter=60 slider=25 range=20,80');

    const exposes = ref.current.getExposes() as {
      setBoth(slider: number, range: readonly number[]): void;
    };

    // Valid multi-state commit updates DOM.
    act(() => {
      exposes.setBoth(50, [10, 50, 90]);
    });
    expect(host.textContent).toBe('meter=60 slider=50 range=10,50,90');

    // Invalid range (unsorted) rolls back slider write too — zero partial DOM/state update.
    expect(() => {
      act(() => {
        exposes.setBoth(75, [90, 10]);
      });
    }).toThrow(RangeError);
    expect(host.textContent).toBe('meter=60 slider=50 range=10,50,90');

    // Invalid range (duplicate) rolls back atomically.
    expect(() => {
      act(() => {
        exposes.setBoth(80, [30, 30]);
      });
    }).toThrow(RangeError);
    expect(host.textContent).toBe('meter=60 slider=50 range=10,50,90');

    // Valid prop update propagates cleanly.
    act(() => {
      root.render(React.createElement(Component, { ref, meter: 85 }));
    });
    expect(host.textContent).toBe('meter=85 slider=50 range=10,50,90');
  });
});
