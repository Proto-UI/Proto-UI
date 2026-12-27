import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';
import { DISCLOSURE_PANEL, DISCLOSURE_PANEL_FINE, PANEL_LINE } from '../disclosure-row';

export default definePrototype({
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
  name: 'liquid-glass-collapsible-content',
  setup(def) {
    const { open } = asCollapsibleContent();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(DISCLOSURE_PANEL) });
    def.rule({ when: (read) => read.get(open), style: tw('block') });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(DISCLOSURE_PANEL_FINE) });
    return (r) => [
      r.el('div', { style: r.get(profile) === 'fine' ? tw('hidden') : tw(PANEL_LINE) }, []),
      r.slot(),
    ];
  },
});
