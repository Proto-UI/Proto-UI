import { definePrototype, tw } from '@proto.ui/core';
import {
  asContextMenuContent,
  type ContextMenuContentProps as BaseContextMenuContentProps,
  type ContextMenuContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { asHeldMenu } from '../held-panel.proto';
import { menuGlass, pointerForm } from '../control-profile';
import { setupMenuPanel } from '../menu-row';
import { EDGE, MENU, MENU_FINE } from '../overlay-surface';

export type ContextMenuContentProps = BaseContextMenuContentProps & {
  /** Auto enhances only when live host material capability and user preferences allow it. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<ContextMenuContentProps, ContextMenuContentExposes>({
  name: 'liquid-glass-context-menu-content',
  modules: asContextMenuContent.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });

    const behavior = asContextMenuContent();
    asHeldMenu();
    setupMenuPanel(def);
    def.props.setDefaults({ appear: true, enterDuration: 150, leaveDuration: 100 });
    const { open } = behavior.stateHandles;

    def.feedback.style.use(
      tw(
        MENU,
        'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none',
        // `duration-150` also gives transitions a length. The place must not move with them.
        'transition-none origin-[var(--proto-ui-transform-origin)]'
      )
    );
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(true),
          w.state(behavior.stateHandles.transitionState).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95 duration-150')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(false),
          w.state(behavior.stateHandles.transitionState).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95 duration-100')),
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
    menuGlass(def, (w) => w.all(w.state(open).eq(true), w.prop('material').eq('auto')));
  },
});
