import {
  asFocusable,
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { CAROUSEL_CONTEXT, CAROUSEL_FAMILY } from './authoring';
import { carouselPosition, carouselSnapIndex, carouselTravel } from './model';
import { projectChildren } from '../resizable/part';
import type { CarouselViewportHookResult } from './types';

/** Where a key goes from an index: a step, one of the ends, or nowhere. */
function keyStep(
  key: string,
  orientation: 'horizontal' | 'vertical',
  direction: 'ltr' | 'rtl'
): 'first' | 'last' | 'next' | 'previous' | 'none' {
  if (key === 'Home') return 'first';
  if (key === 'End') return 'last';
  const forward =
    orientation === 'vertical' ? 'ArrowDown' : direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const back =
    orientation === 'vertical' ? 'ArrowUp' : direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  return key === forward ? 'next' : key === back ? 'previous' : 'none';
}

export const asCarouselViewport: AsHook<CarouselViewportHookResult> =
  defineAsHook<CarouselViewportHookResult>({
    name: 'as-carousel-viewport',
    setup(def) {
      def.anatomy.claim(CAROUSEL_FAMILY, { role: 'viewport' });
      const context = def.context.consume(CAROUSEL_CONTEXT);
      const axis = def.derive<'horizontal' | 'vertical'>(
        'axis',
        (read) => read.get(context).orientation
      );
      const disabled = def.derive<boolean>('disabled', (read) => read.get(context).disabled);
      const focus = asFocusable();
      focus.configure({ disabled });

      // What a key does by itself and what a skin reads has to be a State.
      const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
        initialize: () => 'horizontal',
      });
      const direction = def.state.define<'ltr' | 'rtl'>('direction', { initialize: () => 'ltr' });
      const takesKeys = def.state.define<boolean>('takesKeys', { initialize: () => false });
      const syncLayout = def.action('syncLayout', (run) => {
        run.set(orientation, run.get(context).orientation);
        run.set(direction, run.get(context).direction);
        run.set(takesKeys, !run.get(context).disabled);
      });
      def.observe(context, syncLayout);
      def.lifecycle.onCreated(syncLayout);

      const surface = def.view.scroll({ mode: axis });
      const position = def.derive<number>('scrollPosition', (read) =>
        read.get(axis) === 'vertical'
          ? read.get(surface.vertical.position)
          : read.get(surface.horizontal.position)
      );
      const shown = def.derive<number>('shownShare', (read) => {
        const share =
          read.get(axis) === 'vertical'
            ? read.get(surface.vertical.visibleRatio)
            : read.get(surface.horizontal.visibleRatio);
        return share < 1 ? share : 0;
      });
      const travel = def.derive<number>('travel', (read) =>
        carouselTravel(read.get(context).count, read.get(context).visibleSlides)
      );
      const index = def.derive<number>('committedIndex', (read) => read.get(context).index);
      const target = def.derive<number>('committedPlace', (read) =>
        carouselPosition(
          read.get(context).index,
          read.get(context).count,
          read.get(context).visibleSlides
        )
      );

      const mounted = def.state.define<boolean>('viewportMounted', { initialize: () => false });
      const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
      /** The Root has not answered yet, so the committed place may still change. */
      const settling = def.state.define<boolean>('settling', { initialize: () => false });
      const smooth = def.state.define<boolean>('settlesSmoothly', { initialize: () => false });
      const from = def.state.define<number>('heldFrom', { initialize: () => 0 });
      const visible = def.state.define<number>('heldSlides', { initialize: () => 1 });
      /** Where a smooth move starts. A surface that still rests there has not begun it. */
      const leaving = def.state.define<number>('leaving', { initialize: () => -1 });

      const align = (run: ActionContext, glide: boolean) => {
        if (run.get(mounted) && !run.get(dragging) && !run.get(settling))
          surface.moveTo(run.get(target), glide);
      };
      const settle = (run: ActionContext, next: number, glide: boolean) => {
        run.set(dragging, false);
        const roots = run.anatomy.order.partsOf(CAROUSEL_FAMILY, 'root');
        if (roots.length !== 1) return;
        run.set(settling, true);
        run.set(smooth, glide);
        roots.at(0).call('__settle', next);
      };
      def.observe(
        def.derive<number>('settled', (read) => read.get(context).settled),
        def.action('followAnswer', (run) => {
          if (!run.get(settling)) return;
          run.set(settling, false);
          if (run.get(smooth)) run.set(leaving, run.get(position));
          align(run, run.get(smooth));
        })
      );

      const tellRoot = def.action('tellRoot', (run) => {
        if (!run.get(mounted)) return;
        const roots = run.anatomy.order.partsOf(CAROUSEL_FAMILY, 'root');
        if (roots.length === 1) roots.at(0).call('__see', run.get(shown), run.get(position));
      });
      def.observe([shown, position], tellRoot);
      def.observe(
        shown,
        def.action('keepPlace', (run) => {
          align(run, false);
        })
      );
      // A contact or a scroll that began under other rules decides nothing.
      def.observe(
        [
          index,
          target,
          disabled,
          axis,
          def.derive<number>('slides', (read) => read.get(context).count),
          def.derive<'ltr' | 'rtl'>('way', (read) => read.get(context).direction),
          def.derive<number>('asked', (read) => read.get(context).slidesPerView),
          def.derive<number>('least', (read) => read.get(context).minSlideSize),
        ],
        def.action('followRoot', (run) => {
          run.set(dragging, false);
          align(run, false);
        })
      );

      def.view.axis({
        mode: axis,
        direction: def.derive<'ltr' | 'rtl'>('dragWay', (read) => read.get(context).direction),
        disabled,
        activation: 'directional',
        contactBasis: 'cancel-on-extent-change',
        family: CAROUSEL_FAMILY,
        inputRole: 'viewport',
        geometryRole: 'viewport',
        onSample: def.action<[AxisSample], void>('onAxis', (run, sample) => {
          if (!run.get(mounted)) return;
          const root = run.get(context);
          if (sample.phase === 'cancel') {
            if (!run.get(dragging)) return;
            run.set(dragging, false);
            align(run, false);
            return;
          }
          if (root.disabled || root.count === 0) return;
          if (sample.phase === 'start') {
            run.set(visible, root.visibleSlides);
            run.set(from, run.get(position) * run.get(travel));
            run.set(settling, false);
            run.set(leaving, -1);
            run.set(dragging, true);
          }
          if (!run.get(dragging)) return;
          const way = carouselTravel(root.count, run.get(visible));
          const total = root.orientation === 'vertical' ? sample.totalY : sample.totalX;
          const offset = run.get(from) - total * run.get(visible);
          const place = way <= 0 || offset < 0 ? 0 : offset > way ? 1 : offset / way;
          surface.moveTo(place, false);
          if (sample.phase !== 'end') return;
          const beyond = root.loop && (offset < -0.5 || offset > way + 0.5);
          settle(
            run,
            !beyond ? carouselSnapIndex(place * way, way) : offset < 0 ? -1 : root.maxIndex + 1,
            true
          );
        }),
      });

      // Wheel and touch move the surface themselves. At rest it takes a place, as after any move.
      def.observe(
        surface.scrolling,
        def.action('hearScroll', (run) => {
          if (!run.get(mounted) || run.get(dragging)) return;
          if (run.get(disabled)) {
            align(run, false);
            return;
          }
          if (run.get(surface.scrolling) || run.get(position) === run.get(leaving)) return;
          run.set(leaving, -1);
          const way = run.get(travel);
          settle(run, carouselSnapIndex(run.get(position) * way, way), false);
        })
      );

      def.event.on(
        'key.down',
        def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
          if (!run.get(mounted) || !run.get(focus.focused) || run.get(disabled)) return;
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const root = run.get(context);
          const step = keyStep(event.key, root.orientation, root.direction);
          if (step === 'none') return;
          settle(
            run,
            step === 'first'
              ? 0
              : step === 'last'
                ? root.maxIndex
                : root.index + (step === 'next' ? 1 : -1),
            false
          );
        }),
        {
          preventDefault: (read, event) =>
            read.get(focus.focused) &&
            read.get(takesKeys) &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            keyStep(event.key, read.get(orientation), read.get(direction)) !== 'none',
        }
      );

      const retire = (run: ActionContext) => {
        run.set(dragging, false);
        run.set(settling, false);
      };
      def.lifecycle.onMounted(
        def.action('mountViewport', (run) => {
          retire(run);
          run.set(mounted, true);
          align(run, false);
        })
      );
      def.lifecycle.onUnmounted(
        def.action('unmountViewport', (run) => {
          retire(run);
          run.set(mounted, false);
        })
      );

      def.rule({ when: () => true, style: tw('flex min-w-0 min-h-0 overscroll-contain') });
      def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('flex-col') });
      def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
      def.rule({ when: (read) => read.get(direction) === 'ltr', style: tw('direction-ltr') });
      def.rule({ when: (read) => read.get(dragging), style: tw('select-none cursor-move') });

      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('dragging', dragging);
      def.expose.state('scrollPosition', position);
      def.expose.state('scrolling', surface.scrolling);
      return { focusVisible: focus.focusVisible, dragging, orientation, direction };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const carouselViewport = definePrototype({
  name: 'base-carousel-viewport',
  setup() {
    asCarouselViewport();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default carouselViewport;
