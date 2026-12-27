import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { DROPDOWN_FAMILY, DROPDOWN_ITEM_AUTHORING_CONTEXT } from './authoring';

export type DropdownShortcutHookResult = {
  active: StateHandle<boolean>;
};

export const asDropdownShortcut: AsHook<DropdownShortcutHookResult> =
  defineAsHook<DropdownShortcutHookResult>({
    name: 'as-dropdown-shortcut',
    setup(def) {
      def.anatomy.claim(DROPDOWN_FAMILY, { role: 'shortcut' });
      const active = def.state.define<boolean>('active', {
        initialize: () => false,
      });
      def.expose.state('active', active);
      const itemContext = def.context.consume(DROPDOWN_ITEM_AUTHORING_CONTEXT);
      const sync = def.action('syncActive', (run: ActionContext) => {
        run.set(active, run.get(itemContext).active);
      });
      def.observe(itemContext, sync);
      def.lifecycle.onCreated(sync);
      return { active };
    },
  });

const dropdownShortcut = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-dropdown-shortcut',
  setup() {
    asDropdownShortcut();
    return (r) => r.slot();
  },
});

export default dropdownShortcut;
