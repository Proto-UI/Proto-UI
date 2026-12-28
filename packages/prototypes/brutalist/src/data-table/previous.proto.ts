import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTablePrevious } from '@proto.ui/prototypes-base/data-table/previous/proto';
import { setupBrutalistDataTablePageControl04 } from './page-control-04';

const dataTablePrevious = definePrototype({
  name: 'brutalist-data-table-previous',
  setup(def) {
    const behavior = asDataTablePrevious();
    setupBrutalistDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTablePrevious, dataTablePrevious as brutalistDataTablePrevious };
export default dataTablePrevious;
