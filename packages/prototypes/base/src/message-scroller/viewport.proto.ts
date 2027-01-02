import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  type AsHook,
} from '@proto.ui/core/authoring';
import { MESSAGE_SCROLLER_CONTEXT, MESSAGE_SCROLLER_FAMILY } from './authoring';
import { projectChildren } from '../resizable/part';
import type { MessageScrollerViewportHookResult } from './types';

export const asMessageScrollerViewport: AsHook<MessageScrollerViewportHookResult> =
  defineAsHook<MessageScrollerViewportHookResult>({
    name: 'as-message-scroller-viewport',
    setup(def) {
      def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'viewport' });
      const context = def.context.consumeOptional(MESSAGE_SCROLLER_CONTEXT);
      const surface = def.view.scroll({ mode: 'vertical', follow: 'end', preserveAnchor: true });
      const { vertical, horizontal, atEnd, following } = surface;

      const accessible = asAccessible();
      accessible.role('region');
      accessible.name(
        def.derive<string>('a11yLabel', (read) => {
          const root = read.get(context);
          return root.kind === 'some' ? root.value.a11yLabel : 'Messages';
        })
      );
      const focusable = asFocusable();
      focusable.configure({
        disabled: false,
        participates: def.derive<boolean>(
          'canScroll',
          (read) => read.get(vertical.canScrollBefore) || read.get(vertical.canScrollAfter)
        ),
      });

      const mounted = def.state.define<boolean>('mounted', { initialize: () => false });
      const tellRoot = def.action('tellRoot', (run) => {
        if (!run.get(mounted) || run.get(context).kind !== 'some') return;
        const roots = run.anatomy.order.partsOf(MESSAGE_SCROLLER_FAMILY, 'root');
        if (roots.length === 1) roots.at(0).call('__see', run.get(atEnd), run.get(following));
      });
      def.observe([atEnd, following, mounted], tellRoot);
      def.lifecycle.onMounted(def.action('enter', (run) => run.set(mounted, true)));
      def.lifecycle.onUnmounted(def.action('leave', (run) => run.set(mounted, false)));

      def.expose.action(
        'jumpToEnd',
        def.action('jumpToEnd', () => surface.toEnd())
      );
      def.expose.action(
        'pauseFollowing',
        def.action('pauseFollowing', () => surface.pauseFollowing())
      );
      def.expose.state('atEnd', atEnd);
      def.expose.state('following', following);
      def.expose.state('focused', focusable.focused);
      def.expose.state('focusVisible', focusable.focusVisible);
      def.expose.state('scrollAxes', surface.axes);
      def.expose.state('scrolling', surface.scrolling);
      def.expose.state('scrollProjection', surface.projection);
      def.expose.state('scrollXPosition', horizontal.position);
      def.expose.state('scrollXVisibleRatio', horizontal.visibleRatio);
      def.expose.state('canScrollLeft', horizontal.canScrollBefore);
      def.expose.state('canScrollRight', horizontal.canScrollAfter);
      def.expose.state('scrollYPosition', vertical.position);
      def.expose.state('scrollYVisibleRatio', vertical.visibleRatio);
      def.expose.state('canScrollUp', vertical.canScrollBefore);
      def.expose.state('canScrollDown', vertical.canScrollAfter);
      return { focused: focusable.focused, focusVisible: focusable.focusVisible };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const messageScrollerViewport = definePrototype({
  name: 'base-message-scroller-viewport',
  setup() {
    asMessageScrollerViewport();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default messageScrollerViewport;
