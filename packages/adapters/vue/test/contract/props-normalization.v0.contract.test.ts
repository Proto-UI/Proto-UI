import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';

import { createMountedVueAdapterWithOptions, flushVue } from '../utils/vue';

describe('adapter-vue: Props normalization contract', () => {
  it('combines component props and attrs before excluding presentation fields and listeners', async () => {
    let raw: Readonly<Record<string, unknown>> = {};

    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue3: 'block' } },
      },
      name: 'vue-props-normalization-default',
      setup(def) {
        def.props.define({ label: { type: 'string', default: 'fallback' } });
        def.lifecycle.onMounted((run) => {
          raw = { ...run.props.getRaw() };
        });
        return (renderer) => [String(renderer.read.props.get().label)];
      },
    });

    const mounted = createMountedVueAdapterWithOptions(
      proto,
      {},
      {
        label: 'kept',
        class: 'consumer-class',
        hostClass: 'host-class',
        surfaceClass: 'surface-class',
        style: { color: 'red' },
        hostStyle: { margin: '1px' },
        surfaceStyle: { padding: '2px' },
        onCheckedChange: () => {},
      }
    );
    await flushVue();

    expect(raw).toEqual({ label: 'kept' });
    mounted.unmount();
  });

  it('passes merged component props and attrs to an explicit replacement getProps option', async () => {
    let raw: Readonly<Record<string, unknown>> = {};

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-props-normalization-custom',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
          classifiedClass: { type: 'string', default: 'missing' },
          classifiedHostClass: { type: 'string', default: 'missing' },
          listenerType: { type: 'string', default: 'missing' },
          dir: { type: 'string', default: 'ltr' },
        });
        def.lifecycle.onMounted((run) => {
          raw = { ...run.props.getRaw() };
        });
        return (renderer) => [String(renderer.read.props.get().label)];
      },
    });

    const mounted = createMountedVueAdapterWithOptions(
      proto,
      {
        getProps(props: Record<string, unknown>) {
          return {
            label: `custom:${String(props.label)}`,
            classifiedClass: String(props.class),
            classifiedHostClass: String(props.hostClass),
            listenerType: typeof props.onCheckedChange,
            dir: props.dir,
          };
        },
      },
      {
        label: 'input',
        dir: 'rtl',
        class: 'selected-class',
        hostClass: 'selected-host-class',
        onCheckedChange: () => {},
      }
    );
    await flushVue();

    expect(raw).toEqual({
      label: 'custom:input',
      classifiedClass: 'selected-class',
      classifiedHostClass: 'selected-host-class',
      listenerType: 'function',
      dir: 'rtl',
    });
    mounted.unmount();
  });
});

// Compatibility control: preserve the existing Prototype-declared semantic `dir` input.
it('preserves a declared dir with the default classifier', async () => {
  let resolved: unknown;
  const proto = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'vue-declared-dir-compatibility',
    setup(def) {
      def.props.define({ dir: { type: 'string', default: 'ltr' } });
      def.lifecycle.onMounted((run) => {
        resolved = run.props.get().dir;
      });
      return (r) => [String(r.read.props.get().dir)];
    },
  });
  const mounted = createMountedVueAdapterWithOptions(proto, {}, { dir: 'rtl' });
  await flushVue();
  try {
    expect(resolved).toBe('rtl');
  } finally {
    mounted.unmount();
  }
});
