import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownSeparator } from '@proto.ui/prototypes-base/dropdown/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { DROPDOWN_SEPARATOR_RECIPES } from './visual-authoring';

const dropdownSeparator = definePrototype({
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
  name: 'shadcn-dropdown-separator',
  setup(def) {
    asDropdownSeparator();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('h-px'),
    });
    for (let i = 0; i < DROPDOWN_SEPARATOR_RECIPES.length; i++) {
      const profile = DROPDOWN_SEPARATOR_RECIPES[i]![0];
      const tokens = DROPDOWN_SEPARATOR_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }
    return () => null;
  },
});

export default dropdownSeparator;
