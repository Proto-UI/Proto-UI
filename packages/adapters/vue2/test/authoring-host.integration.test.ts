import {
  authoringConformance,
  type PilotContent,
} from '../../base/test/fixtures/authoring-conformance';
import { createVue2Adapter } from '../src';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';
authoringConformance('vue2', async (proto, opt, initial, content) => {
  const host = document.body.appendChild(document.createElement('div'));
  const adapt = createVue2Adapter(Vue2RuntimeAny);
  const Component = adapt(proto, opt);
  const components = new Map();
  const childComponent = (proto: any) => {
    if (!components.has(proto)) components.set(proto, adapt(proto));
    return components.get(proto);
  };
  const renderContent = (h: any, value: PilotContent | undefined): any => {
    if (value === undefined) return [];
    if (typeof value === 'string') return [h('span', [value])];
    if (Array.isArray(value)) return value.flatMap((child) => renderContent(h, child));
    const node = value as Exclude<PilotContent, string | readonly PilotContent[]>;
    return [
      h(
        node.prototype ? childComponent(node.prototype) : node.tag!,
        { attrs: node.props },
        renderContent(h, node.children)
      ),
    ];
  };
  let attrs = initial;
  const Root = Vue2Any.extend({
    render(h: any) {
      return h(Component, { attrs, ref: 'child' }, renderContent(h, content));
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
