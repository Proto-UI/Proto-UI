import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { DROPDOWN_LABEL_RECIPES } from './visual-authoring';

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
  name: 'shadcn-dropdown-label',
  setup(def) {
    asDropdownLabel();
    // P-SHADCN-DROPDOWN-MENU-LABEL-INSET: family paint only; Base owns naming.
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < DROPDOWN_LABEL_RECIPES.length; i++) {
      const profile = DROPDOWN_LABEL_RECIPES[i]![0];
      const baseTokens = DROPDOWN_LABEL_RECIPES[i]![1];
      const leftTokens = DROPDOWN_LABEL_RECIPES[i]![2];
      const insetTokens = DROPDOWN_LABEL_RECIPES[i]![3];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(baseTokens),
      });
      // Physical left remains physical left in RTL, as in the retained source.
      def.rule({
        when: (read) => read.get(style) === profile && !read.get(props.inset),
        style: tw(leftTokens),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.inset),
        style: tw(insetTokens),
      });
    }
    return (r) => r.slot();
  },
});

export default dropdownLabel;
