import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectGroup } from '@proto.ui/prototypes-base/select/group/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_GROUP_RECIPES } from './visual-authoring';

const selectGroup = definePrototype({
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectGroup;
