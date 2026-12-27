import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_LABEL_RECIPES } from './visual-authoring';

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
  name: 'shadcn-select-label',
  setup(def) {
    asSelectLabel();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < SELECT_LABEL_RECIPES.length; i++) {
      const profile = SELECT_LABEL_RECIPES[i]![0];
      const tokens = SELECT_LABEL_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('px-2 py-1.5 text-xs text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});

export default selectLabel;
