import { definePrototype, tw } from '@proto.ui/core';
import {
  asContextMenuContent,
  type ContextMenuContentProps as BaseContextMenuContentProps,
  type ContextMenuContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { asHeldMenu } from '../held-panel.proto';
import { pointerForm } from '../control-profile';
import { EDGE, MENU, MENU_FINE } from '../overlay-surface';

export type ContextMenuContentProps = BaseContextMenuContentProps & {
  /** Auto enhances only when live host material capability and user preferences allow it. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<ContextMenuContentProps, ContextMenuContentExposes>({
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
  name: 'liquid-glass-context-menu-content',
  modules: asContextMenuContent.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });

    const behavior = asContextMenuContent();
    asHeldMenu();
    behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 100 });
    const { open } = behavior.stateHandles;

    def.feedback.style.use(
      tw(
        MENU,
        'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
      )
    );
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(true),
          w.state(behavior.asTransition.transitionState).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95 duration-150')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(false),
          w.state(behavior.asTransition.transitionState).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95 duration-100')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    pointerForm(def, MENU_FINE);
    // The glass draws its own edge. Without it the shape needs a line.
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
    def.rule({
      when: (w) => w.all(w.state(open).eq(true), w.prop('material').eq('auto')),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
  },
});
