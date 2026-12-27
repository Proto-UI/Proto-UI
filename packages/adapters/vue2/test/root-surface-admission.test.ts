import { rootSurfaceAdmission } from '../../base/test/fixtures/root-surface-admission';
import { createVue2Adapter } from '../src';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';

const adapt = createVue2Adapter(Vue2RuntimeAny);
rootSurfaceAdmission('vue2', adapt, async (proto, options) => {
  const Component = adapt(proto, options);
  const host = document.body.appendChild(document.createElement('div'));
  const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
  host.append(vm.$el);
  await flushVue2();
  return {
    root: vm.$el as HTMLElement,
    async dispose() {
      vm.$destroy();
      await flushVue2();
      host.remove();
    },
  };
});
