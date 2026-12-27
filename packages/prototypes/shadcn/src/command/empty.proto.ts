import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandEmpty } from '@proto.ui/prototypes-base/command/empty/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { COMMAND_PROFILES, COMMAND_MENU_PARTS } from './profiles';

export default definePrototype({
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
  name: 'shadcn-command-empty',
  setup(def) {
    asCommandEmpty();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'menu'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    def.rule({
      when: (read) => read.get(props.presentation) === 'menu',
      style: tw(COMMAND_MENU_PARTS.empty),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const id = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === id && read.get(props.presentation) === 'default',
        style: tw(COMMAND_PROFILES[id].empty),
      });
    }
    def.rule({ when: () => true, style: tw('text-center') });
    def.rule({
      when: (read) => read.get(props.presentation) === 'default',
      style: tw('py-6 text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
