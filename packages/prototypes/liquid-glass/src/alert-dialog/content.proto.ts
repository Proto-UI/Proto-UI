import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogContent } from '@proto.ui/prototypes-base/alert-dialog/content/proto';
import { asHeldDialog } from '../held-panel.proto';
import { EDGE, PANEL, PANEL_FINE } from '../overlay-surface';

const alertDialogContent = definePrototype({
  name: 'liquid-glass-alert-dialog-content',
  setup(def) {
    const { open, transitionState } = setupAlertDialogContent(def, {
      enterDuration: 200,
      leaveDuration: 150,
    });
    asHeldDialog();
    const props = def.props.define({
      size: { type: 'enum', options: ['default', 'sm'], default: 'default', empty: 'fallback' },
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      style: tw(
        PANEL,
        'fixed z-50 left-[calc(var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] right-[calc(100%_-_var(--proto-ui-available-region-center-x,50%)_-_var(--proto-ui-available-region-width,100%)/2)] top-[calc(var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] bottom-[calc(100%_-_var(--proto-ui-available-region-center-y,50%)_-_var(--proto-ui-available-region-height,100%)/2)] mx-auto my-auto h-fit w-full max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto grid gap-[19px] outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'default',
      style: tw('max-w-[min(20rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'sm',
      style: tw('max-w-[min(17rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(
        PANEL_FINE,
        'gap-4 max-w-[min(260px,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(transitionState) === 'entering' && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 zoom-in-95 duration-200'),
    });
    def.rule({
      when: (read) =>
        read.get(transitionState) === 'leaving' && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 zoom-out-95 duration-150'),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(props.material) !== 'opaque',
      material: { intent: 'liquid-glass' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogContent;
