import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';
import { PANEL_TEXT, PANEL_TEXT_FINE } from '../overlay-surface';
import { TYPE_FINE_TITLE, TYPE_HEADLINE } from '../type-scale';

const alertDialogTitle = definePrototype({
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
  name: 'liquid-glass-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    def.rule({
      when: () => true,
      style: tw(TYPE_HEADLINE, PANEL_TEXT, 'text-foreground'),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(TYPE_FINE_TITLE, PANEL_TEXT_FINE),
    });
    return (r) => r.slot();
  },
});

export default alertDialogTitle;
