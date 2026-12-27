import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';
import { PANEL_TEXT, PANEL_TEXT_FINE } from '../overlay-surface';
import { TYPE_FINE_BODY, TYPE_SUBHEAD } from '../type-scale';

const alertDialogDescription = definePrototype({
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
  name: 'liquid-glass-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    def.rule({
      when: () => true,
      style: tw(TYPE_SUBHEAD, PANEL_TEXT, 'text-muted-foreground'),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(TYPE_FINE_BODY, PANEL_TEXT_FINE, 'text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default alertDialogDescription;
