import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { isFiniteNumber } from '../progress/range';
import { CAROUSEL_CONTEXT, CAROUSEL_FAMILY } from './authoring';
import {
  carouselIndex,
  carouselMaxIndex,
  carouselSlidesPerView,
  carouselVisibleSlides,
} from './model';
import { projectChildren } from '../resizable/part';
import type { CarouselRootHookResult } from './types';
export type { CarouselRootProps } from './types';

export const asCarouselRoot: AsHook<CarouselRootHookResult> = defineAsHook<CarouselRootHookResult>({
  name: 'as-carousel-root',
  setup(def) {
    def.anatomy.claim(CAROUSEL_FAMILY, { role: 'root' });
    const props = def.props.define({
      index: { type: 'number', optional: true },
      defaultIndex: { type: 'number', default: 0, empty: 'fallback' },
      loop: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      orientation: {
        type: 'enum',
        options: ['horizontal', 'vertical'],
        default: 'horizontal',
        empty: 'fallback',
      },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
      a11yLabel: { type: 'string', default: 'Carousel', empty: 'fallback' },
      slidesPerView: { type: 'number', default: 1, empty: 'fallback' },
      minSlideSize: { type: 'number', default: 0, empty: 'fallback' },
    });

    /** What the owner or the last request asked for. The Slides may not reach so far yet. */
    const wanted = def.state.define<number>('wantedIndex', {
      initialize: (read) => {
        const given = read.get(props.index);
        return given.kind === 'present' ? given.value : read.get(props.defaultIndex);
      },
    });
    const slideCount = def.state.define<number>('slideCount', { initialize: () => 0 });
    const requested = def.derive<number>('slidesAsked', (read) =>
      carouselSlidesPerView(read.get(props.slidesPerView))
    );
    const minSize = def.derive<number>('slideSizeAsked', (read) => {
      const size = read.get(props.minSlideSize);
      return isFiniteNumber(size) && size > 0 ? size : 0;
    });
    const ratio = def.state.define<number>('viewportRatio', { initialize: () => 0 });
    const measuredSlides = def.state.define<number>('measuredSlides', { initialize: () => 0 });
    const position = def.state.define<number>('viewportPosition', { initialize: () => 0 });
    const visibleSlides = def.derive<number>('visibleSlides', (read) =>
      carouselVisibleSlides(read.get(slideCount), read.get(requested), read.get(ratio))
    );
    const maxIndex = def.derive<number>('maxIndex', (read) =>
      carouselMaxIndex(read.get(slideCount), read.get(visibleSlides))
    );
    const index = def.derive<number>('index', (read) =>
      carouselIndex(
        read.get(wanted),
        // Slides come one by one, and until the first one any place may be right.
        read.get(slideCount) > 0 ? read.get(maxIndex) : 9007199254740991,
        false
      )
    );

    def.anatomy.subscribeParts(CAROUSEL_FAMILY, 'slide', (run, parts) => {
      run.set(slideCount, parts.length);
    });
    // What was measured holds for the Slides and sizes it was measured with. The Viewport may have
    // measured its Slides before the Root heard of them.
    def.observe(
      [slideCount, requested, minSize],
      def.action('measureAgain', (run) => {
        if (run.get(measuredSlides) > 0) run.set(ratio, 0);
      })
    );
    def.expose.action(
      '__see',
      def.action<[number, number], void>('see', (run, share, place) => {
        run.set(ratio, share);
        run.set(measuredSlides, run.get(slideCount));
        run.set(position, place);
      })
    );
    def.observe(
      props.index,
      def.action('takeIndex', (run) => {
        const given = run.get(props.index);
        run.set(wanted, given.kind === 'present' ? given.value : run.get(index));
      })
    );

    const indexChange = def.expose.event<{ index: number }>('indexChange');
    const proposal = def.state.define<number>('proposal', { initialize: () => 0 });
    const requests = def.state.define<number>('indexRequests', { initialize: () => 0 });
    const views = def.state.define<number>('carouselViews', { initialize: () => 0 });
    const askedView = def.state.define<number>('askedView', { initialize: () => 0 });
    const mounted = def.state.define<boolean>('carouselMounted', { initialize: () => false });
    const resting = def.state.define<number>('restingPlaces', { initialize: () => 0 });
    const settled = def.state.define<number>('settledPlaces', { initialize: () => 0 });
    // The owner hears of a request after the Carousel has followed it, unless its view is gone.
    def.observe(
      requests,
      def.action('tellIndex', (run) => {
        if (run.get(mounted) && run.get(askedView) === run.get(views))
          run.emit(indexChange, { index: run.get(proposal) });
      })
    );
    // The Viewport goes to the place that holds once the owner has heard.
    def.observe(
      resting,
      def.action('answerViewport', (run) => {
        run.set(settled, run.get(resting));
      })
    );
    /** The index that a request leads to, or -1 when nothing changes. */
    const reach = (run: ActionContext, asked: number): number => {
      if (
        !run.get(mounted) ||
        run.get(props.disabled) ||
        run.get(slideCount) === 0 ||
        !isFiniteNumber(asked)
      )
        return -1;
      const next = carouselIndex(asked, run.get(maxIndex), run.get(props.loop));
      return next === run.get(index) ? -1 : next;
    };
    const propose = (run: ActionContext, next: number) => {
      if (run.get(props.index).kind === 'omitted') run.set(wanted, next);
      run.set(proposal, next);
      run.set(askedView, run.get(views));
      run.set(requests, run.get(requests) + 1);
    };
    def.expose.action(
      'requestIndex',
      def.action<[number], boolean>('requestIndex', (run, asked) => {
        const next = reach(run, asked);
        if (next < 0) return false;
        propose(run, next);
        return true;
      })
    );
    def.expose.action(
      '__settle',
      def.action<[number], void>('settle', (run, asked) => {
        const next = reach(run, asked);
        if (next >= 0) propose(run, next);
        run.set(resting, run.get(resting) + 1);
      })
    );
    def.lifecycle.onMounted(
      def.action('mountCarousel', (run) => {
        run.set(slideCount, run.anatomy.order.partsOf(CAROUSEL_FAMILY, 'slide').length);
        run.set(views, run.get(views) + 1);
        run.set(mounted, true);
      })
    );
    def.lifecycle.onUnmounted(
      def.action('unmountCarousel', (run) => {
        run.set(mounted, false);
      })
    );

    def.context.provide(CAROUSEL_CONTEXT, (read) => ({
      index: read.get(index),
      count: read.get(slideCount),
      loop: read.get(props.loop),
      disabled: read.get(props.disabled),
      orientation: read.get(props.orientation),
      direction: read.get(props.direction),
      slidesPerView: read.get(requested),
      minSlideSize: read.get(minSize),
      visibleSlides: read.get(visibleSlides),
      maxIndex: read.get(maxIndex),
      viewportRatio: read.get(ratio),
      position: read.get(position),
      settled: read.get(settled),
    }));

    const accessible = asAccessible();
    accessible.role('region');
    accessible.name(props.a11yLabel);
    def.expose.state('index', index);
    def.expose.state('slideCount', slideCount);
    def.expose.state('visibleSlides', visibleSlides);
    def.expose.state('maxIndex', maxIndex);
    return { slideCount };
  },
  projectHandle: (captured) => projectChildren(captured),
});

const carouselRoot = definePrototype({
  name: 'base-carousel-root',
  setup() {
    asCarouselRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default carouselRoot;
