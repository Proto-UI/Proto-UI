import { definePrototype, tw } from '@proto.ui/core';
import {
  asDropdownContent,
  type DropdownContentProps as BaseDropdownContentProps,
  type DropdownContentExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { asHeldMenu } from '../held-panel.proto';
import { pointerForm } from '../control-profile';
import { EDGE, MENU, MENU_FINE } from '../overlay-surface';

export interface DropdownContentProps extends BaseDropdownContentProps {
  /** Opaque suppresses optical glass when nested inside another glass surface. */
  material?: 'auto' | 'opaque';
}

export default definePrototype<DropdownContentProps, DropdownContentExposes>({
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
  name: 'liquid-glass-dropdown-content',
  modules: asDropdownContent.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });
    const behavior = asDropdownContent();
    asHeldMenu();
    // Keep the existing entry animation within Base's finite perceptual phase.
    // A forwards-filled identity transform must not survive into optical rest.
    behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 0 });
    def.feedback.style.use(
      tw(
        MENU,
        'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none',
        // duration-150 同时设置过渡时长，定位坐标不能随入场动画插值。
        'transition-none origin-[var(--proto-ui-transform-origin)]'
      )
    );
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
      when: (w) =>
        w.all(w.prop('material').eq('auto'), w.state(behavior.stateHandles.open).eq(true)),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.stateHandles.open).eq(true),
          w.state(behavior.asTransition.transitionState).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95 duration-150')),
    });
  },
});
