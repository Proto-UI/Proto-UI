import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { createVue2Adapter } from '../src/adapt';
import { flushVue2, Vue2Any, Vue2RuntimeAny } from './utils/vue2';

const settle = async () => {
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
  await flushVue2();
};

describe('adapter-vue2: view visibility rule installation', () => {
  it('installs #proto-ui-view-visibility when an initially-absent component materializes and recovers if removed', async () => {
    document.getElementById('proto-ui-view-visibility')?.remove();

    const proto = definePrototype<{ label?: string }>({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue2: 'block' } },
      },
      name: 'vue2-initially-absent-visibility-rule',
      setup(def) {
        def.props.define({ label: { type: 'string', default: 'a' } });
        const overlay = asOverlay();
        overlay.configure({ defaultOpen: false, portal: false, entry: 'manual', restore: 'none' });
        def.expose('actions', {
          open: () => overlay.openOverlay(),
          close: () => overlay.close(),
        });
        return (r) => r.el('span', 'overlay-body');
      },
    });

    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const Host = Vue2Any.extend({
      render(h: any) {
        return h('div', {}, [h(Component, { ref: 'c' })]);
      },
    });

    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Host().$mount();
    host.append(vm.$el);

    try {
      await settle();
      // Initially absent overlay renders a comment VNode, so root element does not exist yet.
      expect(document.getElementById('proto-ui-view-visibility')).toBeNull();

      // Opening materializes the root element and must install #proto-ui-view-visibility.
      const actions = (vm.$refs.c as any).getExposes().actions;
      actions.open();
      await settle();
      const rootEl = (vm.$refs.c as any)?.$el as HTMLElement | undefined;
      expect(rootEl?.nodeType).toBe(1);
      expect(document.getElementById('proto-ui-view-visibility')).not.toBeNull();

      // If #proto-ui-view-visibility is externally removed from <head>, re-opening reinstalls it.
      actions.close();
      await settle();
      document.getElementById('proto-ui-view-visibility')?.remove();
      expect(document.getElementById('proto-ui-view-visibility')).toBeNull();

      actions.open();
      await settle();
      expect(document.getElementById('proto-ui-view-visibility')).not.toBeNull();
    } finally {
      vm.$destroy();
      host.remove();
    }
  });
});
