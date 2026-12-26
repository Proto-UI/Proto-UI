import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandEmpty } from '@proto.ui/prototypes-base/command/empty/proto';
export default definePrototype({
  name: 'brutalist-command-empty',
  setup(def) {
    asCommandEmpty();
    def.rule({
      when: () => true,
      style: tw('px-3 py-6 text-center font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
