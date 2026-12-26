import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTablePrevious } from '@proto.ui/prototypes-base/data-table/previous/proto';
import { setupDuostrapDataTablePageControl04 } from './page-control-04';

const dataTablePrevious = definePrototype({
  name: 'duostrap-data-table-previous',
  setup(def) {
    const behavior = asDataTablePrevious();
    setupDuostrapDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTablePrevious, dataTablePrevious as duostrapDataTablePrevious };
export default dataTablePrevious;
