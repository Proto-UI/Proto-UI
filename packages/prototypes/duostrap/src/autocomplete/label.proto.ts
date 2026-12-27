import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteLabel } from '@proto.ui/prototypes-base/autocomplete/label/proto';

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
  name: 'duostrap-autocomplete-label',
  setup(def) {
    asAutocompleteLabel();
    def.rule({
      when: () => true,
      style: tw(
        'block px-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
      ),
    });
    return (r) => r.slot();
  },
});
