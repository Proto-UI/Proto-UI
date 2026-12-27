import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY, type TabsContextValue } from './shared';
import type { TabsIndicatorHookResult } from './types';

export const asTabsIndicator: AsHook<TabsIndicatorHookResult> =
  defineAsHook<TabsIndicatorHookResult>({
    name: 'as-tabs-indicator',
    setup(def) {
      def.anatomy.claim(TABS_FAMILY, { role: 'indicator' });
      const value = def.state.define<string>('value', { initialize: () => '' });
      const activeValue = def.state.define<string>('activeValue', { initialize: () => '' });
      const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
        initialize: () => 'horizontal',
      });
      const context = def.context.consume(TABS_AUTHORING_CONTEXT);
      const sync = def.action('syncContext', (run) => {
        const next: TabsContextValue = run.get(context);
        run.set(value, next.value);
        run.set(activeValue, next.activeValue);
        run.set(orientation, next.orientation);
      });
      def.observe(context, sync);
      def.lifecycle.onCreated(sync);
      def.expose.state('value', value);
      def.expose.state('activeValue', activeValue);
      def.expose.state('orientation', orientation);
      return { value, activeValue, orientation };
    },
  });

const tabsIndicator = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-tabs-indicator',
  setup() {
    asTabsIndicator();
    return (r) => r.slot();
  },
});

export default tabsIndicator;
