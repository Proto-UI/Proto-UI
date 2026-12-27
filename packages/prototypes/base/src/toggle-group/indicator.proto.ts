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
  type ToggleGroupFamily,
  type ToggleGroupOrientation,
} from './shared';
import type { ToggleGroupIndicatorHookResult } from './types';

/**
 * Says where the one selected item is, in percent of the group, for items of equal size. It draws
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
      const context = def.context.consumeOptional(TOGGLE_GROUP_CONTEXT);

      const place = (
        run: ActionContext,
        items: OrderedParts<ToggleGroupFamily['item']>,
        chosen: boolean
      ) => {
        const group = run.get(context);
        if (group.kind !== 'some') return;
        const selected = items.whereIn('value', group.value.value);
        const index =
          selected.length === 1 ? items.indexOfState('value', selected.at(0).get('value')) : -1;
        run.set(orientation, group.value.orientation);
        // Its first place, and a new one after items came or went, is no way that it goes.
        run.set(moved, chosen && index >= 0 && run.get(placed));
        run.set(placed, index >= 0);
        if (index < 0) return;
        run.set(extent, 100 / items.length);
        run.set(offset, (100 * index) / items.length);
      };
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
      return { offset, placed, moved, orientation };
    },
  });

const toggleGroupIndicator = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-toggle-group-indicator',
  setup() {
    asToggleGroupIndicator();
    return (r) => r.slot();
  },
});

export default toggleGroupIndicator;
