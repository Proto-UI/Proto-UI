import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupCheckboxGroupItem, type CheckboxGroupItemHookResult } from './item-setup';

export const asCheckboxGroupAll: AsHook<CheckboxGroupItemHookResult> =
  defineAsHook<CheckboxGroupItemHookResult>({
    name: 'as-checkbox-group-all',
    setup(def) {
      return setupCheckboxGroupItem(def, true);
    },
    projectHandle(captured) {
      return {
        ...captured,
        render: (renderer: { slot(): unknown }) => renderer.slot(),
      } as unknown as CheckboxGroupItemHookResult;
    },
  });
const checkboxGroupAll = definePrototype({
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
  name: 'base-checkbox-group-all',
  setup() {
    asCheckboxGroupAll();
    return (r) => r.slot();
  },
});
export default checkboxGroupAll;
