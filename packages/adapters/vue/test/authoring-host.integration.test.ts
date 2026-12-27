import {
  authoringConformance,
  type PilotContent,
} from '../../base/test/fixtures/authoring-conformance';
import { createVueAdapter } from '../src';
import { VueAny as Vue, flushVue } from './utils/vue';
authoringConformance('vue3', async (proto, opt, initial, content) => {
  const host = document.body.appendChild(document.createElement('div'));
  const adapt = createVueAdapter(Vue);
  const Component = adapt(proto, opt);
  const components = new Map();
  const childComponent = (proto: any) => {
    if (!components.has(proto)) components.set(proto, adapt(proto));
    return components.get(proto);
  };
  const props = Vue.shallowRef(initial),
    ref = Vue.ref(null);
  const renderContent = (value: PilotContent | undefined): any => {
    if (value === undefined) return null;
    if (typeof value === 'string') return Vue.h('span', value);
    if (Array.isArray(value)) return value.map(renderContent);
    const node = value as Exclude<PilotContent, string | readonly PilotContent[]>;
    return node.prototype
      ? Vue.h(childComponent(node.prototype), node.props, {
          default: () => renderContent(node.children),
        })
      : Vue.h(node.tag!, node.props, renderContent(node.children));
  };
  const app = Vue.createApp({
    render: () =>
      Vue.h(Component, { ...props.value, ref }, { default: () => renderContent(content) }),
  });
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
