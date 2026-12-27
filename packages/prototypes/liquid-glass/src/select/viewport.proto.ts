import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectViewport } from '@proto.ui/prototypes-base/select/viewport/proto';

// Semantic scrollport only; Surface above owns the one paint/material slot.
const selectViewport = definePrototype({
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
  name: 'liquid-glass-select-viewport',
  setup(def) {
    asSelectViewport();
    // The complete-composition scrollport. Space inside keeps item outlines
    // from being clipped, matching the withdrawn legacy Content padding.
    def.rule({
      when: () => true,
      style: tw('relative flex-1 min-w-0 min-h-0 overflow-x-hidden overflow-y-auto p-2.5'),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('p-[5px]'),
    });
    return (r) => r.slot();
  },
});

export default selectViewport;
