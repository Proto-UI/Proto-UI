import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';

// Dropdown's nav-header override (dropdowns.less): 11px bold uppercase `#999`
// with a white text-shadow and 3px/20px padding.
const selectLabel = definePrototype({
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
  name: 'duostrap-select-label',
  setup(def) {
    asSelectLabel();
    def.rule({
      when: () => true,
      style: tw(
        'block px-[20px] py-[3px] text-[11px] font-bold leading-[20px] uppercase text-paint-[#999_0_1px_0_rgb(255_255_255/50%)]'
      ),
    });
    return (r) => r.slot();
  },
});

export default selectLabel;
