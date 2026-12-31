import { definePrototype, tw } from '@proto.ui/core';
import { asDrawerContent, type DrawerContentExposes } from '@proto.ui/prototypes-base/drawer';
import { asHeldSheet } from '../held-panel.proto';
import { EDGE } from '../overlay-surface';
import { sheetGlass, sheetTiming } from './motion';
import type { DrawerContentProps } from './types';

export default definePrototype<DrawerContentProps, DrawerContentExposes>({
  name: 'liquid-glass-drawer-content',
  setup(def) {
    const behavior = asDrawerContent();
    asHeldSheet();
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto', inset: 8 });

    def.feedback.style.use(
      tw(
        'rounded-continuous-[38px] bg-background text-foreground px-4 pb-4 flex flex-col gap-4 outline-none'
      )
    );

    const side = def.state.string('drawerMotionSide', '');
    behavior.acceptedSide.observe((value) =>
      side.set(value ?? '', 'reason: accepted liquid-glass drawer side')
    );
    def.lifecycle.onCreated(() => side.set(behavior.acceptedSide.read() ?? ''));

    const { asTransition, stateHandles } = behavior;
    asTransition.configure(sheetTiming);
    for (const [value, edge] of [
      ['bottom', tw('slide-in-from-bottom pt-[5px]')],
      ['top', tw('slide-in-from-top pt-4')],
      ['left', tw('slide-in-from-left pt-4')],
      ['right', tw('slide-in-from-right pt-4')],
    ] as const) {
      def.rule({
        when: (w) => w.state(side).eq(value),
        intent: (i) => i.feedback.style.use(edge),
      });
    }
    // Base 负责松手吸附和中途接管。这里只在进出场时移动锚点，拖动直接跟手。
    def.rule({
      when: (w) => w.state(stateHandles.dragging).eq(true),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    for (const [phase, motion] of [
      ['entering', tw('animate-slide-in transition-none')],
      ['leaving', tw('animate-slide-out transition-none')],
    ] as const) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(asTransition.transitionState).eq(phase),
            w.state(stateHandles.dragging).eq(false),
            w.state(stateHandles.draggedOut).eq(false),
            w.meta('preference.reducedMotion').eq('no-preference')
          ),
        intent: (i) =>
          i.feedback.style.use(motion, tw('duration-500 ease-[cubic-bezier(0.326,0.677,0.114,1)]')),
      });
    }
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });

    def.feedback.material.declare({
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: { kind: 'in-app-backdrop' },
      fallback: { fill: 'style', foreground: 'style' },
    });
    // Over a dark page Apple's solid sheet is a step brighter than the page.
    def.rule({
      when: (w) =>
        w.all(w.state(stateHandles.full).eq(true), w.meta('preference.colorScheme').eq('dark')),
      intent: (i) => i.feedback.style.use(tw('bg-secondary')),
    });
    // A sheet of full height is a page of its own. The glass turns into its fill on the way there.
    def.rule({
      when: (w) =>
        w.all(
          w.state(asTransition.isPresent).eq(true),
          w.state(stateHandles.full).eq(false),
          w.prop('material').eq('auto')
        ),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass', fade: sheetGlass }),
    });
  },
});
