import { definePrototype, tw } from '@proto.ui/core/authoring';
import { BRUTALIST_PANEL_TOKENS } from '../style';
import { asMenubarContent } from '@proto.ui/prototypes-base/menubar';

export default definePrototype({
  name: 'brutalist-menubar-content',
  setup(def) {
    asMenubarContent();
    def.rule({
      when: () => true,
      style: tw(
        `${BRUTALIST_PANEL_TOKENS} z-50 min-w-44 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto p-1 outline-none shadow-[3px_3px_0_0_var(--pui-foreground)]`
      ),
    });
    return (r) => r.slot();
  },
});
