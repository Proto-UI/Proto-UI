import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteEmpty } from '@proto.ui/prototypes-base/autocomplete/empty/proto';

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
  name: 'duostrap-autocomplete-empty',
  setup(def) {
    asAutocompleteEmpty();
    def.rule({
      when: () => true,
      style: tw('px-[20px] py-[6px] text-[14px] leading-[20px] text-[#999]'),
    });
    return (r) => r.slot();
  },
});
