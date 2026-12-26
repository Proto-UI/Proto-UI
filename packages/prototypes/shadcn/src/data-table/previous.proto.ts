import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTablePrevious } from '@proto.ui/prototypes-base/data-table/previous/proto';
import { setupShadcnDataTablePageControl04 } from './page-control-04';

const dataTablePrevious = definePrototype({
  name: 'shadcn-data-table-previous',
  setup(def) {
    const behavior = asDataTablePrevious();
    setupShadcnDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTablePrevious, dataTablePrevious as shadcnDataTablePrevious };
export default dataTablePrevious;
