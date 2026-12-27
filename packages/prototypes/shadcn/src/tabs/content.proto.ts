import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsContent } from '@proto.ui/prototypes-base/tabs';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TAB_CONTENT_RECIPES } from './visual-authoring';

const tabsContent = definePrototype({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'shadcn-tabs-content',
  setup(def) {
    const { hidden } = asTabsContent();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('flex-1 outline-none'),
    });
    // `.cn-tabs-content` text size per style; new-york-v4 declares none.
    for (let i = 0; i < TAB_CONTENT_RECIPES.length; i++) {
      const profile = TAB_CONTENT_RECIPES[i]![0];
      const tokens = TAB_CONTENT_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(hidden),
      style: tw('hidden'),
    });
    return (r) => r.slot();
  },
});

export default tabsContent;
