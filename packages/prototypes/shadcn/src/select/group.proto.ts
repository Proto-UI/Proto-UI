import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectGroup } from '@proto.ui/prototypes-base/select/group/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_GROUP_RECIPES } from './visual-authoring';

const selectGroup = definePrototype({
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
  name: 'shadcn-select-group',
  setup(def) {
    asSelectGroup();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < SELECT_GROUP_RECIPES.length; i++) {
      const profile = SELECT_GROUP_RECIPES[i]![0];
      const tokens = SELECT_GROUP_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }
    return (r) => r.slot();
  },
});

export default selectGroup;
