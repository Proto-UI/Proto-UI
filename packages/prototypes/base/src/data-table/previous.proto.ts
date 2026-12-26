import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectDataTablePageControlCapture,
  setupDataTablePageControl,
  type DataTablePageControlHookResult,
} from './page-control-setup';

export type { DataTablePageControlHookResult } from './page-control-setup';

export const asDataTablePrevious: AsHook<DataTablePageControlHookResult> = defineAsHook({
  name: 'as-data-table-previous',
  setup(def) {
    return setupDataTablePageControl(def, -1);
  },
  projectHandle: projectDataTablePageControlCapture,
});

const dataTablePrevious = definePrototype({
  name: 'base-data-table-previous',
  setup() {
    asDataTablePrevious();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dataTablePrevious;
