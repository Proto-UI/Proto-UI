import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type OrderedParts,
} from '@proto.ui/core/authoring';
import {
  TOGGLE_GROUP_CONTEXT,
  TOGGLE_GROUP_FAMILY,
  type ToggleGroupDirection,
  type ToggleGroupFamily,
  type ToggleGroupOrientation,
} from './shared';
import type { ToggleGroupIndicatorHookResult } from './types';

/**
 * Says where the one selected item is, in percent of the group, for items of equal size. In a drag it
 * says where the hand has taken the mark. It draws
 * nothing, takes no input and owns no value.
 */
export const asToggleGroupIndicator: AsHook<ToggleGroupIndicatorHookResult> =
  defineAsHook<ToggleGroupIndicatorHookResult>({
    name: 'as-toggle-group-indicator',
    setup(def) {
      def.anatomy.claim(TOGGLE_GROUP_FAMILY, { role: 'indicator' });
      const offset = def.state.define<number>('offset', { initialize: () => 0 });
      const extent = def.state.define<number>('extent', { initialize: () => 0 });
      const placed = def.state.define<boolean>('placed', { initialize: () => false });
      const moved = def.state.define<boolean>('moved', { initialize: () => false });
      const orientation = def.state.define<ToggleGroupOrientation>('orientation', {
        initialize: () => 'horizontal',
      });
      const direction = def.state.define<ToggleGroupDirection>('direction', {
        initialize: () => 'ltr',
      });
      const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
      const context = def.context.consumeOptional(TOGGLE_GROUP_CONTEXT);

      const indexOf = (
        items: OrderedParts<ToggleGroupFamily['item']>,
        value: readonly string[]
      ): number => {
        const selected = items.whereIn('value', value);
        return selected.length === 1
          ? items.indexOfState('value', selected.at(0).get('value'))
          : -1;
      };
      const put = (run: ActionContext, items: OrderedParts<ToggleGroupFamily['item']>) => {
        const group = run.get(context);
        if (group.kind !== 'some') return;
        const index = indexOf(items, group.value.value);
        if (index < 0) return;
        const place = group.value.dragging ? group.value.dragPlace : index;
        run.set(extent, 100 / items.length);
        run.set(offset, (100 * place) / items.length);
      };
      const place = (
        run: ActionContext,
        items: OrderedParts<ToggleGroupFamily['item']>,
        chosen: boolean
      ) => {
        const group = run.get(context);
        if (group.kind !== 'some') return;
        // Without items there is nowhere to go, also while the group is taken away.
        if (items.length === 0) {
          run.set(placed, false);
          return;
        }
        const index = indexOf(items, group.value.value);
        run.set(orientation, group.value.orientation);
        run.set(direction, group.value.direction);
        // Its first place, and a new one after items came or went, is no way that it goes.
        const goes = chosen && index >= 0 && run.get(placed) && !group.value.dragging;
        const turns = goes !== run.get(moved) || group.value.dragging !== run.get(dragging);
        run.set(moved, goes);
        run.set(dragging, group.value.dragging);
        run.set(placed, index >= 0);
        // The skin has to know how the mark goes before it learns where to. `arrive` tells it that.
        if (!turns) put(run, items);
      };
      const arrive = def.action('arrive', (run) =>
        put(run, run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item'))
      );
      def.observe([moved, dragging], arrive);
      const follow = def.action('followSelection', (run) =>
        place(run, run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item'), true)
      );
      def.observe(context, follow);
      const settle = def.action('settle', (run) =>
        place(run, run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item'), false)
      );
      def.lifecycle.onCreated(settle);
      def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', (run, items) =>
        place(run, items, false)
      );

      asAccessible().tree({ hidden: true });

      def.expose.state('offset', offset);
      def.expose.state('extent', extent);
      def.expose.state('placed', placed);
      def.expose.state('dragging', dragging);
      return { offset, placed, moved, orientation, direction, dragging };
    },
  });

const toggleGroupIndicator = definePrototype({
  name: 'base-toggle-group-indicator',
  setup() {
    asToggleGroupIndicator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toggleGroupIndicator;
