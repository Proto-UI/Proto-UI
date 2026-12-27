import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSeparator } from '@proto.ui/prototypes-base/select/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_SEPARATOR_RECIPES } from './visual-authoring';

const selectSeparator = definePrototype({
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
  name: 'shadcn-select-separator',
  setup(def) {
    asSelectSeparator();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < SELECT_SEPARATOR_RECIPES.length; i++) {
      const profile = SELECT_SEPARATOR_RECIPES[i]![0];
      const tokens = SELECT_SEPARATOR_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('pointer-events-none -mx-1 my-1 h-px bg-border'),
    });
    // The caller owns rendering; hooks inherit declarations, not their renderer.
    return () => null;
  },
});

export default selectSeparator;
