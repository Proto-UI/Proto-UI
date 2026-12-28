import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectDataTablePageControlCapture,
  setupDataTablePageControl,
  type DataTablePageControlHookResult,
} from './page-control-setup';

export type { DataTablePageControlHookResult } from './page-control-setup';

export const asDataTableNext: AsHook<DataTablePageControlHookResult> = defineAsHook({
  name: 'as-data-table-next',
  setup(def) {
    return setupDataTablePageControl(def, 1);
  },
  projectHandle: projectDataTablePageControlCapture,
});

const dataTableNext = definePrototype({
  name: 'base-data-table-next',
  setup() {
    asDataTableNext();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dataTableNext;
