import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTableNext } from '@proto.ui/prototypes-base/data-table/next/proto';
import { setupShadcnDataTablePageControl04 } from './page-control-04';

const dataTableNext = definePrototype({
  name: 'shadcn-data-table-next',
  setup(def) {
    const behavior = asDataTableNext();
    setupShadcnDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTableNext, dataTableNext as shadcnDataTableNext };
export default dataTableNext;
