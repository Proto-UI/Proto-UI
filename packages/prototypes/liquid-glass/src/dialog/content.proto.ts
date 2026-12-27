import { definePrototype, tw } from '@proto.ui/core';
import {
  asDialogContent,
  type DialogContentProps,
  type DialogContentExposes,
} from '@proto.ui/prototypes-base/dialog';
import { pointerForm } from '../control-profile';
import { asHeldDialog } from '../held-panel.proto';
import { EDGE, PANEL, PANEL_FINE } from '../overlay-surface';

export type LiquidGlassDialogContentProps = DialogContentProps & {
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassDialogContentProps, DialogContentExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-dialog-content',
  setup(def) {
    const behavior = asDialogContent();
    asHeldDialog();
    def.props.define({
      material: { type: 'enum', empty: 'fallback', options: ['auto', 'opaque'] },
    });
    def.props.setDefaults({ material: 'auto' });

    def.feedback.style.use(
      tw(
        PANEL,
        'fixed z-50 left-[calc(var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] right-[calc(100%_-_var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] top-[calc(var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] bottom-[calc(100%_-_var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] mx-auto my-auto h-fit w-full max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto grid gap-[19px] outline-none transition-opacity duration-200'
      )
    );
    pointerForm(def, `${PANEL_FINE} gap-4`);
    behavior.asTransition.configure({ enterDuration: 200, leaveDuration: 150 });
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
        w.all(w.state(behavior.stateHandles.open).eq(true), w.not(w.prop('material').eq('opaque'))),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.stateHandles.open).eq(true),
          w.state(behavior.asTransition.transitionState).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.stateHandles.open).eq(false),
          w.state(behavior.asTransition.transitionState).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
  },
});
