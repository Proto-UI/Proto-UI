import {
  asAccessible,
  defineAsHook,
  definePrototype,
  text,
  tw,
  type AsHook,
} from '@proto.ui/core/authoring';
import { CAROUSEL_CONTEXT, CAROUSEL_FAMILY } from './authoring';
import { carouselTravel } from './model';
import { projectChildren } from '../resizable/part';
import type { CarouselSlideHookResult } from './types';
export type { CarouselSlideProps } from './types';

export const asCarouselSlide: AsHook<CarouselSlideHookResult> =
  defineAsHook<CarouselSlideHookResult>({
    name: 'as-carousel-slide',
    setup(def) {
      def.anatomy.claim(CAROUSEL_FAMILY, { role: 'slide' });
      const props = def.props.define({ index: { type: 'number', optional: true } });
      const context = def.context.consume(CAROUSEL_CONTEXT);

      const place = def.state.define<number>('place', { initialize: () => -1 });
      const current = def.state.define<boolean>('current', { initialize: () => false });
      const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
      const label = def.state.define<string>('label', { initialize: () => '' });
      const basis = def.state.define<number>('basis', {
        initialize: () => 100,
        constraints: { min: 0, max: 100 },
      });
      const minSize = def.state.define<number>('minSize', {
        initialize: () => 0,
        constraints: { min: 0, max: 1000000 },
      });

      const syncFacts = def.action('syncFacts', (run) => {
        const at = run.get(place);
        if (at < 0) return;
        const root = run.get(context);
        const travel = carouselTravel(root.count, root.visibleSlides);
        const start =
          root.viewportRatio > 0
            ? root.position * travel
            : root.index < travel
              ? root.index
              : travel;
        run.set(current, at === root.index);
        run.set(hidden, at + 1 <= start + 1e-7 || at >= start + root.visibleSlides - 1e-7);
        run.set(label, text.fromNumber(at + 1) + ' / ' + text.fromNumber(root.count));
        run.set(basis, 100 / root.slidesPerView);
        run.set(minSize, root.minSlideSize);
      });
      const syncPlace = def.action('syncPlace', (run) => {
        const given = run.get(props.index);
        run.set(
          place,
          given.kind === 'present' ? given.value : run.anatomy.order.indexOfSelf(CAROUSEL_FAMILY)
        );
      });
      // A Slide without an index takes its place among the others, so it has to hear of them.
      def.observe(props.index, syncPlace);
      def.anatomy.subscribeParts(CAROUSEL_FAMILY, 'slide', syncPlace);
      def.lifecycle.onMounted(syncPlace);
      def.observe([context, place], syncFacts);

      const accessible = asAccessible();
      accessible.role('group');
      accessible.name(label);
      accessible.tree({ hidden });
      def.expose.state('current', current);
      def.expose.state('hidden', hidden);
      def.expose.state('basis', basis);
      def.expose.state('minSize', minSize);

      def.rule({
        when: () => true,
        style: tw(
          'block box-border min-w-0 min-h-0 shrink-0 grow-0 basis-[min(100%,max(calc(var(--pui-basis)*1%),calc(var(--pui-min-size)*1px)))]'
        ),
      });
      def.rule({ when: (read) => read.get(hidden), style: tw('invisible') });
      return { current, hidden, label, basis, minSize };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const carouselSlide = definePrototype({
  name: 'base-carousel-slide',
  setup() {
    asCarouselSlide();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default carouselSlide;
