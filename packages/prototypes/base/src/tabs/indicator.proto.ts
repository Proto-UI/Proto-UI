import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY } from './shared';
import type { TabsIndicatorHookResult } from './types';

/**
 * Shows which tab is selected. For triggers of equal size it also says where that one is, in percent
 * of the list: `offset` before it and `extent` of it. It measures nothing and owns no value.
 */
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
      const offset = def.state.define<number>('offset', { initialize: () => 0 });
      const extent = def.state.define<number>('extent', { initialize: () => 0 });
      const placed = def.state.define<boolean>('placed', { initialize: () => false });
      const moved = def.state.define<boolean>('moved', { initialize: () => false });
      const context = def.context.consume(TABS_AUTHORING_CONTEXT);

      const put = (run: ActionContext) => {
        const triggers = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
        const index = triggers.indexOfState('value', run.get(value));
        if (index < 0) return;
        run.set(extent, 100 / triggers.length);
        run.set(offset, (100 * index) / triggers.length);
      };
      const place = (run: ActionContext, chosen: boolean) => {
        const next = run.get(context);
        run.set(value, next.value);
        run.set(activeValue, next.activeValue);
        run.set(orientation, next.orientation);
        const found =
          next.value !== '' &&
          run.anatomy.order.partsOf(TABS_FAMILY, 'trigger').indexOfState('value', next.value) >= 0;
        // Its first place, and a new one after triggers came or went, is no way that it goes.
        const goes = found && run.get(placed) && chosen;
        const turns = goes !== run.get(moved);
        run.set(moved, goes);
        run.set(placed, found);
        // The skin has to know how the mark goes before it learns where to. `arrive` tells it that.
        if (!turns) put(run);
      };
      const arrive = def.action('arrive', (run) => put(run));
      def.observe(moved, arrive);
      const follow = def.action('followSelection', (run) => place(run, true));
      def.observe(context, follow);
      const settle = def.action('settle', (run) => place(run, false));
      def.lifecycle.onCreated(settle);
      def.anatomy.subscribeParts(TABS_FAMILY, 'trigger', (run, triggers) => {
        // Without triggers there is nowhere to go, also while the list is taken away.
        if (triggers.length === 0) run.set(placed, false);
        else place(run, false);
      });

      def.expose.state('value', value);
      def.expose.state('activeValue', activeValue);
      def.expose.state('orientation', orientation);
      def.expose.state('offset', offset);
      def.expose.state('extent', extent);
      def.expose.state('placed', placed);
      return { value, activeValue, orientation, offset, extent, placed, moved };
    },
  });

const tabsIndicator = definePrototype({
  name: 'base-tabs-indicator',
  setup() {
    asTabsIndicator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsIndicator;
