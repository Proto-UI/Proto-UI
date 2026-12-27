import { definePrototype, tw } from '@proto.ui/core';
import {
  asMenubarContent,
  type MenubarContentProps as BaseMenubarContentProps,
  type MenubarContentExposes,
} from '@proto.ui/prototypes-base/menubar';
import { asHeldMenu } from '../held-panel.proto';
import { pointerForm } from '../control-profile';
import { EDGE, MENU, MENU_FINE } from '../overlay-surface';

export type MenubarContentProps = BaseMenubarContentProps & {
  /** Opaque retains the same surface geometry and fallback colors without requesting glass material. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<MenubarContentProps, MenubarContentExposes>({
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
  name: 'liquid-glass-menubar-content',
  modules: asMenubarContent.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });
    const behavior = asMenubarContent();
    asHeldMenu();
    def.feedback.style.use(
      tw(
        MENU,
        'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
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
        w.all(w.state(behavior.getState!('open')!).eq(true), w.prop('material').eq('auto')),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    return behavior.render;
  },
});
