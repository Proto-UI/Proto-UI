import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asAlertDialogContent,
  type AlertDialogContentExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { LiquidGlassAlertDialogContentProps } from './types';
import { usePanelMotion, useGlassWhile } from '../dialog/presentation';
import { asHeldDialog } from '../held-panel.proto';
import { EDGE, PANEL, PANEL_FINE } from '../overlay-surface';

const content = definePrototype({
  name: 'liquid-glass-alert-dialog-content',
  setup(def) {
    const props = def.props.define({
      size: { type: 'enum', empty: 'fallback', default: 'default', options: ['default', 'sm'] },
      material: { type: 'enum', empty: 'fallback', default: 'auto', options: ['auto', 'opaque'] },
    });
    const behavior = asAlertDialogContent();
    asHeldDialog();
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
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(
        `${PANEL_FINE} gap-4 max-w-[min(260px,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]`
      ),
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
      enter: tw('animate-in fade-in-0 zoom-in-95 duration-200'),
      leave: tw('animate-out fade-out-0 zoom-out-95 duration-150'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default content as Prototype<LiquidGlassAlertDialogContentProps, AlertDialogContentExposes>;
