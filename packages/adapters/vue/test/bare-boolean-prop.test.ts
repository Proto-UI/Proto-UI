import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { createMountedVueAdapter } from './utils/vue';

// C-PROPS-0012-M: a template writes `disabled` as an empty string.
const proto = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'vue-bare-boolean',
  setup(def) {
    const props = def.props.define({
      disabled: { type: 'boolean', default: false },
      label: { type: 'string', default: 'fallback' },
    });
    def.expose.state('disabled', props.disabled);
    def.expose.state('label', props.label);
    return (r) => r.el('div', {}, ['ok']);
  },
});

it('reads a bare boolean attribute as true and keeps other empty strings', () => {
  const mounted = createMountedVueAdapter(proto, { disabled: '', label: '' });
  const exposes = mounted.vm.getExposes();
  expect(exposes.disabled.get()).toBe(true);
  expect(exposes.label.get()).toBe('');
  mounted.unmount();
});
