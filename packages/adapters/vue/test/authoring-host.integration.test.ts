import { authoringConformance } from '../../base/test/fixtures/authoring-conformance';
import { createVueAdapter } from '../src';
import { VueAny as Vue, flushVue } from './utils/vue';
authoringConformance('vue3', async (proto, opt, initial) => {
  const host = document.body.appendChild(document.createElement('div'));
  const Component = createVueAdapter(Vue)(proto, opt);
  const props = Vue.shallowRef(initial),
    ref = Vue.ref(null);
  const app = Vue.createApp({ render: () => Vue.h(Component, { ...props.value, ref }) });
  app.mount(host);
  await flushVue();
  return {
    root: () => host.firstElementChild as HTMLElement,
    exposes: () => ref.value.getExposes(),
    async update(next) {
      props.value = next;
      await flushVue();
    },
    async flush(fn) {
      fn?.();
      await flushVue();
    },
    async dispose() {
      app.unmount();
      await flushVue();
      host.remove();
    },
  };
});
