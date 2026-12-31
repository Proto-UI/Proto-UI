import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import {
  TABS_AUTHORING_CONTEXT,
  TABS_FAMILY,
  TABS_HOLD_CONTEXT,
  type TabsDirection,
} from './shared';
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
      const held = def.state.define<boolean>('held', { initialize: () => false });
      const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
      const direction = def.state.define<TabsDirection>('direction', { initialize: () => 'ltr' });
      const context = def.context.consume(TABS_AUTHORING_CONTEXT);
      const hand = def.context.consumeOptional(TABS_HOLD_CONTEXT);

      // Kept here, because a hand may let go while the list is taken away and has no parts any more.
      const index = def.state.define<number>('index', { initialize: () => -1 });
      const count = def.state.define<number>('count', { initialize: () => 0 });
      /** Where the mark goes next. `arrive` puts it there. */
      const aim = def.state.define<number>('aim', { initialize: () => 0 });

      const show = (run: ActionContext, chosen: boolean) => {
        const hold = run.get(hand);
        const drags = hold.kind === 'some' && hold.value.dragging;
        const found = run.get(index) >= 0;
        // Its first place, and a new one after triggers came or went, is no way that it goes.
        const goes = found && run.get(placed) && chosen && !drags;
        const turns = goes !== run.get(moved) || drags !== run.get(dragging);
        run.set(moved, goes);
        run.set(dragging, drags);
        run.set(held, hold.kind === 'some' && hold.value.held);
        run.set(direction, hold.kind === 'some' ? hold.value.direction : 'ltr');
        run.set(placed, found);
        if (!found) return;
        const at = hold.kind === 'some' && hold.value.held ? hold.value.place : run.get(index);
        run.set(extent, 100 / run.get(count));
        run.set(aim, (100 * at) / run.get(count));
        // The skin has to know how the mark goes before it learns where to. `arrive` tells it that.
        if (!turns) run.set(offset, run.get(aim));
      };
      const arrive = def.action('arrive', (run) => run.set(offset, run.get(aim)));
      def.observe([moved, dragging], arrive);
      const select = (run: ActionContext, chosen: boolean) => {
        const next = run.get(context);
        const turned = next.value !== run.get(value);
        run.set(value, next.value);
        run.set(activeValue, next.activeValue);
        run.set(orientation, next.orientation);
        const triggers = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
        const at = next.value === '' ? -1 : triggers.indexOfState('value', next.value);
        // A move of the focus alone must not stop the mark on its way.
        if (!turned && at === run.get(index) && triggers.length === run.get(count)) return;
        run.set(count, triggers.length);
        run.set(index, at);
        show(run, chosen && turned);
      };
      const follow = def.action('followSelection', (run) => select(run, true));
      def.observe(context, follow);
      const followHand = def.action('followHand', (run) => show(run, true));
      def.observe(hand, followHand);
      const settle = def.action('settle', (run) => select(run, false));
      def.lifecycle.onCreated(settle);
      def.anatomy.subscribeParts(TABS_FAMILY, 'trigger', (run, triggers) => {
        run.set(count, triggers.length);
        run.set(index, triggers.indexOfState('value', run.get(value)));
        show(run, false);
      });

      def.expose.state('value', value);
      def.expose.state('activeValue', activeValue);
      def.expose.state('orientation', orientation);
      def.expose.state('offset', offset);
      def.expose.state('extent', extent);
      def.expose.state('placed', placed);
      def.expose.state('dragging', dragging);
      return {
        value,
        activeValue,
        orientation,
        offset,
        extent,
        placed,
        moved,
        held,
        dragging,
        direction,
      };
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
