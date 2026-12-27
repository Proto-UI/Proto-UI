import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';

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
  name: 'brutalist-dropdown-label',
  setup(def) {
    asDropdownLabel();
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('pr-2 py-1.5 text-sm font-heading font-bold'),
    });
    def.rule({
      when: (read) => !read.get(props.inset),
      style: tw('pl-2'),
    });
    def.rule({
      when: (read) => read.get(props.inset),
      style: tw('pl-8'),
    });
    return (r) => r.slot();
  },
});

export default dropdownLabel;
