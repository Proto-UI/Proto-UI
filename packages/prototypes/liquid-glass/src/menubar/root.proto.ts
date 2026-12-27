import { definePrototype, tw } from '@proto.ui/core';
import {
  asMenubarRoot,
  type MenubarRootProps as BaseMenubarRootProps,
  type MenubarRootExposes,
} from '@proto.ui/prototypes-base/menubar';
import { EDGE, FILL_REGULAR } from '../overlay-surface';

export type MenubarRootProps = BaseMenubarRootProps & {
  /** Auto enhances the floating menu bar; pass opaque to opt out. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<MenubarRootProps, MenubarRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-menubar-root',
  modules: asMenubarRoot.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });
    const behavior = asMenubarRoot();
    def.feedback.style.use(
      tw(
        FILL_REGULAR,
        'relative inline-flex box-border min-w-0 flex-wrap items-center rounded-[22px] p-1 shadow-xl'
      )
    );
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
      when: (w) => w.prop('material').eq('auto'),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    return behavior.render;
  },
});
