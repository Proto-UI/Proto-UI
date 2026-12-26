import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTableNext } from '@proto.ui/prototypes-base/data-table/next/proto';
import { setupBrutalistDataTablePageControl04 } from './page-control-04';

const dataTableNext = definePrototype({
  name: 'brutalist-data-table-next',
  setup(def) {
    const behavior = asDataTableNext();
    setupBrutalistDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTableNext, dataTableNext as brutalistDataTableNext };
export default dataTableNext;
