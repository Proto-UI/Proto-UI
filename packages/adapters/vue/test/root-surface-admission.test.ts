import { rootSurfaceAdmission } from '../../base/test/fixtures/root-surface-admission';
import { createVueAdapter } from '../src';
import { VueAny, flushVue } from './utils/vue';

const adapt = createVueAdapter(VueAny);
rootSurfaceAdmission('vue3', adapt, async (proto, options) => {
  const Component = adapt(proto, options);
  const host = document.body.appendChild(document.createElement('div'));
  const app = VueAny.createApp({ render: () => VueAny.h(Component) });
  app.mount(host);
  await flushVue();
  return {
    root: host.firstElementChild as HTMLElement,
    async dispose() {
      app.unmount();
      await flushVue();
      host.remove();
    },
  };
});
