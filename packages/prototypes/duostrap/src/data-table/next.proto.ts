import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTableNext } from '@proto.ui/prototypes-base/data-table/next/proto';
import { setupDuostrapDataTablePageControl04 } from './page-control-04';

const dataTableNext = definePrototype({
  name: 'duostrap-data-table-next',
  setup(def) {
    const behavior = asDataTableNext();
    setupDuostrapDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTableNext, dataTableNext as duostrapDataTableNext };
export default dataTableNext;
