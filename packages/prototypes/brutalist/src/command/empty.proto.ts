import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandEmpty } from '@proto.ui/prototypes-base/command/empty/proto';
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
  name: 'brutalist-command-empty',
  setup(def) {
    asCommandEmpty();
    def.rule({
      when: () => true,
      style: tw('px-3 py-6 text-center font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
