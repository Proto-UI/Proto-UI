import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import type {
  CarouselRootProps,
  CarouselRootExposes,
  CarouselViewportProps,
  CarouselViewportExposes,
  CarouselSlideProps,
  CarouselSlideExposes,
} from '@proto.ui/prototypes-base/carousel';
import { definePrototype, tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import {
  CAROUSEL_CONTEXT,
  asCarouselRoot,
  asCarouselViewport,
  asCarouselSlide,
} from '@proto.ui/prototypes-base/carousel';
export type * from '@proto.ui/prototypes-base/carousel';

function setupCarouselLayoutState<Props extends Record<string, any>, Exposes>(
  def: DefHandle<Props, Exposes>
) {
  const axis = def.state.string('brutalistCarouselAxis', 'horizontal');
  const direction = def.state.string('brutalistCarouselDirection', 'ltr');
  const sync = (run: RunHandle<Props>) => {
    const context = run.context.read(CAROUSEL_CONTEXT);
    axis.set(context.orientation, 'brutalist carousel axis');
    direction.set(context.direction, 'brutalist carousel direction');
  };
  def.context.subscribe(CAROUSEL_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  return { axis, direction };
}

export const carouselRoot = definePrototype<CarouselRootProps, CarouselRootExposes>({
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
  name: 'brutalist-carousel-root',
  modules: asCarouselRoot.modules,
  setup(def) {
    const behavior = asCarouselRoot();
    def.feedback.style.use(tw('relative min-w-0 max-w-full font-sans font-medium text-foreground'));
    return behavior.render;
  },
});
export { carouselRoot as brutalistCarouselRoot };

export const carouselViewport = definePrototype<CarouselViewportProps, CarouselViewportExposes>({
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
  name: 'brutalist-carousel-viewport',
  modules: asCarouselViewport.modules,
  setup(def) {
    const behavior = asCarouselViewport();
    def.feedback.style.use(
      tw(
        'relative min-w-0 min-h-0 max-w-full overflow-hidden rounded-base font-sans font-medium text-foreground'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.stateHandles!.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`)),
    });
    return behavior.render;
  },
});
export { carouselViewport as brutalistCarouselViewport };

export const carouselSlide = definePrototype<CarouselSlideProps, CarouselSlideExposes>({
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
  name: 'brutalist-carousel-slide',
  modules: asCarouselSlide.modules,
  setup(def) {
    const behavior = asCarouselSlide();
    const { axis } = setupCarouselLayoutState(def);
    def.feedback.style.use(
      tw('min-w-0 max-w-full shrink-0 grow-0 font-sans font-medium text-foreground')
    );
    def.rule({
      when: (w) => w.state(axis).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('px-2')),
    });
    def.rule({
      when: (w) => w.state(axis).eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('py-2')),
    });
    return behavior.render;
  },
});
export { carouselSlide as brutalistCarouselSlide };
