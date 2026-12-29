import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { createTestHarness } from './helpers/authoring-harness';

describe('0.4 expose.value and optional props', () => {
  it('exposes values with preserved identity and rejects duplicate names', () => {
    const controls = { enter() {}, leave() {} };
    const harness = createTestHarness();
    const proto = definePrototype({
      name: 'expose-value',
      setup(def) {
        def.expose.value('version', '1.0.0');
        def.expose.value('controls', controls);
        return (r) => r.slot();
      },
    });
    harness.mount(proto);
    expect(harness.exposes.get('version')).toBe('1.0.0');
    expect(harness.exposes.get('controls')).toBe(controls);

    const duplicate = definePrototype({
      name: 'expose-value-duplicate',
      setup(def) {
        def.expose.value('controls', controls);
        def.expose.value('controls', controls);
        return (r) => r.slot();
      },
    });
    expect(() => createTestHarness().mount(duplicate)).toThrow(
      '[Authoring] duplicate exposed name: controls'
    );
  });

  it('rejects an optional prop that also declares a default', () => {
    const proto = definePrototype({
      name: 'optional-prop-default',
      setup(def) {
        def.props.define({
          open: { type: 'boolean', optional: true, default: true },
        } as never);
        return (r) => r.slot();
      },
    });
    expect(() => createTestHarness().mount(proto)).toThrow(
      '[Authoring] Optional prop open cannot declare a default'
    );
  });

  it('accepts an optional prop without a default', () => {
    let defined: unknown;
    const proto = definePrototype({
      name: 'optional-prop',
      setup(def) {
        defined = def.props.define({
          open: { type: 'boolean', optional: true },
        });
        return (r) => r.slot();
      },
    });
    createTestHarness().mount(proto);
    expect(defined).toBeDefined();
  });
});
