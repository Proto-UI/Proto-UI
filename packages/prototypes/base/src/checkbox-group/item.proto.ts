import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupCheckboxGroupItem, type CheckboxGroupItemHookResult } from './item-setup';
export type { CheckboxGroupItemHookResult } from './item-setup';

export const asCheckboxGroupItem: AsHook<CheckboxGroupItemHookResult> =
  defineAsHook<CheckboxGroupItemHookResult>({
    name: 'as-checkbox-group-item',
    setup(def) {
      return setupCheckboxGroupItem(def, false);
    },
    projectHandle(captured) {
      return {
        ...captured,
        render: (renderer: { slot(): unknown }) => renderer.slot(),
      } as unknown as CheckboxGroupItemHookResult;
    },
  });
const checkboxGroupItem = definePrototype({
  name: 'base-checkbox-group-item',
  setup() {
    asCheckboxGroupItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default checkboxGroupItem;
