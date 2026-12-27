import { COMMAND_FOCUS_INSET } from '../interactive-surface';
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
  const axis = def.state.string('liquidGlassCarouselAxis', 'horizontal');
  const direction = def.state.string('liquidGlassCarouselDirection', 'ltr');
  const sync = (run: RunHandle<Props>) => {
    const context = run.context.read(CAROUSEL_CONTEXT);
    axis.set(context.orientation, 'liquid glass carousel axis');
    direction.set(context.direction, 'liquid glass carousel direction');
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
  name: 'liquid-glass-carousel-root',
  modules: asCarouselRoot.modules,
  setup(def) {
    const behavior = asCarouselRoot();
    // Content slides stay clear and unobstructed; Liquid Glass belongs on floating controls.
    def.feedback.style.use(tw('relative min-w-0 max-w-full font-sans text-foreground'));
    return behavior.render;
  },
});
export { carouselRoot as liquidGlassCarouselRoot };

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
  name: 'liquid-glass-carousel-viewport',
  modules: asCarouselViewport.modules,
  setup(def) {
    const behavior = asCarouselViewport();
    // Concentric outer viewport radius pairs cleanly with inset rounded-lg slide cards.
    def.feedback.style.use(
      tw('relative min-w-0 min-h-0 max-w-full overflow-hidden rounded-xl text-foreground')
    );
    const states = behavior.stateHandles!;
    def.rule({
      when: (w) => w.state(states.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    return behavior.render;
  },
});
export { carouselViewport as liquidGlassCarouselViewport };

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
  name: 'liquid-glass-carousel-slide',
  modules: asCarouselSlide.modules,
  setup(def) {
    const behavior = asCarouselSlide();
    const { axis } = setupCarouselLayoutState(def);
    def.feedback.style.use(tw('min-w-0 max-w-full shrink-0 grow-0 text-foreground'));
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
export { carouselSlide as liquidGlassCarouselSlide };
