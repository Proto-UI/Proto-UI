import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { SCROLL_AREA_FAMILY } from './shared';

export interface ScrollAreaScrollbarHookResult {
  readonly orientation: StateHandle<string>;
}

export const asScrollAreaScrollbar: AsHook<ScrollAreaScrollbarHookResult> =
  defineAsHook<ScrollAreaScrollbarHookResult>({
    name: 'as-scroll-area-scrollbar',
    setup(def) {
      def.anatomy.claim(SCROLL_AREA_FAMILY, { role: 'scrollbar' });

      const props = def.props.define({
        orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'vertical' },
      });

      const orientation = def.state.define<string>('orientation', {
        initialize: (read) => read.get(props.orientation),
      });

      const syncOrientation = def.action('syncOrientation', (run) => {
        run.set(orientation, run.get(props.orientation));
      });
      def.observe(props.orientation, syncOrientation);

      def.expose.state('orientation', orientation);

      return { orientation };
    },
  });

const scrollAreaScrollbar = definePrototype({
  name: 'base-scroll-area-scrollbar',
  setup() {
    asScrollAreaScrollbar();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default scrollAreaScrollbar;
