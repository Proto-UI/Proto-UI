import { describe, expect, it } from 'vitest';
import { createControlLabelRef } from '@proto.ui/core';
import {
  asAccessible,
  asControlLabel,
  definePrototype,
  type AccessibleOrientationValue,
  type AccessibleRoleValue,
} from '@proto.ui/core/authoring';
import { createMountedReactAdapter } from './utils/fake-react';

function pointerClick(el: HTMLElement) {
  el.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, composed: true, button: 0, detail: 1 })
  );
}

describe('0.4 Authoring React adapter: range/orientation, dynamic role, and dynamic control-label', () => {
  it('projects progress, meter, and slider range/orientation states and withdraws non-finite/empty values', () => {
    const SliderProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'a11y-slider-range',
      setup(def) {
        const props = def.props.define({
          min: { type: 'number', default: 0 },
          max: { type: 'number', default: 100 },
          value: { type: 'number', default: 25.5 },
          valueText: { type: 'string', default: '25.5%' },
          orientation: {
            type: 'enum',
            options: ['horizontal', 'vertical'],
            default: 'horizontal',
          },
          indeterminate: { type: 'boolean', default: false },
        });
        const valueNow = def.derive<number>('valueNow', (read) =>
          read.get(props.indeterminate) ? Number.NaN : read.get(props.value)
        );
        const text = def.derive<string>('text', (read) =>
          read.get(props.indeterminate) ? '' : read.get(props.valueText)
        );
        const a11y = asAccessible();
        a11y.role('slider');
        a11y.state('valueMin', props.min);
        a11y.state('valueMax', props.max);
        a11y.state('valueNow', valueNow);
        a11y.state('valueText', text);
        a11y.state('orientation', props.orientation);
        return (r) => r.el('div', {}, ['Thumb']);
      },
    });

    const view = createMountedReactAdapter(SliderProto, {
      min: 0,
      max: 100,
      value: 25.5,
      valueText: '25.5%',
      orientation: 'horizontal' satisfies AccessibleOrientationValue,
      indeterminate: false,
    });
    expect(view.root!.getAttribute('role')).toBe('slider');
    expect(view.root!.getAttribute('aria-valuemin')).toBe('0');
    expect(view.root!.getAttribute('aria-valuemax')).toBe('100');
    expect(view.root!.getAttribute('aria-valuenow')).toBe('25.5');
    expect(view.root!.getAttribute('aria-valuetext')).toBe('25.5%');
    expect(view.root!.getAttribute('aria-orientation')).toBe('horizontal');

    view.update({ indeterminate: true, orientation: 'vertical' });
    expect(view.root!.getAttribute('aria-valuenow')).toBeNull();
    expect(view.root!.getAttribute('aria-valuetext')).toBeNull();
    expect(view.root!.getAttribute('aria-orientation')).toBe('vertical');

    view.update({ indeterminate: false, value: 80, valueText: '80%' });
    expect(view.root!.getAttribute('aria-valuenow')).toBe('80');
    expect(view.root!.getAttribute('aria-valuetext')).toBe('80%');
    view.unmount();
  });

  it('projects dynamic reactive roles for live-region, separator (with withdrawal), and dialog', () => {
    const LiveRegionProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'a11y-live-region-role',
      setup(def) {
        const props = def.props.define({
          politeness: { type: 'enum', options: ['polite', 'assertive'], default: 'polite' },
          atomic: { type: 'boolean', default: true },
        });
        const role = def.derive<'status' | 'alert'>('role', (read) =>
          read.get(props.politeness) === 'assertive' ? 'alert' : 'status'
        );
        const a11y = asAccessible();
        a11y.role(role);
        a11y.state('live', props.politeness);
        a11y.state('atomic', props.atomic);
        return (r) => r.el('div', {}, ['Announcement']);
      },
    });

    const liveView = createMountedReactAdapter(LiveRegionProto, {
      politeness: 'polite',
      atomic: true,
    });
    expect(liveView.root!.getAttribute('role')).toBe('status');
    expect(liveView.root!.getAttribute('aria-live')).toBe('polite');
    liveView.update({ politeness: 'assertive' });
    expect(liveView.root!.getAttribute('role')).toBe('alert');
    expect(liveView.root!.getAttribute('aria-live')).toBe('assertive');
    liveView.unmount();

    const SeparatorProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'a11y-separator-role',
      setup(def) {
        const props = def.props.define({
          decorative: { type: 'boolean', default: true },
          orientation: {
            type: 'enum',
            options: ['horizontal', 'vertical'],
            default: 'horizontal',
          },
        });
        const role = def.derive<AccessibleRoleValue>('role', (read) =>
          read.get(props.decorative) ? '' : 'separator'
        );
        const a11y = asAccessible();
        a11y.role(role);
        a11y.state('orientation', props.orientation);
        return (r) => r.el('div');
      },
    });

    const sepView = createMountedReactAdapter(SeparatorProto, {
      decorative: true,
      orientation: 'horizontal',
    });
    expect(sepView.root!.getAttribute('role')).toBeNull();
    sepView.update({ decorative: false, orientation: 'vertical' });
    expect(sepView.root!.getAttribute('role')).toBe('separator');
    expect(sepView.root!.getAttribute('aria-orientation')).toBe('vertical');
    sepView.update({ decorative: true });
    expect(sepView.root!.getAttribute('role')).toBeNull();
    sepView.unmount();
  });

  it('toggles live aria-labelledby naming and pointer activation via dynamic BoolIn control-label', async () => {
    const DynamicLabelProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'a11y-dynamic-label',
      setup(def) {
        const props = def.props.define({
          naming: { type: 'boolean', default: true },
          activation: { type: 'boolean', default: true },
        });
        asControlLabel().label({ naming: props.naming, activation: props.activation });
        return (r) => r.el('span', {}, ['Volume']);
      },
    });

    const TargetProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'a11y-dynamic-label-target',
      setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const activate = def.action('activate', (run) => run.set(count, run.get(count) + 1));
        asControlLabel().target(activate);
        def.expose.state('count', count);
        return (r) => r.el('button', {}, ['Control']);
      },
    });

    const instanceAssociations = { controlLabel: createControlLabelRef() };
    const target = createMountedReactAdapter(TargetProto, { instanceAssociations });
    const label = createMountedReactAdapter(DynamicLabelProto, {
      instanceAssociations,
      naming: true,
      activation: true,
    });

    try {
      for (let i = 0; i < 6; i++) await Promise.resolve();
      const labelId = label.root!.getAttribute('id');
      expect(labelId).toBeTruthy();
      expect(target.root!.getAttribute('aria-labelledby')).toBe(labelId);

      pointerClick(label.root!);
      expect(target.ref.current.getExposes().count.get()).toBe(1);

      // Disable naming & activation dynamically.
      label.update({ instanceAssociations, naming: false, activation: false });
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(target.root!.getAttribute('aria-labelledby')).toBeNull();
      pointerClick(label.root!);
      expect(target.ref.current.getExposes().count.get()).toBe(1);

      // Re-enable naming & activation dynamically.
      label.update({ instanceAssociations, naming: true, activation: true });
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(target.root!.getAttribute('aria-labelledby')).toBe(label.root!.getAttribute('id'));
      pointerClick(label.root!);
      expect(target.ref.current.getExposes().count.get()).toBe(2);
    } finally {
      label.unmount();
      target.unmount();
    }
  });
});
