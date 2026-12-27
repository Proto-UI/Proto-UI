import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { FILL_DESTRUCTIVE_STRONG, FILL_PROMINENT_STRONG } from '../overlay-surface';
import { setupAlertCommand } from './command-paint';

const alertDialogAction = definePrototype({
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
  name: 'liquid-glass-alert-dialog-action',
  setup(def) {
    const command = asAlertDialogAction();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['prominent', 'regular', 'destructive'],
        default: 'prominent',
        empty: 'fallback',
      },
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const prominent = def.derive(
      'prominent',
      (read) => read.get(props.variant) === 'prominent' && read.get(profile) === 'fine'
    );
    const destructive = def.derive(
      'destructive',
      (read) => read.get(props.variant) === 'destructive'
    );
    setupAlertCommand(def, command);
    def.rule({
      when: (read) => read.get(prominent) && !read.get(command.disabled),
      style: tw('bg-primary text-black'),
    });
    def.rule({
      when: (read) => read.get(destructive) && !read.get(command.disabled),
      style: tw('bg-destructive text-black'),
    });
    def.rule({
      when: (read) =>
        read.get(prominent) && !read.get(command.disabled) && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({
      when: (read) =>
        read.get(destructive) && !read.get(command.disabled) && read.get(contrast) === 'more',
      style: tw(FILL_DESTRUCTIVE_STRONG),
    });
    return (r) => r.slot();
  },
});

export default alertDialogAction;
