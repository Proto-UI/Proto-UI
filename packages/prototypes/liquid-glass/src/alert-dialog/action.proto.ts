import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { asHeldDialogPart } from '../held-panel.proto';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_DESTRUCTIVE,
  FILL_FLAT_PRESSED,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FLAT_COMMAND,
  FLAT_COMMAND_FINE,
} from '../overlay-surface';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';

const alertDialogAction = definePrototype({
  name: 'liquid-glass-alert-dialog-action',
  setup(def) {
    const { disabled, pressed, focusVisible } = asAlertDialogAction();
    asHeldDialogPart();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    def.rule({ when: () => true, style: tw(FLAT_COMMAND) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(FLAT_COMMAND_FINE) });
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['prominent', 'regular', 'destructive'],
        default: 'prominent',
        empty: 'fallback',
      },
    });
    const prominent = def.derive(
      'prominent',
      (read) => read.get(props.variant) === 'prominent' && read.get(profile) === 'fine'
    );
    def.rule({ when: (read) => read.get(props.variant) !== 'destructive', style: tw(FILL_FLAT) });
    def.rule({
      when: (read) => read.get(props.variant) === 'destructive',
      style: tw(FILL_FLAT_DESTRUCTIVE),
    });
    def.rule({ when: (read) => read.get(prominent), style: tw(FILL_PROMINENT) });
    def.rule({
      when: (read) => !read.get(prominent) && read.get(pressed) && !read.get(disabled),
      style: tw(FILL_FLAT_PRESSED),
    });
    def.rule({
      when: (read) => read.get(prominent) && read.get(pressed) && !read.get(disabled),
      style: tw('bg-primary/80'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forced) === 'active',
      style: tw(EDGE),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (read) => read.get(prominent) && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw(COMMAND_DISABLED, FILL_DISABLED) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogAction;
