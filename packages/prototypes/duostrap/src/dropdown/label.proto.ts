import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';

export interface DuostrapDropdownLabelProps {
  inset?: boolean;
}

const dropdownLabel = definePrototype({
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
  name: 'duostrap-dropdown-label',
  setup(def) {
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    asDropdownLabel();
    def.rule({
      when: () => true,
      style: tw(
        'block pr-[20px] py-[3px] text-[11px] font-bold leading-[20px] text-paint-[#999_0_1px_0_rgb(255_255_255/50%)] uppercase'
      ),
    });
    def.rule({
      when: (read) => !read.get(props.inset),
      style: tw('pl-[20px]'),
    });
    def.rule({
      when: (read) => read.get(props.inset),
      style: tw('pl-9'),
    });
    return (r) => r.slot();
  },
});

export default dropdownLabel;
