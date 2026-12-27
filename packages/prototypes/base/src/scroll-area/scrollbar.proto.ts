import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type PropHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { SCROLL_AREA_FAMILY } from './shared';

export type ScrollAreaOrientation = 'horizontal' | 'vertical';

export interface ScrollAreaScrollbarHookResult {
  readonly orientation: StateHandle<ScrollAreaOrientation>;
  readonly orientationProp: PropHandle<ScrollAreaOrientation>;
}

export const asScrollAreaScrollbar: AsHook<ScrollAreaScrollbarHookResult> =
  defineAsHook<ScrollAreaScrollbarHookResult>({
    name: 'as-scroll-area-scrollbar',
    setup(def) {
      def.anatomy.claim(SCROLL_AREA_FAMILY, { role: 'scrollbar' });

      const props = def.props.define({
        orientation: {
          type: 'enum',
          empty: 'fallback',
          options: ['horizontal', 'vertical'],
          default: 'vertical',
        },
      });

      const orientation = def.state.define<ScrollAreaOrientation>('orientation', {
        initialize: (read) => read.get(props.orientation),
      });

      const syncOrientation = def.action('syncOrientation', (run) => {
        run.set(orientation, run.get(props.orientation));
      });
      def.observe(props.orientation, syncOrientation);

      def.expose.state('orientation', orientation);

      return {
        orientation,
        orientationProp: props.orientation,
      };
    },
  });

export const scrollAreaScrollbar = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-scroll-area-scrollbar',
  setup() {
    asScrollAreaScrollbar();
    return (r) => r.slot();
  },
});

export default scrollAreaScrollbar;
