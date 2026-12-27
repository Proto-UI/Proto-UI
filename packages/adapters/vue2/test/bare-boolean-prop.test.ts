import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny } from './utils/vue2';

// C-PROPS-0012-M: a template writes `disabled` as an empty string.
const proto = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'vue2-bare-boolean',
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
  const Part = createVue2Adapter(Vue2RuntimeAny)(proto);
  const vm = new Vue2Any({
    render: (h: any) => h(Part, { ref: 'part', attrs: { disabled: '', label: '' } }),
  }).$mount();
  const exposes = vm.$refs.part.getExposes();
  expect(exposes.disabled.get()).toBe(true);
  expect(exposes.label.get()).toBe('');
  vm.$destroy();
});
