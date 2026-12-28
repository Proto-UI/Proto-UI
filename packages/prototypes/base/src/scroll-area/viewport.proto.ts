import {
  asFocusable,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type Focusable,
} from '@proto.ui/core/authoring';
import { SCROLL_AREA_CONTEXT, SCROLL_AREA_FAMILY } from './shared';

export interface ScrollAreaViewportHookResult {
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
}

export function setupScrollAreaViewport(
  def: Definition,
  projection: 'auto' | 'composed'
): ScrollAreaViewportHookResult {
  def.anatomy.claim(SCROLL_AREA_FAMILY, { role: 'viewport' });
  def.context.consumeOptional(SCROLL_AREA_CONTEXT);
  const scroll = def.view.scroll({
    mode: 'both',
    projection,
    chrome: {
      scope: SCROLL_AREA_CONTEXT,
      anatomy: SCROLL_AREA_FAMILY,
      scrollbarRole: 'scrollbar',
      thumbRole: 'thumb',
      orientationExpose: 'orientation',
    },
  });
  const focusable = asFocusable();
  const participates = def.derive(
    'canScroll',
    (read) =>
      (read.get(scroll.axes) !== 'vertical' &&
        (read.get(scroll.horizontal.canScrollBefore) ||
          read.get(scroll.horizontal.canScrollAfter))) ||
      (read.get(scroll.axes) !== 'horizontal' &&
        (read.get(scroll.vertical.canScrollBefore) || read.get(scroll.vertical.canScrollAfter)))
  );
  focusable.configure({ disabled: false, participates });
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('scrollAxes', scroll.axes);
  def.expose.state('scrolling', scroll.scrolling);
  def.expose.state('scrollProjection', scroll.projection);
  def.expose.state('scrollXPosition', scroll.horizontal.position);
  def.expose.state('scrollXVisibleRatio', scroll.horizontal.visibleRatio);
  def.expose.state('canScrollLeft', scroll.horizontal.canScrollBefore);
  def.expose.state('canScrollRight', scroll.horizontal.canScrollAfter);
  def.expose.state('scrollYPosition', scroll.vertical.position);
  def.expose.state('scrollYVisibleRatio', scroll.vertical.visibleRatio);
  def.expose.state('canScrollUp', scroll.vertical.canScrollBefore);
  def.expose.state('canScrollDown', scroll.vertical.canScrollAfter);
  return { focused: focusable.focused, focusVisible: focusable.focusVisible };
}

export const asScrollAreaViewport: AsHook<ScrollAreaViewportHookResult> =
  defineAsHook<ScrollAreaViewportHookResult>({
    name: 'as-scroll-area-viewport',
    setup: (def) => setupScrollAreaViewport(def, 'auto'),
  });

export default definePrototype({
  name: 'base-scroll-area-viewport',
  setup() {
    asScrollAreaViewport();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
