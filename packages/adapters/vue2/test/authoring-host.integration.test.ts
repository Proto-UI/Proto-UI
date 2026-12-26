import { authoringConformance } from '../../base/test/fixtures/authoring-conformance';
import { createVue2Adapter } from '../src';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';
authoringConformance('vue2', async (proto, opt, initial) => {
  const host = document.body.appendChild(document.createElement('div'));
  const Component = createVue2Adapter(Vue2RuntimeAny)(proto, opt);
  let attrs = initial;
  const Root = Vue2Any.extend({
    render(h: any) {
      return h(Component, { attrs, ref: 'child' });
    },
  });
  const vm = new Root().$mount(host.appendChild(document.createElement('div')));
  await flushVue2();
  return {
    root: () => host.firstElementChild as HTMLElement,
    exposes: () => vm.$refs.child.getExposes(),
    async update(next) {
      attrs = next;
      vm.$forceUpdate();
      await flushVue2();
    },
    async flush(fn) {
      fn?.();
      await flushVue2();
    },
    async dispose() {
      vm.$destroy();
      await flushVue2();
      host.remove();
    },
  };
});
