import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTableNext } from '@proto.ui/prototypes-base/data-table/next/proto';
import { setupLiquidGlassDataTablePageControl04 } from './page-control-04';

const dataTableNext = definePrototype({
  name: 'liquid-glass-data-table-next',
  setup(def) {
    const behavior = asDataTableNext();
    setupLiquidGlassDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTableNext, dataTableNext as liquidGlassDataTableNext };
export default dataTableNext;
