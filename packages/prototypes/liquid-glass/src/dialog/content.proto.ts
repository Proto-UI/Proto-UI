import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDialogContent,
  type DialogContentProps,
  type DialogContentExposes,
} from '@proto.ui/prototypes-base/dialog';
import { usePanelMotion, useGlassWhile } from './presentation';
import { asHeldDialog } from '../held-panel.proto';
import { EDGE, PANEL, PANEL_FINE } from '../overlay-surface';

export type LiquidGlassDialogContentProps = DialogContentProps & {
  material?: 'auto' | 'opaque';
};

const content = definePrototype({
  name: 'liquid-glass-dialog-content',
  setup(def) {
    const behavior = asDialogContent();
    asHeldDialog();
    def.props.define({
      material: { type: 'enum', empty: 'fallback', default: 'auto', options: ['auto', 'opaque'] },
    });

    def.rule({
      when: () => true,
      style: tw(
        PANEL,
        'fixed z-50 left-[calc(var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] right-[calc(100%_-_var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] top-[calc(var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] bottom-[calc(100%_-_var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] mx-auto my-auto h-fit w-full max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto grid gap-[19px] outline-none transition-opacity duration-200'
      ),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(`${PANEL_FINE} gap-4`),
    });
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    useGlassWhile(behavior.stateHandles.open);
    behavior.asTransition.configure({ enterDuration: 200, leaveDuration: 150 });
    usePanelMotion({
      open: behavior.stateHandles.open,
      phase: behavior.asTransition.transitionState,
      enter: tw('animate-in fade-in-0 zoom-in-95'),
      leave: tw('animate-out fade-out-0 zoom-out-95'),
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default content as Prototype<LiquidGlassDialogContentProps, DialogContentExposes>;
